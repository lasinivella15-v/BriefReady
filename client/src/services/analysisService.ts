import type {
  AnalysisExtractionResponse,
  AnalysisHistoryPage,
  AnalysisHistorySummary,
  AnalysisHistorySort,
  RecentRequirementRecord,
  CheckedRequirementCandidate,
  ExtractionCategory,
  PersistedAnalysisResponse,
  PersistedReviewItem,
  SourcePositionStatus,
  SourceQuotationStatus,
  StatementNature,
} from "../types/analysis";
import type {
  AnalysisOutputV1,
  ClarificationV1,
  ClassifiedRequirementV1,
  DeliverableChecklistState,
  DeliverableV1,
  ProjectBriefStatement,
  SourceEvidenceReference,
} from "../types/analysisOutput";
import type {
  AnalysisQualityReviewV1,
  QualityFindingV1,
  QualityFindingKind,
  QualityReviewSection,
  RiskFindingV1,
} from "../types/qualityReview";
import type {
  CreatedClientInvitation,
  ClientInvitationSummary,
  ClarificationResponse,
  ClientPortalAnalysis,
  ReviewHistoryEvent,
  ReviewHistoryResponse,
  RiskFindingDecision,
  RiskFindingDecisionEvent,
  RiskFindingDecisionHistoryResponse,
  RiskFindingDecisionResponse,
  RiskFindingDecisionStatus,
} from "../types/review";
import { notifyAuthenticationExpired } from "./authService";

const endpoint = "/api/v1/analyses";

const extractionCategories = [
  "Project Objective",
  "Functional Requirement",
  "Non-functional Requirement",
  "Constraint",
  "Deliverable",
  "Dependency",
  "Deadline or Time Detail",
  "Explicit Project Detail",
  "Potentially Unclear Statement",
  "Potential Information Gap",
] as const satisfies readonly ExtractionCategory[];

const statementNatures = [
  "Explicit Statement",
  "Possible Interpretation",
  "Information Gap",
] as const satisfies readonly StatementNature[];

const quotationStatuses = [
  "exact_match",
  "not_found",
  "not_provided",
] as const satisfies readonly SourceQuotationStatus[];

const positionStatuses = [
  "matches_quote",
  "does_not_match_quote",
  "not_provided",
] as const satisfies readonly SourcePositionStatus[];

const apiErrorMessages = new Map<string, string>([
  ["VALIDATION_ERROR", "Please check your request and try again."],
  [
    "PAYLOAD_TOO_LARGE",
    "Your request is too large. Shorten it before trying again.",
  ],
  [
    "IDEMPOTENCY_KEY_REUSED",
    "This submission key was already used for a different request. Edit the request and submit again.",
  ],
  [
    "ANALYSIS_RATE_LIMITED",
    "You have reached the analysis limit. Please wait before trying again.",
  ],
  [
    "AI_PROVIDER_RATE_LIMITED",
    "The analysis service is temporarily rate-limited. Please try again later.",
  ],
  [
    "ANALYSIS_ATTEMPT_FAILED",
    "The concurrent analysis attempt did not complete. Retry with the same request.",
  ],
  [
    "ANALYSIS_IN_PROGRESS",
    "This analysis is still being processed. Retry shortly.",
  ],
  [
    "GEMINI_NOT_CONFIGURED",
    "Analysis is temporarily unavailable. Please try again later.",
  ],
  ["GEMINI_TIMEOUT", "The analysis took too long. Please try again."],
  [
    "GEMINI_REQUEST_FAILED",
    "BriefReady couldn't complete the analysis right now. Please try again.",
  ],
  [
    "INVALID_GEMINI_RESPONSE",
    "BriefReady couldn't complete the analysis right now. Please try again.",
  ],
  [
    "ANALYSIS_NOT_FOUND",
    "That saved analysis is no longer available. Submit the request again.",
  ],
  [
    "INVALID_REVIEW_UPDATE",
    "Your review changes couldn't be saved. Please try again.",
  ],
  [
    "REVIEW_CONFLICT",
    "This review changed elsewhere. Refresh the latest review state before trying again.",
  ],
  [
    "INVALID_DELIVERABLE_CHECKLIST_UPDATE",
    "That checklist change couldn't be saved. Please try again.",
  ],
  [
    "DELIVERABLE_NOT_FOUND",
    "That deliverable is no longer available in this analysis.",
  ],
  [
    "INVALID_RISK_FINDING_DECISION",
    "The risk review is invalid. Check your selection and note, then try again.",
  ],
  [
    "INVALID_RISK_FINDING_REVIEW_NOTE",
    "The review note is invalid. Use up to 2,000 characters and try again.",
  ],
  [
    "INVALID_RISK_FINDING_HISTORY_QUERY",
    "Risk review history couldn't be loaded. Please try again.",
  ],
  [
    "RISK_FINDING_NOT_FOUND",
    "This risk finding is no longer available. Reload the saved analysis.",
  ],
  [
    "RISK_FINDING_DECISION_NOT_FOUND",
    "Record a decision before adding a review note.",
  ],
  [
    "STALE_RISK_FINDING_REVIEW",
    "This risk finding has changed. Reload the saved analysis before reviewing it.",
  ],
]);

export class AnalysisRequestError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly status: number | null,
    public readonly retryAfterSeconds: number | null = null,
  ) {
    super(message);
    this.name = "AnalysisRequestError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isOneOf<const T extends readonly string[]>(
  value: unknown,
  values: T,
): value is T[number] {
  return typeof value === "string" && values.some((item) => item === value);
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function isNullableInteger(value: unknown): value is number | null {
  return (
    value === null || (typeof value === "number" && Number.isInteger(value))
  );
}

function hasExactKeys(
  value: Record<string, unknown>,
  keys: readonly string[],
): boolean {
  const actualKeys = Object.keys(value);
  return (
    actualKeys.length === keys.length &&
    keys.every((key) => Object.hasOwn(value, key))
  );
}

function isSourceEvidenceReference(
  value: unknown,
  inputText: string,
): value is SourceEvidenceReference {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ["quotation", "startPosition", "endPosition"]) ||
    typeof value.quotation !== "string" ||
    value.quotation.length === 0 ||
    value.quotation.length > 2_000 ||
    typeof value.startPosition !== "number" ||
    !Number.isInteger(value.startPosition) ||
    typeof value.endPosition !== "number" ||
    !Number.isInteger(value.endPosition) ||
    value.startPosition < 0 ||
    value.endPosition <= value.startPosition ||
    value.endPosition > inputText.length
  ) {
    return false;
  }

  return (
    inputText.slice(value.startPosition, value.endPosition) === value.quotation
  );
}

