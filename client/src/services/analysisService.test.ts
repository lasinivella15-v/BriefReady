// @vitest-environment node

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  analyzeRequest,
  getAnalysisById,
  AnalysisRequestError,
  getAnalysisHistory,
  getRequirementRecordsForAnalysisIds,
  getRequirementRecordsForAnalyses,
  getLatestAnalysis,
  getRiskFindingDecision,
  getRiskFindingDecisionHistory,
  saveReviewItems,
  saveRiskFindingDecision,
  updateDeliverableChecklist,
  updateRequirementReviewStatus,
  updateRiskFindingReviewNote,
} from "./analysisService";
import type { PersistedAnalysisResponse } from "../types/analysis";
import type { RiskFindingV1 } from "../types/qualityReview";

const inputText =
  "  Users can reset a forgotten password by email securely.  ";
const responseBody: PersistedAnalysisResponse = {
  id: "00000000-0000-4000-8000-000000000001",
  createdAt: "2026-12-10T12:00:00.000Z",
  reviewRevision: "a".repeat(64),
  inputText,
  extraction: {
    candidates: [
      {
        temporaryId: "candidate-1",
        description: "Users can reset a forgotten password by email securely.",
        category: "Functional Requirement",
        statementNature: "Explicit Statement",
        sourceQuotation: "Users can reset a forgotten password by email securely.",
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
  const quotation =
    "Users can reset a forgotten password by email securely.";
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
        description: "Users can reset a forgotten password by email securely.",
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

function createRiskFinding(
  overrides: Partial<RiskFindingV1> = {},
): RiskFindingV1 {
  const quotation = "forgotten password";
  const startPosition = inputText.indexOf(quotation);
  return {
    id: "risk-password-reset",
    title: "Password-reset requests need a safe recovery path",
    explanation:
      "The password-reset flow should avoid exposing account access to unauthorized users.",
    sourceReferences: [
      {
        quotation,
        startPosition,
        endPosition: startPosition + quotation.length,
      },
    ],
    suggestedMitigations: [
      "Review the recovery flow with the project owner.",
    ],
    origin: "ai_generated",
    requiresHumanReview: true,
    ...overrides,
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

    await expect(analyzeRequest(inputText, "submission-key")).resolves.toEqual(
      responseBody,
    );
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledWith("/api/v1/analyses", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": "submission-key",
      },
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

  it("accepts vague-language findings with exact evidence and preserves older findings", async () => {
    const output = createAnalysisOutput();
    const quotation = "forgotten password";
    const startPosition = inputText.indexOf(quotation);
    const vagueFinding = {
      id: "quality-vague-language",
      kind: "vague_language" as const,
      summary: "The expected password-reset experience is unclear.",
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
    };
    const validBody = {
      ...responseBody,
      extraction: {
        ...responseBody.extraction,
        analysisOutput: output,
        qualityReview: { version: 1 as const, findings: [vagueFinding] },
      },
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse(validBody, 200)),
    );
    await expect(analyzeRequest(inputText)).resolves.toEqual(validBody);

    const legacyBody = {
      ...validBody,
      extraction: {
        ...validBody.extraction,
        qualityReview: {
          version: 1 as const,
          findings: [{ ...vagueFinding, kind: "potential_omission" as const }],
        },
      },
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse(legacyBody, 200)),
    );
    await expect(analyzeRequest(inputText)).resolves.toEqual(legacyBody);

    const invalidFindings = [
      { ...vagueFinding, sourceReferences: [] },
      {
        ...vagueFinding,
        sourceReferences: [
          { ...vagueFinding.sourceReferences[0], quotation: "not in request" },
        ],
      },
      {
        ...vagueFinding,
        sourceReferences: [
          {
            ...vagueFinding.sourceReferences[0],
            startPosition: startPosition + 1,
          },
        ],
      },
    ];
    for (const finding of invalidFindings) {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () =>
          jsonResponse(
            {
              ...validBody,
              extraction: {
                ...validBody.extraction,
                qualityReview: { version: 1, findings: [finding] },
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
    }
  });

  it("accepts vague-language findings and existing risks together", async () => {
    const output = createAnalysisOutput();
    const quotation = "forgotten password";
    const startPosition = inputText.indexOf(quotation);
    const vagueFinding = {
      id: "quality-vague-language",
      kind: "vague_language" as const,
      summary: "The expected password-reset experience is unclear.",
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
      relatedClarificationIds: ["clarification-1"],
      relatedSections: ["requirements" as const],
      requiresHumanReview: true as const,
    };
    const existingFinding = {
      ...vagueFinding,
      id: "quality-omission",
      kind: "potential_omission" as const,
      summary: "A possible requirement may be missing.",
    };
    const risk = createRiskFinding();
    const body = {
      ...responseBody,
      extraction: {
        ...responseBody.extraction,
        analysisOutput: output,
        qualityReview: {
          version: 1 as const,
          findings: [existingFinding, vagueFinding],
          risks: [risk],
        },
      },
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse(body, 200)),
    );

    await expect(analyzeRequest(inputText)).resolves.toEqual(body);
    expect(body.extraction.qualityReview.findings[0].kind).toBe(
      "potential_omission",
    );
    expect(body.extraction.qualityReview.findings[1].kind).toBe(
      "vague_language",
    );
    expect(body.extraction.qualityReview.risks[0].id).toBe(risk.id);
  });

  it("accepts legacy quality reports without the optional risks array", async () => {
    const body = {
      ...responseBody,
      extraction: {
        ...responseBody.extraction,
        analysisOutput: createAnalysisOutput(),
        qualityReview: { version: 1 as const, findings: [] },
      },
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse(body, 200)),
    );

    await expect(analyzeRequest(inputText)).resolves.toEqual(body);
  });

  it("rejects malformed or unknown risk fields", async () => {
    const output = createAnalysisOutput();
    const risk = createRiskFinding();
    const validReview = {
      version: 1,
      findings: [],
      risks: [risk],
    };
    const invalidReviews: unknown[] = [
      { ...validReview, risks: "not-an-array" },
      {
        ...validReview,
        risks: [{ ...risk, origin: "client_confirmed" }],
      },
      {
        ...validReview,
        risks: [
          {
            ...risk,
            sourceReferences: [
              { ...risk.sourceReferences[0], endPosition: inputText.length },
            ],
          },
        ],
      },
      { ...validReview, risks: [{ ...risk, suggestedMitigations: [] }] },
      { ...validReview, risks: [{ ...risk, unexpected: true }] },
      { ...validReview, unexpected: true },
    ];

    for (const qualityReview of invalidReviews) {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () =>
          jsonResponse(
            {
              ...responseBody,
              extraction: {
                ...responseBody.extraction,
                analysisOutput: output,
                qualityReview,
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
    }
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
      saveReviewItems(
        responseBody.id,
        reviewItems,
        responseBody.reviewRevision,
      ),
    ).resolves.toEqual({ ...responseBody, reviewItems });
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/v1/analyses/${responseBody.id}/review`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          expectedRevision: responseBody.reviewRevision,
          reviewItems,
        }),
        credentials: "include",
      },
    );
  });

  it("reports a stale review revision as a refreshable conflict", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({ error: { code: "REVIEW_CONFLICT" } }, 409),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      saveReviewItems(
        responseBody.id,
        responseBody.reviewItems,
        responseBody.reviewRevision,
      ),
    ).rejects.toMatchObject({
      code: "REVIEW_CONFLICT",
      status: 409,
      message:
        "This review changed elsewhere. Refresh the latest review state before trying again.",
    });
  });

  it("updates one requirement status while preserving the complete review set and notes", async () => {
    const initialReviewItems = [
      {
        temporaryId: "candidate-1",
        status: "pending" as const,
        editedDescription: "Edited description.",
        reviewNote: "Existing owner note.",
      },
    ];
    const updatedReviewItems = [
      {
        ...initialReviewItems[0],
        status: "accepted" as const,
      },
    ];
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(
          {
            ...responseBody,
            reviewItems: initialReviewItems,
          },
          200,
        ),
      )
      .mockResolvedValueOnce(
        jsonResponse(
          {
            ...responseBody,
            reviewRevision: "b".repeat(64),
            reviewItems: updatedReviewItems,
          },
          200,
        ),
      );
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      updateRequirementReviewStatus(
        responseBody.id,
        "candidate-1",
        "accepted",
      ),
    ).resolves.toBe("accepted");
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      `/api/v1/analyses/${responseBody.id}`,
      { credentials: "include" },
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      `/api/v1/analyses/${responseBody.id}/review`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          expectedRevision: responseBody.reviewRevision,
          reviewItems: updatedReviewItems,
        }),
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

  it("maps Gemini timeout responses to a friendly message", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse(
        {
          error: {
            code: "GEMINI_TIMEOUT",
            message: "Internal timeout details must not be shown.",
          },
        },
        504,
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(analyzeRequest(inputText, "submission-key")).rejects.toMatchObject({
      name: "AnalysisRequestError",
      code: "GEMINI_TIMEOUT",
      status: 504,
      message: "The analysis took too long. Please try again.",
    });
  });

  it("maps upstream Gemini rate limits to a friendly message", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          error: {
            code: "AI_PROVIDER_RATE_LIMITED",
            message: "Internal provider quota details must not be shown.",
          },
        }),
        {
          status: 503,
          headers: {
            "content-type": "application/json",
            "Retry-After": "12",
          },
        },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(analyzeRequest(inputText, "submission-key")).rejects.toMatchObject({
      name: "AnalysisRequestError",
      code: "AI_PROVIDER_RATE_LIMITED",
      status: 503,
      retryAfterSeconds: 12,
      message:
        "The analysis service is temporarily rate-limited. Please try again later.",
    });
  });

  it("maps oversized request responses to a clear message", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse(
        {
          error: {
            code: "PAYLOAD_TOO_LARGE",
            message: "Request body exceeds the allowed size.",
          },
        },
        413,
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(analyzeRequest(inputText)).rejects.toMatchObject({
      name: "AnalysisRequestError",
      code: "PAYLOAD_TOO_LARGE",
      status: 413,
      message: "Your request is too large. Shorten it before trying again.",
    });
  });

  it("maps rate-limit responses and retains the Retry-After duration", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          error: {
            code: "ANALYSIS_RATE_LIMITED",
            message: "Internal rate-limit details must not be shown.",
          },
        }),
        {
          status: 429,
          headers: {
            "content-type": "application/json",
            "Retry-After": "42",
          },
        },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(analyzeRequest(inputText, "submission-key")).rejects.toMatchObject({
      name: "AnalysisRequestError",
      code: "ANALYSIS_RATE_LIMITED",
      status: 429,
      retryAfterSeconds: 42,
      message: "You have reached the analysis limit. Please try again in 42 seconds.",
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/analyses",
      expect.objectContaining({
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": "submission-key",
        },
      }),
    );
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

describe("getRequirementRecordsForAnalyses", () => {
  it("preserves requirement and review identifiers while associating each record with its analysis", async () => {
    const analysis = {
      ...responseBody,
      extraction: {
        ...responseBody.extraction,
        analysisOutput: createAnalysisOutput(),
      },
    };
    const fetchMock = vi.fn(async () => jsonResponse(analysis, 200));
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      getRequirementRecordsForAnalyses([
        {
          id: analysis.id,
          description: "Password reset flow",
          createdAt: analysis.createdAt,
          status: "needs_review",
          requirementCount: 1,
        },
      ]),
    ).resolves.toMatchObject([
      {
        analysisId: analysis.id,
        analysisDescription: "Password reset flow",
        requirement: {
          id: "requirement-1",
          candidateTemporaryId: "candidate-1",
        },
        reviewStatus: "pending",
      },
    ]);
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/v1/analyses/${analysis.id}`,
      { credentials: "include" },
    );
  });

  it("loads an explicitly selected analysis snapshot without re-querying history", async () => {
    const analysis = {
      ...responseBody,
      extraction: {
        ...responseBody.extraction,
        analysisOutput: createAnalysisOutput(),
      },
    };
    const fetchMock = vi.fn(async () => jsonResponse(analysis, 200));
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      getRequirementRecordsForAnalysisIds([analysis.id]),
    ).resolves.toMatchObject([
      {
        analysisId: analysis.id,
        analysisDescription: inputText.trim().slice(0, 160),
        analysisCreatedAt: analysis.createdAt,
        requirement: {
          id: "requirement-1",
          candidateTemporaryId: "candidate-1",
        },
        reviewStatus: "pending",
      },
    ]);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/v1/analyses/${analysis.id}`,
      { credentials: "include" },
    );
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

  describe("risk finding review API", () => {
    const analysisId = responseBody.id;
    const riskFindingId = "risk-payment-data";
    const occurredAt = "2026-12-10T12:30:00.000Z";
    const decision = {
      analysisId,
      riskFindingId,
      status: "accepted" as const,
      ownerNote: "Reviewed with the project owner.",
      updatedByUserId: "owner-user-1",
      updatedAt: occurredAt,
    };
    const event = {
      id: "event-1",
      analysisId,
      riskFindingId,
      actorUserId: "owner-user-1",
      occurredAt,
      beforeStatus: null,
      afterStatus: "accepted" as const,
      beforeOwnerNote: null,
      afterOwnerNote: "Reviewed with the project owner.",
    };
    const result = { decision, event };
    const riskReviewPath =
      `/api/v1/analyses/${analysisId}/quality-review/risks/${riskFindingId}/review`;

    it("retrieves the current decision, including an empty decision state", async () => {
      const fetchMock = vi.fn(async () => jsonResponse({ decision }, 200));
      vi.stubGlobal("fetch", fetchMock);

      await expect(
        getRiskFindingDecision(analysisId, riskFindingId),
      ).resolves.toEqual(decision);
      expect(fetchMock).toHaveBeenCalledWith(riskReviewPath, {
        credentials: "include",
      });

      vi.stubGlobal(
        "fetch",
        vi.fn(async () => jsonResponse({ decision: null }, 200)),
      );
      await expect(
        getRiskFindingDecision(analysisId, riskFindingId),
      ).resolves.toBeNull();
    });

    it.each([
      ["accepted", "accepted"],
      ["rejected", "rejected"],
      ["needs clarification", "needs_clarification"],
    ] as const)(
      "submits the %s status without client-controlled actor fields",
      async (_label, status) => {
        const fetchMock = vi.fn(async () => jsonResponse(result, 200));
        vi.stubGlobal("fetch", fetchMock);

        await expect(
          saveRiskFindingDecision(analysisId, riskFindingId, status),
        ).resolves.toEqual(result);
        expect(fetchMock).toHaveBeenCalledWith(riskReviewPath, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status }),
          credentials: "include",
        });
      },
    );

    it("sends optional notes on decision updates and supports clearing notes", async () => {
      const fetchMock = vi.fn(async () => jsonResponse(result, 200));
      vi.stubGlobal("fetch", fetchMock);

      await saveRiskFindingDecision(
        analysisId,
        riskFindingId,
        "accepted",
        "Owner note.",
      );
      expect(fetchMock).toHaveBeenCalledWith(riskReviewPath, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "accepted", ownerNote: "Owner note." }),
        credentials: "include",
      });

      await updateRiskFindingReviewNote(analysisId, riskFindingId, null);
      expect(fetchMock).toHaveBeenLastCalledWith(`${riskReviewPath}/note`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ownerNote: null }),
        credentials: "include",
      });
    });

    it("loads paginated history using an encoded cursor", async () => {
      const cursor = "cursor+one/value";
      const history = {
        analysisId,
        riskFindingId,
        events: [event],
        pagination: {
          limit: 20,
          hasMore: true,
          nextCursor: "next-cursor",
        },
      };
      const fetchMock = vi.fn(async () => jsonResponse(history, 200));
      vi.stubGlobal("fetch", fetchMock);

      await expect(
        getRiskFindingDecisionHistory(
          analysisId,
          riskFindingId,
          20,
          cursor,
        ),
      ).resolves.toEqual(history);
      expect(fetchMock).toHaveBeenCalledWith(
        `${riskReviewPath}/history?limit=20&cursor=cursor%2Bone%2Fvalue`,
        { credentials: "include" },
      );
    });

    it("rejects malformed or cross-finding API responses", async () => {
      const fetchMock = vi.fn(async () =>
        jsonResponse(
          {
            ...result,
            decision: { ...decision, riskFindingId: "another-risk" },
          },
          200,
        ),
      );
      vi.stubGlobal("fetch", fetchMock);

      await expect(
        saveRiskFindingDecision(
          analysisId,
          riskFindingId,
          "accepted",
        ),
      ).rejects.toMatchObject({ code: "INVALID_RESPONSE", status: 200 });
    });

    it("preserves stale-finding conflicts as actionable errors", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () =>
          jsonResponse(
            { error: { code: "STALE_RISK_FINDING_REVIEW" } },
            409,
          ),
        ),
      );

      await expect(
        saveRiskFindingDecision(
          analysisId,
          riskFindingId,
          "rejected",
        ),
      ).rejects.toMatchObject({
        code: "STALE_RISK_FINDING_REVIEW",
        status: 409,
        message: expect.stringContaining("finding has changed"),
      });
    });
  });
});
