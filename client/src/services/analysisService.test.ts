// @vitest-environment node

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  analyzeRequest,
  getAnalysisById,
  AnalysisRequestError,
  getAnalysisHistory,
  getLatestAnalysis,
  saveReviewItems,
  updateDeliverableChecklist,
} from "./analysisService";
import type { PersistedAnalysisResponse } from "../types/analysis";

const inputText = "  Users can reset a forgotten password by email.  ";
const responseBody: PersistedAnalysisResponse = {
  id: "00000000-0000-4000-8000-000000000001",
  createdAt: "2026-12-10T12:00:00.000Z",
  inputText,
  extraction: {
    candidates: [
      {
        temporaryId: "candidate-1",
        description: "Users can reset a forgotten password by email.",
        category: "Functional Requirement",
        statementNature: "Explicit Statement",
        sourceQuotation: "Users can reset a forgotten password by email.",
        startPosition: 2,
        endPosition: inputText.length - 2,
        explanation: "The request explicitly asks for password reset by email.",
        unresolvedDetails: [],
        ambiguityForReview: null,
        requiresHumanReview: false,
        sourceReferenceCheck: {
          quotation: "exact_match",
          positions: "matches_quote",
        },
      },
    ],
  },
  reviewItems: [
    {
      temporaryId: "candidate-1",
      status: "pending",
      editedDescription: null,
    },
  ],
};