function isSourceEvidenceReferences(
  value: unknown,
  inputText: string,
): value is SourceEvidenceReference[] {
  return (
    Array.isArray(value) &&
    value.length <= 20 &&
    value.every((reference) =>
      isSourceEvidenceReference(reference, inputText),
    )
  );
}

function isRiskFindingV1(
  value: unknown,
  inputText: string,
): value is RiskFindingV1 {
  return (
    isRecord(value) &&
    hasExactKeys(value, [
      "id",
      "title",
      "explanation",
      "sourceReferences",
      "suggestedMitigations",
      "origin",
      "requiresHumanReview",
    ]) &&
    typeof value.id === "string" &&
    value.id.length > 0 &&
    value.id.length <= 64 &&
    value.id.trim().length > 0 &&
    typeof value.title === "string" &&
    value.title.trim().length > 0 &&
    value.title.trim().length <= 160 &&
    typeof value.explanation === "string" &&
    value.explanation.trim().length > 0 &&
    value.explanation.trim().length <= 1_000 &&
    isSourceEvidenceReferences(value.sourceReferences, inputText) &&
    value.sourceReferences.length > 0 &&
    Array.isArray(value.suggestedMitigations) &&
    value.suggestedMitigations.length > 0 &&
    value.suggestedMitigations.length <= 8 &&
    value.suggestedMitigations.every(
      (mitigation: unknown) =>
        typeof mitigation === "string" &&
        mitigation.trim().length > 0 &&
        mitigation.trim().length <= 500,
    ) &&
    value.origin === "ai_generated" &&
    value.requiresHumanReview === true
  );
}

function isProjectBriefStatement(
  value: unknown,
  inputText: string,
): value is ProjectBriefStatement {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, [
      "text",
      "statementNature",
      "sourceReferences",
      "requiresHumanReview",
    ]) ||
    typeof value.text !== "string" ||
    value.text.length === 0 ||
    value.text.length > 1_000 ||
    !isOneOf(value.statementNature, ["fact", "interpretation"] as const) ||
    !isSourceEvidenceReferences(value.sourceReferences, inputText) ||
    typeof value.requiresHumanReview !== "boolean"
  ) {
    return false;
  }

  if (value.statementNature === "fact") {
    return value.sourceReferences.length > 0;
  }
  return value.requiresHumanReview;
}

function isProjectBriefStatementList(
  value: unknown,
  inputText: string,
): value is ProjectBriefStatement[] {
  return (
    Array.isArray(value) &&
    value.length <= 40 &&
    value.every((statement) =>
      isProjectBriefStatement(statement, inputText),
    )
  );
}

function isSupportedConstraintList(
  value: unknown,
  inputText: string,
): value is ProjectBriefStatement[] {
  return (
    isProjectBriefStatementList(value, inputText) &&
    value.every(
      (constraint) =>
        constraint.statementNature === "fact" &&
        constraint.sourceReferences.length > 0,
    )
  );
}

function isClassifiedRequirement(
  value: unknown,
  inputText: string,
  candidateIds: ReadonlySet<string>,
): value is ClassifiedRequirementV1 {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, [
      "id",
      "candidateTemporaryId",
      "description",
      "category",
      "statementNature",
      "sourceReferences",
      "requiresHumanReview",
    ]) ||
    typeof value.id !== "string" ||
    value.id.length === 0 ||
    value.id.length > 64 ||
    typeof value.candidateTemporaryId !== "string" ||
    !candidateIds.has(value.candidateTemporaryId) ||
    typeof value.description !== "string" ||
    value.description.length === 0 ||
    value.description.length > 500 ||
    !isOneOf(value.category, ["Functional", "Non-functional"] as const) ||
    !isOneOf(value.statementNature, ["fact", "interpretation"] as const) ||
    !isSourceEvidenceReferences(value.sourceReferences, inputText) ||
    typeof value.requiresHumanReview !== "boolean"
  ) {
    return false;
  }

  if (
    value.statementNature === "fact" &&
    value.sourceReferences.length === 0
  ) {
    return false;
  }
  return (
    value.statementNature !== "interpretation" ||
    value.requiresHumanReview
  );
}

function isClassifiedRequirementList(
  value: unknown,
  inputText: string,
  candidateIds: ReadonlySet<string>,
): value is ClassifiedRequirementV1[] {
  return (
    Array.isArray(value) &&
    value.length <= 40 &&
    value.every((requirement) =>
      isClassifiedRequirement(requirement, inputText, candidateIds),
    )
  );
}

function isDeliverable(
  value: unknown,
  inputText: string,
  candidateIds: ReadonlySet<string>,
): value is DeliverableV1 {
  return (
    isRecord(value) &&
    hasExactKeys(value, [
      "id",
      "candidateTemporaryId",
      "description",
      "sourceReferences",
      "checklistState",
    ]) &&
    typeof value.id === "string" &&
    value.id.length > 0 &&
    value.id.length <= 64 &&
    typeof value.candidateTemporaryId === "string" &&
    candidateIds.has(value.candidateTemporaryId) &&
    typeof value.description === "string" &&
    value.description.length > 0 &&
    value.description.length <= 500 &&
    isSourceEvidenceReferences(value.sourceReferences, inputText) &&
    value.sourceReferences.length > 0 &&
    isOneOf(value.checklistState, ["pending", "complete"] as const)
  );
}

