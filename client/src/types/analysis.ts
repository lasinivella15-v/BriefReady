import type { AnalysisOutputV1 } from "./analysisOutput";
import type { AnalysisQualityReviewV1 } from "./qualityReview";

export type ExtractionCategory =
  | "Project Objective"
  | "Functional Requirement"
  | "Non-functional Requirement"
  | "Constraint"
  | "Deliverable"
  | "Dependency"
  | "Deadline or Time Detail"
  | "Explicit Project Detail"
  | "Potentially Unclear Statement"
  | "Potential Information Gap";

export type StatementNature =
  | "Explicit Statement"
  | "Possible Interpretation"
  | "Information Gap";

export type SourceQuotationStatus =
  | "exact_match"
  | "not_found"
  | "not_provided";

export type SourcePositionStatus =
  | "matches_quote"
  | "does_not_match_quote"
  | "not_provided";

export interface SourceReferenceCheck {
  quotation: SourceQuotationStatus;
  positions: SourcePositionStatus;
}

export interface CheckedRequirementCandidate {
  temporaryId: string;
  description: string;
  category: ExtractionCategory;
  statementNature: StatementNature;
  sourceQuotation: string | null;
  startPosition: number | null;
  endPosition: number | null;
  explanation: string;
  unresolvedDetails: string[];
  ambiguityForReview: string | null;
  requiresHumanReview: boolean;
  sourceReferenceCheck: SourceReferenceCheck;
}

export interface AnalysisExtractionResponse {
  inputText: string;
  extraction: {
    candidates: CheckedRequirementCandidate[];
    analysisOutput?: AnalysisOutputV1;
    qualityReview?: AnalysisQualityReviewV1;
  };
}

export type PersistedReviewStatus = "pending" | "accepted" | "rejected";

export interface PersistedReviewItem {
  temporaryId: string;
  status: PersistedReviewStatus;
  editedDescription: string | null;
  reviewNote?: string | null;
}

export interface PersistedAnalysisResponse extends AnalysisExtractionResponse {
  id: string;
  createdAt: string;
  reviewRevision: string;
  reviewItems: PersistedReviewItem[];
}

export type AnalysisHistoryStatus = "needs_review" | "reviewed";
export type AnalysisHistorySort =
  | "newest"
  | "oldest"
  | "title_asc"
  | "title_desc"
  | "status";

export interface AnalysisHistorySummary {
  id: string;
  description: string;
  createdAt: string;
  status: AnalysisHistoryStatus;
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

export interface RecentRequirementRecord {
  analysisId: string;
  analysisDescription: string;
  analysisCreatedAt: string;
  requirement: AnalysisOutputV1["requirements"][number];
  reviewStatus: PersistedReviewItem["status"];
}
