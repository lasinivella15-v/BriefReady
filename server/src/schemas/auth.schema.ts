import { z } from "zod";

const credentialsSchema = z
  .object({
    email: z.string().trim().email().max(320).transform((email) => email.toLowerCase()),
    password: z.string().min(12).max(128),
  })
  .strict();

export const signupSchema = credentialsSchema;
export const loginSchema = credentialsSchema;

export const passwordResetRequestSchema = z
  .object({
    email: z.string().trim().email().max(320).transform((email) => email.toLowerCase()),
  })
  .strict();

export const passwordResetConfirmSchema = z
  .object({
    token: z.string().regex(/^[a-f0-9]{64}$/),
    password: z.string().min(12).max(128),
  })
  .strict();

export type Credentials = z.infer<typeof credentialsSchema>;
