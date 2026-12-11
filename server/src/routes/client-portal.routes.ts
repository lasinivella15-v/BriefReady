import { Router } from "express";
import {
  createClientPortalController,
  createClientClarificationAnswerController,
} from "../controllers/analysis.controller.js";
import type { AnalysisRepository } from "../repositories/analysis.repository.js";
import { clientPortalRateLimit } from "../middleware/client-portal-rate-limit.js";

export function createClientPortalRouter(
  analysisRepository: AnalysisRepository,
): Router {
  const router = Router();
  router.use(clientPortalRateLimit);
  router.get("/:token", createClientPortalController(analysisRepository));
  router.put(
    "/:token/clarifications/:clarificationId",
    createClientClarificationAnswerController(analysisRepository),
  );
  return router;
}
