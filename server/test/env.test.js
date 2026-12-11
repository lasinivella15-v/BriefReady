import assert from "node:assert/strict";
import { test } from "node:test";
import { envSchema } from "../dist/config/env.js";

test("Gemini model defaults to Flash-Lite and accepts an explicit override", () => {
  assert.equal(
    envSchema.parse({}).GEMINI_MODEL,
    "gemini-3.5-flash-lite",
  );
  assert.equal(
    envSchema.parse({ GEMINI_MODEL: "custom-model" }).GEMINI_MODEL,
    "custom-model",
  );
});

test("Resend password reset settings are optional and backend-only", () => {
  assert.equal(envSchema.parse({}).RESEND_API_KEY, undefined);
  assert.equal(envSchema.parse({}).RESEND_FROM_EMAIL, undefined);
  assert.deepEqual(
    {
      apiKey: envSchema.parse({
        RESEND_API_KEY: "test-resend-key",
        RESEND_FROM_EMAIL: "security@example.test",
      }).RESEND_API_KEY,
      fromEmail: envSchema.parse({
        RESEND_API_KEY: "test-resend-key",
        RESEND_FROM_EMAIL: "security@example.test",
      }).RESEND_FROM_EMAIL,
    },
    {
      apiKey: "test-resend-key",
      fromEmail: "security@example.test",
    },
  );
  assert.throws(() =>
    envSchema.parse({ RESEND_FROM_EMAIL: "not-an-email" }),
  );
});

test("production environment requires a Gemini key, HTTPS origin, and absolute database path", () => {
  assert.throws(
    () => envSchema.parse({ NODE_ENV: "production" }),
    (error) =>
      error.issues.some((issue) => issue.path[0] === "GEMINI_API_KEY") &&
      error.issues.some((issue) => issue.path[0] === "CLIENT_ORIGIN") &&
      error.issues.some((issue) => issue.path[0] === "DATABASE_PATH"),
  );

  assert.throws(
    () =>
      envSchema.parse({
        NODE_ENV: "production",
        GEMINI_API_KEY: "test-key-not-used",
        CLIENT_ORIGIN: "https://briefready.example/path",
        DATABASE_PATH: "/var/lib/briefready/briefready.sqlite",
      }),
    (error) =>
      error.issues.some((issue) => issue.path[0] === "CLIENT_ORIGIN"),
  );

  assert.throws(
    () =>
      envSchema.parse({
        NODE_ENV: "production",
        GEMINI_API_KEY: "test-key-not-used",
        CLIENT_ORIGIN: "https://briefready.example",
        DATABASE_PATH: "./data/briefready.sqlite",
      }),
    (error) =>
      error.issues.some((issue) => issue.path[0] === "DATABASE_PATH"),
  );

  assert.deepEqual(
    envSchema.parse({
      NODE_ENV: "production",
      GEMINI_API_KEY: "test-key-not-used",
      CLIENT_ORIGIN: "https://briefready.example",
      DATABASE_PATH: "/var/lib/briefready/briefready.sqlite",
    }),
    {
      NODE_ENV: "production",
      PORT: 3000,
      CLIENT_ORIGIN: "https://briefready.example",
      GEMINI_API_KEY: "test-key-not-used",
      GEMINI_MODEL: "gemini-3.5-flash-lite",
      DATABASE_PATH: "/var/lib/briefready/briefready.sqlite",
    },
  );
});
