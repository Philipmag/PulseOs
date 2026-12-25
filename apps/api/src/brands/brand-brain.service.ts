import { Injectable, Logger, NotFoundException } from "@nestjs/common";
import { Prisma } from "@pulseos/database";
import { PrismaService } from "../prisma/prisma.service.js";
import { ModelRouter } from "../ai/model-router.service.js";
import { chunkText } from "./text-chunker.js";
import {
  computeBrainHealthFromFields,
  toVectorLiteral,
} from "./brand-brain.util.js";

/** The structured context injected into every AI prompt in the system. */
export interface BrandContext {
  brandId: string;
  summary: string | null;
  relevantChunks: Array<{ content: string; score: number; metadata: { url?: string } | null }>;
  products: unknown;
  targetAudience: unknown;
  tone: string[];
}

export type EmbeddingSourceType =
  | "onboarding"
  | "file"
  | "website"
  | "writing_sample"
  | "audience_intel"
  | "performance_feedback";

/**
 * BrandBrainService: reads and writes what we know about a brand.
 *
 * READ:  getContextForTask() assembles structured brand data + the top-k most
 *        relevant embedding chunks for a task. Every AI call goes through this
 *        (Execution Rule #2) so no model ever runs without brand context.
 * WRITE: ingestText() chunks, embeds, and stores content into the vector store,
 *        tagging source so the Learning Engine can weight it later.
 */
@Injectable()
export class BrandBrainService {
  private readonly logger = new Logger(BrandBrainService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly models: ModelRouter,
  ) {}

  async getContextForTask(
    brandId: string,
    taskContext: string,
    topK = 10,
  ): Promise<BrandContext> {
    const brand = await this.prisma.brand.findFirst({
      where: { id: brandId, deletedAt: null },
    });
    if (!brand) {
      throw new NotFoundException("That brand does not exist.");
    }

    // Vector search first; keyword search when there is no embedding provider,
    // it fails, or nothing has been embedded yet.
    let relevantChunks: BrandContext["relevantChunks"] = [];
    if (this.models.canEmbed) {
      try {
        const { vectors } = await this.models.embed([taskContext]);
        if (vectors[0]) relevantChunks = await this.searchEmbeddings(brandId, vectors[0], topK);
      } catch (err) {
        this.logger.warn(`Vector search failed for brand ${brandId}: ${(err as Error).message}`);
      }
    }
    if (relevantChunks.length === 0) {
      relevantChunks = await this.searchKeywords(brandId, taskContext, topK);
    }

    return {
      brandId,
      summary: brand.companyDescription,
      relevantChunks,
      products: brand.products,
      targetAudience: brand.targetAudience,
      tone: brand.toneAdjectives ?? [],
    };
  }

  /**
   * Cosine-similarity search over brand_embeddings. The embedding column is a
   * pgvector `vector` type (Unsupported in Prisma), so we drop to raw SQL. The
   * vector literal is built from model-produced finite numbers (not user input)
   * and validated; brandId is parameterised.
   */
  private async searchEmbeddings(
    brandId: string,
    queryVec: number[],
    topK: number,
  ): Promise<BrandContext["relevantChunks"]> {
    const literal = toVectorLiteral(queryVec);
    const rows = await this.prisma.$queryRaw<
      ChunkRow[]
    >(Prisma.sql`
      SELECT content_chunk, metadata,
             1 - (embedding <=> ${literal}::vector) AS score
      FROM brand_embeddings
      WHERE brand_id = ${brandId}::uuid AND embedding IS NOT NULL
      ORDER BY embedding <=> ${literal}::vector
      LIMIT ${topK}
    `);
    return rows.map(toChunk);
  }

  /** Any shared word counts; the best matches come first. */
  private async searchKeywords(
    brandId: string,
    query: string,
    topK: number,
  ): Promise<BrandContext["relevantChunks"]> {
    const rows = await this.prisma.$queryRaw<ChunkRow[]>(Prisma.sql`
      WITH q AS (
        SELECT NULLIF(replace(plainto_tsquery('english', ${query})::text, '&', '|'), '')::tsquery AS terms
      )
      SELECT content_chunk, metadata,
             COALESCE(ts_rank(to_tsvector('english', content_chunk), q.terms), 0) AS score
      FROM brand_embeddings, q
      WHERE brand_id = ${brandId}::uuid
      ORDER BY score DESC, created_at DESC
      LIMIT ${topK}
    `);
    return rows.map(toChunk);
  }

