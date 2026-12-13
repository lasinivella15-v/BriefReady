import "dotenv/config";
import { isAbsolute } from "node:path";
import { z } from "zod";

export const envSchema = z
  .object({
    NODE_ENV: z
      .enum(["development", "test", "production"])
      .default("development"),
    RAILWAY_ENVIRONMENT_NAME: z.string().trim().min(1).optional(),
    PORT: z.coerce.number().int().positive().default(3000),
    CLIENT_ORIGIN: z.string().url().default("http://localhost:5173"),
    GEMINI_API_KEY: z.string().min(1).optional(),
    GEMINI_MODEL: z.string().trim().min(1).default("gemini-3.5-flash-lite"),
    ANALYSIS_RATE_LIMIT_MAX_REQUESTS: z.coerce
      .number()
      .int()
      .min(1)
      .max(10_000)
      .default(5),
    ANALYSIS_RATE_LIMIT_WINDOW_SECONDS: z.coerce
      .number()
      .int()
      .min(1)
      .max(86_400)
      .default(900),
    DATABASE_PATH: z
      .string()
      .trim()
      .min(1)
      .default("./data/briefready.sqlite"),
  })
  .superRefine((settings, context) => {
    if (
      settings.RAILWAY_ENVIRONMENT_NAME &&
      settings.NODE_ENV !== "production"
    ) {
      context.addIssue({
        code: "custom",
        path: ["NODE_ENV"],
        message:
          "Railway deployments must set NODE_ENV to production.",
      });
    }

    if (settings.NODE_ENV !== "production") {
      return;
    }

    if (!settings.GEMINI_API_KEY) {
      context.addIssue({
        code: "custom",
        path: ["GEMINI_API_KEY"],
        message: "GEMINI_API_KEY is required in production.",
      });
    }

    const clientOrigin = new URL(settings.CLIENT_ORIGIN);
    if (
      clientOrigin.protocol !== "https:" ||
      clientOrigin.origin !== settings.CLIENT_ORIGIN
    ) {
      context.addIssue({
        code: "custom",
        path: ["CLIENT_ORIGIN"],
        message:
          "Production CLIENT_ORIGIN must be the exact HTTPS origin without a path.",
      });
    }

    if (!isAbsolute(settings.DATABASE_PATH)) {
      context.addIssue({
        code: "custom",
        path: ["DATABASE_PATH"],
        message:
          "Production DATABASE_PATH must be an absolute path on persistent storage.",
      });
    }
  });

export const env = envSchema.parse(process.env);
