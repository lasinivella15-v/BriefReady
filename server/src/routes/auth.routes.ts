import { Router } from "express";
import {
  createChangePasswordController,
  createLoginController,
  createLogoutController,
  createSignupController,
  getAuthenticatedUserController,
} from "../controllers/auth.controller.js";
import { createLoginRateLimit } from "../middleware/login-rate-limit.js";
import { createRequireAuthentication } from "../middleware/require-authentication.js";
import { createRequireSameOrigin } from "../middleware/require-same-origin.js";
import type { AuthService } from "../services/auth.service.js";

export function createAuthRouter(
  authService: AuthService,
  secureCookies: boolean,
  allowedOrigin: string,
): Router {
  const authRouter = Router();
  const requireAuthentication = createRequireAuthentication(
    authService,
    secureCookies,
  );
  const requireSameOrigin = createRequireSameOrigin(allowedOrigin);
  const loginRateLimit = createLoginRateLimit();
  const changePasswordRateLimit = createLoginRateLimit();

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
    "/logout",
    requireSameOrigin,
    createLogoutController(authService, secureCookies),
  );
  authRouter.post(
    "/change-password",
    requireSameOrigin,
    requireAuthentication,
    changePasswordRateLimit,
    createChangePasswordController(authService, secureCookies),
  );
  authRouter.get(
    "/me",
    requireAuthentication,
    getAuthenticatedUserController,
  );

  return authRouter;
}