  /**
   * Chunk, embed when possible, and store. Replaces what the same source stored
   * before, in one transaction, so a re-sync neither duplicates nor leaves a gap.
   */
  async ingestText(
    brandId: string,
    text: string,
    sourceType: EmbeddingSourceType,
    sourceId?: string,
    metadata: { url?: string; title?: string } = {},
  ): Promise<string[]> {
    const chunks = chunkText(text);
    const vectors = this.models.canEmbed && chunks.length ? (await this.models.embed(chunks)).vectors : [];

    const ids = await this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`
          DELETE FROM brand_embeddings
          WHERE brand_id = ${brandId}::uuid AND source_type = ${sourceType}
            AND source_id IS NOT DISTINCT FROM ${sourceId ?? null}::uuid
            AND metadata->>'url' IS NOT DISTINCT FROM ${metadata.url ?? null}`;
        const created: string[] = [];
        for (const [i, chunk] of chunks.entries()) {
          const vec = vectors[i];
          const [row] = await tx.$queryRaw<Array<{ id: string }>>`
            INSERT INTO brand_embeddings (brand_id, source_type, source_id, content_chunk, embedding, metadata)
            VALUES (${brandId}::uuid, ${sourceType}, ${sourceId ?? null}::uuid, ${chunk},
                    ${vec ? toVectorLiteral(vec) : null}::vector, ${JSON.stringify(metadata)}::jsonb)
            RETURNING id`;
          if (row) created.push(row.id);
        }
        return created;
      },
      { timeout: 60_000 },
    );
    this.logger.log(`Stored ${ids.length} chunks for brand ${brandId} (${sourceType})`);
    return ids;
  }

  /** Drops pages that are gone, so old facts cannot back up a new claim. */
  async forgetWebsiteExcept(brandId: string, urls: string[]): Promise<void> {
    await this.prisma.$executeRaw`
      DELETE FROM brand_embeddings
      WHERE brand_id = ${brandId}::uuid AND source_type = 'website'
        AND NOT (metadata->>'url' = ANY(${urls}))`;
  }

  /**
   * Everything the brand has actually told us, for checking facts against. The
   * AI-written summary is left out: a model must not be its own source.
   */
  async getEvidence(brandId: string): Promise<Array<{ text: string; url?: string }>> {
    const brand = await this.prisma.brand.findUniqueOrThrow({ where: { id: brandId } });
    const chunks = await this.prisma.brandEmbedding.findMany({
      where: { brandId, sourceType: { in: ["website", "file"] } },
      select: { contentChunk: true, metadata: true },
      take: 1000,
    });
    const { products, targetAudience, competitors, faqs, objections, mission } = brand;
    const typed = Object.values({ products, targetAudience, competitors, faqs, objections, mission })
      .filter((v) => v != null)
      .map((v) => ({ text: typeof v === "string" ? v : JSON.stringify(v) }));
    return [
      ...typed,
      ...chunks.map((c) => ({
        text: c.contentChunk,
        url: (c.metadata as { url?: string } | null)?.url,
      })),
    ];
  }

  /**
   * Brain-health completeness (0–100) + the list of missing fields, powering the
   * onboarding checklist and the "Brain health" dashboard indicator.
   */
  async computeBrainHealth(
    brandId: string,
  ): Promise<{ score: number; missing: string[]; present: string[] }> {
    const brand = await this.prisma.brand.findFirst({
      where: { id: brandId, deletedAt: null },
    });
    if (!brand) throw new NotFoundException("That brand does not exist.");

    const embeddingCount = await this.prisma.brandEmbedding.count({
      where: { brandId },
    });

    return computeBrainHealthFromFields({
      name: brand.name,
      websiteUrl: brand.websiteUrl,
      industry: brand.industry,
      companyDescription: brand.companyDescription,
      products: brand.products,
      targetAudience: brand.targetAudience,
      toneAdjectives: brand.toneAdjectives,
      competitors: brand.competitors,
      objections: brand.objections,
      ctas: brand.ctas,
      embeddingCount,
    });
  }
}

interface ChunkRow {
  content_chunk: string;
  metadata: { url?: string } | null;
  score: number;
}

const toChunk = (r: ChunkRow): BrandContext["relevantChunks"][number] => ({
  content: r.content_chunk,
  score: Number(r.score),
  metadata: r.metadata,
});