function createAnalysisOutput() {
  const quotation = "Users can reset a forgotten password by email.";
  const startPosition = inputText.indexOf(quotation);
  const sourceReferences = [
    {
      quotation,
      startPosition,
      endPosition: startPosition + quotation.length,
    },
  ];

  return {
    version: 1 as const,
    projectBrief: {
      objective: {
        text: "Users can reset a forgotten password.",
        statementNature: "fact" as const,
        sourceReferences,
        requiresHumanReview: false,
      },
      scope: null,
      targetUsers: [],
      keyCapabilities: [],
      constraints: [],
    },
    requirements: [
      {
        id: "requirement-1",
        candidateTemporaryId: "candidate-1",
        description: "Users can reset a forgotten password by email.",
        category: "Functional" as const,
        statementNature: "fact" as const,
        sourceReferences,
        requiresHumanReview: false,
      },
    ],
    deliverables: [
      {
        id: "deliverable-1",
        candidateTemporaryId: "candidate-1",
        description: "Password reset by email.",
        sourceReferences,
        checklistState: "pending" as const,
      },
    ],
    clarifications: [
      {
        id: "clarification-1",
        question: "Which email address should receive the reset link?",
        relatedRequirementIds: ["requirement-1"],
        sourceReferences: [],
        reason: "The request does not identify a destination address.",
      },
    ],
  };
}

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("analyzeRequest", () => {
  it("posts the original input and returns the backend response", async () => {
    const fetchMock = vi.fn(async () => jsonResponse(responseBody, 200));
    vi.stubGlobal("fetch", fetchMock);

    await expect(analyzeRequest(inputText)).resolves.toEqual(responseBody);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledWith("/api/v1/analyses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ inputText }),
      credentials: "include",
    });
  });

  it("accepts additive versioned output without changing candidate identifiers", async () => {
    const output = createAnalysisOutput();
    const quotation = "forgotten password";
    const startPosition = inputText.indexOf(quotation);
    const qualityReview = {
      version: 1 as const,
      findings: [
        {
          id: "quality-1",
          kind: "potential_omission" as const,
          summary: "A possible requirement may be missing.",
          sourceReferences: [
            {
              quotation,
              startPosition,
              endPosition: startPosition + quotation.length,
            },
          ],
          relatedCandidateTemporaryIds: ["candidate-1"],
          relatedRequirementIds: ["requirement-1"],
          relatedDeliverableIds: [],
          relatedClarificationIds: [],
          relatedSections: ["requirements" as const],
          requiresHumanReview: true as const,
        },
      ],
    };
    const body = {
      ...responseBody,
      extraction: {
        ...responseBody.extraction,
        analysisOutput: output,
        qualityReview,
      },
    };
    const fetchMock = vi.fn(async () => jsonResponse(body, 200));
    vi.stubGlobal("fetch", fetchMock);

    await expect(analyzeRequest(inputText)).resolves.toEqual(body);
    expect(body.inputText).toBe(inputText);
    expect(body.extraction.candidates[0].temporaryId).toBe("candidate-1");
    expect(body.reviewItems[0].temporaryId).toBe("candidate-1");
    expect(body.extraction.qualityReview.findings[0].requiresHumanReview).toBe(
      true,
    );
  });

  it("rejects ungrounded quality findings and does not allow reports on legacy records", async () => {
    const output = createAnalysisOutput();
    const validFinding = {
      id: "quality-1",
      kind: "potential_omission",
      summary: "A possible requirement may be missing.",
      sourceReferences: [
        {
          quotation: "forgotten password",
          startPosition: inputText.indexOf("forgotten password"),
          endPosition:
            inputText.indexOf("forgotten password") +
            "forgotten password".length,
        },
      ],
      relatedCandidateTemporaryIds: ["candidate-1"],
      relatedRequirementIds: ["requirement-1"],
      relatedDeliverableIds: [],
      relatedClarificationIds: [],
      relatedSections: ["requirements"],
      requiresHumanReview: true,
    };
    const invalidReports = [
      {
        version: 1,
        findings: [
          {
            ...validFinding,
            requiresHumanReview: false,
          },
        ],
      },
      {
        version: 1,
        findings: [
          {
            ...validFinding,
            relatedRequirementIds: ["missing-requirement"],
          },
        ],
      },
      {
        version: 1,
        findings: [
          {
            ...validFinding,
            sourceReferences: [
              {
                ...validFinding.sourceReferences[0],
                quotation: "not present in the request",
              },
            ],
          },
        ],
      },
    ];

    for (const qualityReview of invalidReports) {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () =>
          jsonResponse(
            {
              ...responseBody,
              extraction: { candidates: responseBody.extraction.candidates, analysisOutput: output, qualityReview },
            },
            200,
          ),
        ),
      );
      await expect(analyzeRequest(inputText)).rejects.toMatchObject({
        code: "INVALID_RESPONSE",
        status: 200,
      });
    }

    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse(
          {
            ...responseBody,
            extraction: {
              candidates: responseBody.extraction.candidates,
              qualityReview: { version: 1, findings: [] },
            },
          },
          200,
        ),
      ),
    );
    await expect(analyzeRequest(inputText)).rejects.toMatchObject({
      code: "INVALID_RESPONSE",
      status: 200,
    });
  });

  it("rejects incomplete or ungrounded versioned output at runtime", async () => {
    const invalidOutputs: unknown[] = [];
    const validOutput = createAnalysisOutput();
    const incompleteOutput = {
      ...validOutput,
      projectBrief: Object.fromEntries(
        Object.entries(validOutput.projectBrief).filter(
          ([key]) => key !== "scope",
        ),
      ),
    };
    invalidOutputs.push(incompleteOutput);

    const ungroundedOutput = createAnalysisOutput();
    ungroundedOutput.requirements[0].sourceReferences[0].quotation =
      "A quotation absent from the source.";
    invalidOutputs.push(ungroundedOutput);

    const unlinkedOutput = createAnalysisOutput();
    unlinkedOutput.requirements[0].candidateTemporaryId = "missing-candidate";
    invalidOutputs.push(unlinkedOutput);

    for (const analysisOutput of invalidOutputs) {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () =>
          jsonResponse(
            {
              ...responseBody,
              extraction: { ...responseBody.extraction, analysisOutput },
            },
            200,
          ),
        ),
      );

      await expect(analyzeRequest(inputText)).rejects.toMatchObject({
        code: "INVALID_RESPONSE",
        status: 200,
      });
    }
  });

  it("restores the latest saved analysis without submitting an analysis request", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({ analysis: responseBody }, 200),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(getLatestAnalysis()).resolves.toEqual(responseBody);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/analyses/latest",
      { credentials: "include" },
    );
  });

  it("saves review statuses and edited candidate text through the review API", async () => {
    const reviewItems = [
      {
        temporaryId: "candidate-1",
        status: "accepted" as const,
        editedDescription: "Users can reset their passwords by email.",
      },
    ];
    const fetchMock = vi.fn(async () =>
      jsonResponse({ ...responseBody, reviewItems }, 200),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      saveReviewItems(responseBody.id, reviewItems),
    ).resolves.toEqual({ ...responseBody, reviewItems });
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/v1/analyses/${responseBody.id}/review`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reviewItems }),
        credentials: "include",
      },
    );
  });

  it("maps backend failures to friendly messages without exposing diagnostics", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse(
        {
          error: {
            code: "GEMINI_REQUEST_FAILED",
            message: "Internal provider details must not be shown.",
            diagnostic: {
              providerCode: "INVALID_ARGUMENT",
              providerStatus: 400,
            },
          },
        },
        502,
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(analyzeRequest(inputText)).rejects.toMatchObject({
      name: "AnalysisRequestError",
      code: "GEMINI_REQUEST_FAILED",
      status: 502,
      message:
        "BriefReady couldn't complete the analysis right now. Please try again.",
    });
  });

  it("converts network and malformed-success responses into safe errors", async () => {
    const networkFailure = vi.fn(async () => {
      throw new TypeError("private network detail");
    });
    vi.stubGlobal("fetch", networkFailure);

    await expect(analyzeRequest(inputText)).rejects.toEqual(
      expect.objectContaining({
        name: "AnalysisRequestError",
        code: "NETWORK_ERROR",
        message:
          "Could not connect to BriefReady. Check your connection and try again.",
      }),
    );

    const malformedSuccess = vi.fn(async () =>
      jsonResponse({ inputText: "rewritten", extraction: { candidates: [] } }, 200),
    );
    vi.stubGlobal("fetch", malformedSuccess);

    await expect(analyzeRequest(inputText)).rejects.toEqual(
      expect.objectContaining({
        name: "AnalysisRequestError",
        code: "INVALID_RESPONSE",
        message: "BriefReady received an unexpected response. Please try again.",
      }),
    );
  });

  it("exposes only the safe message on request errors", () => {
    const error = new AnalysisRequestError("Safe message.", "API_ERROR", 400);

    expect(error.message).toBe("Safe message.");
    expect(error.code).toBe("API_ERROR");
    expect(error.status).toBe(400);
  });
});

describe("getAnalysisById", () => {
  it("retrieves a saved analysis with the authenticated detail endpoint", async () => {
    const fetchMock = vi.fn(async () => jsonResponse(responseBody, 200));
    vi.stubGlobal("fetch", fetchMock);

    await expect(getAnalysisById(responseBody.id)).resolves.toEqual(responseBody);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/v1/analyses/${responseBody.id}`,
      { credentials: "include" },
    );
  });

  describe("updateDeliverableChecklist", () => {
    it("updates one deliverable through the authenticated checklist endpoint", async () => {
      const output = createAnalysisOutput();
      const updatedAnalysis = {
        ...responseBody,
        extraction: {
          ...responseBody.extraction,
          analysisOutput: {
            ...output,
            deliverables: output.deliverables.map((deliverable) => ({
              ...deliverable,
              checklistState: "complete" as const,
            })),
          },
        },
      };
      const fetchMock = vi.fn(async (_path: string, init?: RequestInit) => {
        expect(init?.method).toBe("PATCH");
        const requestBody = JSON.parse(String(init?.body));
        expect(requestBody).toEqual({ checklistState: "complete" });
        return jsonResponse(updatedAnalysis, 200);
      });
      vi.stubGlobal("fetch", fetchMock);

      await expect(
        updateDeliverableChecklist(
          responseBody.id,
          "deliverable-1",
          "complete",
        ),
      ).resolves.toEqual(updatedAnalysis);
      expect(fetchMock).toHaveBeenCalledWith(
        `/api/v1/analyses/${responseBody.id}/deliverables/deliverable-1`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ checklistState: "complete" }),
          credentials: "include",
        },
      );
    });

    it("rejects a response that omits the requested deliverable", async () => {
      const body = {
        ...responseBody,
        extraction: {
          ...responseBody.extraction,
          analysisOutput: createAnalysisOutput(),
        },
      };
      vi.stubGlobal("fetch", vi.fn(async () => jsonResponse(body, 200)));

      await expect(
        updateDeliverableChecklist(
          responseBody.id,
          "missing-deliverable",
          "complete",
        ),
      ).rejects.toMatchObject({ code: "INVALID_RESPONSE", status: 200 });
    });
  });

  it("preserves the owner-scoped not-found response", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse(
        { error: { code: "ANALYSIS_NOT_FOUND" } },
        404,
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(getAnalysisById(responseBody.id)).rejects.toMatchObject({
      code: "ANALYSIS_NOT_FOUND",
      status: 404,
    });
  });
});

