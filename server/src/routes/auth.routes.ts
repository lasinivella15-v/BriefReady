import { Router } from "express";
import {
  createLoginController,
  createLogoutController,
  createSignupController,
  getAuthenticatedUserController,
} from "../controllers/auth.controller.js";
import { createRequireAuthentication } from "../middleware/require-authentication.js";
import type { AuthService } from "../services/auth.service.js";

export function createAuthRouter(
  authService: AuthService,
  secureCookies: boolean,
): Router {
  const authRouter = Router();
  const requireAuthentication = createRequireAuthentication(
    authService,
    secureCookies,
  );

  authRouter.use((_request, response, next) => {
    response.setHeader("Cache-Control", "no-store");
    next();
  });
  authRouter.post(
    "/signup",
    createSignupController(authService, secureCookies),
  );
  authRouter.post(
    "/login",
    createLoginController(authService, secureCookies),
  );
  authRouter.post(
    "/logout",
    createLogoutController(authService, secureCookies),
  );
  authRouter.get(
    "/me",
    requireAuthentication,
    getAuthenticatedUserController,
  );

  return authRouter;
}
