import { z } from "zod";

const credentialsSchema = z
  .object({
    email: z.string().trim().email().max(320).transform((email) => email.toLowerCase()),
    password: z.string().min(12).max(128),
  })
  .strict();

export const signupSchema = credentialsSchema;
export const loginSchema = credentialsSchema;

export type Credentials = z.infer<typeof credentialsSchema>;
