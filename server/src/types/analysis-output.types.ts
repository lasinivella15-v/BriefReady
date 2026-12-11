export interface SourceEvidenceReference {
  quotation: string;
  startPosition: number;
  endPosition: number;
}

export type OutputStatementNature = "fact" | "interpretation";

export interface ProjectBriefStatement {
  text: string;
  statementNature: OutputStatementNature;
  sourceReferences: SourceEvidenceReference[];
  requiresHumanReview: boolean;
}

export interface ProjectBriefV1 {
  objective: ProjectBriefStatement | null;
  scope: ProjectBriefStatement | null;
  targetUsers: ProjectBriefStatement[];
  keyCapabilities: ProjectBriefStatement[];
  constraints: ProjectBriefStatement[];
}

export interface ClassifiedRequirementV1 {
  id: string;
  candidateTemporaryId: string;
  description: string;
  category: "Functional" | "Non-functional";
  statementNature: OutputStatementNature;
  sourceReferences: SourceEvidenceReference[];
  requiresHumanReview: boolean;
}

export type DeliverableChecklistState = "pending" | "complete";

export interface DeliverableV1 {
  id: string;
  candidateTemporaryId: string;
  description: string;
  sourceReferences: SourceEvidenceReference[];
  checklistState: DeliverableChecklistState;
}

export interface ClarificationV1 {
  id: string;
  question: string;
  relatedRequirementIds: string[];
  sourceReferences: SourceEvidenceReference[];
  reason: string;
}

export interface AnalysisOutputV1 {
  version: 1;
  projectBrief: ProjectBriefV1;
  requirements: ClassifiedRequirementV1[];
  deliverables: DeliverableV1[];
  clarifications: ClarificationV1[];
}
