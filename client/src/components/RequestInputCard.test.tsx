import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AnalysisRequestError,
  analyzeRequest,
  getAnalysisById,
  getLatestAnalysis,
  saveReviewItems,
  getReviewHistory,
} from "../services/analysisService";
import type { PersistedAnalysisResponse } from "../types/analysis";
import type { AnalysisOutputV1 } from "../types/analysisOutput";
import type { AnalysisQualityReviewV1 } from "../types/qualityReview";
import RequestInputCard from "./RequestInputCard";

vi.mock("../services/analysisService", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../services/analysisService")>();
  return {
    ...actual,
    analyzeRequest: vi.fn(),
    getAnalysisById: vi.fn(),
    getLatestAnalysis: vi.fn(),
    saveReviewItems: vi.fn(),
    getReviewHistory: vi.fn(),
  };
});

const mockedAnalyzeRequest = vi.mocked(analyzeRequest);
const mockedGetAnalysisById = vi.mocked(getAnalysisById);
const mockedGetLatestAnalysis = vi.mocked(getLatestAnalysis);
const mockedSaveReviewItems = vi.mocked(saveReviewItems);
const mockedGetReviewHistory = vi.mocked(getReviewHistory);
const inputText = "  Users can reset a forgotten password by email.  ";
const analysisResponse: PersistedAnalysisResponse = {
  id: "00000000-0000-4000-8000-000000000001",
  createdAt: "2026-12-10T12:00:00.000Z",
  reviewRevision: "a".repeat(64),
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
      {
        temporaryId: "gap-1",
        description: "Confirm the festival launch date.",
        category: "Potential Information Gap",
        statementNature: "Information Gap",
        sourceQuotation: null,
        startPosition: null,
        endPosition: null,
        explanation: "The request does not provide a specific date.",
        unresolvedDetails: [],
        ambiguityForReview: null,
        requiresHumanReview: true,
        sourceReferenceCheck: {
          quotation: "not_provided",
          positions: "not_provided",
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
    {
      temporaryId: "gap-1",
      status: "pending",
      editedDescription: null,
    },
  ],
};

function createAnalysisOutput(): AnalysisOutputV1 {
  const quotation = "reset a forgotten password by email";
  const startPosition = inputText.indexOf(quotation);
  const sourceReferences = [
    {
      quotation,
      startPosition,
      endPosition: startPosition + quotation.length,
    },
  ];

  return {
    version: 1,
    projectBrief: {
      objective: null,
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
        category: "Functional",
        statementNature: "fact",
        sourceReferences,
        requiresHumanReview: false,
      },
    ],
    deliverables: [],
    clarifications: [],
  };
}

function createAnalysisWithQualityReview(
  qualityReview?: AnalysisQualityReviewV1,
): PersistedAnalysisResponse {
  return {
    ...analysisResponse,
    extraction: {
      ...analysisResponse.extraction,
      analysisOutput: createAnalysisOutput(),
      ...(qualityReview ? { qualityReview } : {}),
    },
  };
}

function createQualityReview(): AnalysisQualityReviewV1 {
  const quotation = "forgotten password";
  const startPosition = inputText.indexOf(quotation);
  return {
    version: 1,
    findings: [
      {
        id: "quality-1",
        kind: "potential_omission",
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
        relatedSections: ["requirements"],
        requiresHumanReview: true,
      },
    ],
  };
}