function isDeliverableList(
  value: unknown,
  inputText: string,
  candidateIds: ReadonlySet<string>,
): value is DeliverableV1[] {
  return (
    Array.isArray(value) &&
    value.length <= 40 &&
    value.every((deliverable) =>
      isDeliverable(deliverable, inputText, candidateIds),
    )
  );
}

function isClarification(
  value: unknown,
  inputText: string,
  requirementIds: ReadonlySet<string>,
): value is ClarificationV1 {
  return (
    isRecord(value) &&
    hasExactKeys(value, [
      "id",
      "question",
      "relatedRequirementIds",
      "sourceReferences",
      "reason",
    ]) &&
    typeof value.id === "string" &&
    value.id.length > 0 &&
    value.id.length <= 64 &&
    typeof value.question === "string" &&
    value.question.length > 0 &&
    value.question.length <= 1_000 &&
    Array.isArray(value.relatedRequirementIds) &&
    value.relatedRequirementIds.length <= 40 &&
    value.relatedRequirementIds.every(
      (id) => typeof id === "string" && requirementIds.has(id),
    ) &&
    isSourceEvidenceReferences(value.sourceReferences, inputText) &&
    typeof value.reason === "string" &&
    value.reason.length > 0 &&
    value.reason.length <= 1_000
  );
}

function isClarificationList(
  value: unknown,
  inputText: string,
  requirementIds: ReadonlySet<string>,
): value is ClarificationV1[] {
  return (
    Array.isArray(value) &&
    value.length <= 40 &&
    value.every((clarification) =>
      isClarification(clarification, inputText, requirementIds),
    )
  );
}

function isAnalysisOutputV1(
  value: unknown,
  inputText: string,
  candidateIds: ReadonlySet<string>,
): value is AnalysisOutputV1 {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, [
      "version",
      "projectBrief",
      "requirements",
      "deliverables",
      "clarifications",
    ]) ||
    value.version !== 1 ||
    !isRecord(value.projectBrief) ||
    !hasExactKeys(value.projectBrief, [
      "objective",
      "scope",
      "targetUsers",
      "keyCapabilities",
      "constraints",
    ])
  ) {
    return false;
  }

  const rawRequirements: unknown = value.requirements;
  const rawDeliverables: unknown = value.deliverables;
  const rawClarifications: unknown = value.clarifications;
  if (
    !isClassifiedRequirementList(
      rawRequirements,
      inputText,
      candidateIds,
    ) ||
    !isDeliverableList(rawDeliverables, inputText, candidateIds)
  ) {
    return false;
  }

  const brief = value.projectBrief;
  const isOptionalBriefStatement = (statement: unknown) =>
    statement === null || isProjectBriefStatement(statement, inputText);

  if (
    !isOptionalBriefStatement(brief.objective) ||
    !isOptionalBriefStatement(brief.scope) ||
    !isProjectBriefStatementList(brief.targetUsers, inputText) ||
    !isProjectBriefStatementList(brief.keyCapabilities, inputText) ||
    !isSupportedConstraintList(brief.constraints, inputText)
  ) {
    return false;
  }

  const requirements = rawRequirements;
  const deliverables = rawDeliverables;
  const requirementIds = new Set(requirements.map(({ id }) => id));
  if (!isClarificationList(rawClarifications, inputText, requirementIds)) {
    return false;
  }

  const clarifications = rawClarifications;
  const allIds = [
    ...requirements.map(({ id }) => id),
    ...deliverables.map(({ id }) => id),
    ...clarifications.map((clarification) => clarification.id),
  ];
  return new Set(allIds).size === allIds.length;
}

