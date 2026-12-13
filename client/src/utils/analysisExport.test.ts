import { describe, expect, it } from "vitest";
import type { PersistedAnalysisResponse } from "../types/analysis";
import type {
  CandidateReviewItem,
  ClarificationResponse,
} from "../types/review";
import {
  formatClassifiedRequirements,
  formatClarificationQuestions,
  formatAnalysisQualityReview,
  formatCompleteAnalysis,
  formatDeliverablesChecklist,
  formatProjectBrief,
} from "./analysisExport";

const inputText =
  "  Customers can browse products and place orders.\nPlease clarify the catalogue.  ";
const browseQuotation = "browse products";
const browseStart = inputText.indexOf(browseQuotation);
const browseEvidence = {
  quotation: browseQuotation,
  startPosition: browseStart,
  endPosition: browseStart + browseQuotation.length,
};
const orderQuotation = "place orders";
const orderStart = inputText.indexOf(orderQuotation);
const orderEvidence = {
  quotation: orderQuotation,
  startPosition: orderStart,
  endPosition: orderStart + orderQuotation.length,
};

const analysis: PersistedAnalysisResponse = {
  id: "analysis-1",
  createdAt: "2026-12-11T00:00:00.000Z",
  reviewRevision: "a".repeat(64),
  inputText,
  extraction: {
    candidates: [
      {
        temporaryId: "candidate-1",
        description: "Customers can browse products.",
        category: "Functional Requirement",
        statementNature: "Explicit Statement",
        sourceQuotation: browseQuotation,
        startPosition: browseStart,
        endPosition: browseStart + browseQuotation.length,
        explanation: "The request explicitly asks customers to browse products.",
        unresolvedDetails: [],
        ambiguityForReview: null,
        requiresHumanReview: false,
        sourceReferenceCheck: {
          quotation: "exact_match",
          positions: "matches_quote",
        },
      },
      {
        temporaryId: "gap-1",
        description: "Confirm the product catalogue.",
        category: "Potential Information Gap",
        statementNature: "Information Gap",
        sourceQuotation: null,
        startPosition: null,
        endPosition: null,
        explanation: "The request does not specify the catalogue contents.",
        unresolvedDetails: ["Product catalogue contents."],
        ambiguityForReview: null,
        requiresHumanReview: true,
        sourceReferenceCheck: {
          quotation: "not_provided",
          positions: "not_provided",
        },
      },
    ],
    analysisOutput: {
      version: 1,
      projectBrief: {
        objective: {
          text: "Enable online product browsing.",
          statementNature: "fact",
          sourceReferences: [browseEvidence],
          requiresHumanReview: false,
        },
        scope: {
          text: "May include online ordering.",
          statementNature: "interpretation",
          sourceReferences: [],
          requiresHumanReview: true,
        },
        targetUsers: [],
        keyCapabilities: [],
        constraints: [],
      },
      requirements: [
        {
          id: "req-browse",
          candidateTemporaryId: "candidate-1",
          description: "Customers can browse products.",
          category: "Functional",
          statementNature: "fact",
          sourceReferences: [browseEvidence],
          requiresHumanReview: false,
        },
      ],
      deliverables: [
        {
          id: "deliverable-browse",
          candidateTemporaryId: "candidate-1",
          description: "Product browsing.",
          sourceReferences: [browseEvidence],
          checklistState: "complete",
        },
        {
          id: "deliverable-orders",
          candidateTemporaryId: "candidate-1",
          description: "Online ordering.",
          sourceReferences: [orderEvidence],
          checklistState: "pending",
        },
      ],
      clarifications: [
        {
          id: "clarification-catalogue",
          question: "Which products should appear in the catalogue?",
          relatedRequirementIds: ["req-browse"],
          sourceReferences: [browseEvidence],
          reason: "The request does not identify the products.",
        },
      ],
    },
  },
  reviewItems: [
    {
      temporaryId: "candidate-1",
      status: "accepted",
      editedDescription: null,
    },
    {
      temporaryId: "gap-1",
      status: "rejected",
      editedDescription: "Ask the client to provide the product catalogue.",
    },
  ],
};

const reviewItems: CandidateReviewItem[] = [
  {
    candidate: analysis.extraction.candidates[0],
    status: "accepted",
  },
  {
    candidate: {
      ...analysis.extraction.candidates[1],
      description: "Ask the client to provide the product catalogue.",
    },
    status: "rejected",
  },
];

