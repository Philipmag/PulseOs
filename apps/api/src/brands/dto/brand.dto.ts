import { z } from "zod";

// Mirrors the Module 1 onboarding wizard structure. All rich fields are optional
// at creation time — the wizard fills them across 6 steps and background jobs.

/** z.string().url() alone also accepts javascript: and file: addresses. */
const httpUrl = z
  .string()
  .url("Enter a full address, such as https://example.com.")
  .regex(/^https?:\/\//i, "Enter a web address that starts with http:// or https://.");

const productSchema = z.object({
  name: z.string().min(1),
  description: z.string().default(""),
  price: z.string().optional(),
  cta: z.string().optional(),
  ctaUrl: httpUrl.optional(),
});

const icpSegmentSchema = z.object({
  role: z.string().min(1),
  companySize: z.string().optional(),
  industry: z.string().optional(),
  primaryChallenge: z.string().optional(),
  successLooksLike: z.string().optional(),
  whereOnline: z.array(z.string()).default([]),
});

const competitorSchema = z.object({
  name: z.string().min(1),
  url: httpUrl.optional(),
  notes: z.string().optional(),
});

const objectionSchema = z.object({
  objection: z.string().min(1),
  response: z.string().min(1),
});

const ctaSchema = z.object({
  label: z.string().min(1),
  url: httpUrl,
  context: z.string().optional(),
});

const faqSchema = z.object({ q: z.string().min(1), a: z.string().min(1) });

export const createBrandSchema = z.object({
  name: z.string().min(1, "Brand name is required"),
  websiteUrl: httpUrl.optional(),
  industry: z.string().optional(),
});
export type CreateBrandInput = z.infer<typeof createBrandSchema>;

export const updateBrandSchema = z
  .object({
    name: z.string().min(1).optional(),
    websiteUrl: httpUrl.optional(),
    industry: z.string().optional(),
    companyDescription: z.string().optional(),
    mission: z.string().optional(),
    products: z.array(productSchema).max(20).optional(),
    targetAudience: z.array(icpSegmentSchema).max(5).optional(),
    competitors: z.array(competitorSchema).max(10).optional(),
    toneAdjectives: z.array(z.string()).max(5).optional(),
    ctas: z.array(ctaSchema).optional(),
    voiceRules: z.array(z.string().trim().min(1).max(300)).max(20).optional(),
    bannedPhrases: z.array(z.string().trim().min(1).max(100)).max(50).optional(),
    faqs: z.array(faqSchema).optional(),
    objections: z.array(objectionSchema).max(20).optional(),
  })
  .strict();
export type UpdateBrandInput = z.infer<typeof updateBrandSchema>;
