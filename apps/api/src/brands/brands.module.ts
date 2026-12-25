import { Module } from "@nestjs/common";
import { BrandsController } from "./brands.controller.js";
import { BrandsService } from "./brands.service.js";
import { BrandBrainService } from "./brand-brain.service.js";
import { BrandProfileService } from "./brand-profile.service.js";
import { BrandSummaryService } from "./brand-summary.service.js";

@Module({
  controllers: [BrandsController],
  providers: [BrandsService, BrandBrainService, BrandSummaryService, BrandProfileService],
  exports: [BrandsService, BrandBrainService, BrandSummaryService, BrandProfileService], // retrieved by other modules
})
export class BrandsModule {}
