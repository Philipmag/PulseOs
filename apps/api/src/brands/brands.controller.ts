import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put } from "@nestjs/common";
import { CurrentUser, SessionOnly, type AuthUser } from "../auth/auth.types.js";
import { ZodValidationPipe } from "../common/validation/zod-validation.pipe.js";
import { BrandBrainQueueService } from "../queue/brand-brain-queue.service.js";
import { BrandBrainService } from "./brand-brain.service.js";
import { BrandsService } from "./brands.service.js";
import {
  createBrandSchema,
  updateBrandSchema,
  type CreateBrandInput,
  type UpdateBrandInput,
} from "./dto/brand.dto.js";

/** Ownership of :brandId is checked by AuthGuard. */
@Controller("brands")
export class BrandsController {
  constructor(
    private readonly brands: BrandsService,
    private readonly brain: BrandBrainService,
    private readonly buildQueue: BrandBrainQueueService,
  ) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.brands.list(user.id);
  }

  /** Creates the brand and starts reading its website straight away. */
  @Post()
  async create(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(createBrandSchema)) body: CreateBrandInput,
  ) {
    const brand = await this.brands.create(user.id, body);
    if (brand.websiteUrl) await this.buildQueue.enqueueBuild(brand.id, true);
    return brand;
  }

  @Get(":brandId")
  findOne(@Param("brandId") id: string) {
    return this.brands.findOne(id);
  }

  @Put(":brandId")
  update(
    @Param("brandId") id: string,
    @Body(new ZodValidationPipe(updateBrandSchema)) body: UpdateBrandInput,
  ) {
    return this.brands.update(id, body);
  }

  @SessionOnly()
  @Delete(":brandId")
  async remove(@Param("brandId") id: string) {
    await this.brands.softDelete(id);
    return { deleted: true };
  }

  @Get(":brandId/brain-health")
  brainHealth(@Param("brandId") id: string) {
    return this.brain.computeBrainHealth(id);
  }

  /** Reads the website and files again. */
  @Post(":brandId/sync")
  @HttpCode(202)
  async sync(@Param("brandId") id: string) {
    return { queued: true, jobId: await this.buildQueue.enqueueBuild(id, false) };
  }

  @Get(":brandId/sync")
  async syncStatus(@Param("brandId") id: string) {
    return this.brands.latestJob(id);
  }
}
