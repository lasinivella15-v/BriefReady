import {
  cleanup,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { AnalysisOutputV1 } from "../types/analysisOutput";
import type {
  AnalysisQualityReviewV1,
  RiskFindingV1,
} from "../types/qualityReview";
import AnalysisQualityReport from "./AnalysisQualityReport";

afterEach(cleanup);

const output: AnalysisOutputV1 = {
  version: 1,
  projectBrief: {
    objective: null,
    scope: null,
    targetUsers: [],
    keyCapabilities: [],
    constraints: [],
  },
  requirements: [],
  deliverables: [],
  clarifications: [],
};

function createRisk(
  id: string,
  title: string,
  quotation: string,
  startPosition: number,
  suggestedMitigations: string[] = [
    "Review the data-protection approach with the project owner.",
  ],
): RiskFindingV1 {
  return {
    id,
    title,
    explanation:
      "The request explicitly describes a condition that could expose sensitive information.",
    sourceReferences: [
      {
        quotation,
        startPosition,
        endPosition: startPosition + quotation.length,
      },
    ],
    suggestedMitigations,
    origin: "ai_generated",
    requiresHumanReview: true,
  };
}

function renderReport(
  qualityReview: AnalysisQualityReviewV1,
  analysisId?: string,
) {
  render(
    <AnalysisQualityReport
      qualityReview={qualityReview}
      output={output}
      candidates={[]}
      analysisId={analysisId}
    />,
  );

  return screen.getByRole("region", { name: "AI Quality Report" });
}

describe("AnalysisQualityReport risk findings", () => {
  it("shows a risk's explanation, evidence location, mitigation, and review labels distinctly", () => {
    const quotation =
      "The system must store customer payment card details in plain text.";
    const risk = createRisk(
      "risk-plain-text",
      "Plain-text payment data may be exposed",
      quotation,
      0,
      ["Consider tokenization or encryption, subject to client approval."],
    );
    const review: AnalysisQualityReviewV1 = {
      version: 1,
      findings: [
        {
          id: "quality-omission",
          kind: "potential_omission",
          summary: "A possible requirement may be missing.",
          sourceReferences: [],
          relatedCandidateTemporaryIds: [],
          relatedRequirementIds: [],
          relatedDeliverableIds: [],
          relatedClarificationIds: [],
          relatedSections: [],
          requiresHumanReview: true,
        },
        {
          id: "quality-vague-language",
          kind: "vague_language",
          summary: "The expected storage behavior is not clearly defined.",
          sourceReferences: [
            {
              quotation,
              startPosition: 0,
              endPosition: quotation.length,
            },
          ],
          relatedCandidateTemporaryIds: [],
          relatedRequirementIds: [],
          relatedDeliverableIds: [],
          relatedClarificationIds: [],
          relatedSections: ["requirements"],
          requiresHumanReview: true,
        },
      ],
      risks: [risk],
    };

    const report = renderReport(
      review,
      "00000000-0000-4000-8000-000000000001",
    );
    const riskHeading = within(report).getByRole("heading", {
      level: 4,
      name: risk.title,
    });
    const riskCard = riskHeading.closest("article");
    const qualityCard = within(report)
      .getByRole("heading", { level: 4, name: "Potentially missed requirement" })
      .closest("article");
    const vagueLanguageCard = within(report)
      .getByRole("heading", { level: 4, name: "Potentially vague language" })
      .closest("article");

    if (!riskCard || !qualityCard || !vagueLanguageCard) {
      throw new Error("Both quality and risk cards should render.");
    }

    expect(within(riskCard).getByText(risk.explanation)).toBeTruthy();
    expect(within(riskCard).getByText(quotation)).toBeTruthy();
    expect(riskCard.textContent).toContain(
      `Source span 0–${quotation.length} (zero-based, end-exclusive)`,
    );
    expect(
      within(riskCard).getByText(risk.suggestedMitigations[0]),
    ).toBeTruthy();
    expect(
      within(riskCard).getByText("AI-generated · Human review required"),
    ).toBeTruthy();
    expect(
      within(riskCard).getByText("Suggestions only; not confirmed decisions."),
    ).toBeTruthy();
    expect(riskCard.classList.contains("br-output-risk-card")).toBe(true);
    expect(qualityCard.classList.contains("br-output-risk-card")).toBe(false);
    expect(vagueLanguageCard.classList.contains("br-output-risk-card")).toBe(
      false,
    );
  });

  it("renders multiple risk findings", () => {
    const firstQuotation = "Store payment card details in plain text.";
    const secondQuotation = "Export confidential customer records.";
    const originalRequest = `${firstQuotation} ${secondQuotation}`;
    const report = renderReport({
      version: 1,
      findings: [],
      risks: [
        createRisk(
          "risk-one",
          "First risk",
          firstQuotation,
          originalRequest.indexOf(firstQuotation),
        ),
        createRisk(
          "risk-two",
          "Second risk",
          secondQuotation,
          originalRequest.indexOf(secondQuotation),
        ),
      ],
    });

    expect(
      within(report).getByRole("heading", { level: 4, name: "First risk" }),
    ).toBeTruthy();
    expect(
      within(report).getByRole("heading", { level: 4, name: "Second risk" }),
    ).toBeTruthy();
    expect(within(report).queryByText("No potential issues were flagged.")).toBeNull();
  });

  const legacyReports: Array<[string, AnalysisQualityReviewV1]> = [
    ["an empty risks array", { version: 1, findings: [], risks: [] }],
    ["an older report without risks", { version: 1, findings: [] }],
  ];

  it.each(legacyReports)(
    "keeps the existing empty state for %s",
    (_label, review) => {
      const report = renderReport(review);

      expect(
        within(report).getByText(
          "No potential issues were flagged. This does not guarantee that the analysis is complete or conflict-free.",
        ),
      ).toBeTruthy();
      expect(within(report).queryByRole("heading", { level: 4 })).toBeNull();
    },
  );

  it("renders long quotations and mitigation text without truncating them", () => {
    const quotation =
      "The request explicitly requires storing full customer card numbers in plain text. ".repeat(
        15,
      );
    const originalRequest = `Original request: ${quotation}`;
    const mitigation =
      "Review encryption, tokenization, key management, export handling, and access controls before implementation. ".repeat(
        4,
      ).trimEnd();
    const startPosition = originalRequest.indexOf(quotation);
    const report = renderReport({
      version: 1,
      findings: [],
      risks: [
        createRisk(
          "risk-long-content",
          "Long risk details",
          quotation,
          startPosition,
          [mitigation],
        ),
      ],
    });
    const card = within(report)
      .getByRole("heading", { level: 4, name: "Long risk details" })
      .closest("article");

    if (!card) {
      throw new Error("The long-content risk card should render.");
    }

    expect(card.textContent).toContain(quotation);
    expect(card.textContent).toContain(
      `Source span ${startPosition}–${startPosition + quotation.length} (zero-based, end-exclusive)`,
    );
    expect(within(card).getByText(mitigation)).toBeTruthy();
  });
});
