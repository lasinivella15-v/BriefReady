import { Router } from "express";
import {
  createClearNotificationsController,
  createDeleteNotificationController,
  createListNotificationsController,
  createMarkAllNotificationsReadController,
  createMarkNotificationReadController,
  createUnreadNotificationCountController,
} from "../controllers/notification.controller.js";
import { createRequireAuthentication } from "../middleware/require-authentication.js";
import type { AnalysisRepository } from "../repositories/analysis.repository.js";
import type { AuthService } from "../services/auth.service.js";

export function createNotificationRouter(
  analysisRepository: AnalysisRepository,
  authService: AuthService,
  secureCookies: boolean,
): Router {
  const router = Router();
  router.use(createRequireAuthentication(authService, secureCookies));
  router.get("/", createListNotificationsController(analysisRepository));
  router.get(
    "/unread-count",
    createUnreadNotificationCountController(analysisRepository),
  );
  router.patch(
    "/:notificationId/read",
    createMarkNotificationReadController(analysisRepository),
  );
  router.post(
    "/read-all",
    createMarkAllNotificationsReadController(analysisRepository),
  );
  router.delete(
    "/clear-all",
    createClearNotificationsController(analysisRepository),
  );
  router.delete(
    "/:notificationId",
    createDeleteNotificationController(analysisRepository),
  );
  return router;
}
