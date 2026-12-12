import { Router } from "express";
import {
  createAnalysisByIdController,
  createAnalysisController,
  createDeliverableChecklistUpdateController,
  createAnalysisHistoryController,
  createLatestAnalysisController,
  createReviewUpdateController,
  createReviewHistoryController,
  createRiskFindingDecisionController,
  createGetRiskFindingDecisionController,
  createRiskFindingDecisionHistoryController,
  createRiskFindingReviewNoteController,
  createClientInvitationController,
  createListClientInvitationsController,
  createRevokeClientInvitationController,
  createGetClarificationResponsesController,
  createReviewClarificationResponseController,
} from "../controllers/analysis.controller.js";
import {
  type AnalysisService,
} from "../services/analysis.service.js";
import {
  AnalysisRepository,
  defaultAnalysisRateLimitConfig,
  type AnalysisRateLimitConfig,
} from "../repositories/analysis.repository.js";
import type { AuthService } from "../services/auth.service.js";
import { createRequireAuthentication } from "../middleware/require-authentication.js";

export function createAnalysisRouter(
  analysisService: AnalysisService,
  analysisRepository: AnalysisRepository,
  authService: AuthService,
  secureCookies: boolean,
  rateLimitConfig: AnalysisRateLimitConfig = defaultAnalysisRateLimitConfig,
): Router {
  const analysisRouter = Router();

  analysisRouter.use(
    createRequireAuthentication(authService, secureCookies),
  );
  analysisRouter.get(
    "/latest",
    createLatestAnalysisController(analysisRepository),
  );
  analysisRouter.get(
    "/",
    createAnalysisHistoryController(analysisRepository),
  );
  analysisRouter.get(
    "/:analysisId",
    createAnalysisByIdController(analysisRepository),
  );
  analysisRouter.put(
    "/:analysisId/review",
    createReviewUpdateController(analysisRepository),
  );
  analysisRouter.get(
    "/:analysisId/review/history",
    createReviewHistoryController(analysisRepository),
  );
  analysisRouter.put(
    "/:analysisId/quality-review/risks/:riskFindingId/review",
    createRiskFindingDecisionController(analysisRepository),
  );
  analysisRouter.get(
    "/:analysisId/quality-review/risks/:riskFindingId/review",
    createGetRiskFindingDecisionController(analysisRepository),
  );
  analysisRouter.patch(
    "/:analysisId/quality-review/risks/:riskFindingId/review/note",
    createRiskFindingReviewNoteController(analysisRepository),
  );
  analysisRouter.get(
    "/:analysisId/quality-review/risks/:riskFindingId/review/history",
    createRiskFindingDecisionHistoryController(analysisRepository),
  );
  analysisRouter.patch(
    "/:analysisId/deliverables/:deliverableId",
    createDeliverableChecklistUpdateController(analysisRepository),
  );
  analysisRouter.post(
    "/:analysisId/client-invitations",
    createClientInvitationController(analysisRepository),
  );
  analysisRouter.get(
    "/:analysisId/client-invitations",
    createListClientInvitationsController(analysisRepository),
  );
  analysisRouter.delete(
    "/:analysisId/client-invitations/:invitationId",
    createRevokeClientInvitationController(analysisRepository),
  );
  analysisRouter.get(
    "/:analysisId/clarification-responses",
    createGetClarificationResponsesController(analysisRepository),
  );
  analysisRouter.put(
    "/:analysisId/clarification-responses/:responseId/review",
    createReviewClarificationResponseController(analysisRepository),
  );
  analysisRouter.post(
    "/",
    createAnalysisController(
      analysisService,
      analysisRepository,
      rateLimitConfig,
    ),
  );

  return analysisRouter;
}
