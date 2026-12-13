import type {
  AnalysisOutputV1,
  ProjectBriefStatement,
  SourceEvidenceReference,
} from "../types/analysisOutput";
import type {
  CheckedRequirementCandidate,
  PersistedAnalysisResponse,
} from "../types/analysis";
import type {
  CandidateReviewItem,
  ClarificationResponse,
} from "../types/review";
import type { ReviewHistoryEvent } from "../types/review";
import type {
  AnalysisQualityReviewV1,
  QualityFindingV1,
} from "../types/qualityReview";

type RequirementReviewMap = ReadonlyMap<string, CandidateReviewItem>;

function formatEvidence(references: SourceEvidenceReference[]): string[] {
  if (references.length === 0) {
    return ["Evidence: None supplied."];
  }

  return [
    "Evidence:",
    ...references.map(
      ({ quotation, startPosition, endPosition }) =>
        `  - “${quotation}” (source span ${startPosition}–${endPosition}; zero-based, end-exclusive)`,
    ),
  ];
}

function formatStatement(
  label: string,
  statement: ProjectBriefStatement,
): string {
  return [
    `### ${label}`,
    statement.text,
    `Nature: ${statement.statementNature === "fact" ? "Fact" : "Interpretation"}`,
    `Human review: ${statement.requiresHumanReview ? "Required" : "Not flagged"}`,
    ...formatEvidence(statement.sourceReferences),
  ].join("\n");
}

function formatStatementGroup(
  title: string,
  statements: ProjectBriefStatement[],
): string {
  if (statements.length === 0) {
    return `## ${title}\nNot identified in this analysis.`;
  }

  return [
    `## ${title}`,
    ...statements.map((statement, index) =>
      formatStatement(`${title} ${index + 1}`, statement),
    ),
  ].join("\n\n");
}

export function formatProjectBrief(output: AnalysisOutputV1): string {
  const { projectBrief } = output;
  return [
    "# Project Brief",
    projectBrief.objective
      ? formatStatement("Objective", projectBrief.objective)
      : "## Objective\nNot identified in this analysis.",
    projectBrief.scope
      ? formatStatement("Scope", projectBrief.scope)
      : "## Scope\nNot identified in this analysis.",
    formatStatementGroup("Target Users", projectBrief.targetUsers),
    formatStatementGroup("Key Capabilities", projectBrief.keyCapabilities),
    formatStatementGroup("Constraints", projectBrief.constraints),
  ].join("\n\n");
}

function createRequirementReviewMap(
  reviewItems: CandidateReviewItem[],
): RequirementReviewMap {
  return new Map(
    reviewItems.map((item) => [item.candidate.temporaryId, item]),
  );
}

function formatReviewStatus(
  reviewItem: CandidateReviewItem | undefined,
  originalCandidates: CheckedRequirementCandidate[],
): string[] {
  if (!reviewItem) {
    return ["Review status: Not available."];
  }

  const lines = [
    `Review status: ${reviewItem.status[0].toUpperCase()}${reviewItem.status.slice(1)}.`,
  ];
  const originalCandidate = originalCandidates.find(
    (candidate) =>
      candidate.temporaryId === reviewItem.candidate.temporaryId,
  );
  if (
    originalCandidate &&
    originalCandidate.description !== reviewItem.candidate.description
  ) {
    lines.push(`Original AI description: ${originalCandidate.description}`);
    lines.push(`Current edited description: ${reviewItem.candidate.description}`);
  }
  return lines;
}

