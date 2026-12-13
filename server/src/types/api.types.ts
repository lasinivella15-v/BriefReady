import type { RequirementExtraction } from "./extraction.types.js";

export interface ApiErrorDetail {
  path: string;
  message: string;
}

export interface ApiErrorDiagnostic {
  providerCode: string;
  providerStatus: number | null;
}

export interface AnalysisExtractionResponse {
  inputText: string;
  extraction: RequirementExtraction;
}

export type CandidateReviewStatus = "pending" | "accepted" | "rejected";

export interface PersistedReviewItem {
  temporaryId: string;
  status: CandidateReviewStatus;
  editedDescription: string | null;
  reviewNote: string | null;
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
  beforeReviewNote: string | null;
  afterReviewNote: string | null;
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

export interface PersistedAnalysisResponse extends AnalysisExtractionResponse {
  id: string;
  createdAt: string;
  reviewRevision: string;
  reviewItems: PersistedReviewItem[];
}

export interface AnalysisHistorySummary {
  id: string;
  description: string;
  createdAt: string;
  status: "needs_review" | "reviewed";
  requirementCount: number;
}

export interface AnalysisHistoryPage {
  analyses: AnalysisHistorySummary[];
  pagination: {
    limit: number;
    offset: number;
    total: number;
    hasMore: boolean;
  };
}

export type NotificationType =
  | "analysis_completed"
  | "client_answer_submitted"
  | "collaboration_status_changed";

export interface UserNotification {
  id: string;
  type: NotificationType;
  title: string;
  message: string;
  analysisId: string | null;
  responseId: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface NotificationPage {
  notifications: UserNotification[];
  unreadCount: number;
  pagination: {
    limit: number;
    offset: number;
    total: number;
    hasMore: boolean;
  };
}

export interface ApiErrorResponse {
  error: {
    code: string;
    message: string;
    details?: ApiErrorDetail[];
    diagnostic?: ApiErrorDiagnostic;
  };
}