function isAnalysisQualityReviewV1(
  value: unknown,
  inputText: string,
  candidates: ReadonlySet<string>,
  output: AnalysisOutputV1,
): value is AnalysisQualityReviewV1 {
  const hasRisks = isRecord(value) && Object.hasOwn(value, "risks");
  if (
    !isRecord(value) ||
    !hasExactKeys(value, [
      "version",
      "findings",
      ...(hasRisks ? ["risks"] : []),
    ]) ||
    value.version !== 1 ||
    !Array.isArray(value.findings) ||
    value.findings.length > 40
  ) {
    return false;
  }

  const findingIds = new Set<string>();
  const requirementIds = new Set(
    output.requirements.map((requirement) => requirement.id),
  );
  const deliverableIds = new Set(
    output.deliverables.map((deliverable) => deliverable.id),
  );
  const clarificationIds = new Set(
    output.clarifications.map((clarification) => clarification.id),
  );
  const outputIds = new Set([
    ...requirementIds,
    ...deliverableIds,
    ...clarificationIds,
  ]);
  const findingKinds = [
    "potential_omission",
    "potential_conflict",
    "missing_information",
    "cross_section_inconsistency",
    "vague_language",
  ] as const satisfies readonly QualityFindingKind[];
  const sections = [
    "projectBrief",
    "requirements",
    "deliverables",
  ] as const satisfies readonly QualityReviewSection[];

  const findingsValid = value.findings.every((finding: unknown): finding is QualityFindingV1 => {
    if (
      !isRecord(finding) ||
      !hasExactKeys(finding, [
        "id",
        "kind",
        "summary",
        "sourceReferences",
        "relatedCandidateTemporaryIds",
        "relatedRequirementIds",
        "relatedDeliverableIds",
        "relatedClarificationIds",
        "relatedSections",
        "requiresHumanReview",
      ]) ||
      typeof finding.id !== "string" ||
      finding.id.length === 0 ||
      finding.id.length > 64 ||
      findingIds.has(finding.id) ||
      outputIds.has(finding.id) ||
      !isOneOf(finding.kind, findingKinds) ||
      typeof finding.summary !== "string" ||
      finding.summary.length === 0 ||
      finding.summary.length > 1_000 ||
      !isSourceEvidenceReferences(finding.sourceReferences, inputText) ||
      !Array.isArray(finding.relatedCandidateTemporaryIds) ||
      finding.relatedCandidateTemporaryIds.length > 40 ||
      !finding.relatedCandidateTemporaryIds.every(
        (id: unknown) => typeof id === "string" && candidates.has(id),
      ) ||
      !Array.isArray(finding.relatedRequirementIds) ||
      finding.relatedRequirementIds.length > 40 ||
      !finding.relatedRequirementIds.every(
        (id: unknown) => typeof id === "string" && requirementIds.has(id),
      ) ||
      !Array.isArray(finding.relatedDeliverableIds) ||
      finding.relatedDeliverableIds.length > 40 ||
      !finding.relatedDeliverableIds.every(
        (id: unknown) => typeof id === "string" && deliverableIds.has(id),
      ) ||
      !Array.isArray(finding.relatedClarificationIds) ||
      finding.relatedClarificationIds.length > 40 ||
      !finding.relatedClarificationIds.every(
        (id: unknown) => typeof id === "string" && clarificationIds.has(id),
      ) ||
      !Array.isArray(finding.relatedSections) ||
      finding.relatedSections.length > 3 ||
      !finding.relatedSections.every((section: unknown) =>
        isOneOf(section, sections),
      ) ||
      typeof finding.requiresHumanReview !== "boolean" ||
      finding.requiresHumanReview !== true
    ) {
      return false;
    }

    findingIds.add(finding.id);
    const relatedIds = [
      finding.relatedCandidateTemporaryIds,
      finding.relatedRequirementIds,
      finding.relatedDeliverableIds,
      finding.relatedClarificationIds,
      finding.relatedSections,
    ] as unknown[][];
    if (relatedIds.some((ids) => new Set(ids).size !== ids.length)) {
      return false;
    }

    if (
      (finding.kind === "potential_omission" &&
        finding.sourceReferences.length === 0) ||
      (finding.kind === "vague_language" &&
        finding.sourceReferences.length === 0) ||
      (finding.kind === "potential_conflict" &&
        finding.sourceReferences.length < 2) ||
      (finding.kind === "missing_information" &&
        finding.relatedClarificationIds.length === 0) ||
      (finding.kind === "cross_section_inconsistency" &&
        (finding.relatedSections.length < 2 ||
          (finding.relatedRequirementIds.length === 0 &&
            finding.relatedDeliverableIds.length === 0)))
    ) {
      return false;
    }

    return true;
  });
  if (!findingsValid) {
    return false;
  }

  if (!hasRisks) {
    return true;
  }

  if (!Array.isArray(value.risks) || value.risks.length > 40) {
    return false;
  }

  return value.risks.every((risk: unknown) => {
    if (
      !isRiskFindingV1(risk, inputText) ||
      findingIds.has(risk.id) ||
      outputIds.has(risk.id)
    ) {
      return false;
    }

    findingIds.add(risk.id);
    return true;
  });
}

function isCheckedRequirementCandidate(
  value: unknown,
): value is CheckedRequirementCandidate {
  if (!isRecord(value) || !isRecord(value.sourceReferenceCheck)) {
    return false;
  }

  return (
    typeof value.temporaryId === "string" &&
    typeof value.description === "string" &&
    isOneOf(value.category, extractionCategories) &&
    isOneOf(value.statementNature, statementNatures) &&
    isNullableString(value.sourceQuotation) &&
    isNullableInteger(value.startPosition) &&
    isNullableInteger(value.endPosition) &&
    typeof value.explanation === "string" &&
    Array.isArray(value.unresolvedDetails) &&
    value.unresolvedDetails.every((detail) => typeof detail === "string") &&
    isNullableString(value.ambiguityForReview) &&
    typeof value.requiresHumanReview === "boolean" &&
    isOneOf(value.sourceReferenceCheck.quotation, quotationStatuses) &&
    isOneOf(value.sourceReferenceCheck.positions, positionStatuses)
  );
}

function isAnalysisExtractionResponse(
  value: unknown,
  originalInputText?: string,
): value is AnalysisExtractionResponse {
  if (
    !isRecord(value) ||
    typeof value.inputText !== "string" ||
    (originalInputText !== undefined && value.inputText !== originalInputText) ||
    !isRecord(value.extraction) ||
    !Array.isArray(value.extraction.candidates) ||
    !value.extraction.candidates.every(isCheckedRequirementCandidate)
  ) {
    return false;
  }

  const candidateIds = new Set(
    value.extraction.candidates.map(
      (candidate) => candidate.temporaryId,
    ),
  );
  const hasAnalysisOutput = Object.hasOwn(
    value.extraction,
    "analysisOutput",
  );
  const hasQualityReview = Object.hasOwn(
    value.extraction,
    "qualityReview",
  );
  if (!hasAnalysisOutput) {
    return !hasQualityReview;
  }

  if (
    !isAnalysisOutputV1(
      value.extraction.analysisOutput,
      value.inputText,
      candidateIds,
    )
  ) {
    return false;
  }

  if (!hasQualityReview) {
    return true;
  }

  return isAnalysisQualityReviewV1(
    value.extraction.qualityReview,
    value.inputText,
    candidateIds,
    value.extraction.analysisOutput,
  );
}

function isPersistedReviewItem(value: unknown): value is PersistedReviewItem {
  return (
    isRecord(value) &&
    typeof value.temporaryId === "string" &&
    isOneOf(value.status, ["pending", "accepted", "rejected"] as const) &&
    (value.editedDescription === null ||
      (typeof value.editedDescription === "string" &&
        value.editedDescription.trim().length > 0 &&
        value.editedDescription.length <= 500)) &&
    (value.reviewNote === undefined ||
      value.reviewNote === null ||
      (typeof value.reviewNote === "string" &&
        value.reviewNote.trim().length > 0 &&
        value.reviewNote.length <= 2000))
  );
}

