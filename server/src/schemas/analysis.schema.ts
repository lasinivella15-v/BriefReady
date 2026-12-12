import { z } from "zod";

export const analysisIdempotencyKeySchema = z.string().uuid();

export const analysisRequestSchema = z.object({
  inputText: z
    .string({ error: "inputText is required and must be a string." })
    .refine((inputText) => inputText.trim().length > 0, {
      message: "inputText must not be empty or whitespace-only.",
    }),
});

export type AnalysisRequest = z.infer<typeof analysisRequestSchema>;
