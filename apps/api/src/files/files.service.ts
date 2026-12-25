import { Injectable, Logger, NotFoundException, BadRequestException, PayloadTooLargeException } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { type BrandFile } from "@pulseos/database";
import { PrismaService } from "../prisma/prisma.service.js";
import { StorageService } from "../storage/storage.service.js";
import { classifyFileType } from "./file-type.js";

export const MAX_FILE_BYTES = 25 * 1024 * 1024; // 25MB per file (spec)

/**
 * Strip path separators, control characters and other characters that are
 * unsafe or surprising in an S3 object key. The stored key keeps a random
 * UUID prefix, so collisions are impossible even after sanitising.
 */
export function sanitizeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "file";
  const cleaned = base.replace(/[^\w.\-() ]+/g, "_").trim() || "file";
  return cleaned.slice(0, 180);
}

@Injectable()
export class FilesService {
  private readonly logger = new Logger(FilesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  async upload(
    brandId: string,
    file: { originalname: string; mimetype: string; buffer: Buffer } | undefined,
  ): Promise<BrandFile> {
    if (!file?.buffer) {
      throw new BadRequestException("No file was uploaded.");
    }
    if (file.buffer.length > MAX_FILE_BYTES) {
      throw new PayloadTooLargeException("File exceeds the 25MB limit.");
    }
    const brand = await this.prisma.brand.findFirst({
      where: { id: brandId, deletedAt: null },
    });
    if (!brand) throw new NotFoundException(`Brand ${brandId} not found`);

    const key = `brands/${brandId}/files/${randomUUID()}-${sanitizeFileName(file.originalname)}`;
    await this.storage.put(key, file.buffer, file.mimetype);

    return this.prisma.brandFile.create({
      data: {
        brandId,
        fileName: file.originalname,
        fileType: classifyFileType(file.originalname, file.mimetype),
        s3Key: key,
      },
    });
  }

  async remove(brandId: string, fileId: string): Promise<{ deleted: boolean; fileId: string }> {
    const file = await this.prisma.brandFile.findFirst({
      where: { id: fileId, brandId },
    });
    if (!file) throw new NotFoundException(`File ${fileId} not found`);

    // Delete the stored bytes as well as the DB rows: previously remove()
    // deleted only the rows, leaving the file in S3/R2 indefinitely.
    // S3 DeleteObject is idempotent (no error if the object is already gone).
    try {
      await this.storage.delete(file.s3Key);
    } catch (err) {
      this.logger.warn(
        `Failed to delete stored object ${file.s3Key}: ${(err as Error).message}`,
      );
    }

    // Remove embeddings derived from this file, then the row itself.
    if (file.embeddingIds.length > 0) {
      await this.prisma.brandEmbedding.deleteMany({
        where: { id: { in: file.embeddingIds } },
      });
    }
    await this.prisma.brandFile.delete({ where: { id: fileId } });
    return { deleted: true, fileId };
  }
}