export function formatClassifiedRequirements(
  output: AnalysisOutputV1,
  reviewItems: CandidateReviewItem[] = [],
  originalCandidates: CheckedRequirementCandidate[] = [],
): string {
  const reviewByCandidateId = createRequirementReviewMap(reviewItems);
  const categories = ["Functional", "Non-functional"] as const;
  const groups = categories.map((category) => {
    const requirements = output.requirements.filter(
      (requirement) => requirement.category === category,
    );
    if (requirements.length === 0) {
      return `## ${category} Requirements\nNone recorded in this analysis.`;
    }

    return [
      `## ${category} Requirements`,
      ...requirements.map((requirement, index) => {
        const reviewItem = reviewByCandidateId.get(
          requirement.candidateTemporaryId,
        );
        return [
          `### ${index + 1}. ${requirement.description}`,
          `Nature: ${requirement.statementNature === "fact" ? "Fact" : "Interpretation"}`,
          `Human review: ${requirement.requiresHumanReview ? "Required" : "Not flagged"}`,
          ...formatReviewStatus(reviewItem, originalCandidates),
          ...formatEvidence(requirement.sourceReferences),
        ].join("\n");
      }),
    ].join("\n\n");
  });

  return ["# Classified Requirements", ...groups].join("\n\n");
}

export function formatDeliverablesChecklist(
  output: AnalysisOutputV1,
): string {
  const items =
    output.deliverables.length === 0
      ? ["No deliverables recorded in this analysis."]
      : output.deliverables.map((deliverable, index) =>
          [
            `### ${index + 1}. [${deliverable.checklistState === "complete" ? "x" : " "}] ${deliverable.description}`,
            `Checklist state: ${deliverable.checklistState === "complete" ? "Complete" : "Pending"}`,
            ...formatEvidence(deliverable.sourceReferences),
          ].join("\n"),
        );

  return ["# Deliverables Checklist", ...items].join("\n\n");
}

export function formatClarificationQuestions(
  output: AnalysisOutputV1,
): string {
  const items =
    output.clarifications.length === 0
      ? ["No clarification questions recorded in this analysis."]
      : output.clarifications.map((clarification, index) =>
          [
            `### ${index + 1}. ${clarification.question}`,
            `Reason: ${clarification.reason}`,
            `Related requirement IDs: ${clarification.relatedRequirementIds.length > 0 ? clarification.relatedRequirementIds.join(", ") : "None linked."}`,
            ...formatEvidence(clarification.sourceReferences),
          ].join("\n"),
        );

  return ["# Clarification Questions", ...items].join("\n\n");
}

const qualityFindingLabels: Record<QualityFindingV1["kind"], string> = {
  potential_omission: "Potentially missed requirement",
  potential_conflict: "Possible conflicting statements",
  missing_information: "Information to clarify",
  cross_section_inconsistency: "Possible section inconsistency",
  vague_language: "Potentially vague language",
};

const qualitySectionLabels: Record<
  QualityFindingV1["relatedSections"][number],
  string
> = {
  projectBrief: "Project Brief",
  requirements: "Classified Requirements",
  deliverables: "Deliverables",
};

export function formatAnalysisQualityReview(
  review: AnalysisQualityReviewV1,
  output: AnalysisOutputV1,
): string {
  const findings = review.findings.map((finding) => {
    const requirements = finding.relatedRequirementIds.map((id) => {
      const item = output.requirements.find(
        (requirement) => requirement.id === id,
      );
      return `Requirement ${id}${item ? `: ${item.description}` : ""}`;
    });
    const deliverables = finding.relatedDeliverableIds.map((id) => {
      const item = output.deliverables.find(
        (deliverable) => deliverable.id === id,
      );
      return `Deliverable ${id}${item ? `: ${item.description}` : ""}`;
    });
    const clarifications = finding.relatedClarificationIds.map((id) => {
      const item = output.clarifications.find(
        (clarification) => clarification.id === id,
      );
      return `Clarification ${id}${item ? `: ${item.question}` : ""}`;
    });
    const relatedItems = [
      ...requirements,
      ...deliverables,
      ...clarifications,
    ];

    return [
      `### ${qualityFindingLabels[finding.kind]}`,
      finding.summary,
      "AI suggestion; human review required. Not a client-confirmed fact.",
      `Sections to review: ${finding.relatedSections.length > 0 ? finding.relatedSections.map((section) => qualitySectionLabels[section]).join(", ") : "None linked."}`,
      `Related candidate IDs: ${finding.relatedCandidateTemporaryIds.length > 0 ? finding.relatedCandidateTemporaryIds.join(", ") : "None linked."}`,
      `Related requirement IDs: ${finding.relatedRequirementIds.length > 0 ? finding.relatedRequirementIds.join(", ") : "None linked."}`,
      `Related deliverable IDs: ${finding.relatedDeliverableIds.length > 0 ? finding.relatedDeliverableIds.join(", ") : "None linked."}`,
      `Related clarification IDs: ${finding.relatedClarificationIds.length > 0 ? finding.relatedClarificationIds.join(", ") : "None linked."}`,
      `Related items:\n${relatedItems.length > 0 ? relatedItems.map((item) => `  - ${item}`).join("\n") : "  None linked."}`,
      ...formatEvidence(finding.sourceReferences),
    ].join("\n");
  });
  const risks = (review.risks ?? []).map((risk) =>
    [
      `### Risk: ${risk.title}`,
      risk.explanation,
      "AI-generated suggestion; human review required. Mitigations are not client-confirmed decisions.",
      "Suggested mitigations:",
      ...risk.suggestedMitigations.map((mitigation) => `- ${mitigation}`),
      ...formatEvidence(risk.sourceReferences),
    ].join("\n"),
  );
  const reportItems =
    findings.length === 0 && risks.length === 0
      ? [
          "No potential issues were flagged. This does not guarantee completeness or absence of conflicts.",
        ]
      : [...findings, ...risks];

  return [
    "# AI Quality Report",
    "AI suggestions requiring human review; these are not client-confirmed facts.",
    "An empty report does not guarantee completeness or absence of conflicts.",
    ...reportItems,
  ].join("\n\n");
}

