import type { CheckedRequirementCandidate } from "./analysis";

export type CandidateReviewStatus = "pending" | "accepted" | "rejected";

export interface CandidateReviewItem {
  candidate: CheckedRequirementCandidate;
  status: CandidateReviewStatus;
  reviewNote?: string | null;
}

export type ReviewEventType =
  | "status_changed"
  | "description_edited"
  | "review_note_updated"
  | "status_and_description_changed"
  | "status_and_review_note_changed"
  | "description_and_review_note_changed"
  | "status_description_and_review_note_changed";

export interface ReviewHistoryEvent {
  id: string;
  candidateTemporaryId: string;
  actorUserId: string;
  actorEmail: string;
  occurredAt: string;
  eventType: ReviewEventType;
  beforeStatus: CandidateReviewStatus;
  afterStatus: CandidateReviewStatus;
  beforeDescription: string | null;
  afterDescription: string | null;
  beforeReviewNote?: string | null;
  afterReviewNote?: string | null;
}

export interface ReviewHistoryResponse {
  analysisId: string;
  events: ReviewHistoryEvent[];
}

export type RiskFindingDecisionStatus =
  | "accepted"
  | "rejected"
  | "needs_clarification";

export interface RiskFindingDecision {
  analysisId: string;
  riskFindingId: string;
  status: RiskFindingDecisionStatus;
  ownerNote: string | null;
  updatedByUserId: string;
  updatedAt: string;
}

export interface RiskFindingDecisionEvent {
  id: string;
  analysisId: string;
  riskFindingId: string;
  actorUserId: string;
  occurredAt: string;
  beforeStatus: RiskFindingDecisionStatus | null;
  afterStatus: RiskFindingDecisionStatus;
  beforeOwnerNote: string | null;
  afterOwnerNote: string | null;
}

export interface RiskFindingDecisionResponse {
  decision: RiskFindingDecision;
  event: RiskFindingDecisionEvent | null;
}

export interface RiskFindingDecisionHistoryResponse {
  analysisId: string;
  riskFindingId: string;
  events: RiskFindingDecisionEvent[];
  pagination: {
    limit: number;
    hasMore: boolean;
    nextCursor: string | null;
  };
}

export interface ClientInvitationSummary {
  id: string;
  invitedEmail: string | null;
  expiresAt: string;
  revokedAt: string | null;
  createdAt: string;
  active: boolean;
}

export interface CreatedClientInvitation extends ClientInvitationSummary {
  rawToken: string;
}

export type ClarificationResponseStatus =
  | "submitted"
  | "reviewed"
  | "accepted"
  | "requiring_clarification";

export interface ClarificationResponse {
  id: string;
  analysisId: string;
  invitationId: string;
  clarificationId: string;
  answerText: string;
  status: ClarificationResponseStatus;
  ownerNote: string | null;
  submittedAt: string;
  updatedAt: string;
}

export interface ClientPortalAnalysis {
  analysisId: string;
  inputText: string;
  clarifications: Array<{
    id: string;
    question: string;
    reason: string;
    relatedRequirementIds: string[];
  }>;
  responses: ClarificationResponse[];
  invitation: {
    invitedEmail: string | null;
    expiresAt: string;
  };
}