function isHistorySummary(value: unknown): value is AnalysisHistorySummary {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.description === "string" &&
    typeof value.createdAt === "string" &&
    isOneOf(value.status, ["needs_review", "reviewed"] as const) &&
    typeof value.requirementCount === "number" &&
    Number.isInteger(value.requirementCount) &&
    value.requirementCount >= 0
  );
}

function isAnalysisHistoryPage(value: unknown): value is AnalysisHistoryPage {
  if (
    !isRecord(value) ||
    !Array.isArray(value.analyses) ||
    !value.analyses.every(isHistorySummary) ||
    !isRecord(value.pagination)
  ) {
    return false;
  }

  const { limit, offset, total, hasMore } = value.pagination;
  return (
    typeof limit === "number" &&
    Number.isInteger(limit) &&
    limit >= 1 &&
    limit <= 100 &&
    typeof offset === "number" &&
    Number.isInteger(offset) &&
    offset >= 0 &&
    typeof total === "number" &&
    Number.isInteger(total) &&
    total >= 0 &&
    typeof hasMore === "boolean" &&
    value.analyses.length <= limit
  );
}

function isPersistedAnalysisResponse(
  value: unknown,
  originalInputText?: string,
): value is PersistedAnalysisResponse {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    typeof value.createdAt !== "string" ||
    typeof value.reviewRevision !== "string" ||
    !/^[a-f0-9]{64}$/.test(value.reviewRevision) ||
    !isAnalysisExtractionResponse(value, originalInputText) ||
    !Array.isArray(value.reviewItems) ||
    !value.reviewItems.every(isPersistedReviewItem)
  ) {
    return false;
  }

  const candidateIds = new Set(
    value.extraction.candidates.map((candidate) => candidate.temporaryId),
  );
  const reviewIds = value.reviewItems.map((item) => item.temporaryId);
  return (
    reviewIds.length === candidateIds.size &&
    new Set(reviewIds).size === reviewIds.length &&
    reviewIds.every((id) => candidateIds.has(id))
  );
}

function getApiErrorCode(value: unknown): string | null {
  if (!isRecord(value) || !isRecord(value.error)) {
    return null;
  }

  return typeof value.error.code === "string" ? value.error.code : null;
}

function getFriendlyApiErrorMessage(
  status: number,
  code: string | null,
  retryAfterSeconds: number | null,
): string {
  if (code === "ANALYSIS_RATE_LIMITED" && retryAfterSeconds !== null) {
    const unit = retryAfterSeconds === 1 ? "second" : "seconds";
    return `You have reached the analysis limit. Please try again in ${retryAfterSeconds} ${unit}.`;
  }

  const knownMessage = code ? apiErrorMessages.get(code) : undefined;
  if (knownMessage) {
    return knownMessage;
  }

  return status >= 500
    ? "BriefReady is having trouble completing the analysis. Please try again."
    : "Please check your request and try again.";
}

async function readJson(response: Response): Promise<unknown> {
  try {
    const body: unknown = await response.json();
    return body;
  } catch {
    return null;
  }
}

function getRetryAfterSeconds(response: Response): number | null {
  const value = response.headers.get("Retry-After");
  if (!value || !/^\d+$/.test(value)) {
    return null;
  }

  const seconds = Number(value);
  return Number.isSafeInteger(seconds) && seconds > 0 ? seconds : null;
}

async function requestJson(
  path: string,
  init?: RequestInit,
): Promise<{ body: unknown; status: number }> {
  let response: Response;
  try {
    response = await fetch(path, { ...init, credentials: "include" });
  } catch {
    throw new AnalysisRequestError(
      "Could not connect to BriefReady. Check your connection and try again.",
      "NETWORK_ERROR",
      null,
    );
  }

  const body = await readJson(response);
  if (!response.ok) {
    const code = getApiErrorCode(body);
    const retryAfterSeconds = getRetryAfterSeconds(response);
    if (response.status === 401) {
      notifyAuthenticationExpired();
    }
    throw new AnalysisRequestError(
      getFriendlyApiErrorMessage(
        response.status,
        code,
        retryAfterSeconds,
      ),
      code ?? "API_ERROR",
      response.status,
      retryAfterSeconds,
    );
  }

  return { body, status: response.status };
}

function jsonRequest(
  method: "POST" | "PUT" | "PATCH" | "DELETE",
  body: unknown,
): RequestInit {
  return {
    method,
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  };
}

export async function analyzeRequest(
  inputText: string,
  idempotencyKey?: string,
): Promise<PersistedAnalysisResponse> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (idempotencyKey) {
    headers["Idempotency-Key"] = idempotencyKey;
  }
  const { body, status } = await requestJson(
    endpoint,
    {
      ...jsonRequest("POST", { inputText }),
      headers,
    },
  );

  if (!isPersistedAnalysisResponse(body, inputText)) {
    throw new AnalysisRequestError(
      "BriefReady received an unexpected response. Please try again.",
      "INVALID_RESPONSE",
      status,
    );
  }

  return body;
}

export async function getLatestAnalysis(): Promise<PersistedAnalysisResponse | null> {
  const { body, status } = await requestJson(`${endpoint}/latest`);
  if (
    !isRecord(body) ||
    !("analysis" in body) ||
    (body.analysis !== null && !isPersistedAnalysisResponse(body.analysis))
  ) {
    throw new AnalysisRequestError(
      "BriefReady received an unexpected response. Please try again.",
      "INVALID_RESPONSE",
      status,
    );
  }

  return body.analysis;
}

export async function getAnalysisById(
  analysisId: string,
): Promise<PersistedAnalysisResponse> {
  const { body, status } = await requestJson(
    `${endpoint}/${encodeURIComponent(analysisId)}`,
  );
  if (!isPersistedAnalysisResponse(body) || body.id !== analysisId) {
    throw new AnalysisRequestError(
      "BriefReady received an unexpected response. Please try again.",
      "INVALID_RESPONSE",
      status,
    );
  }
  return body;
}

