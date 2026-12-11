import type { RequestHandler } from "express";
import { ApiError } from "../utils/api-error.js";

const attemptsByAddress = new Map<string, { count: number; resetAt: number }>();
const windowMs = 15 * 60 * 1000;
const maxAttempts = 30;

export const clientPortalRateLimit: RequestHandler = (request, _response, next) => {
  const key =
    request.ip ??
    request.socket.remoteAddress ??
    "unknown-client";
  const now = Date.now();
  const existing = attemptsByAddress.get(key);
  if (!existing || existing.resetAt <= now) {
    attemptsByAddress.set(key, { count: 1, resetAt: now + windowMs });
    next();
    return;
  }
  if (existing.count >= maxAttempts) {
    next(
      new ApiError(
        429,
        "RATE_LIMITED",
        "Too many portal requests. Please wait and try again.",
      ),
    );
    return;
  }
  existing.count += 1;
  next();
};
