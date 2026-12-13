import type { NextFunction, Request, RequestHandler } from "express";
import {
  InvalidRiskFindingHistoryQueryError,
  StaleRiskFindingReviewError,
  IdempotencyKeyConflictError,
  ReviewRevisionConflictError,
  type AnalysisRateLimitConfig,
  type AnalysisRepository,
} from "../repositories/analysis.repository.js";
import {
  analysisIdempotencyKeySchema,
  analysisRequestSchema,
} from "../schemas/analysis.schema.js";
import {
  deliverableChecklistUpdateSchema,
  deliverableIdSchema,
  analysisIdSchema,
  reviewUpdateSchema,
  createClientInvitationSchema,
  clientInvitationIdSchema,
  clientInvitationTokenSchema,
  clarificationIdSchema,
  clientClarificationAnswerSchema,
  responseIdSchema,
  ownerClarificationResponseReviewSchema,
} from "../schemas/review.schema.js";
import { analysisHistoryQuerySchema } from "../schemas/analysis-history.schema.js";
import {
  riskFindingDecisionHistoryQuerySchema,
  riskFindingDecisionRequestSchema,
  riskFindingRouteParamsSchema,
  riskFindingReviewNoteRequestSchema,
} from "../schemas/risk-finding-review.schema.js";
import type { AnalysisService } from "../services/analysis.service.js";
import type { PersistedAnalysisResponse } from "../types/api.types.js";
import { ApiError } from "../utils/api-error.js";

const concurrentAnalysisWaitMs = 95_000;
const concurrentAnalysisPollMs = 50;

