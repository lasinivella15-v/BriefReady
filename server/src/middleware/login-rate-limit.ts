import { createHash } from "node:crypto";
import type { Request, RequestHandler } from "express";
import { ApiError } from "../utils/api-error.js";

const failureWindowMs = 15 * 60 * 1_000;
const cooldownMs = 15 * 60 * 1_000;
const emailFailureLimit = 5;
const addressFailureLimit = 30;
const maximumBuckets = 20_000;
const pruneIntervalMs = 60 * 1_000;

interface FailureBucket {
  failures: number;
  inFlight: number;
  windowEndsAt: number;
  blockedUntil: number;
}

function hashKey(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function normalizedEmail(request: Request): string | null {
  if (
    typeof request.body !== "object" ||
    request.body === null ||
    !("email" in request.body) ||
    typeof request.body.email !== "string"
  ) {
    return null;
  }

  const email = request.body.email.trim().toLowerCase();
  return email ? hashKey(email) : null;
}

function clientAddress(request: Request): string {
  return request.ip || request.socket.remoteAddress || "unknown";
}

export function createLoginRateLimit(
  now: () => number = Date.now,
): RequestHandler {
  const buckets = new Map<string, FailureBucket>();
  let nextPruneAt = 0;

  function pruneExpiredBuckets(currentTime: number): void {
    if (currentTime < nextPruneAt) {
      return;
    }

    nextPruneAt = currentTime + pruneIntervalMs;
    for (const [key, bucket] of buckets) {
      if (
        bucket.inFlight === 0 &&
        bucket.windowEndsAt <= currentTime &&
        bucket.blockedUntil <= currentTime
      ) {
        buckets.delete(key);
      }
    }
  }

  function getBucket(key: string, currentTime: number): FailureBucket | null {
    const existing = buckets.get(key);
    if (existing) {
      if (
        existing.windowEndsAt <= currentTime &&
        existing.blockedUntil <= currentTime &&
        existing.inFlight === 0
      ) {
        existing.failures = 0;
        existing.windowEndsAt = currentTime + failureWindowMs;
      }
      return existing;
    }
    if (buckets.size >= maximumBuckets) {
      return null;
    }

    const bucket = {
      failures: 0,
      inFlight: 0,
      windowEndsAt: currentTime + failureWindowMs,
      blockedUntil: 0,
    };
    buckets.set(key, bucket);
    return bucket;
  }

  return (request, response, next) => {
    const currentTime = now();
    pruneExpiredBuckets(currentTime);

    const addressKey = `address:${hashKey(clientAddress(request))}`;
    const emailHash = normalizedEmail(request);
    const emailKey = emailHash ? `email:${emailHash}` : null;
    const addressBucket = getBucket(addressKey, currentTime);
    const emailBucket = emailKey ? getBucket(emailKey, currentTime) : null;

    if (!addressBucket || (emailKey && !emailBucket)) {
      response.setHeader("Retry-After", "60");
      next(
        new ApiError(
          429,
          "LOGIN_RATE_LIMITED",
          "Too many login attempts. Please wait before trying again.",
        ),
      );
      return;
    }

    const limitFor = (key: string) =>
      key.startsWith("email:") ? emailFailureLimit : addressFailureLimit;
    const relevantBuckets = [{ key: addressKey, bucket: addressBucket }];
    if (emailKey && emailBucket) {
      relevantBuckets.push({ key: emailKey, bucket: emailBucket });
    }

    const blockedBucket = relevantBuckets.find(
      ({ key, bucket }) =>
        bucket.blockedUntil > currentTime ||
        bucket.failures + bucket.inFlight >= limitFor(key),
    );
    if (blockedBucket) {
      const retryAfter = Math.max(
        1,
        Math.ceil(
          (Math.max(
            blockedBucket.bucket.blockedUntil,
            currentTime + cooldownMs,
          ) -
            currentTime) /
            1_000,
        ),
      );
      blockedBucket.bucket.blockedUntil = Math.max(
        blockedBucket.bucket.blockedUntil,
        currentTime + retryAfter * 1_000,
      );
      response.setHeader("Retry-After", String(retryAfter));
      next(
        new ApiError(
          429,
          "LOGIN_RATE_LIMITED",
          "Too many login attempts. Please wait before trying again.",
        ),
      );
      return;
    }

    for (const { bucket } of relevantBuckets) {
      bucket.inFlight += 1;
    }

    response.once("finish", () => {
      const failed = response.statusCode >= 400;
      const completedAt = now();
      for (const { key, bucket } of relevantBuckets) {
        bucket.inFlight = Math.max(0, bucket.inFlight - 1);
        if (failed) {
          bucket.failures += 1;
          if (bucket.failures >= limitFor(key)) {
            bucket.blockedUntil = Math.max(
              bucket.blockedUntil,
              completedAt + cooldownMs,
            );
          }
        } else if (key.startsWith("email:")) {
          bucket.failures = 0;
          bucket.blockedUntil = 0;
          bucket.windowEndsAt = completedAt + failureWindowMs;
        }
      }
    });

    next();
  };
}
