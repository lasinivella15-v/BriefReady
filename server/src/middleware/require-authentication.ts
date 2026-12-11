import type { RequestHandler } from "express";
import type { AuthService } from "../services/auth.service.js";
import { ApiError } from "../utils/api-error.js";
import {
  clearSessionCookie,
  readSessionToken,
} from "../utils/session-cookie.js";

export function createRequireAuthentication(
  authService: AuthService,
  secureCookies: boolean,
): RequestHandler {
  return async (request, response, next) => {
    const sessionToken = readSessionToken(request);
    if (!sessionToken) {
      clearSessionCookie(response, secureCookies);
      next(
        new ApiError(
          401,
          "UNAUTHENTICATED",
          "A valid session is required.",
        ),
      );
      return;
    }

    try {
      const user = authService.authenticate(sessionToken);
      if (!user) {
        clearSessionCookie(response, secureCookies);
        next(
          new ApiError(
            401,
            "UNAUTHENTICATED",
            "A valid session is required.",
          ),
        );
        return;
      }

      request.auth = { user };
      next();
    } catch (error) {
      next(error);
    }
  };
}
