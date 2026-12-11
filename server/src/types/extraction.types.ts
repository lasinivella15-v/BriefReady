import type { AnalysisOutputV1 } from "./analysis-output.types.js";
import type { AnalysisQualityReviewV1 } from "./quality-review.types.js";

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

export interface RequirementCandidate {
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
}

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

export type CheckedRequirementCandidate = RequirementCandidate & {
  sourceReferenceCheck: SourceReferenceCheck;
};

export interface RequirementExtraction {
  candidates: CheckedRequirementCandidate[];
  analysisOutput?: AnalysisOutputV1;
  qualityReview?: AnalysisQualityReviewV1;
}