export async function getAnalysisHistory(
  limit = 20,
  offset = 0,
  filters?: {
    search?: string;
    status?: "all" | "needs_review" | "reviewed";
    sort?: AnalysisHistorySort;
  },
): Promise<AnalysisHistoryPage> {
  const query = new URLSearchParams({
    limit: String(limit),
    offset: String(offset),
  });
  if (filters?.search) {
    query.set("search", filters.search);
  }
  if (filters?.status && filters.status !== "all") {
    query.set("status", filters.status);
  }
  if (filters?.sort && filters.sort !== "newest") {
    query.set("sort", filters.sort);
  }
  const { body, status } = await requestJson(`${endpoint}?${query}`);
  if (!isAnalysisHistoryPage(body)) {
    throw new AnalysisRequestError(
      "BriefReady received an unexpected response. Please try again.",
      "INVALID_RESPONSE",
      status,
    );
  }
  return body;
}

function mapRequirementRecords(
  analysis: PersistedAnalysisResponse,
  summary: Pick<AnalysisHistorySummary, "id" | "description" | "createdAt">,
): RecentRequirementRecord[] {
  const requirements = analysis.extraction.analysisOutput?.requirements ?? [];
  const reviewStatusByCandidateId = new Map(
    analysis.reviewItems.map((item) => [item.temporaryId, item.status]),
  );

  return requirements.map((requirement) => {
    const reviewStatus = reviewStatusByCandidateId.get(
      requirement.candidateTemporaryId,
    );
    if (!reviewStatus) {
      throw new AnalysisRequestError(
        "A requirement is missing its saved review state. Please reload your history.",
        "INVALID_RESPONSE",
        200,
      );
    }

    return {
      analysisId: summary.id,
      analysisDescription: summary.description,
      analysisCreatedAt: summary.createdAt,
      requirement,
      reviewStatus,
    };
  });
}

export async function getRequirementRecordsForAnalyses(
  analyses: AnalysisHistorySummary[],
): Promise<RecentRequirementRecord[]> {
  const analysisRecords = await Promise.all(
    analyses.map(async (summary) =>
      mapRequirementRecords(await getAnalysisById(summary.id), summary),
    ),
  );

  return analysisRecords.flat();
}

export async function getRequirementRecordsForAnalysisIds(
  analysisIds: string[],
): Promise<RecentRequirementRecord[]> {
  const analysisRecords = await Promise.all(
    analysisIds.map(async (analysisId) => {
      const analysis = await getAnalysisById(analysisId);
      return mapRequirementRecords(analysis, {
        id: analysis.id,
        description: analysis.inputText.trim().slice(0, 160),
        createdAt: analysis.createdAt,
      });
    }),
  );

  return analysisRecords.flat();
}

export async function updateRequirementReviewStatus(
  analysisId: string,
  candidateTemporaryId: string,
  status: Exclude<PersistedReviewItem["status"], "pending">,
): Promise<PersistedReviewItem["status"]> {
  const analysis = await getAnalysisById(analysisId);
  let foundReviewItem = false;
  const reviewItems = analysis.reviewItems.map((item) => {
    if (item.temporaryId !== candidateTemporaryId) {
      return item;
    }

    foundReviewItem = true;
    return { ...item, status };
  });

  if (!foundReviewItem) {
    throw new AnalysisRequestError(
      "The requirement review item is no longer available. Reload the analysis and try again.",
      "INVALID_RESPONSE",
      200,
    );
  }

  const updatedAnalysis = await saveReviewItems(
    analysisId,
    reviewItems,
    analysis.reviewRevision,
  );
  const updatedReviewItem = updatedAnalysis.reviewItems.find(
    (item) => item.temporaryId === candidateTemporaryId,
  );
  if (!updatedReviewItem) {
    throw new AnalysisRequestError(
      "The updated review status could not be confirmed. Reload the analysis.",
      "INVALID_RESPONSE",
      200,
    );
  }

  return updatedReviewItem.status;
}

function isReviewHistoryEvent(value: unknown): value is ReviewHistoryEvent {
  if (!isRecord(value)) {
    return false;
  }
  return (
    typeof value.id === "string" &&
    typeof value.candidateTemporaryId === "string" &&
    typeof value.actorUserId === "string" &&
    typeof value.actorEmail === "string" &&
    typeof value.occurredAt === "string" &&
    isOneOf(
      value.eventType,
      [
        "status_changed",
        "description_edited",
        "review_note_updated",
        "status_and_description_changed",
        "status_and_review_note_changed",
        "description_and_review_note_changed",
        "status_description_and_review_note_changed",
      ] as const,
    ) &&
    isOneOf(value.beforeStatus, ["pending", "accepted", "rejected"] as const) &&
    isOneOf(value.afterStatus, ["pending", "accepted", "rejected"] as const) &&
    (value.beforeDescription === null ||
      typeof value.beforeDescription === "string") &&
    (value.afterDescription === null ||
      typeof value.afterDescription === "string") &&
    (value.beforeReviewNote === undefined ||
      value.beforeReviewNote === null ||
      typeof value.beforeReviewNote === "string") &&
    (value.afterReviewNote === undefined ||
      value.afterReviewNote === null ||
      typeof value.afterReviewNote === "string")
  );
}

export async function getReviewHistory(
  analysisId: string,
): Promise<ReviewHistoryResponse> {
  const { body, status } = await requestJson(
    `${endpoint}/${encodeURIComponent(analysisId)}/review/history`,
  );
  if (
    !isRecord(body) ||
    body.analysisId !== analysisId ||
    !Array.isArray(body.events) ||
    !body.events.every(isReviewHistoryEvent)
  ) {
    throw new AnalysisRequestError(
      "BriefReady received an unexpected response. Please try again.",
      "INVALID_RESPONSE",
      status,
    );
  }
  return body as unknown as ReviewHistoryResponse;
}

const riskFindingDecisionStatuses = [
  "accepted",
  "rejected",
  "needs_clarification",
] as const satisfies readonly RiskFindingDecisionStatus[];

