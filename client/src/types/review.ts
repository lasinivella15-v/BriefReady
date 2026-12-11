import type { CheckedRequirementCandidate } from "./analysis";

export type CandidateReviewStatus = "pending" | "accepted" | "rejected";

export interface CandidateReviewItem {
  candidate: CheckedRequirementCandidate;
  status: CandidateReviewStatus;
}

export type ReviewEventType =
  | "status_changed"
  | "description_edited"
  | "status_and_description_changed";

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
}

export interface ReviewHistoryResponse {
  analysisId: string;
  events: ReviewHistoryEvent[];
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
