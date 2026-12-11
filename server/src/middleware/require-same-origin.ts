import type { RequestHandler } from "express";
import { ApiError } from "../utils/api-error.js";

export function createRequireSameOrigin(
  allowedOrigin: string,
): RequestHandler {
  return (request, _response, next) => {
    const requestOrigin = request.get("origin");
    let isAllowed = false;

    if (requestOrigin) {
      try {
        const parsedOrigin = new URL(requestOrigin);
        isAllowed =
          parsedOrigin.origin === requestOrigin &&
          parsedOrigin.origin === allowedOrigin;
      } catch {
        isAllowed = false;
      }
    }

    if (!isAllowed) {
      next(
        new ApiError(
          403,
          "ORIGIN_NOT_ALLOWED",
          "This request origin is not allowed.",
        ),
      );
      return;
    }

    next();
  };
}
