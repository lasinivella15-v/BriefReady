import { z } from "zod";

export const reviewUpdateSchema = z
  .object({
    expectedRevision: z.string().regex(/^[a-f0-9]{64}$/),
    reviewItems: z
      .array(
        z
          .object({
            temporaryId: z.string().min(1).max(64),
            status: z.enum(["pending", "accepted", "rejected"]),
            editedDescription: z
              .string()
              .max(500)
              .refine((description) => description.trim().length > 0)
              .nullable(),
            reviewNote: z
              .string()
              .max(2000)
              .refine((note) => note.trim().length > 0)
              .nullable()
              .optional()
              .default(null),
          })
          .strict(),
      )
      .min(1)
      .max(40),
  })
  .strict();

export const analysisIdSchema = z.string().uuid();

export const deliverableIdSchema = z.string().min(1).max(64);

export const deliverableChecklistUpdateSchema = z
  .object({
    checklistState: z.enum(["pending", "complete"]),
  })
  .strict();

export const createClientInvitationSchema = z
  .object({
    invitedEmail: z
      .string()
      .trim()
      .email()
      .max(320)
      .optional(),
    expiresInHours: z.number().int().min(1).max(720).optional(),
  })
  .strict();

export const clientInvitationIdSchema = z.string().min(1).max(64);

export const clientInvitationTokenSchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{43}$/);

export const clientClarificationAnswerSchema = z
  .object({
    answerText: z
      .string()
      .trim()
      .min(1)
      .max(4000),
  })
  .strict();

export const clarificationIdSchema = z.string().min(1).max(64);

export const responseIdSchema = z.string().uuid();

export const ownerClarificationResponseReviewSchema = z
  .object({
    status: z.enum(["reviewed", "accepted", "requiring_clarification"]),
    note: z
      .string()
      .trim()
      .min(1)
      .max(2000)
      .optional()
      .nullable(),
  })
  .strict();