function isRiskFindingDecision(
  value: unknown,
  analysisId: string,
  riskFindingId: string,
): value is RiskFindingDecision {
  return (
    isRecord(value) &&
    value.analysisId === analysisId &&
    value.riskFindingId === riskFindingId &&
    isOneOf(value.status, riskFindingDecisionStatuses) &&
    isNullableString(value.ownerNote) &&
    typeof value.updatedByUserId === "string" &&
    typeof value.updatedAt === "string" &&
    !Number.isNaN(Date.parse(value.updatedAt))
  );
}

function isRiskFindingDecisionEvent(
  value: unknown,
  analysisId: string,
  riskFindingId: string,
): value is RiskFindingDecisionEvent {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    value.analysisId === analysisId &&
    value.riskFindingId === riskFindingId &&
    typeof value.actorUserId === "string" &&
    typeof value.occurredAt === "string" &&
    !Number.isNaN(Date.parse(value.occurredAt)) &&
    (value.beforeStatus === null ||
      isOneOf(value.beforeStatus, riskFindingDecisionStatuses)) &&
    isOneOf(value.afterStatus, riskFindingDecisionStatuses) &&
    isNullableString(value.beforeOwnerNote) &&
    isNullableString(value.afterOwnerNote)
  );
}

function isRiskFindingDecisionResponse(
  value: unknown,
  analysisId: string,
  riskFindingId: string,
): value is RiskFindingDecisionResponse {
  return (
    isRecord(value) &&
    isRiskFindingDecision(value.decision, analysisId, riskFindingId) &&
    (value.event === null ||
      isRiskFindingDecisionEvent(value.event, analysisId, riskFindingId))
  );
}

function riskFindingReviewPath(
  analysisId: string,
  riskFindingId: string,
): string {
  return `${endpoint}/${encodeURIComponent(analysisId)}/quality-review/risks/${encodeURIComponent(riskFindingId)}/review`;
}

export async function getRiskFindingDecision(
  analysisId: string,
  riskFindingId: string,
): Promise<RiskFindingDecision | null> {
  const { body, status } = await requestJson(
    riskFindingReviewPath(analysisId, riskFindingId),
  );
  if (
    !isRecord(body) ||
    (body.decision !== null &&
      !isRiskFindingDecision(body.decision, analysisId, riskFindingId))
  ) {
    throw new AnalysisRequestError(
      "BriefReady received an unexpected response. Please try again.",
      "INVALID_RESPONSE",
      status,
    );
  }
  return body.decision as RiskFindingDecision | null;
}

export async function saveRiskFindingDecision(
  analysisId: string,
  riskFindingId: string,
  status: RiskFindingDecisionStatus,
  ownerNote?: string | null,
): Promise<RiskFindingDecisionResponse> {
  const body: {
    status: RiskFindingDecisionStatus;
    ownerNote?: string | null;
  } = { status };
  if (ownerNote !== undefined) {
    body.ownerNote = ownerNote;
  }
  const { body: responseBody, status: httpStatus } = await requestJson(
    riskFindingReviewPath(analysisId, riskFindingId),
    jsonRequest("PUT", body),
  );
  if (
    !isRiskFindingDecisionResponse(
      responseBody,
      analysisId,
      riskFindingId,
    )
  ) {
    throw new AnalysisRequestError(
      "BriefReady received an unexpected response. Please try again.",
      "INVALID_RESPONSE",
      httpStatus,
    );
  }
  return responseBody;
}

export async function updateRiskFindingReviewNote(
  analysisId: string,
  riskFindingId: string,
  ownerNote: string | null,
): Promise<RiskFindingDecisionResponse> {
  const { body, status } = await requestJson(
    `${riskFindingReviewPath(analysisId, riskFindingId)}/note`,
    jsonRequest("PATCH", { ownerNote }),
  );
  if (!isRiskFindingDecisionResponse(body, analysisId, riskFindingId)) {
    throw new AnalysisRequestError(
      "BriefReady received an unexpected response. Please try again.",
      "INVALID_RESPONSE",
      status,
    );
  }
  return body;
}

export async function getRiskFindingDecisionHistory(
  analysisId: string,
  riskFindingId: string,
  limit = 20,
  cursor?: string,
): Promise<RiskFindingDecisionHistoryResponse> {
  const query = new URLSearchParams({ limit: String(limit) });
  if (cursor) {
    query.set("cursor", cursor);
  }
  const { body, status } = await requestJson(
    `${riskFindingReviewPath(analysisId, riskFindingId)}/history?${query}`,
  );
  if (
    !isRecord(body) ||
    body.analysisId !== analysisId ||
    body.riskFindingId !== riskFindingId ||
    !Array.isArray(body.events) ||
    !body.events.every((event) =>
      isRiskFindingDecisionEvent(event, analysisId, riskFindingId),
    ) ||
    !isRecord(body.pagination) ||
    typeof body.pagination.limit !== "number" ||
    !Number.isInteger(body.pagination.limit) ||
    body.pagination.limit < 1 ||
    body.pagination.limit > 100 ||
    typeof body.pagination.hasMore !== "boolean" ||
    !isNullableString(body.pagination.nextCursor) ||
    (body.pagination.hasMore && !body.pagination.nextCursor) ||
    (!body.pagination.hasMore && body.pagination.nextCursor !== null) ||
    body.events.length > body.pagination.limit
  ) {
    throw new AnalysisRequestError(
      "BriefReady received an unexpected response. Please try again.",
      "INVALID_RESPONSE",
      status,
    );
  }
  return body as unknown as RiskFindingDecisionHistoryResponse;
}

