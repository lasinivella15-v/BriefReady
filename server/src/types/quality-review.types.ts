import type { SourceEvidenceReference } from "./analysis-output.types.js";

export type QualityFindingKind =
  | "potential_omission"
  | "potential_conflict"
  | "missing_information"
  | "cross_section_inconsistency"
  | "vague_language";

export type QualityReviewSection =
  | "projectBrief"
  | "requirements"
  | "deliverables";

export interface QualityFindingV1 {
  id: string;
  kind: QualityFindingKind;
  summary: string;
  sourceReferences: SourceEvidenceReference[];
  relatedCandidateTemporaryIds: string[];
  relatedRequirementIds: string[];
  relatedDeliverableIds: string[];
  relatedClarificationIds: string[];
  relatedSections: QualityReviewSection[];
  requiresHumanReview: true;
}

export interface RiskFindingV1 {
  id: string;
  title: string;
  explanation: string;
  sourceReferences: SourceEvidenceReference[];
  suggestedMitigations: string[];
  origin: "ai_generated";
  requiresHumanReview: true;
}

export interface AnalysisQualityReviewV1 {
  version: 1;
  findings: QualityFindingV1[];
  risks?: RiskFindingV1[];
}