describe("getAnalysisHistory", () => {
  const historyPage = {
    analyses: [
      {
        id: "00000000-0000-4000-8000-000000000001",
        description: "A bakery website request.",
        createdAt: "2026-12-10T12:00:00.000Z",
        status: "needs_review" as const,
        requirementCount: 4,
      },
    ],
    pagination: {
      limit: 10,
      offset: 20,
      total: 25,
      hasMore: false,
    },
  };

  it("requests a user history page with credentials and returns the typed page", async () => {
    const fetchMock = vi.fn(async () => jsonResponse(historyPage, 200));
    vi.stubGlobal("fetch", fetchMock);

    await expect(getAnalysisHistory(10, 20)).resolves.toEqual(historyPage);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/analyses?limit=10&offset=20",
      { credentials: "include" },
    );
  });

  it("sends optional history search, status, and sort filters", async () => {
    const fetchMock = vi.fn(async () => jsonResponse(historyPage, 200));
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      getAnalysisHistory(10, 0, {
        search: "bakery & cafe",
        status: "needs_review",
        sort: "title_asc",
      }),
    ).resolves.toEqual(historyPage);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/analyses?limit=10&offset=0&search=bakery+%26+cafe&status=needs_review&sort=title_asc",
      { credentials: "include" },
    );
  });

  it("rejects malformed history responses", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse(
        {
          ...historyPage,
          analyses: [{ ...historyPage.analyses[0], status: "unknown" }],
        },
        200,
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(getAnalysisHistory()).rejects.toMatchObject({
      code: "INVALID_RESPONSE",
      status: 200,
    });
  });
});
