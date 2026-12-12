import { z } from "zod";

export const riskFindingDecisionStatusSchema = z.enum([
  "accepted",
  "rejected",
  "needs_clarification",
]);

export const riskFindingIdSchema = z
  .string()
  .min(1)
  .max(64)
  .refine((id) => id.trim().length > 0);

export const riskFindingFingerprintSchema = z
  .string()
  .regex(/^[0-9a-f]{64}$/);

export const riskFindingIdentitySchema = z
  .object({
    analysisId: z.string().uuid(),
    riskFindingId: riskFindingIdSchema,
    findingFingerprint: riskFindingFingerprintSchema,
  })
  .strict();

export const riskFindingRouteParamsSchema = z
  .object({
    analysisId: z.string().uuid(),
    riskFindingId: riskFindingIdSchema,
  })
  .strict();

const riskFindingOwnerNoteSchema = z
  .string()
  .trim()
  .min(1)
  .max(2000)
  .nullable();

export const riskFindingDecisionRequestSchema = z
  .object({
    status: riskFindingDecisionStatusSchema,
    ownerNote: riskFindingOwnerNoteSchema.optional(),
  })
  .strict();

export const riskFindingReviewNoteRequestSchema = z
  .object({
    ownerNote: riskFindingOwnerNoteSchema,
  })
  .strict();

export const riskFindingDecisionHistoryQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(50),
    cursor: z.string().min(1).optional(),
  })
  .strict();
