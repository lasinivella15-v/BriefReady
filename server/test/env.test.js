import assert from "node:assert/strict";
import { test } from "node:test";
import { envSchema } from "../dist/config/env.js";

test("Gemini model defaults to Flash-Lite and accepts an explicit override", () => {
  assert.equal(envSchema.parse({}).NODE_ENV, "development");
  assert.equal(envSchema.parse({ NODE_ENV: "test" }).NODE_ENV, "test");
  assert.equal(
    envSchema.parse({}).GEMINI_MODEL,
    "gemini-3.5-flash-lite",
  );
  assert.equal(
    envSchema.parse({ GEMINI_MODEL: "custom-model" }).GEMINI_MODEL,
    "custom-model",
  );
  assert.equal(envSchema.parse({}).ANALYSIS_RATE_LIMIT_MAX_REQUESTS, 5);
  assert.equal(envSchema.parse({}).ANALYSIS_RATE_LIMIT_WINDOW_SECONDS, 900);
});

test("Railway deployments cannot silently fall back to development mode", () => {
  assert.throws(
    () =>
      envSchema.parse({
        RAILWAY_ENVIRONMENT_NAME: "production",
      }),
    (error) =>
      error.issues.some(
        (issue) =>
          issue.path[0] === "NODE_ENV" &&
          issue.message ===
            "Railway deployments must set NODE_ENV to production.",
      ),
  );

  assert.throws(
    () => envSchema.parse({ NODE_ENV: "staging" }),
  );
});

test("analysis rate-limit settings must be positive bounded integers", () => {
  assert.throws(() =>
    envSchema.parse({ ANALYSIS_RATE_LIMIT_MAX_REQUESTS: "0" }),
  );
  assert.throws(() =>
    envSchema.parse({ ANALYSIS_RATE_LIMIT_WINDOW_SECONDS: "1.5" }),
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
      ANALYSIS_RATE_LIMIT_MAX_REQUESTS: 5,
      ANALYSIS_RATE_LIMIT_WINDOW_SECONDS: 900,
      DATABASE_PATH: "/var/lib/briefready/briefready.sqlite",
    },
  );

  assert.equal(
    envSchema.parse({
      NODE_ENV: "production",
      RAILWAY_ENVIRONMENT_NAME: "production",
      GEMINI_API_KEY: "test-key-not-used",
      CLIENT_ORIGIN: "https://briefready.example",
      DATABASE_PATH: "/var/data/briefready.sqlite",
    }).DATABASE_PATH,
    "/var/data/briefready.sqlite",
  );
});
