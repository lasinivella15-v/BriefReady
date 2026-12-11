import { createHash } from "node:crypto";
import type { Request, RequestHandler } from "express";
import type { AuthRepository } from "../repositories/auth.repository.js";
import { ApiError } from "../utils/api-error.js";

const windowMs = 15 * 60 * 1_000;
const maximumRequests = 5;
function hashKey(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function requestIdentity(request: Request): string | null {
  if (typeof request.body !== "object" || request.body === null) {
    return null;
  }
  if ("email" in request.body && typeof request.body.email === "string") {
    const email = request.body.email.trim().toLowerCase();
    return email ? `email:${email}` : null;
  }
  if ("token" in request.body && typeof request.body.token === "string") {
    return `token:${request.body.token}`;
  }
  return null;
}

export function createPasswordResetRateLimit(
  authRepository: AuthRepository,
  now: () => number = Date.now,
): RequestHandler {
  return (request, response, next) => {
    const currentTime = now();
    const address = request.ip || request.socket.remoteAddress || "unknown";
    const keyHashes = [hashKey(`address:${address}`)];
    const identity = requestIdentity(request);
    if (identity) {
      keyHashes.push(hashKey(identity));
    }

    try {
      const blockedUntil = authRepository.consumePasswordResetRateLimit(
        keyHashes,
        new Date(currentTime).toISOString(),
        windowMs,
        maximumRequests,
      );
      if (blockedUntil !== null) {
        const retryAfter = Math.max(
          1,
          Math.ceil((blockedUntil - currentTime) / 1_000),
        );
        response.setHeader("Retry-After", String(retryAfter));
        next(
          new ApiError(
            429,
            "PASSWORD_RESET_RATE_LIMITED",
            "Too many password reset requests. Please wait before trying again.",
          ),
        );
        return;
      }
      next();
    } catch (error) {
      next(error);
    }
  };
}
