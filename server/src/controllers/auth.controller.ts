import type { RequestHandler } from "express";
import {
  loginSchema,
  signupSchema,
} from "../schemas/auth.schema.js";
import type { AuthService } from "../services/auth.service.js";
import type { AuthenticatedUser } from "../types/auth.types.js";
import { ApiError } from "../utils/api-error.js";
import {
  clearSessionCookie,
  readSessionToken,
  setSessionCookie,
} from "../utils/session-cookie.js";

function sendCredentialValidationError(
  response: Parameters<RequestHandler>[1],
  issues: Array<{ path: PropertyKey[]; message: string }>,
): void {
  response.status(400).json({
    error: {
      code: "VALIDATION_ERROR",
      message: "Please provide a valid email address and password.",
      details: issues.map((issue) => ({
        path: issue.path.length > 0 ? issue.path.join(".") : "body",
        message: issue.message,
      })),
    },
  });
}

function sendUser(
  response: Parameters<RequestHandler>[1],
  user: AuthenticatedUser,
): void {
  response.json({ user });
}

export function createSignupController(
  authService: AuthService,
  secureCookies: boolean,
): RequestHandler {
  return async (request, response, next) => {
    const parsedBody = signupSchema.safeParse(request.body);
    if (!parsedBody.success) {
      sendCredentialValidationError(response, parsedBody.error.issues);
      return;
    }

    try {
      const session = await authService.signup(
        parsedBody.data.email,
        parsedBody.data.password,
        readSessionToken(request) ?? undefined,
      );
      setSessionCookie(response, session.sessionToken, secureCookies);
      response.status(201).json({ user: session.user });
    } catch (error) {
      next(error);
    }
  };
}

export function createLoginController(
  authService: AuthService,
  secureCookies: boolean,
): RequestHandler {
  return async (request, response, next) => {
    const parsedBody = loginSchema.safeParse(request.body);
    if (!parsedBody.success) {
      sendCredentialValidationError(response, parsedBody.error.issues);
      return;
    }

    try {
      const session = await authService.login(
        parsedBody.data.email,
        parsedBody.data.password,
        readSessionToken(request) ?? undefined,
      );
      setSessionCookie(response, session.sessionToken, secureCookies);
      sendUser(response, session.user);
    } catch (error) {
      next(error);
    }
  };
}

export function createLogoutController(
  authService: AuthService,
  secureCookies: boolean,
): RequestHandler {
  return (request, response, next) => {
    try {
      const sessionToken = readSessionToken(request);
      if (sessionToken) {
        authService.revokeSession(sessionToken);
      }
      clearSessionCookie(response, secureCookies);
      response.status(204).end();
    } catch (error) {
      next(error);
    }
  };
}

export const getAuthenticatedUserController: RequestHandler = (
  request,
  response,
  next,
) => {
  if (!request.auth) {
    next(
      new ApiError(
        401,
        "UNAUTHENTICATED",
        "A valid session is required.",
      ),
    );
    return;
  }

  sendUser(response, request.auth.user);
};
