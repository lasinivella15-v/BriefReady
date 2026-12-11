import { z } from "zod";

export const analysisHistoryQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(20),
    offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
    search: z.string().trim().max(200).default(""),
    status: z.enum(["all", "needs_review", "reviewed"]).default("all"),
    sort: z
      .enum(["newest", "oldest", "title_asc", "title_desc", "status"])
      .default("newest"),
  })
  .strict();