function formatLegacyCandidate(
  candidate: CheckedRequirementCandidate,
  reviewItem: CandidateReviewItem | undefined,
  index: number,
): string {
  const lines = [
    `### ${index + 1}. ${candidate.description}`,
    `Category: ${candidate.category}`,
    `Statement nature: ${candidate.statementNature}`,
    `Review status: ${reviewItem ? `${reviewItem.status[0].toUpperCase()}${reviewItem.status.slice(1)}` : "Not available"}`,
    `Human review: ${candidate.requiresHumanReview ? "Required" : "Not flagged"}`,
  ];
  if (
    reviewItem &&
    candidate.description !== reviewItem.candidate.description
  ) {
    lines.push(`Original AI description: ${candidate.description}`);
    lines.push(`Current edited description: ${reviewItem.candidate.description}`);
  } else if (reviewItem) {
    lines.push(`Original/current AI description: ${candidate.description}`);
  }
  if (candidate.sourceQuotation !== null) {
    lines.push(
      `Evidence: “${candidate.sourceQuotation}” (source span ${candidate.startPosition ?? "unavailable"}–${candidate.endPosition ?? "unavailable"})`,
    );
  }
  if (candidate.explanation) {
    lines.push(`Explanation: ${candidate.explanation}`);
  }
  if (candidate.unresolvedDetails.length > 0) {
    lines.push(
      `Unresolved details: ${candidate.unresolvedDetails.join("; ")}`,
    );
  }
  if (candidate.ambiguityForReview !== null) {
    lines.push(`Ambiguity for review: ${candidate.ambiguityForReview}`);
  }
  return lines.join("\n");
}

function formatDecisionHistory(
  reviewHistory: ReviewHistoryEvent[],
): string {
  if (reviewHistory.length === 0) {
    return [
      "# Candidate Decision History",
      "Historical decision tracking is unavailable for this record. No events, actors, timestamps, or previous descriptions have been invented.",
    ].join("\n");
  }

  return [
    "# Candidate Decision History",
    ...reviewHistory.map((event, index) =>
      [
        `### ${index + 1}. Candidate ${event.candidateTemporaryId}`,
        `Event: ${event.eventType}`,
        `Status: ${event.beforeStatus} → ${event.afterStatus}`,
        `Actor: ${event.actorEmail} (${event.actorUserId})`,
        `Timestamp: ${event.occurredAt}`,
        event.beforeDescription !== event.afterDescription
          ? `Before description: ${event.beforeDescription ?? "Not set"}\nAfter description: ${event.afterDescription ?? "Not set"}`
          : `Description: ${event.afterDescription ?? "Not set"}`,
        event.beforeReviewNote !== event.afterReviewNote
          ? `Before review note: ${event.beforeReviewNote ?? "Not set"}\nAfter review note: ${event.afterReviewNote ?? "Not set"}`
          : `Review note: ${event.afterReviewNote ?? "Not set"}`,
      ].join("\n"),
    ),
  ].join("\n\n");
}

