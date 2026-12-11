import { z } from "zod";

export const notificationListQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(50).default(10),
    offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
  })
  .strict();

export const notificationIdSchema = z.string().uuid();
