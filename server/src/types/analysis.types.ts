export type RequirementCompleteness = "Confirmed" | "Unclear" | "Missing";

export type EvidenceSupportClassification =
  | "Directly Supported"
  | "Partially Supported"
  | "Not Supported"
  | "Contradicted";

export type RequirementCategory =
  | "Functional"
  | "Non-functional"
  | "Business"
  | "User"
  | "Technical"
  | "Timeline"
  | "Other";

export type Priority = "High" | "Medium" | "Low";

export type ReviewStatus = "Needs Review" | "Accepted" | "Edited" | "Rejected";

export interface EvidenceReference {
  /** Zero-based UTF-16 offsets into the original input; endOffset is exclusive. */
  startOffset: number;
  endOffset: number;
}

export interface Requirement {
  id: string;
  description: string;
  category: RequirementCategory;
  completeness: RequirementCompleteness;
  evidenceSupport: EvidenceSupportClassification | null;
  originalSourceQuotation?: string;
  evidenceReferences: EvidenceReference[];
  explanation: string;
  unresolvedDetails: string[];
  priority: Priority;
  reviewStatus: ReviewStatus;
}

export interface Clarification {
  id: string;
  question: string;
  explanation: string;
  priority: Priority;
  relatedRequirementIds: string[];
  reviewStatus: ReviewStatus;
}

export interface ProjectBrief {
  projectGoal: string;
  scopeSummary: string;
  targetUsers: string[];
  constraints: string[];
}

export interface Deliverable {
  id: string;
  description: string;
  priority: Priority;
  relatedRequirementIds: string[];
}

export interface Analysis {
  id: string;
  originalInputText: string;
  projectBrief: ProjectBrief;
  requirements: Requirement[];
  deliverables: Deliverable[];
  clarifications: Clarification[];
  createdAt: string;
}