function formatClientClarificationResponses(
  responses: ClarificationResponse[],
  output: AnalysisOutputV1 | undefined,
): string {
  const statusLabels = {
    submitted: "Submitted",
    reviewed: "Reviewed",
    accepted: "Accepted",
    requiring_clarification: "Changes requested",
  } satisfies Record<ClarificationResponse["status"], string>;

  if (responses.length === 0) {
    return "";
  }

  return [
    "# Client Clarification Responses",
    ...responses.map((response, index) => {
      const clarification = output?.clarifications.find(
        (item) => item.id === response.clarificationId,
      );
      return [
        `### ${index + 1}. ${clarification?.question ?? `Clarification ${response.clarificationId}`}`,
        `Question ID: ${response.clarificationId}`,
        `Client answer: ${response.answerText}`,
        `Owner review status: ${statusLabels[response.status]}`,
        `Last updated: ${response.updatedAt}`,
        ...(response.ownerNote ? [`Owner note: ${response.ownerNote}`] : []),
      ].join("\n");
    }),
  ].join("\n\n");
}

export function formatCompleteAnalysis(
  analysis: PersistedAnalysisResponse,
  reviewItems: CandidateReviewItem[],
  reviewHistory: ReviewHistoryEvent[] = [],
  clientResponses: ClarificationResponse[] = [],
): string {
  const output = analysis.extraction.analysisOutput;
  const parts = [
    "# BriefReady — Complete Analysis",
    `## Original Client Request\n${analysis.inputText}`,
  ];

  if (!output) {
    const reviewByCandidateId = createRequirementReviewMap(reviewItems);
    parts.push(
      [
        "## Extracted Requirement Candidates (Legacy Analysis)",
        analysis.extraction.candidates.length === 0
          ? "No candidates recorded in this analysis."
          : analysis.extraction.candidates
              .map((candidate, index) =>
                formatLegacyCandidate(
                  candidate,
                  reviewByCandidateId.get(candidate.temporaryId),
                  index,
                ),
              )
              .join("\n\n"),
      ].join("\n"),
    );
    parts.push(formatDecisionHistory(reviewHistory));
    const formattedResponses = formatClientClarificationResponses(
      clientResponses,
      undefined,
    );
    if (formattedResponses) {
      parts.push(formattedResponses);
    }
    return parts.join("\n\n");
  }

  parts.push(
    formatProjectBrief(output),
    formatClassifiedRequirements(
      output,
      reviewItems,
      analysis.extraction.candidates,
    ),
    formatDeliverablesChecklist(output),
    formatClarificationQuestions(output),
  );
  if (analysis.extraction.qualityReview) {
    parts.push(
      formatAnalysisQualityReview(
        analysis.extraction.qualityReview,
        output,
      ),
    );
  }

  const classifiedCandidateIds = new Set(
    output.requirements.map(
      (requirement) => requirement.candidateTemporaryId,
    ),
  );
  const additionalReviewItems = reviewItems.filter(
    (item) => !classifiedCandidateIds.has(item.candidate.temporaryId),
  );
  if (additionalReviewItems.length > 0) {
    parts.push(
      [
        "# Additional Candidate Review",
        ...additionalReviewItems.map((item, index) =>
          formatLegacyCandidate(
            analysis.extraction.candidates.find(
              (candidate) =>
                candidate.temporaryId === item.candidate.temporaryId,
            ) ?? item.candidate,
            item,
            index,
          ),
        ),
      ].join("\n\n"),
    );
  }

  parts.push(formatDecisionHistory(reviewHistory));
  const formattedResponses = formatClientClarificationResponses(
    clientResponses,
    output,
  );
  if (formattedResponses) {
    parts.push(formattedResponses);
  }

  return parts.join("\n\n");
}
