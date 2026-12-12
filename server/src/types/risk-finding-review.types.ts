export type RiskFindingDecisionStatus =
  | "accepted"
  | "rejected"
  | "needs_clarification";

export type RiskFindingFingerprint = string;

export interface RiskFindingRouteParams {
  analysisId: string;
  riskFindingId: string;
}

export interface RiskFindingInternalIdentity extends RiskFindingRouteParams {
  findingFingerprint: RiskFindingFingerprint;
}

export interface RiskFindingDecisionRequest {
  status: RiskFindingDecisionStatus;
  ownerNote?: string | null;
}

export interface RiskFindingReviewNoteRequest {
  ownerNote: string | null;
}

export interface RiskFindingDecision extends RiskFindingRouteParams {
  status: RiskFindingDecisionStatus;
  ownerNote: string | null;
  updatedByUserId: string;
  updatedAt: string;
}

export interface RiskFindingDecisionEvent extends RiskFindingRouteParams {
  id: string;
  actorUserId: string;
  occurredAt: string;
  beforeStatus: RiskFindingDecisionStatus | null;
  afterStatus: RiskFindingDecisionStatus;
  beforeOwnerNote: string | null;
  afterOwnerNote: string | null;
}

export interface InternalRiskFindingDecision extends RiskFindingInternalIdentity {
  status: RiskFindingDecisionStatus;
  ownerNote: string | null;
  updatedByUserId: string;
  updatedAt: string;
}

export interface InternalRiskFindingDecisionEvent
  extends RiskFindingInternalIdentity {
  id: string;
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