function isClarificationResponse(value: unknown): value is ClarificationResponse {
  if (!isRecord(value)) {
    return false;
  }
  return (
    typeof value.id === "string" &&
    typeof value.analysisId === "string" &&
    typeof value.invitationId === "string" &&
    typeof value.clarificationId === "string" &&
    typeof value.answerText === "string" &&
    isOneOf(
      value.status,
      ["submitted", "reviewed", "accepted", "requiring_clarification"] as const,
    ) &&
    (value.ownerNote === null || typeof value.ownerNote === "string") &&
    typeof value.submittedAt === "string" &&
    typeof value.updatedAt === "string"
  );
}

export async function createClientInvitation(
  analysisId: string,
  invitedEmail?: string,
  expiresInHours = 168,
): Promise<CreatedClientInvitation> {
  const { body, status } = await requestJson(
    `${endpoint}/${encodeURIComponent(analysisId)}/client-invitations`,
    jsonRequest("POST", { invitedEmail, expiresInHours }),
  );
  if (
    !isRecord(body) ||
    typeof body.id !== "string" ||
    typeof body.rawToken !== "string"
  ) {
    throw new AnalysisRequestError(
      "BriefReady received an unexpected response. Please try again.",
      "INVALID_RESPONSE",
      status,
    );
  }
  return body as unknown as CreatedClientInvitation;
}

export async function getClientInvitations(
  analysisId: string,
): Promise<ClientInvitationSummary[]> {
  const { body, status } = await requestJson(
    `${endpoint}/${encodeURIComponent(analysisId)}/client-invitations`,
  );
  if (
    !isRecord(body) ||
    !Array.isArray(body.invitations)
  ) {
    throw new AnalysisRequestError(
      "BriefReady received an unexpected response. Please try again.",
      "INVALID_RESPONSE",
      status,
    );
  }
  return body.invitations as ClientInvitationSummary[];
}

export async function revokeClientInvitation(
  analysisId: string,
  invitationId: string,
): Promise<void> {
  await requestJson(
    `${endpoint}/${encodeURIComponent(analysisId)}/client-invitations/${encodeURIComponent(invitationId)}`,
    { method: "DELETE", credentials: "include" },
  );
}

export async function getClarificationResponses(
  analysisId: string,
): Promise<ClarificationResponse[]> {
  const { body, status } = await requestJson(
    `${endpoint}/${encodeURIComponent(analysisId)}/clarification-responses`,
  );
  if (
    !isRecord(body) ||
    !Array.isArray(body.responses) ||
    !body.responses.every(isClarificationResponse)
  ) {
    throw new AnalysisRequestError(
      "BriefReady received an unexpected response. Please try again.",
      "INVALID_RESPONSE",
      status,
    );
  }
  return body.responses;
}

export async function reviewClarificationResponse(
  analysisId: string,
  responseId: string,
  status: "reviewed" | "accepted" | "requiring_clarification",
  note?: string,
): Promise<ClarificationResponse> {
  const { body, status: httpStatus } = await requestJson(
    `${endpoint}/${encodeURIComponent(analysisId)}/clarification-responses/${encodeURIComponent(responseId)}/review`,
    jsonRequest("PUT", { status, note: note?.trim() || null }),
  );
  if (!isClarificationResponse(body)) {
    throw new AnalysisRequestError(
      "BriefReady received an unexpected response. Please try again.",
      "INVALID_RESPONSE",
      httpStatus,
    );
  }
  return body;
}

export async function getClientPortal(
  rawToken: string,
): Promise<ClientPortalAnalysis> {
  const { body, status } = await requestJson(
    `/api/v1/client-portals/${encodeURIComponent(rawToken)}`,
  );
  if (
    !isRecord(body) ||
    typeof body.analysisId !== "string" ||
    typeof body.inputText !== "string" ||
    !Array.isArray(body.clarifications) ||
    !Array.isArray(body.responses)
  ) {
    throw new AnalysisRequestError(
      "BriefReady received an unexpected response. Please try again.",
      "INVALID_RESPONSE",
      status,
    );
  }
  return body as unknown as ClientPortalAnalysis;
}

export async function submitClientClarificationAnswer(
  rawToken: string,
  clarificationId: string,
  answerText: string,
): Promise<ClarificationResponse> {
  const { body, status } = await requestJson(
    `/api/v1/client-portals/${encodeURIComponent(rawToken)}/clarifications/${encodeURIComponent(clarificationId)}`,
    jsonRequest("PUT", { answerText }),
  );
  if (!isClarificationResponse(body)) {
    throw new AnalysisRequestError(
      "BriefReady received an unexpected response. Please try again.",
      "INVALID_RESPONSE",
      status,
    );
  }
  return body;
}

export async function saveReviewItems(
  analysisId: string,
  reviewItems: PersistedReviewItem[],
  expectedRevision: string,
): Promise<PersistedAnalysisResponse> {
  const { body, status } = await requestJson(
    `${endpoint}/${encodeURIComponent(analysisId)}/review`,
    jsonRequest("PUT", { expectedRevision, reviewItems }),
  );

  if (!isPersistedAnalysisResponse(body) || body.id !== analysisId) {
    throw new AnalysisRequestError(
      "BriefReady received an unexpected response. Please try again.",
      "INVALID_RESPONSE",
      status,
    );
  }

  return body;
}

export async function updateDeliverableChecklist(
  analysisId: string,
  deliverableId: string,
  checklistState: DeliverableChecklistState,
): Promise<PersistedAnalysisResponse> {
  const { body, status } = await requestJson(
    `${endpoint}/${encodeURIComponent(analysisId)}/deliverables/${encodeURIComponent(deliverableId)}`,
    jsonRequest("PATCH", { checklistState }),
  );
  const updatedDeliverable = isPersistedAnalysisResponse(body)
    ? body.extraction.analysisOutput?.deliverables.find(
        (deliverable) => deliverable.id === deliverableId,
      )
    : undefined;

  if (
    !isPersistedAnalysisResponse(body) ||
    body.id !== analysisId ||
    !updatedDeliverable
  ) {
    throw new AnalysisRequestError(
      "BriefReady received an unexpected response. Please try again.",
      "INVALID_RESPONSE",
      status,
    );
  }

  return body;
}