describe("analysis export formatting", () => {
  it("formats each v1 section with evidence, distinctions, review status, and checklist state", () => {
    const output = analysis.extraction.analysisOutput;
    if (!output) {
      throw new Error("The test analysis must include v1 output.");
    }

    const brief = formatProjectBrief(output);
    const requirements = formatClassifiedRequirements(
      output,
      reviewItems,
      analysis.extraction.candidates,
    );
    const deliverables = formatDeliverablesChecklist(output);
    const clarifications = formatClarificationQuestions(output);

    expect(brief).toContain("Nature: Fact");
    expect(brief).toContain("Nature: Interpretation");
    expect(brief).toContain("Human review: Required");
    expect(brief).toContain(`“${browseQuotation}”`);
    expect(brief).toContain(`${browseStart}–${browseStart + browseQuotation.length}`);
    expect(requirements).toContain("Functional Requirements");
    expect(requirements).toContain("Review status: Accepted.");
    expect(requirements).toContain("Nature: Fact");
    expect(deliverables).toContain("[x] Product browsing.");
    expect(deliverables).toContain("Checklist state: Complete");
    expect(deliverables).toContain("[ ] Online ordering.");
    expect(deliverables).toContain("Checklist state: Pending");
    expect(clarifications).toContain(
      "Which products should appear in the catalogue?",
    );
    expect(clarifications).toContain(
      "Related requirement IDs: req-browse",
    );
    expect(clarifications).toContain(
      "The request does not identify the products.",
    );
  });

  it("preserves the original request verbatim and includes every v1 section in the complete analysis", () => {
    const complete = formatCompleteAnalysis(analysis, reviewItems);

    expect(complete).toContain(`## Original Client Request\n${inputText}`);
    expect(complete).toContain("# Project Brief");
    expect(complete).toContain("# Classified Requirements");
    expect(complete).toContain("# Deliverables Checklist");
    expect(complete).toContain("# Clarification Questions");
    expect(complete).toContain("Review status: Accepted.");
    expect(complete).toContain("# Additional Candidate Review");
    expect(complete).toContain("Review status: Rejected");
    expect(complete).toContain(
      "Original AI description: Confirm the product catalogue.",
    );
    expect(complete).toContain(
      "Current edited description: Ask the client to provide the product catalogue.",
    );
  });

  it("includes quality suggestions, evidence, and related items when available", () => {
    const output = analysis.extraction.analysisOutput;
    if (!output) {
      throw new Error("The test analysis must include v1 output.");
    }
    const qualityReview = {
      version: 1 as const,
      findings: [
        {
          id: "quality-omission",
          kind: "potential_omission" as const,
          summary: "Order placement may need a classified requirement.",
          sourceReferences: [orderEvidence],
          relatedCandidateTemporaryIds: ["candidate-1"],
          relatedRequirementIds: ["req-browse"],
          relatedDeliverableIds: ["deliverable-orders"],
          relatedClarificationIds: ["clarification-catalogue"],
          relatedSections: ["requirements" as const, "deliverables" as const],
          requiresHumanReview: true as const,
        },
        {
          id: "quality-vague-language",
          kind: "vague_language" as const,
          summary: "The expected order fulfilment process is unclear.",
          sourceReferences: [orderEvidence],
          relatedCandidateTemporaryIds: ["candidate-1"],
          relatedRequirementIds: ["req-browse"],
          relatedDeliverableIds: [],
          relatedClarificationIds: ["clarification-catalogue"],
          relatedSections: ["requirements" as const],
          requiresHumanReview: true as const,
        },
      ],
      risks: [
        {
          id: "risk-order-fulfilment",
          title: "Order fulfilment needs clarification",
          explanation:
            "The request asks for online ordering but does not state how fulfilment works.",
          sourceReferences: [orderEvidence],
          suggestedMitigations: [
            "Ask the client to define the fulfilment process.",
          ],
          origin: "ai_generated" as const,
          requiresHumanReview: true as const,
        },
      ],
    };
    const report = formatAnalysisQualityReview(qualityReview, output);
    const complete = formatCompleteAnalysis(
      {
        ...analysis,
        extraction: { ...analysis.extraction, qualityReview },
      },
      reviewItems,
    );

    expect(report).toContain("AI suggestions requiring human review");
    expect(report).toContain("### Potentially vague language");
    expect(report).toContain("Order placement may need a classified requirement.");
    expect(report).toContain("Related candidate IDs: candidate-1");
    expect(report).toContain("Related requirement IDs: req-browse");
    expect(report).toContain(
      "Related deliverable IDs: deliverable-orders",
    );
    expect(report).toContain(
      "Related clarification IDs: clarification-catalogue",
    );
    expect(report).toContain("“place orders”");
    expect(report).toContain("deliverable-orders: Online ordering.");
    expect(report).toContain("### Risk: Order fulfilment needs clarification");
    expect(report).toContain(
      "AI-generated suggestion; human review required. Mitigations are not client-confirmed decisions.",
    );
    expect(report).toContain(
      "Suggested mitigations:\n- Ask the client to define the fulfilment process.",
    );
    expect(report).toContain(
      "The request asks for online ordering but does not state how fulfilment works.",
    );
    expect(complete).toContain("# AI Quality Report");
    expect(complete).toContain("source span");
    expect(complete).toContain("Potentially missed requirement");
    expect(complete).toContain(
      "AI suggestion; human review required. Not a client-confirmed fact.",
    );
    expect(complete).toContain("Sections to review: Classified Requirements, Deliverables");
    expect(complete).toContain("Related candidate IDs: candidate-1");
    expect(complete).toContain("Related requirement IDs: req-browse");
    expect(complete).toContain("Related deliverable IDs: deliverable-orders");
    expect(complete).toContain(
      "Related clarification IDs: clarification-catalogue",
    );

    expect(
      formatAnalysisQualityReview({ version: 1, findings: [] }, output),
    ).toContain("does not guarantee completeness");
  });

  it("includes review history and original/current descriptions when available", () => {
    const history = [
      {
        id: "event-1",
        candidateTemporaryId: "candidate-1",
        actorUserId: "user-1",
        actorEmail: "reviewer@example.test",
        occurredAt: "2026-12-11T10:00:00.000Z",
        eventType: "status_and_description_changed" as const,
        beforeStatus: "pending" as const,
        afterStatus: "accepted" as const,
        beforeDescription: "Customers can browse products.",
        afterDescription: "Customers can browse and filter products.",
      },
    ];
    const complete = formatCompleteAnalysis(analysis, reviewItems, history);

    expect(complete).toContain("# Candidate Decision History");
    expect(complete).toContain("Candidate candidate-1");
    expect(complete).toContain("Actor: reviewer@example.test (user-1)");
    expect(complete).toContain("Timestamp: 2026-12-11T10:00:00.000Z");
    expect(complete).toContain("Before description: Customers can browse products.");
    expect(complete).toContain(
      "After description: Customers can browse and filter products.",
    );
  });

  it("includes client answer, owner status, timestamp, and note in complete exports", () => {
    const response: ClarificationResponse = {
      id: "response-1",
      analysisId: "analysis-1",
      invitationId: "invitation-private",
      clarificationId: "clarification-catalogue",
      answerText: "The catalogue will include seasonal products.",
      status: "requiring_clarification",
      ownerNote: "Please confirm whether archived products should appear.",
      submittedAt: "2026-12-11T09:00:00.000Z",
      updatedAt: "2026-12-11T10:00:00.000Z",
    };
    const complete = formatCompleteAnalysis(
      analysis,
      reviewItems,
      [],
      [response],
    );

    expect(complete).toContain("# Client Clarification Responses");
    expect(complete).toContain(
      "Which products should appear in the catalogue?",
    );
    expect(complete).toContain(
      "Client answer: The catalogue will include seasonal products.",
    );
    expect(complete).toContain("Owner review status: Changes requested");
    expect(complete).toContain("Last updated: 2026-12-11T10:00:00.000Z");
    expect(complete).toContain(
      "Owner note: Please confirm whether archived products should appear.",
    );
    expect(complete).not.toContain("invitation-private");
  });

  it("handles absent and empty quality reports without fabricating findings", () => {
    const withoutReport = formatCompleteAnalysis(analysis, reviewItems);
    const withEmptyReport = formatCompleteAnalysis(
      {
        ...analysis,
        extraction: {
          ...analysis.extraction,
          qualityReview: { version: 1, findings: [] },
        },
      },
      reviewItems,
    );

    expect(withoutReport).not.toContain("# AI Quality Report");
    expect(withoutReport).toContain("# Candidate Decision History");
    expect(withoutReport).toContain(
      "Historical decision tracking is unavailable",
    );
    expect(withEmptyReport).toContain("# AI Quality Report");
    expect(withEmptyReport).toContain("No potential issues were flagged.");
    expect(withEmptyReport).toContain(
      "does not guarantee completeness or absence of conflicts.",
    );
    expect(withEmptyReport).not.toContain("### Potentially missed requirement");
  });

  it("exports legacy candidates without inventing v1 sections", () => {
    const legacy = {
      ...analysis,
      extraction: { candidates: analysis.extraction.candidates },
    };
    const complete = formatCompleteAnalysis(legacy, reviewItems);

    expect(complete).toContain(`## Original Client Request\n${inputText}`);
    expect(complete).toContain(
      "## Extracted Requirement Candidates (Legacy Analysis)",
    );
    expect(complete).toContain("Customers can browse products.");
    expect(complete).toContain("Review status: Accepted");
    expect(complete).not.toContain("# Project Brief");
    expect(complete).not.toContain("# Deliverables Checklist");
    expect(complete).not.toContain("# Clarification Questions");
    expect(complete).not.toContain("# AI Quality Report");
  });
});