beforeEach(() => {
  mockedAnalyzeRequest.mockReset();
  mockedGetAnalysisById.mockReset();
  mockedGetLatestAnalysis.mockReset().mockResolvedValue(null);
  mockedSaveReviewItems.mockReset().mockImplementation(
    async (analysisId, reviewItems) => ({
      ...analysisResponse,
      id: analysisId,
      reviewItems,
    }),
  );
  mockedGetReviewHistory.mockReset().mockResolvedValue({
    analysisId: analysisResponse.id,
    events: [],
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("RequestInputCard analysis submission", () => {
  it("keeps local validation and does not send an empty request", async () => {
    render(<RequestInputCard />);

    await waitFor(() => {
      expect(
        (screen.getByRole("button", {
          name: /analyse request/i,
        }) as HTMLButtonElement).disabled,
      ).toBe(false);
    });

    fireEvent.click(screen.getByRole("button", { name: /analyse request/i }));
    expect(
      screen.getByRole("alert").textContent,
    ).toBe("Paste a client request before continuing.");
    expect(mockedAnalyzeRequest).not.toHaveBeenCalled();
  });

  it("shows loading, prevents duplicate submission, and displays results", async () => {
    let resolveAnalysis: (response: PersistedAnalysisResponse) => void = () => {};
    mockedAnalyzeRequest.mockReturnValue(
      new Promise((resolve) => {
        resolveAnalysis = resolve;
      }),
    );

    const { container } = render(<RequestInputCard />);
    await waitFor(() => {
      expect(
        (screen.getByRole("button", {
          name: /analyse request/i,
        }) as HTMLButtonElement).disabled,
      ).toBe(false);
    });
    const textarea = screen.getByLabelText("Client request") as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: inputText } });
    fireEvent.click(screen.getByRole("button", { name: /analyse request/i }));

    const loadingButton = screen.getByRole("button", { name: /analysing/i });
    expect((loadingButton as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole("status").textContent).toContain(
      "Sending your request to BriefReady for analysis",
    );
    expect(mockedAnalyzeRequest).toHaveBeenCalledOnce();
    expect(mockedAnalyzeRequest).toHaveBeenCalledWith(
      inputText,
      expect.any(String),
    );

    const form = container.querySelector("form");
    expect(form).not.toBeNull();
    if (form) {
      fireEvent.submit(form);
    }
    expect(mockedAnalyzeRequest).toHaveBeenCalledOnce();

    await act(async () => {
      resolveAnalysis(analysisResponse);
    });

    expect(screen.getByRole("status").textContent).toContain(
      "Analysis complete. 2 candidate requirements ready for review.",
    );
    expect(
      screen.getByRole("heading", {
        name: "Extracted requirement candidates",
      }),
    ).toBeTruthy();
    expect(
      screen.getAllByText(
        analysisResponse.extraction.candidates[0].description,
      ).length,
    ).toBeGreaterThan(0);
    expect(textarea.value).toBe(inputText);

    expect(
      screen.getByRole("heading", { name: "Potential Information Gaps" }),
    ).toBeTruthy();
    expect(
      screen.getByText(/quality report is not available/i),
    ).toBeTruthy();

    const requirementDescription = screen
      .getAllByText(analysisResponse.extraction.candidates[0].description)
      .find((element) => element.tagName === "P");
    const requirementCard = requirementDescription?.closest("li");
    expect(requirementCard?.getAttribute("data-review-status")).toBe("pending");
    if (!requirementCard) {
      throw new Error("Requirement review card was not rendered.");
    }
    const informationGapCard = screen
      .getByText(analysisResponse.extraction.candidates[1].description)
      .closest("li");
    if (!informationGapCard) {
      throw new Error("Information gap review card was not rendered.");
    }

    fireEvent.click(
      within(requirementCard).getByRole("button", { name: "Edit" }),
    );
    fireEvent.change(
      within(requirementCard).getByRole("textbox", {
        name: "Edit candidate description",
      }),
      { target: { value: "Customers can reset passwords by email." } },
    );
    fireEvent.click(
      within(requirementCard).getByRole("button", { name: "Save changes" }),
    );
    expect(
      within(requirementCard).getByText(/Customers can reset passwords by email\./),
    ).toBeTruthy();
    await screen.findByText("Review changes saved.");
    await waitFor(() => {
      expect(
        (within(requirementCard).getByRole("button", {
          name: "Accept",
        }) as HTMLButtonElement).disabled,
      ).toBe(false);
    });

    fireEvent.click(
      within(requirementCard).getByRole("button", { name: "Accept" }),
    );
    await waitFor(() => {
      expect(
        (within(informationGapCard).getByRole("button", {
          name: "Reject",
        }) as HTMLButtonElement).disabled,
      ).toBe(false);
    });
    expect(requirementCard.getAttribute("data-review-status")).toBe("accepted");
    expect(within(requirementCard).getByText("Accepted")).toBeTruthy();

    fireEvent.click(
      within(informationGapCard).getByRole("button", { name: "Reject" }),
    );
    expect(informationGapCard.getAttribute("data-review-status")).toBe(
      "rejected",
    );
    expect(within(informationGapCard).getByText("Rejected")).toBeTruthy();
    await screen.findByText("Review changes saved.");
    expect(mockedSaveReviewItems).toHaveBeenCalledTimes(3);
  });

  it("refreshes the saved review after a stale update conflict", async () => {
    mockedGetLatestAnalysis.mockResolvedValue(analysisResponse);
    mockedGetAnalysisById.mockResolvedValue(analysisResponse);
    mockedSaveReviewItems.mockRejectedValue(
      new AnalysisRequestError(
        "This review changed elsewhere. Refresh the latest review state before trying again.",
        "REVIEW_CONFLICT",
        409,
      ),
    );
    render(<RequestInputCard />);

    await screen.findByText("Restored your previous analysis and review decisions.");
    const requirementCard = document.querySelector<HTMLElement>(
      "[data-review-status]",
    );
    expect(requirementCard).toBeTruthy();
    fireEvent.click(
      within(requirementCard!).getByRole("button", { name: "Accept" }),
    );

    expect((await screen.findByRole("alert")).textContent).toContain(
      "changed elsewhere",
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Refresh latest review state" }),
    );

    expect(await screen.findByText("Latest review state loaded.")).toBeTruthy();
    expect(mockedGetAnalysisById).toHaveBeenCalledWith(analysisResponse.id);
    expect(requirementCard?.getAttribute("data-review-status")).toBe("pending");
  });

  it("shows the AI quality report returned with an analysis", async () => {
    mockedAnalyzeRequest.mockResolvedValue(
      createAnalysisWithQualityReview(createQualityReview()),
    );

    render(<RequestInputCard />);
    await waitFor(() => {
      expect(
        (screen.getByRole("button", {
          name: /analyse request/i,
        }) as HTMLButtonElement).disabled,
      ).toBe(false);
    });
    fireEvent.change(screen.getByLabelText("Client request"), {
      target: { value: inputText },
    });
    fireEvent.click(screen.getByRole("button", { name: /analyse request/i }));

    const report = await screen.findByRole("region", {
      name: "AI Quality Report",
    });
    expect(
      within(report).getByText("Potentially missed requirement"),
    ).toBeTruthy();
    expect(
      within(report).getByText("A possible requirement may be missing."),
    ).toBeTruthy();
    expect(
      within(report).getByText("AI suggestion · Human review required"),
    ).toBeTruthy();
  });

  it("shows an explicit empty-report state", async () => {
    mockedAnalyzeRequest.mockResolvedValue(
      createAnalysisWithQualityReview({ version: 1, findings: [] }),
    );

    render(<RequestInputCard />);
    await waitFor(() => {
      expect(
        (screen.getByRole("button", {
          name: /analyse request/i,
        }) as HTMLButtonElement).disabled,
      ).toBe(false);
    });
    fireEvent.change(screen.getByLabelText("Client request"), {
      target: { value: inputText },
    });
    fireEvent.click(screen.getByRole("button", { name: /analyse request/i }));

    expect(
      await screen.findByText(/no potential issues were flagged/i),
    ).toBeTruthy();
  });

  it("shows an unavailable state when an analysis has no quality report", async () => {
    mockedAnalyzeRequest.mockResolvedValue(
      createAnalysisWithQualityReview(),
    );

    render(<RequestInputCard />);
    await waitFor(() => {
      expect(
        (screen.getByRole("button", {
          name: /analyse request/i,
        }) as HTMLButtonElement).disabled,
      ).toBe(false);
    });
    fireEvent.change(screen.getByLabelText("Client request"), {
      target: { value: inputText },
    });
    fireEvent.click(screen.getByRole("button", { name: /analyse request/i }));

    expect(
      await screen.findByText(/quality report is not available/i),
    ).toBeTruthy();
  });

  it("shows a safe server error and preserves the request", async () => {
    mockedAnalyzeRequest.mockRejectedValue(
      new AnalysisRequestError(
        "BriefReady couldn't complete the analysis right now. Please try again.",
        "GEMINI_REQUEST_FAILED",
        502,
      ),
    );

    render(<RequestInputCard />);
    await waitFor(() => {
      expect(
        (screen.getByRole("button", {
          name: /analyse request/i,
        }) as HTMLButtonElement).disabled,
      ).toBe(false);
    });
    const textarea = screen.getByLabelText("Client request") as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: inputText } });
    fireEvent.click(screen.getByRole("button", { name: /analyse request/i }));

    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toBe(
      "BriefReady couldn't complete the analysis right now. Please try again.",
    );
    expect(textarea.value).toBe(inputText);
    expect(textarea.getAttribute("aria-invalid")).toBe("false");
  });

  it("explains oversized requests and preserves the submitted input", async () => {
    mockedAnalyzeRequest.mockRejectedValue(
      new AnalysisRequestError(
        "Your request is too large. Shorten it before trying again.",
        "PAYLOAD_TOO_LARGE",
        413,
      ),
    );

    render(<RequestInputCard />);
    await waitFor(() => {
      expect(
        (screen.getByRole("button", {
          name: /analyse request/i,
        }) as HTMLButtonElement).disabled,
      ).toBe(false);
    });
    const textarea = screen.getByLabelText("Client request") as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: inputText } });
    fireEvent.click(screen.getByRole("button", { name: /analyse request/i }));

    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toBe(
      "Your request is too large. Shorten it before trying again.",
    );
    expect(textarea.value).toBe(inputText);
  });

  it("shows a rate-limit message and reuses the same key on retry", async () => {
    const randomUUID = vi
      .fn()
      .mockReturnValue("00000000-0000-4000-8000-000000000131");
    vi.stubGlobal("crypto", { randomUUID });
    mockedAnalyzeRequest
      .mockRejectedValueOnce(
        new AnalysisRequestError(
          "You have reached the analysis limit. Please try again in 30 seconds.",
          "ANALYSIS_RATE_LIMITED",
          429,
          30,
        ),
      )
      .mockResolvedValue(analysisResponse);

    render(<RequestInputCard />);
    await waitFor(() => {
      expect(
        (screen.getByRole("button", {
          name: /analyse request/i,
        }) as HTMLButtonElement).disabled,
      ).toBe(false);
    });
    const textarea = screen.getByLabelText("Client request") as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: inputText } });
    fireEvent.click(screen.getByRole("button", { name: /analyse request/i }));

    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain(
      "Please try again in 30 seconds.",
    );
    expect(textarea.value).toBe(inputText);

    fireEvent.click(screen.getByRole("button", { name: /analyse request/i }));
    await waitFor(() => {
      expect(mockedAnalyzeRequest).toHaveBeenCalledTimes(2);
    });
    expect(mockedAnalyzeRequest).toHaveBeenNthCalledWith(
      1,
      inputText,
      "00000000-0000-4000-8000-000000000131",
    );
    expect(mockedAnalyzeRequest).toHaveBeenNthCalledWith(
      2,
      inputText,
      "00000000-0000-4000-8000-000000000131",
    );
  });

  it("shows the upstream rate-limit message and reuses the same key on retry", async () => {
    const randomUUID = vi
      .fn()
      .mockReturnValue("00000000-0000-4000-8000-000000000132");
    vi.stubGlobal("crypto", { randomUUID });
    mockedAnalyzeRequest
      .mockRejectedValueOnce(
        new AnalysisRequestError(
          "The analysis service is temporarily rate-limited. Please try again later.",
          "AI_PROVIDER_RATE_LIMITED",
          503,
          12,
        ),
      )
      .mockResolvedValue(analysisResponse);

    render(<RequestInputCard />);
    await waitFor(() => {
      expect(
        (screen.getByRole("button", {
          name: /analyse request/i,
        }) as HTMLButtonElement).disabled,
      ).toBe(false);
    });
    const textarea = screen.getByLabelText("Client request") as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: inputText } });
    fireEvent.click(screen.getByRole("button", { name: /analyse request/i }));

    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toBe(
      "The analysis service is temporarily rate-limited. Please try again later.",
    );
    expect(textarea.value).toBe(inputText);

    fireEvent.click(screen.getByRole("button", { name: /analyse request/i }));
    await waitFor(() => {
      expect(mockedAnalyzeRequest).toHaveBeenCalledTimes(2);
    });
    expect(mockedAnalyzeRequest).toHaveBeenNthCalledWith(
      1,
      inputText,
      "00000000-0000-4000-8000-000000000132",
    );
    expect(mockedAnalyzeRequest).toHaveBeenNthCalledWith(
      2,
      inputText,
      "00000000-0000-4000-8000-000000000132",
    );
  });

  it("shows the Gemini timeout message and reuses the same key on retry", async () => {
    const idempotencyKey = "00000000-0000-4000-8000-000000000133";
    const regeneratedKey = "00000000-0000-4000-8000-000000000134";
    const randomUUID = vi
      .fn()
      .mockImplementation(() => regeneratedKey)
      .mockImplementationOnce(() => idempotencyKey);
    vi.stubGlobal("crypto", { randomUUID });
    mockedAnalyzeRequest
      .mockRejectedValueOnce(
        new AnalysisRequestError(
          "The analysis took too long. Please try again.",
          "GEMINI_TIMEOUT",
          504,
        ),
      )
      .mockResolvedValue(analysisResponse);

    render(<RequestInputCard />);
    await waitFor(() => {
      expect(
        (screen.getByRole("button", {
          name: /analyse request/i,
        }) as HTMLButtonElement).disabled,
      ).toBe(false);
    });
    const textarea = screen.getByLabelText("Client request") as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: inputText } });
    fireEvent.click(screen.getByRole("button", { name: /analyse request/i }));

    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toBe(
      "The analysis took too long. Please try again.",
    );
    expect(textarea.value).toBe(inputText);

    fireEvent.click(screen.getByRole("button", { name: /analyse request/i }));
    await waitFor(() => {
      expect(mockedAnalyzeRequest).toHaveBeenCalledTimes(2);
    });
    expect(mockedAnalyzeRequest).toHaveBeenNthCalledWith(
      1,
      inputText,
      idempotencyKey,
    );
    expect(mockedAnalyzeRequest).toHaveBeenNthCalledWith(
      2,
      inputText,
      idempotencyKey,
    );
    expect(randomUUID).toHaveBeenCalledTimes(1);
  });

  it("reuses the submission key after failure and rotates it on edits and success", async () => {
    const randomUUID = vi
      .fn()
      .mockReturnValueOnce("00000000-0000-4000-8000-000000000001")
      .mockReturnValueOnce("00000000-0000-4000-8000-000000000002")
      .mockReturnValueOnce("00000000-0000-4000-8000-000000000003");
    vi.stubGlobal("crypto", { randomUUID });
    mockedAnalyzeRequest
      .mockRejectedValueOnce(
        new AnalysisRequestError(
          "Could not connect to BriefReady. Check your connection and try again.",
          "NETWORK_ERROR",
          null,
        ),
      )
      .mockResolvedValue(analysisResponse);

    render(<RequestInputCard />);
    await waitFor(() => {
      expect(
        (screen.getByRole("button", {
          name: /analyse request/i,
        }) as HTMLButtonElement).disabled,
      ).toBe(false);
    });

    const textarea = screen.getByLabelText("Client request");
    fireEvent.change(textarea, { target: { value: inputText } });
    fireEvent.click(screen.getByRole("button", { name: /analyse request/i }));
    await screen.findByRole("alert");
    expect(mockedAnalyzeRequest).toHaveBeenNthCalledWith(
      1,
      inputText,
      "00000000-0000-4000-8000-000000000001",
    );

    fireEvent.click(screen.getByRole("button", { name: /analyse request/i }));
    await waitFor(() => {
      expect(mockedAnalyzeRequest).toHaveBeenCalledTimes(2);
    });
    expect(mockedAnalyzeRequest).toHaveBeenNthCalledWith(
      2,
      inputText,
      "00000000-0000-4000-8000-000000000001",
    );
    await waitFor(() => {
      expect(screen.getByRole("status").textContent).toContain(
        "Analysis complete.",
      );
    });

    fireEvent.click(screen.getByRole("button", { name: /analyse request/i }));
    await waitFor(() => {
      expect(mockedAnalyzeRequest).toHaveBeenCalledTimes(3);
    });
    expect(mockedAnalyzeRequest).toHaveBeenNthCalledWith(
      3,
      inputText,
      "00000000-0000-4000-8000-000000000002",
    );
    await waitFor(() => {
      expect(screen.getByRole("status").textContent).toContain(
        "Analysis complete.",
      );
    });

    const editedRequest = `${inputText} Please include a contact page.`;
    fireEvent.change(textarea, { target: { value: editedRequest } });
    fireEvent.click(screen.getByRole("button", { name: /analyse request/i }));
    await waitFor(() => {
      expect(mockedAnalyzeRequest).toHaveBeenCalledTimes(4);
    });
    expect(mockedAnalyzeRequest).toHaveBeenNthCalledWith(
      4,
      editedRequest,
      "00000000-0000-4000-8000-000000000003",
    );
    expect(randomUUID).toHaveBeenCalledTimes(3);
  });

  it("marks the request invalid when the API rejects its validation", async () => {
    mockedAnalyzeRequest.mockRejectedValue(
      new AnalysisRequestError(
        "Please check your request and try again.",
        "VALIDATION_ERROR",
        400,
      ),
    );

    render(<RequestInputCard />);
    await waitFor(() => {
      expect(
        (screen.getByRole("button", {
          name: /analyse request/i,
        }) as HTMLButtonElement).disabled,
      ).toBe(false);
    });
    const textarea = screen.getByLabelText("Client request") as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: inputText } });
    fireEvent.click(screen.getByRole("button", { name: /analyse request/i }));

    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(textarea.getAttribute("aria-invalid")).toBe("true");
    expect(textarea.getAttribute("aria-describedby")).toContain(
      "request-validation-message",
    );
  });

  it("restores saved analysis and review state without calling Gemini", async () => {
    mockedGetLatestAnalysis.mockResolvedValue({
      ...analysisResponse,
      reviewItems: [
        {
          temporaryId: "candidate-1",
          status: "accepted",
          editedDescription: "Users can reset their passwords by email.",
        },
        {
          temporaryId: "gap-1",
          status: "rejected",
          editedDescription: null,
        },
      ],
    });

    render(<RequestInputCard />);

    await screen.findByText(
      "Restored your previous analysis and review decisions.",
    );
    expect(
      (screen.getByLabelText("Client request") as HTMLTextAreaElement).value,
    ).toBe(inputText);
    expect(
      screen.getByText(/Users can reset their passwords by email\./),
    ).toBeTruthy();
    expect(screen.getByText("Accepted")).toBeTruthy();
    expect(screen.getByText("Rejected")).toBeTruthy();
    expect(mockedAnalyzeRequest).not.toHaveBeenCalled();
    expect(mockedSaveReviewItems).not.toHaveBeenCalled();
  });
});
