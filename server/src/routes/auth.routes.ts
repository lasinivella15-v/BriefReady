import { Router } from "express";
import {
  createLoginController,
  createLogoutController,
  createPasswordResetConfirmController,
  createPasswordResetRequestController,
  createSignupController,
  getAuthenticatedUserController,
} from "../controllers/auth.controller.js";
import { createLoginRateLimit } from "../middleware/login-rate-limit.js";
import { createPasswordResetRateLimit } from "../middleware/password-reset-rate-limit.js";
import { createRequireAuthentication } from "../middleware/require-authentication.js";
import { createRequireSameOrigin } from "../middleware/require-same-origin.js";
import type { AuthRepository } from "../repositories/auth.repository.js";
import type { AuthService } from "../services/auth.service.js";

export function createAuthRouter(
  authService: AuthService,
  secureCookies: boolean,
  allowedOrigin: string,
  authRepository: AuthRepository,
): Router {
  const authRouter = Router();
  const requireAuthentication = createRequireAuthentication(
    authService,
    secureCookies,
  );
  const requireSameOrigin = createRequireSameOrigin(allowedOrigin);
  const loginRateLimit = createLoginRateLimit();
  const passwordResetRateLimit =
    createPasswordResetRateLimit(authRepository);

  authRouter.use((_request, response, next) => {
    response.setHeader("Cache-Control", "no-store");
    next();
  });
  authRouter.post(
    "/signup",
    requireSameOrigin,
    createSignupController(authService, secureCookies),
  );
  authRouter.post(
    "/login",
    requireSameOrigin,
    loginRateLimit,
    createLoginController(authService, secureCookies),
  );
  authRouter.post(
    "/password-reset/request",
    requireSameOrigin,
    passwordResetRateLimit,
    createPasswordResetRequestController(authService),
  );
  authRouter.post(
    "/password-reset/confirm",
    requireSameOrigin,
    passwordResetRateLimit,
    createPasswordResetConfirmController(authService),
  );
  authRouter.post(
    "/logout",
    requireSameOrigin,
    createLogoutController(authService, secureCookies),
  );
  authRouter.get(
    "/me",
    requireAuthentication,
    getAuthenticatedUserController,
  );

  return authRouter;
}
