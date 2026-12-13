import { z } from "zod";

export const analysisIdempotencyKeySchema = z.string().uuid();

const projectRequestSchema = z
  .string({ error: "inputText is required and must be a string." })
  .refine((inputText) => inputText.trim().length >= 50, {
    message:
      "inputText must contain at least 50 characters after trimming leading and trailing whitespace.",
  })
  .refine((inputText) => inputText.trim().length <= 500, {
    message:
      "inputText must contain no more than 500 characters after trimming leading and trailing whitespace.",
  });

export const analysisRequestSchema = z.object({
  inputText: projectRequestSchema,
});

export type AnalysisRequest = z.infer<typeof analysisRequestSchema>;
