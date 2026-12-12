import type { ErrorRequestHandler, RequestHandler } from "express";
import type { ApiErrorResponse } from "../types/api.types.js";
import { ApiError } from "../utils/api-error.js";
import { isDevelopmentMode } from "../utils/runtime-mode.js";

function isBodyParserError(error: unknown, type: string): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "type" in error &&
    error.type === type
  );
}

function sendError(
  response: Parameters<ErrorRequestHandler>[2],
  statusCode: number,
  error: ApiErrorResponse["error"],
): void {
  response.status(statusCode).json({ error });
}

export const notFoundHandler: RequestHandler = (_request, _response, next) => {
  next(new ApiError(404, "NOT_FOUND", "Route not found."));
};

export const errorHandler: ErrorRequestHandler = (
  error: unknown,
  _request,
  response,
  _next,
) => {
  if (error instanceof ApiError) {
    if (error.retryAfterSeconds !== undefined) {
      response.setHeader("Retry-After", String(error.retryAfterSeconds));
    }
    sendError(response, error.statusCode, {
      code: error.code,
      message: error.message,
      ...(error.details ? { details: error.details } : {}),
      ...(isDevelopmentMode() && error.diagnostic
        ? { diagnostic: error.diagnostic }
        : {}),
    });
    return;
  }

  if (isBodyParserError(error, "entity.parse.failed")) {
    sendError(response, 400, {
      code: "INVALID_JSON",
      message: "Request body must contain valid JSON.",
    });
    return;
  }

  if (isBodyParserError(error, "entity.too.large")) {
    sendError(response, 413, {
      code: "PAYLOAD_TOO_LARGE",
      message: "Request body exceeds the allowed size.",
    });
    return;
  }

  console.error(
    "Unhandled API error:",
    error instanceof Error ? error.name : "UnknownError",
  );
  sendError(response, 500, {
    code: "INTERNAL_SERVER_ERROR",
    message: "An unexpected server error occurred.",
  });
};