function wait(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function waitForConcurrentAnalysis(
  analysisRepository: AnalysisRepository,
  userId: string,
  idempotencyKey: string,
  inputText: string,
  leaseExpiresAt: number,
): Promise<
  | { kind: "completed"; analysis: PersistedAnalysisResponse }
  | { kind: "failed" }
  | { kind: "timed_out" }
> {
  const deadline = Math.min(
    Date.now() + concurrentAnalysisWaitMs,
    leaseExpiresAt,
  );

  while (Date.now() < deadline) {
    await wait(Math.min(concurrentAnalysisPollMs, deadline - Date.now()));
    const analysis = analysisRepository.getIdempotentAnalysisForUser(
      userId,
      idempotencyKey,
      inputText,
    );
    if (analysis) {
      return { kind: "completed", analysis };
    }

    const claim = analysisRepository.getAnalysisIdempotencyClaimStatus(
      userId,
      idempotencyKey,
      inputText,
    );
    if (claim.kind === "missing") {
      return { kind: "failed" };
    }
    if (claim.leaseExpiresAt <= Date.now()) {
      return { kind: "timed_out" };
    }
  }

  return { kind: "timed_out" };
}

function parseRiskFindingRouteParams(
  request: Request,
  next: NextFunction,
): { analysisId: string; riskFindingId: string } | null {
  const parsed = riskFindingRouteParamsSchema.safeParse({
    analysisId: request.params.analysisId,
    riskFindingId: request.params.riskFindingId,
  });
  if (!parsed.success) {
    next(
      new ApiError(
        400,
        "INVALID_RISK_FINDING_ROUTE",
        "Analysis and risk finding identifiers are invalid.",
        parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      ),
    );
    return null;
  }
  return parsed.data;
}

function getOwnedRiskFindingError(
  analysisRepository: AnalysisRepository,
  analysisId: string,
  riskFindingId: string,
  userId: string,
): ApiError | null {
  const analysis = analysisRepository.getByIdForUser(analysisId, userId);
  if (!analysis) {
    return new ApiError(
      404,
      "ANALYSIS_NOT_FOUND",
      "The requested analysis could not be found.",
    );
  }
  if (
    !analysis.extraction.qualityReview?.risks?.some(
      (risk) => risk.id === riskFindingId,
    )
  ) {
    return new ApiError(
      404,
      "RISK_FINDING_NOT_FOUND",
      "The requested risk finding could not be found.",
    );
  }
  return null;
}

function forwardRiskFindingReviewError(
  error: unknown,
  next: NextFunction,
): void {
  if (error instanceof InvalidRiskFindingHistoryQueryError) {
    next(
      new ApiError(
        400,
        "INVALID_RISK_FINDING_HISTORY_QUERY",
        "Risk finding history pagination values are invalid.",
      ),
    );
    return;
  }
  if (error instanceof StaleRiskFindingReviewError) {
    next(
      new ApiError(
        409,
        "STALE_RISK_FINDING_REVIEW",
        "The risk finding has changed since its review was recorded.",
      ),
    );
    return;
  }
  next(error);
}

export function createAnalysisController(
  analysisService: AnalysisService,
  analysisRepository: AnalysisRepository,
  rateLimitConfig: AnalysisRateLimitConfig,
): RequestHandler {
  return async (request, response, next) => {
    const userId = request.auth?.user.id;
    if (!userId) {
      next(
        new ApiError(
          401,
          "UNAUTHENTICATED",
          "A valid session is required.",
        ),
      );
      return;
    }

    const parsedRequest = analysisRequestSchema.safeParse(request.body);

    if (!parsedRequest.success) {
      const details = parsedRequest.error.issues.map((issue) => ({
        path: issue.path.length > 0 ? issue.path.join(".") : "body",
        message: issue.message,
      }));

      next(
        new ApiError(
          400,
          "VALIDATION_ERROR",
          "Project requests must contain between 50 and 500 characters after trimming leading and trailing whitespace.",
          details,
        ),
      );
      return;
    }

    const parsedIdempotencyKey = analysisIdempotencyKeySchema
      .optional()
      .safeParse(request.get("Idempotency-Key"));
    if (!parsedIdempotencyKey.success) {
      next(
        new ApiError(
          400,
          "INVALID_IDEMPOTENCY_KEY",
          "The Idempotency-Key header must contain a valid UUID.",
        ),
      );
      return;
    }

    const idempotencyKey = parsedIdempotencyKey.data;
    let claimToken: string | null = null;
    try {
      const admission = analysisRepository.admitAnalysisRequest(
        userId,
        parsedRequest.data.inputText,
        idempotencyKey,
        rateLimitConfig,
      );

      if (admission.kind === "replay") {
        response.status(200).json(admission.analysis);
        return;
      }

      if (admission.kind === "rate_limited") {
        throw new ApiError(
          429,
          "ANALYSIS_RATE_LIMITED",
          "You have reached the analysis limit. Please wait before trying again.",
          undefined,
          undefined,
          admission.retryAfterSeconds,
        );
      }

      if (admission.kind === "in_progress" && idempotencyKey) {
        const concurrentResult = await waitForConcurrentAnalysis(
          analysisRepository,
          userId,
          idempotencyKey,
          parsedRequest.data.inputText,
          admission.leaseExpiresAt,
        );
        if (concurrentResult.kind === "completed") {
          response.status(200).json(concurrentResult.analysis);
          return;
        }
        if (concurrentResult.kind === "failed") {
          throw new ApiError(
            503,
            "ANALYSIS_ATTEMPT_FAILED",
            "The concurrent analysis attempt did not complete. Retry with the same request.",
          );
        }
        throw new ApiError(
          409,
          "ANALYSIS_IN_PROGRESS",
          "This analysis is still being processed. Retry shortly.",
          undefined,
          undefined,
          1,
        );
      }

      claimToken = admission.kind === "admitted" ? admission.claimToken : null;
      const extraction = await analysisService(
        parsedRequest.data.inputText,
      );
      const body = analysisRepository.saveAnalysis(
        parsedRequest.data.inputText,
        extraction,
        userId,
        idempotencyKey,
        claimToken ?? undefined,
      );
      if (idempotencyKey && claimToken) {
        analysisRepository.releaseAnalysisIdempotencyClaim(
          userId,
          idempotencyKey,
          claimToken,
        );
        claimToken = null;
      }
      response.status(200).json(body);
    } catch (error) {
      if (idempotencyKey && claimToken) {
        try {
          analysisRepository.releaseAnalysisIdempotencyClaim(
            userId,
            idempotencyKey,
            claimToken,
          );
          claimToken = null;
        } catch (releaseError) {
          next(releaseError);
          return;
        }
      }
      if (error instanceof IdempotencyKeyConflictError) {
        next(
          new ApiError(
            409,
            "IDEMPOTENCY_KEY_REUSED",
            "This submission key was already used for a different request. Edit the request and submit again.",
          ),
        );
        return;
      }
      next(error);
    }
  };
}

export function createLatestAnalysisController(
  analysisRepository: AnalysisRepository,
): RequestHandler {
  return (request, response, next) => {
    const userId = request.auth?.user.id;
    if (!userId) {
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
      response
        .status(200)
        .json({ analysis: analysisRepository.getLatestForUser(userId) });
    } catch (error) {
      next(error);
    }
  };
}

export function createAnalysisHistoryController(
  analysisRepository: AnalysisRepository,
): RequestHandler {
  return (request, response, next) => {
    const userId = request.auth?.user.id;
    if (!userId) {
      next(
        new ApiError(
          401,
          "UNAUTHENTICATED",
          "A valid session is required.",
        ),
      );
      return;
    }

    const parsedQuery = analysisHistoryQuerySchema.safeParse({
      limit: request.query.limit,
      offset: request.query.offset,
      search: request.query.search,
      status: request.query.status,
      sort: request.query.sort,
    });
    if (!parsedQuery.success) {
      next(
        new ApiError(
          400,
          "INVALID_HISTORY_PAGINATION",
          "History query values must use supported pagination, search, status, and sort options.",
          parsedQuery.error.issues.map((issue) => ({
            path: issue.path.join("."),
            message: issue.message,
          })),
        ),
      );
      return;
    }

    try {
      response
        .status(200)
        .json(
          analysisRepository.getHistoryForUser(
            userId,
            parsedQuery.data.limit,
            parsedQuery.data.offset,
            parsedQuery.data.search,
            parsedQuery.data.status,
            parsedQuery.data.sort,
          ),
        );
    } catch (error) {
      next(error);
    }
  };
}

export function createAnalysisByIdController(
  analysisRepository: AnalysisRepository,
): RequestHandler {
  return (request, response, next) => {
    const userId = request.auth?.user.id;
    if (!userId) {
      next(
        new ApiError(
          401,
          "UNAUTHENTICATED",
          "A valid session is required.",
        ),
      );
      return;
    }

    const parsedId = analysisIdSchema.safeParse(request.params.analysisId);
    if (!parsedId.success) {
      next(
        new ApiError(
          400,
          "INVALID_ANALYSIS_ID",
          "Analysis identifier must be a UUID.",
        ),
      );
      return;
    }

    try {
      const analysis = analysisRepository.getByIdForUser(
        parsedId.data,
        userId,
      );
      if (!analysis) {
        next(
          new ApiError(
            404,
            "ANALYSIS_NOT_FOUND",
            "The requested analysis could not be found.",
          ),
        );
        return;
      }

      response.status(200).json(analysis);
    } catch (error) {
      next(error);
    }
  };
}

export function createReviewHistoryController(
  analysisRepository: AnalysisRepository,
): RequestHandler {
  return (request, response, next) => {
    const userId = request.auth?.user.id;
    if (!userId) {
      next(
        new ApiError(
          401,
          "UNAUTHENTICATED",
          "A valid session is required.",
        ),
      );
      return;
    }

    const parsedId = analysisIdSchema.safeParse(request.params.analysisId);
    if (!parsedId.success) {
      next(
        new ApiError(
          400,
          "INVALID_ANALYSIS_ID",
          "Analysis identifier must be a UUID.",
        ),
      );
      return;
    }

    try {
      const history = analysisRepository.getReviewHistoryForUser(
        parsedId.data,
        userId,
      );
      if (!history) {
        next(
          new ApiError(
            404,
            "ANALYSIS_NOT_FOUND",
            "The requested analysis could not be found.",
          ),
        );
        return;
      }
      response.status(200).json(history);
    } catch (error) {
      next(error);
    }
  };
}

export function createRiskFindingDecisionController(
  analysisRepository: AnalysisRepository,
): RequestHandler {
  return (request, response, next) => {
    const userId = request.auth?.user.id;
    if (!userId) {
      next(new ApiError(401, "UNAUTHENTICATED", "A valid session is required."));
      return;
    }

    const params = parseRiskFindingRouteParams(request, next);
    if (!params) {
      return;
    }
    const parsedBody = riskFindingDecisionRequestSchema.safeParse(request.body);
    if (!parsedBody.success) {
      next(
        new ApiError(
          400,
          "INVALID_RISK_FINDING_DECISION",
          "Risk finding decision status or owner note is invalid.",
          parsedBody.error.issues.map((issue) => ({
            path: issue.path.join("."),
            message: issue.message,
          })),
        ),
      );
      return;
    }

    try {
      const accessError = getOwnedRiskFindingError(
        analysisRepository,
        params.analysisId,
        params.riskFindingId,
        userId,
      );
      if (accessError) {
        next(accessError);
        return;
      }

      const result = analysisRepository.upsertRiskFindingDecisionForUser(
        params.analysisId,
        params.riskFindingId,
        userId,
        parsedBody.data.status,
        parsedBody.data.ownerNote,
      );
      if (!result) {
        next(
          new ApiError(
            404,
            "RISK_FINDING_NOT_FOUND",
            "The requested risk finding could not be found.",
          ),
        );
        return;
      }
      response.status(200).json(result);
    } catch (error) {
      forwardRiskFindingReviewError(error, next);
    }
  };
}

export function createGetRiskFindingDecisionController(
  analysisRepository: AnalysisRepository,
): RequestHandler {
  return (request, response, next) => {
    const userId = request.auth?.user.id;
    if (!userId) {
      next(new ApiError(401, "UNAUTHENTICATED", "A valid session is required."));
      return;
    }

    const params = parseRiskFindingRouteParams(request, next);
    if (!params) {
      return;
    }

    try {
      const accessError = getOwnedRiskFindingError(
        analysisRepository,
        params.analysisId,
        params.riskFindingId,
        userId,
      );
      if (accessError) {
        next(accessError);
        return;
      }

      const decision = analysisRepository.getRiskFindingDecisionForUser(
        params.analysisId,
        params.riskFindingId,
        userId,
      );
      response.status(200).json({ decision });
    } catch (error) {
      forwardRiskFindingReviewError(error, next);
    }
  };
}

export function createRiskFindingDecisionHistoryController(
  analysisRepository: AnalysisRepository,
): RequestHandler {
  return (request, response, next) => {
    const userId = request.auth?.user.id;
    if (!userId) {
      next(new ApiError(401, "UNAUTHENTICATED", "A valid session is required."));
      return;
    }

    const params = parseRiskFindingRouteParams(request, next);
    if (!params) {
      return;
    }
    const parsedQuery = riskFindingDecisionHistoryQuerySchema.safeParse({
      limit: request.query.limit,
      cursor: request.query.cursor,
    });
    if (!parsedQuery.success) {
      next(
        new ApiError(
          400,
          "INVALID_RISK_FINDING_HISTORY_QUERY",
          "Risk finding history pagination values are invalid.",
          parsedQuery.error.issues.map((issue) => ({
            path: issue.path.join("."),
            message: issue.message,
          })),
        ),
      );
      return;
    }

    try {
      const accessError = getOwnedRiskFindingError(
        analysisRepository,
        params.analysisId,
        params.riskFindingId,
        userId,
      );
      if (accessError) {
        next(accessError);
        return;
      }

      const history =
        analysisRepository.getRiskFindingDecisionHistoryForUser(
          params.analysisId,
          params.riskFindingId,
          userId,
          parsedQuery.data.limit,
          parsedQuery.data.cursor,
        );
      if (!history) {
        next(
          new ApiError(
            404,
            "RISK_FINDING_NOT_FOUND",
            "The requested risk finding could not be found.",
          ),
        );
        return;
      }
      response.status(200).json(history);
    } catch (error) {
      forwardRiskFindingReviewError(error, next);
    }
  };
}

export function createRiskFindingReviewNoteController(
  analysisRepository: AnalysisRepository,
): RequestHandler {
  return (request, response, next) => {
    const userId = request.auth?.user.id;
    if (!userId) {
      next(new ApiError(401, "UNAUTHENTICATED", "A valid session is required."));
      return;
    }

    const params = parseRiskFindingRouteParams(request, next);
    if (!params) {
      return;
    }
    const parsedBody = riskFindingReviewNoteRequestSchema.safeParse(
      request.body,
    );
    if (!parsedBody.success) {
      next(
        new ApiError(
          400,
          "INVALID_RISK_FINDING_REVIEW_NOTE",
          "Risk finding review note is invalid.",
          parsedBody.error.issues.map((issue) => ({
            path: issue.path.join("."),
            message: issue.message,
          })),
        ),
      );
      return;
    }

    try {
      const accessError = getOwnedRiskFindingError(
        analysisRepository,
        params.analysisId,
        params.riskFindingId,
        userId,
      );
      if (accessError) {
        next(accessError);
        return;
      }

      const result = analysisRepository.updateRiskFindingReviewNoteForUser(
        params.analysisId,
        params.riskFindingId,
        userId,
        parsedBody.data.ownerNote,
      );
      if (!result) {
        next(
          new ApiError(
            404,
            "RISK_FINDING_DECISION_NOT_FOUND",
            "The risk finding does not have a decision to annotate.",
          ),
        );
        return;
      }
      response.status(200).json(result);
    } catch (error) {
      forwardRiskFindingReviewError(error, next);
    }
  };
}

export function createReviewUpdateController(
  analysisRepository: AnalysisRepository,
): RequestHandler {
  return (request, response, next) => {
    const userId = request.auth?.user.id;
    if (!userId) {
      next(
        new ApiError(
          401,
          "UNAUTHENTICATED",
          "A valid session is required.",
        ),
      );
      return;
    }

    const parsedId = analysisIdSchema.safeParse(request.params.analysisId);
    if (!parsedId.success) {
      next(
        new ApiError(
          400,
          "INVALID_ANALYSIS_ID",
          "Analysis identifier must be a UUID.",
        ),
      );
      return;
    }

    const parsedBody = reviewUpdateSchema.safeParse(request.body);
    if (!parsedBody.success) {
      next(
        new ApiError(
          400,
          "INVALID_REVIEW_UPDATE",
          "Review updates must include valid candidate statuses and edits.",
        ),
      );
      return;
    }

    try {
      const currentAnalysis = analysisRepository.getByIdForUser(
        parsedId.data,
        userId,
      );
      if (!currentAnalysis) {
        next(
          new ApiError(
            404,
            "ANALYSIS_NOT_FOUND",
            "The requested analysis could not be found.",
          ),
        );
        return;
      }

      const expectedIds = currentAnalysis.extraction.candidates
        .map((candidate) => candidate.temporaryId)
        .sort();
      const receivedIds = parsedBody.data.reviewItems
        .map((item) => item.temporaryId)
        .sort();
      if (
        expectedIds.length !== receivedIds.length ||
        expectedIds.some((id, index) => id !== receivedIds[index])
      ) {
        next(
          new ApiError(
            400,
            "INVALID_REVIEW_UPDATE",
            "Review updates must include every candidate exactly once.",
          ),
        );
        return;
      }

      const updatedAnalysis = analysisRepository.updateReviewItemsForUser(
        parsedId.data,
        userId,
        parsedBody.data.reviewItems,
        parsedBody.data.expectedRevision,
      );
      if (!updatedAnalysis) {
        next(
          new ApiError(
            404,
            "ANALYSIS_NOT_FOUND",
            "The requested analysis could not be found.",
          ),
        );
        return;
      }

      response.status(200).json(updatedAnalysis);
    } catch (error) {
      if (error instanceof ReviewRevisionConflictError) {
        next(
          new ApiError(
            409,
            "REVIEW_CONFLICT",
            "This review changed elsewhere. Refresh the latest review state before trying again.",
          ),
        );
        return;
      }
      next(error);
    }
  };
}

export function createClientInvitationController(
  analysisRepository: AnalysisRepository,
): RequestHandler {
  return (request, response, next) => {
    const userId = request.auth?.user.id;
    if (!userId) {
      next(new ApiError(401, "UNAUTHENTICATED", "A valid session is required."));
      return;
    }
    const parsedId = analysisIdSchema.safeParse(request.params.analysisId);
    const parsedBody = createClientInvitationSchema.safeParse(request.body);
    if (!parsedId.success) {
      next(new ApiError(400, "INVALID_ANALYSIS_ID", "Analysis identifier must be a UUID."));
      return;
    }
    if (!parsedBody.success) {
      next(new ApiError(400, "INVALID_INVITATION", "Invitation details are invalid."));
      return;
    }
    try {
      const invitation = analysisRepository.createClientInvitationForUser(
        parsedId.data,
        userId,
        parsedBody.data.invitedEmail,
        parsedBody.data.expiresInHours ?? 168,
      );
      if (!invitation) {
        next(new ApiError(404, "ANALYSIS_NOT_FOUND", "The requested analysis could not be found."));
        return;
      }
      response.status(201).json(invitation);
    } catch (error) {
      next(error);
    }
  };
}

export function createListClientInvitationsController(
  analysisRepository: AnalysisRepository,
): RequestHandler {
  return (request, response, next) => {
    const userId = request.auth?.user.id;
    if (!userId) {
      next(new ApiError(401, "UNAUTHENTICATED", "A valid session is required."));
      return;
    }
    const parsedId = analysisIdSchema.safeParse(request.params.analysisId);
    if (!parsedId.success) {
      next(new ApiError(400, "INVALID_ANALYSIS_ID", "Analysis identifier must be a UUID."));
      return;
    }
    const invitations = analysisRepository.listClientInvitationsForUser(
      parsedId.data,
      userId,
    );
    if (!invitations) {
      next(new ApiError(404, "ANALYSIS_NOT_FOUND", "The requested analysis could not be found."));
      return;
    }
    response.status(200).json({ invitations });
  };
}

export function createRevokeClientInvitationController(
  analysisRepository: AnalysisRepository,
): RequestHandler {
  return (request, response, next) => {
    const userId = request.auth?.user.id;
    if (!userId) {
      next(new ApiError(401, "UNAUTHENTICATED", "A valid session is required."));
      return;
    }
    const parsedId = analysisIdSchema.safeParse(request.params.analysisId);
    const parsedInvitationId = clientInvitationIdSchema.safeParse(
      request.params.invitationId,
    );
    if (!parsedId.success) {
      next(new ApiError(400, "INVALID_ANALYSIS_ID", "Analysis identifier must be a UUID."));
      return;
    }
    if (!parsedInvitationId.success) {
      next(new ApiError(400, "INVALID_INVITATION", "Invitation identifier is invalid."));
      return;
    }
    const revoked = analysisRepository.revokeClientInvitationForUser(
      parsedId.data,
      parsedInvitationId.data,
      userId,
    );
    if (!revoked) {
      next(new ApiError(404, "INVITATION_NOT_FOUND", "The requested invitation could not be found."));
      return;
    }
    response.status(204).end();
  };
}

export function createClientPortalController(
  analysisRepository: AnalysisRepository,
): RequestHandler {
  return (request, response, next) => {
    const parsedToken = clientInvitationTokenSchema.safeParse(request.params.token);
    if (!parsedToken.success) {
      next(new ApiError(404, "INVITATION_NOT_FOUND", "This invitation link is invalid."));
      return;
    }
    const portal = analysisRepository.getClientPortalByToken(parsedToken.data);
    if (!portal) {
      next(new ApiError(410, "INVITATION_UNAVAILABLE", "This invitation is expired or has been revoked."));
      return;
    }
    response.status(200).json(portal);
  };
}

export function createClientClarificationAnswerController(
  analysisRepository: AnalysisRepository,
): RequestHandler {
  return (request, response, next) => {
    const parsedToken = clientInvitationTokenSchema.safeParse(request.params.token);
    const parsedClarificationId = clarificationIdSchema.safeParse(
      request.params.clarificationId,
    );
    const parsedBody = clientClarificationAnswerSchema.safeParse(request.body);
    if (!parsedToken.success) {
      next(new ApiError(404, "INVITATION_NOT_FOUND", "This invitation link is invalid."));
      return;
    }
    if (!parsedClarificationId.success) {
      next(new ApiError(404, "CLARIFICATION_NOT_FOUND", "The requested clarification could not be found."));
      return;
    }
    if (!parsedBody.success) {
      next(new ApiError(400, "INVALID_ANSWER", "Answer text must be non-empty and at most 4000 characters."));
      return;
    }
    const submitted = analysisRepository.submitClarificationAnswerByToken(
      parsedToken.data,
      parsedClarificationId.data,
      parsedBody.data.answerText,
    );
    if (!submitted) {
      next(new ApiError(410, "ANSWER_UNAVAILABLE", "This answer can no longer be changed."));
      return;
    }
    response.status(200).json(submitted);
  };
}

export function createGetClarificationResponsesController(
  analysisRepository: AnalysisRepository,
): RequestHandler {
  return (request, response, next) => {
    const userId = request.auth?.user.id;
    if (!userId) {
      next(new ApiError(401, "UNAUTHENTICATED", "A valid session is required."));
      return;
    }
    const parsedId = analysisIdSchema.safeParse(request.params.analysisId);
    if (!parsedId.success) {
      next(new ApiError(400, "INVALID_ANALYSIS_ID", "Analysis identifier must be a UUID."));
      return;
    }
    const responses = analysisRepository.getClarificationResponsesForUser(
      parsedId.data,
      userId,
    );
    if (!responses) {
      next(new ApiError(404, "ANALYSIS_NOT_FOUND", "The requested analysis could not be found."));
      return;
    }
    response.status(200).json({ responses });
  };
}

export function createReviewClarificationResponseController(
  analysisRepository: AnalysisRepository,
): RequestHandler {
  return (request, response, next) => {
    const userId = request.auth?.user.id;
    if (!userId) {
      next(new ApiError(401, "UNAUTHENTICATED", "A valid session is required."));
      return;
    }
    const parsedId = analysisIdSchema.safeParse(request.params.analysisId);
    const parsedResponseId = responseIdSchema.safeParse(request.params.responseId);
    const parsedBody = ownerClarificationResponseReviewSchema.safeParse(request.body);
    if (!parsedId.success) {
      next(new ApiError(400, "INVALID_ANALYSIS_ID", "Analysis identifier must be a UUID."));
      return;
    }
    if (!parsedResponseId.success) {
      next(new ApiError(400, "INVALID_RESPONSE", "Response identifier is invalid."));
      return;
    }
    if (!parsedBody.success) {
      next(new ApiError(400, "INVALID_RESPONSE_REVIEW", "Review status or note is invalid."));
      return;
    }
    const reviewed = analysisRepository.reviewClarificationResponseForUser(
      parsedId.data,
      parsedResponseId.data,
      userId,
      parsedBody.data.status,
      parsedBody.data.note ?? null,
    );
    if (!reviewed) {
      next(new ApiError(404, "RESPONSE_NOT_FOUND", "The requested response could not be found."));
      return;
    }
    response.status(200).json(reviewed);
  };
}

export function createDeliverableChecklistUpdateController(
  analysisRepository: AnalysisRepository,
): RequestHandler {
  return (request, response, next) => {
    const userId = request.auth?.user.id;
    if (!userId) {
      next(
        new ApiError(
          401,
          "UNAUTHENTICATED",
          "A valid session is required.",
        ),
      );
      return;
    }

    const parsedAnalysisId = analysisIdSchema.safeParse(
      request.params.analysisId,
    );
    if (!parsedAnalysisId.success) {
      next(
        new ApiError(
          400,
          "INVALID_ANALYSIS_ID",
          "Analysis identifier must be a UUID.",
        ),
      );
      return;
    }

    const parsedDeliverableId = deliverableIdSchema.safeParse(
      request.params.deliverableId,
    );
    if (!parsedDeliverableId.success) {
      next(
        new ApiError(
          400,
          "INVALID_DELIVERABLE_ID",
          "Deliverable identifier must be a non-empty string of at most 64 characters.",
        ),
      );
      return;
    }

    const parsedBody = deliverableChecklistUpdateSchema.safeParse(
      request.body,
    );
    if (!parsedBody.success) {
      next(
        new ApiError(
          400,
          "INVALID_DELIVERABLE_CHECKLIST_UPDATE",
          "Checklist updates must include a valid checklistState.",
        ),
      );
      return;
    }

    try {
      const currentAnalysis = analysisRepository.getByIdForUser(
        parsedAnalysisId.data,
        userId,
      );
      if (!currentAnalysis) {
        next(
          new ApiError(
            404,
            "ANALYSIS_NOT_FOUND",
            "The requested analysis could not be found.",
          ),
        );
        return;
      }

      const deliverableExists =
        currentAnalysis.extraction.analysisOutput?.deliverables.some(
          (deliverable) =>
            deliverable.id === parsedDeliverableId.data,
        ) ?? false;
      if (!deliverableExists) {
        next(
          new ApiError(
            404,
            "DELIVERABLE_NOT_FOUND",
            "The requested deliverable could not be found.",
          ),
        );
        return;
      }

      const updatedAnalysis =
        analysisRepository.updateDeliverableChecklistForUser(
          parsedAnalysisId.data,
          userId,
          parsedDeliverableId.data,
          parsedBody.data.checklistState,
        );
      if (!updatedAnalysis) {
        next(
          new ApiError(
            404,
            "ANALYSIS_NOT_FOUND",
            "The requested analysis could not be found.",
          ),
        );
        return;
      }

      response.status(200).json(updatedAnalysis);
    } catch (error) {
      next(error);
    }
  };
}
