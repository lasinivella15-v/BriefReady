import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import LatestAnalysisJsonPage from "./LatestAnalysisJsonPage";
import type { PersistedAnalysisResponse } from "../types/analysis";

const inputText = "Build a website. This private input should not be displayed.";
const quotation = "Build a website.";
const startPosition = inputText.indexOf(quotation);
const sourceReferences = [
  {
    quotation,
    startPosition,
    endPosition: startPosition + quotation.length,
  },
];
const fakeApiKey = "AIzaFakeNotARealKey123456789012345";
const fakeSessionToken = "a".repeat(64);
const fakeCookie = "briefready_session=fake-cookie-value";

const savedAnalysis: PersistedAnalysisResponse = {
  id: "00000000-0000-4000-8000-000000000001",
  createdAt: "2026-12-10T12:00:00.000Z",
  reviewRevision: "a".repeat(64),
  inputText,
  extraction: {
    candidates: [
      {
        temporaryId: "candidate-1",
        description: "Build a website.",
        category: "Functional Requirement",
        statementNature: "Explicit Statement",
        sourceQuotation: quotation,
        startPosition,
        endPosition: startPosition + quotation.length,
        explanation: "This is a test candidate.",
        unresolvedDetails: [],
        ambiguityForReview: null,
        requiresHumanReview: false,
        sourceReferenceCheck: {
          quotation: "exact_match",
          positions: "matches_quote",
        },
      },
    ],
    analysisOutput: {
      version: 1,
      projectBrief: {
        objective: {
          text: "password: fake-password-value",
          statementNature: "fact",
          sourceReferences,
          requiresHumanReview: false,
        },
        scope: null,
        targetUsers: [],
        keyCapabilities: [
          {
            text: `api key: ${fakeApiKey}`,
            statementNature: "interpretation",
            sourceReferences: [],
            requiresHumanReview: true,
          },
        ],
        constraints: [],
      },
      requirements: [
        {
          id: "requirement-1",
          candidateTemporaryId: "candidate-1",
          description: "Build a website.",
          category: "Functional",
          statementNature: "fact",
          sourceReferences,
          requiresHumanReview: false,
        },
      ],
      deliverables: [
        {
          id: "deliverable-1",
          candidateTemporaryId: "candidate-1",
          description: "A website.",
          sourceReferences,
          checklistState: "pending",
        },
      ],
      clarifications: [
        {
          id: "clarification-1",
          question: "Which users should the website support?",
          relatedRequirementIds: ["requirement-1"],
          sourceReferences: [],
          reason: `Session token: ${fakeSessionToken}; Cookie: ${fakeCookie}`,
        },
      ],
    },
  },
  reviewItems: [
    {
      temporaryId: "candidate-1",
      status: "pending",
      editedDescription: null,
    },
  ],
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("LatestAnalysisJsonPage", () => {
  it("shows loading state before rendering all four sections from the latest analysis", async () => {
    const fetchMock = vi.fn(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
      return jsonResponse({ analysis: savedAnalysis });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<LatestAnalysisJsonPage />);

    expect(
      screen.getByRole("status").textContent,
    ).toContain("Loading your latest saved analysis");
    expect(
      await screen.findByText("Complete analysisOutput JSON (version 1)"),
    ).toBeTruthy();
    expect(screen.getByText("Project Brief")).toBeTruthy();
    expect(screen.getByText("Classified Requirements")).toBeTruthy();
    expect(screen.getByText("Deliverables Checklist")).toBeTruthy();
    expect(screen.getByText("Clarification Questions")).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/analyses/latest",
      { credentials: "include" },
    );
  });

  it("shows an empty state when the account has no saved analysis", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ analysis: null })),
    );

    render(<LatestAnalysisJsonPage />);

    expect(
      await screen.findByText("No saved analysis was found for this account."),
    ).toBeTruthy();
  });

  it("shows an explicit message for legacy records without v1 output", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse({
          analysis: {
            ...savedAnalysis,
            extraction: { candidates: savedAnalysis.extraction.candidates },
          },
        }),
      ),
    );

    render(<LatestAnalysisJsonPage />);

    expect(
      (await screen.findAllByText(/no v1 analysis output/i)).length,
    ).toBeGreaterThan(1);
    expect(screen.getByText("Project Brief")).toBeTruthy();
    expect(screen.getByText("Classified Requirements")).toBeTruthy();
    expect(screen.getByText("Deliverables Checklist")).toBeTruthy();
    expect(screen.getByText("Clarification Questions")).toBeTruthy();
  });

  it("shows a safe retryable error state", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(
          { error: { code: "INTERNAL_SERVER_ERROR", message: "private detail" } },
          500,
        ),
      )
      .mockResolvedValueOnce(jsonResponse({ analysis: null }));
    vi.stubGlobal("fetch", fetchMock);

    render(<LatestAnalysisJsonPage />);

    expect((await screen.findByRole("alert")).textContent).toContain(
      "Analysis could not be loaded",
    );
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByText("No saved analysis was found for this account."),
    ).toBeTruthy();
    expect(document.body.textContent).not.toContain("private detail");
  });

  it("redacts secret-like values and omits original input and review data", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ analysis: savedAnalysis })),
    );

    render(<LatestAnalysisJsonPage />);
    await screen.findByText("Complete analysisOutput JSON (version 1)");

    const displayedText = document.body.textContent ?? "";
    expect(displayedText).not.toContain("private input");
    expect(displayedText).not.toContain("fake-password-value");
    expect(displayedText).not.toContain(fakeApiKey);
    expect(displayedText).not.toContain(fakeSessionToken);
    expect(displayedText).not.toContain(fakeCookie);
    expect(displayedText).toContain("[REDACTED]");
  });
});
