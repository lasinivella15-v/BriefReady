import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AnalysisRequestError,
  getAnalysisById,
  saveReviewItems,
  updateDeliverableChecklist,
  getReviewHistory,
  getClientInvitations,
  getClarificationResponses,
} from "../services/analysisService";
import type { PersistedAnalysisResponse } from "../types/analysis";
import type { AnalysisOutputV1 } from "../types/analysisOutput";
import type { AnalysisQualityReviewV1 } from "../types/qualityReview";
import { ThemeProvider, useTheme } from "../contexts/ThemeContext";
import SavedAnalysisPage from "./SavedAnalysisPage";

vi.mock("../services/analysisService", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../services/analysisService")>();
  return {
    ...actual,
    getAnalysisById: vi.fn(),
    saveReviewItems: vi.fn(),
    updateDeliverableChecklist: vi.fn(),
    getReviewHistory: vi.fn(),
    getClientInvitations: vi.fn(),
    getClarificationResponses: vi.fn(),
  };
});

const mockedGetAnalysisById = vi.mocked(getAnalysisById);
const mockedSaveReviewItems = vi.mocked(saveReviewItems);
const mockedUpdateDeliverableChecklist = vi.mocked(updateDeliverableChecklist);
const mockedGetReviewHistory = vi.mocked(getReviewHistory);
const mockedGetClientInvitations = vi.mocked(getClientInvitations);
const mockedGetClarificationResponses = vi.mocked(getClarificationResponses);
const analysis: PersistedAnalysisResponse = {
  id: "00000000-0000-4000-8000-000000000001",
  createdAt: "2026-12-10T12:00:00.000Z",
  reviewRevision: "a".repeat(64),
  inputText: "Customers can browse products and order online.",
  extraction: {
    candidates: [
      {
        temporaryId: "requirement-1",
        description: "Customers can browse products.",
        category: "Functional Requirement",
        statementNature: "Explicit Statement",
        sourceQuotation: "browse products",
        startPosition: 14,
        endPosition: 30,
        explanation: "The request describes product browsing.",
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
        description: "Confirm the order fulfilment process.",
        category: "Potential Information Gap",
        statementNature: "Information Gap",
        sourceQuotation: null,
        startPosition: null,
        endPosition: null,
        explanation: "No fulfilment details were provided.",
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
      temporaryId: "requirement-1",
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

mockedGetReviewHistory.mockResolvedValue({
  analysisId: analysis.id,
  events: [],
});
mockedGetClientInvitations.mockReset();
mockedGetClientInvitations.mockResolvedValue([]);
mockedGetClarificationResponses.mockReset();
mockedGetClarificationResponses.mockResolvedValue([]);
mockedGetClientInvitations.mockResolvedValue([]);
mockedGetClarificationResponses.mockResolvedValue([]);

function createAnalysisWithOutput(
  output: AnalysisOutputV1,
): PersistedAnalysisResponse {
  return {
    ...analysis,
    extraction: { ...analysis.extraction, analysisOutput: output },
  };
}

function createCompleteOutput(): AnalysisOutputV1 {
  const sourceReference = (quotation: string) => {
    const startPosition = analysis.inputText.indexOf(quotation);
    return {
      quotation,
      startPosition,
      endPosition: startPosition + quotation.length,
    };
  };

  return {
    version: 1,
    projectBrief: {
      objective: {
        text: "Customers can browse products.",
        statementNature: "fact",
        sourceReferences: [sourceReference("browse products")],
        requiresHumanReview: false,
      },
      scope: {
        text: "Online product browsing and ordering.",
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
        id: "output-requirement-1",
        candidateTemporaryId: "requirement-1",
        description: "Customers can browse products.",
        category: "Functional",
        statementNature: "fact",
        sourceReferences: [sourceReference("browse products")],
        requiresHumanReview: false,
      },
      {
        id: "output-requirement-2",
        candidateTemporaryId: "requirement-1",
        description: "The service works well on mobile devices.",
        category: "Non-functional",
        statementNature: "interpretation",
        sourceReferences: [],
        requiresHumanReview: true,
      },
    ],
    deliverables: [
      {
        id: "deliverable-pending",
        candidateTemporaryId: "requirement-1",
        description: "Product browsing.",
        sourceReferences: [sourceReference("browse products")],
        checklistState: "pending",
      },
      {
        id: "deliverable-complete",
        candidateTemporaryId: "requirement-1",
        description: "Online ordering.",
        sourceReferences: [sourceReference("order online")],
        checklistState: "complete",
      },
    ],
    clarifications: [
      {
        id: "clarification-1",
        question: "Which products should be available to order?",
        relatedRequirementIds: ["output-requirement-1"],
        sourceReferences: [sourceReference("order online")],
        reason: "The request does not define the product catalogue.",
      },
    ],
  };
}

function createQualityReview(): AnalysisQualityReviewV1 {
  const sourceReference = (quotation: string) => {
    const startPosition = analysis.inputText.indexOf(quotation);
    return {
      quotation,
      startPosition,
      endPosition: startPosition + quotation.length,
    };
  };
  return {
    version: 1,
    findings: [
      {
        id: "quality-omission",
        kind: "potential_omission",
        summary:
          "The request says customers can order online, but a matching classified requirement may be missing.",
        sourceReferences: [sourceReference("order online")],
        relatedCandidateTemporaryIds: [],
        relatedRequirementIds: [],
        relatedDeliverableIds: ["deliverable-complete"],
        relatedClarificationIds: [],
        relatedSections: ["requirements"],
        requiresHumanReview: true,
      },
      {
        id: "quality-conflict",
        kind: "potential_conflict",
        summary:
          "The statements about browsing and ordering may need review together.",
        sourceReferences: [
          sourceReference("browse products"),
          sourceReference("order online"),
        ],
        relatedCandidateTemporaryIds: ["requirement-1"],
        relatedRequirementIds: ["output-requirement-1"],
        relatedDeliverableIds: [],
        relatedClarificationIds: [],
        relatedSections: ["requirements"],
        requiresHumanReview: true,
      },
      {
        id: "quality-missing-information",
        kind: "missing_information",
        summary: "The product catalogue details remain unspecified.",
        sourceReferences: [sourceReference("order online")],
        relatedCandidateTemporaryIds: [],
        relatedRequirementIds: ["output-requirement-1"],
        relatedDeliverableIds: [],
        relatedClarificationIds: ["clarification-1"],
        relatedSections: ["requirements"],
        requiresHumanReview: true,
      },
      {
        id: "quality-section-mismatch",
        kind: "cross_section_inconsistency",
        summary:
          "The requirement and deliverable descriptions may not align.",
        sourceReferences: [
          sourceReference("browse products"),
          sourceReference("order online"),
        ],
        relatedCandidateTemporaryIds: ["requirement-1"],
        relatedRequirementIds: ["output-requirement-1"],
        relatedDeliverableIds: ["deliverable-pending"],
        relatedClarificationIds: [],
        relatedSections: ["requirements", "deliverables"],
        requiresHumanReview: true,
      },
    ],
  };
}

function ThemeToggleProbe() {
  const { theme, setTheme } = useTheme();
  return (
    <button
      type="button"
      onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
    >
      Switch theme
    </button>
  );
}

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  document.documentElement.dataset.theme = "dark";
  Reflect.deleteProperty(navigator, "clipboard");
  vi.restoreAllMocks();
  mockedGetAnalysisById.mockReset();
  mockedSaveReviewItems.mockReset();
  mockedUpdateDeliverableChecklist.mockReset();
  mockedGetReviewHistory.mockReset();
  mockedGetReviewHistory.mockResolvedValue({
    analysisId: analysis.id,
    events: [],
  });
  mockedGetClientInvitations.mockReset();
  mockedGetClientInvitations.mockResolvedValue([]);
  mockedGetClarificationResponses.mockReset();
  mockedGetClarificationResponses.mockResolvedValue([]);
});

describe("SavedAnalysisPage", () => {
  it("loads saved requirements and persists edits, acceptance, and rejection", async () => {
    mockedGetAnalysisById.mockResolvedValue(analysis);
    mockedSaveReviewItems.mockImplementation(async (_id, reviewItems) => ({
      ...analysis,
      reviewItems,
    }));

    render(<SavedAnalysisPage analysisId={analysis.id} />);

    expect(screen.getByRole("status").textContent).toContain(
      "Loading saved analysis",
    );
    expect(
      (await screen.findAllByText("Customers can browse products.")).length,
    ).toBeGreaterThan(0);
    expect(mockedGetAnalysisById).toHaveBeenCalledWith(analysis.id);
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Copy Project Brief" }),
    ).toBeNull();
    expect(screen.getByText("2 pending")).toBeTruthy();
    expect(
      screen.getByText(/quality report is not available/i),
    ).toBeTruthy();
    expect(
      screen.getByRole("progressbar", { name: "Review completion" }).getAttribute(
        "aria-valuenow",
      ),
    ).toBe("0");

    const findReviewCard = (description: string) =>
      screen
        .getAllByText(description)
        .map((element) => element.closest("li"))
        .find((element) => element?.hasAttribute("data-review-status"));
    const requirementCard = findReviewCard(
      "Customers can browse products.",
    );
    const gapCard = findReviewCard(
      "Confirm the order fulfilment process.",
    );
    if (!requirementCard || !gapCard) {
      throw new Error("Saved requirements were not rendered.");
    }

    fireEvent.click(within(requirementCard).getByRole("button", { name: "Edit" }));
    fireEvent.change(
      within(requirementCard).getByRole("textbox", {
        name: "Edit candidate description",
      }),
      { target: { value: "Customers can browse and search products." } },
    );
    fireEvent.click(
      within(requirementCard).getByRole("button", { name: "Save changes" }),
    );
    expect(
      await within(requirementCard).findByText(
        /Customers can browse and search products\./,
      ),
    ).toBeTruthy();
    await screen.findByText("Review changes saved.");
    expect(mockedSaveReviewItems).toHaveBeenLastCalledWith(
      analysis.id,
      [
        {
          temporaryId: "requirement-1",
          status: "pending",
          editedDescription: "Customers can browse and search products.",
        },
        {
          temporaryId: "gap-1",
          status: "pending",
          editedDescription: null,
        },
      ],
      analysis.reviewRevision,
    );

    fireEvent.click(
      within(requirementCard).getByRole("button", { name: "Accept" }),
    );
    await waitFor(() => {
      expect(requirementCard.getAttribute("data-review-status")).toBe("accepted");
    });
    expect(screen.getByText("1 accepted")).toBeTruthy();
    expect(
      screen.getByRole("progressbar", { name: "Review completion" }).getAttribute(
        "aria-valuenow",
      ),
    ).toBe("1");
    expect(mockedSaveReviewItems).toHaveBeenLastCalledWith(
      analysis.id,
      [
        {
          temporaryId: "requirement-1",
          status: "accepted",
          editedDescription: "Customers can browse and search products.",
        },
        {
          temporaryId: "gap-1",
          status: "pending",
          editedDescription: null,
        },
      ],
      analysis.reviewRevision,
    );

    fireEvent.change(
      within(requirementCard).getByRole("textbox", {
        name: "Review note (optional)",
      }),
      { target: { value: "The project owner changed their decision." } },
    );
    fireEvent.click(
      within(requirementCard).getByRole("button", { name: "Reject" }),
    );
    await waitFor(() => {
      expect(requirementCard.getAttribute("data-review-status")).toBe("rejected");
    });
    expect(mockedSaveReviewItems).toHaveBeenLastCalledWith(
      analysis.id,
      [
        {
          temporaryId: "requirement-1",
          status: "rejected",
          editedDescription: "Customers can browse and search products.",
          reviewNote: "The project owner changed their decision.",
        },
        {
          temporaryId: "gap-1",
          status: "pending",
          editedDescription: null,
        },
      ],
      analysis.reviewRevision,
    );

    fireEvent.click(
      within(requirementCard).getByRole("button", { name: "Accept" }),
    );
    await waitFor(() => {
      expect(requirementCard.getAttribute("data-review-status")).toBe("accepted");
    });
    expect(mockedSaveReviewItems).toHaveBeenLastCalledWith(
      analysis.id,
      [
        {
          temporaryId: "requirement-1",
          status: "accepted",
          editedDescription: "Customers can browse and search products.",
          reviewNote: "The project owner changed their decision.",
        },
        {
          temporaryId: "gap-1",
          status: "pending",
          editedDescription: null,
        },
      ],
      analysis.reviewRevision,
    );

    fireEvent.click(within(gapCard).getByRole("button", { name: "Reject" }));
    await waitFor(() => {
      expect(gapCard.getAttribute("data-review-status")).toBe("rejected");
    });
    expect(screen.getByText("1 rejected")).toBeTruthy();
    expect(
      screen.getByRole("progressbar", { name: "Review completion" }).getAttribute(
        "aria-valuenow",
      ),
    ).toBe("2");
    expect(mockedSaveReviewItems).toHaveBeenLastCalledWith(
      analysis.id,
      [
        {
          temporaryId: "requirement-1",
          status: "accepted",
          editedDescription: "Customers can browse and search products.",
          reviewNote: "The project owner changed their decision.",
        },
        {
          temporaryId: "gap-1",
          status: "rejected",
          editedDescription: null,
        },
      ],
      analysis.reviewRevision,
    );
  });

  it("shows a retryable load error", async () => {
    mockedGetAnalysisById
      .mockRejectedValueOnce(
        new AnalysisRequestError("Network unavailable.", "NETWORK_ERROR", null),
      )
      .mockResolvedValueOnce(analysis);

    render(<SavedAnalysisPage analysisId={analysis.id} />);

    expect(await screen.findByRole("alert")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(
      (await screen.findAllByText("Customers can browse products.")).length,
    ).toBeGreaterThan(0);
    expect(mockedGetAnalysisById).toHaveBeenCalledTimes(2);
  });

  it("restores the previous decision when reversing a status fails", async () => {
    const acceptedAnalysis = {
      ...analysis,
      reviewItems: [
        {
          temporaryId: "requirement-1",
          status: "accepted" as const,
          editedDescription: null,
          reviewNote: "Confirmed.",
        },
        {
          temporaryId: "gap-1",
          status: "pending" as const,
          editedDescription: null,
        },
      ],
    };
    mockedGetAnalysisById.mockResolvedValue(acceptedAnalysis);
    mockedSaveReviewItems.mockRejectedValue(
      new AnalysisRequestError(
        "Your review changes couldn't be saved. Please try again.",
        "API_ERROR",
        500,
      ),
    );
    render(<SavedAnalysisPage analysisId={analysis.id} />);

    const requirementCard = await screen
      .findAllByText("Customers can browse products.")
      .then((elements) =>
        elements
          .map((element) => element.closest("li"))
          .find((element) => element?.hasAttribute("data-review-status")),
      );
    if (!requirementCard) {
      throw new Error("Requirement review card was not rendered.");
    }
    expect(requirementCard.getAttribute("data-review-status")).toBe("accepted");

    fireEvent.click(
      within(requirementCard).getByRole("button", { name: "Reject" }),
    );

    expect(
      await screen.findByText(
        "Your review changes couldn't be saved. Please try again.",
      ),
    ).toBeTruthy();
    expect(requirementCard.getAttribute("data-review-status")).toBe("accepted");
  });

  it("shows not found when the owner-scoped API hides another user's analysis", async () => {
    mockedGetAnalysisById.mockRejectedValue(
      new AnalysisRequestError(
        "That saved analysis is no longer available.",
        "ANALYSIS_NOT_FOUND",
        404,
      ),
    );

    render(<SavedAnalysisPage analysisId={analysis.id} />);

    expect(
      await screen.findByRole("heading", { name: "Analysis not found" }),
    ).toBeTruthy();
    expect(
      screen.getByText(/may not be available to your account/i),
    ).toBeTruthy();
    expect(
      screen.queryByRole("heading", {
        name: "Extracted requirement candidates",
      }),
    ).toBeNull();
  });

  it("shows a retry option for network failures", async () => {
    mockedGetAnalysisById.mockRejectedValue(
      new AnalysisRequestError(
        "Could not connect to BriefReady. Check your connection and try again.",
        "NETWORK_ERROR",
        null,
      ),
    );

    render(<SavedAnalysisPage analysisId={analysis.id} />);

    expect((await screen.findByRole("alert")).textContent).toContain(
      "Could not connect to BriefReady. Check your connection and try again.",
    );
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  });

  it("offers a latest-state refresh after a review conflict", async () => {
    const refreshedAnalysis = {
      ...analysis,
      reviewRevision: "b".repeat(64),
      reviewItems: analysis.reviewItems.map((item) =>
        item.temporaryId === "requirement-1"
          ? { ...item, status: "rejected" as const }
          : item,
      ),
    };
    mockedGetAnalysisById
      .mockResolvedValueOnce(analysis)
      .mockResolvedValueOnce(refreshedAnalysis);
    mockedSaveReviewItems.mockRejectedValue(
      new AnalysisRequestError(
        "This review changed elsewhere. Refresh the latest review state before trying again.",
        "REVIEW_CONFLICT",
        409,
      ),
    );

    render(<SavedAnalysisPage analysisId={analysis.id} />);
    await waitFor(() => {
      expect(document.querySelector("[data-review-status]")).toBeTruthy();
    });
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

    await waitFor(() => {
      expect(mockedGetAnalysisById).toHaveBeenCalledTimes(2);
      expect(
        document
          .querySelector("[data-review-status]")
          ?.getAttribute("data-review-status"),
      ).toBe("rejected");
    });
  });

  it("renders all v1 sections with evidence, review indicators, checklist states, and linked questions", async () => {
    const analysisWithOutput = createAnalysisWithOutput(createCompleteOutput());
    mockedGetAnalysisById.mockResolvedValue(analysisWithOutput);
    mockedSaveReviewItems.mockImplementation(async (_id, reviewItems) => ({
      ...analysisWithOutput,
      reviewItems,
    }));

    render(<SavedAnalysisPage analysisId={analysis.id} />);

    expect(await screen.findByRole("region", { name: "Project brief" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "Classified requirements" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "Deliverables checklist" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "Clarification questions" })).toBeTruthy();
    expect(screen.getAllByText("Customers can browse products.").length).toBeGreaterThan(0);
    expect(screen.getByText(analysis.inputText)).toBeTruthy();
    expect(screen.getByText("“browse products”")).toBeTruthy();
    expect(screen.getAllByText("Fact").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Interpretation").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Needs human review").length).toBeGreaterThan(0);
    expect(
      screen.getByLabelText("Checklist state: pending"),
    ).toBeTruthy();
    expect(
      screen.getByLabelText("Checklist state: completed"),
    ).toBeTruthy();
    expect(screen.getByText("The request does not define the product catalogue.")).toBeTruthy();
    expect(screen.getByText("output-requirement-1")).toBeTruthy();

    const details = screen
      .getByText("Review extracted candidates")
      .closest("details");
    if (!details) {
      throw new Error("Candidate review disclosure was not rendered.");
    }
    const summary = within(details)
      .getByText("Review extracted candidates")
      .closest("summary");
    if (!summary) {
      throw new Error("Candidate review summary was not rendered.");
    }
    fireEvent.click(summary);
    const candidateCard = within(details)
      .getByText("Customers can browse products.")
      .closest("li");
    if (!candidateCard) {
      throw new Error("Candidate review card was not rendered.");
    }
    fireEvent.click(within(candidateCard).getByRole("button", { name: "Accept" }));
    await waitFor(() => {
      expect(candidateCard.getAttribute("data-review-status")).toBe("accepted");
    });
    expect(mockedSaveReviewItems).toHaveBeenLastCalledWith(
      analysis.id,
      [
        {
          temporaryId: "requirement-1",
          status: "accepted",
          editedDescription: null,
        },
        {
          temporaryId: "gap-1",
          status: "pending",
          editedDescription: null,
        },
      ],
      analysis.reviewRevision,
    );
  });

  it("renders quality suggestions with evidence, section links, and review warnings", async () => {
    const output = createCompleteOutput();
    const analysisWithQuality = {
      ...createAnalysisWithOutput(output),
      extraction: {
        ...createAnalysisWithOutput(output).extraction,
        qualityReview: createQualityReview(),
      },
    };
    mockedGetAnalysisById.mockResolvedValue(analysisWithQuality);

    render(<SavedAnalysisPage analysisId={analysis.id} />);

    const report = await screen.findByRole("region", {
      name: "AI Quality Report",
    });
    expect(
      within(report).getByText("Potentially missed requirement"),
    ).toBeTruthy();
    expect(
      within(report).getByText("Possible conflicting statements"),
    ).toBeTruthy();
    expect(within(report).getByText("Information to clarify")).toBeTruthy();
    expect(
      within(report).getByText("Possible section inconsistency"),
    ).toBeTruthy();
    expect(
      within(report).getAllByText("AI suggestion · Human review required"),
    ).toHaveLength(4);
    expect(
      within(report).getByText(/not client-confirmed facts/i),
    ).toBeTruthy();
    expect(
      within(report).getByText("The product catalogue details remain unspecified."),
    ).toBeTruthy();
    expect(
      within(report).getAllByText("Candidate: Customers can browse products.")
        .length,
    ).toBeGreaterThan(0);
    expect(report.textContent).toContain("order online");
    expect(
      within(report).getByText("Clarification: Which products should be available to order?"),
    ).toBeTruthy();
  });

  it("shows explicit empty states for empty v1 sections and brief fields", async () => {
    const output = createCompleteOutput();
    output.projectBrief.objective = null;
    output.projectBrief.scope = null;
    output.projectBrief.targetUsers = [];
    output.projectBrief.keyCapabilities = [];
    output.projectBrief.constraints = [];
    output.requirements = [];
    output.deliverables = [];
    output.clarifications = [];
    mockedGetAnalysisById.mockResolvedValue({
      ...createAnalysisWithOutput(output),
      extraction: {
        ...createAnalysisWithOutput(output).extraction,
        qualityReview: { version: 1, findings: [] },
      },
    });

    render(<SavedAnalysisPage analysisId={analysis.id} />);

    expect(
      await screen.findByText("No functional requirements found."),
    ).toBeTruthy();
    expect(screen.getByText("No non-functional requirements found.")).toBeTruthy();
    expect(screen.getByText("No supported deliverables were identified.")).toBeTruthy();
    expect(screen.getByText("No clarification questions were identified.")).toBeTruthy();
    expect(screen.getByText("No supported constraints identified.")).toBeTruthy();
    expect(screen.getAllByText("Not identified in the request.")).toHaveLength(2);
    expect(
      screen.getByText(/no potential issues were flagged/i),
    ).toBeTruthy();
  });

  it("keeps the v1 layout usable in both themes and includes responsive grid styles", async () => {
    const output = createCompleteOutput();
    const analysisWithOutput = createAnalysisWithOutput(output);
    analysisWithOutput.extraction.qualityReview = createQualityReview();
    mockedGetAnalysisById.mockResolvedValue(analysisWithOutput);

    render(
      <ThemeProvider>
        <ThemeToggleProbe />
        <SavedAnalysisPage analysisId={analysis.id} />
      </ThemeProvider>,
    );

    expect(await screen.findByText("Classified requirements")).toBeTruthy();
    expect(document.documentElement.dataset.theme).toBe("dark");
    const briefGrid = document.querySelector(".br-output-brief-grid");
    const requirementGrid = document.querySelector(
      ".br-output-requirement-grid",
    );
    expect(briefGrid?.className).toContain("sm:grid-cols-2");
    expect(briefGrid?.className).toContain("lg:grid-cols-3");
    expect(requirementGrid?.className).toContain("sm:grid-cols-2");
    expect(document.querySelector(".br-quality-report")).toBeTruthy();
    expect(
      screen.getByText("The request says customers can order online, but a matching classified requirement may be missing."),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Switch theme" }));
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(screen.getAllByText("Customers can browse products.").length).toBeGreaterThan(0);
    expect(
      screen.getByRole("checkbox", {
        name: "Mark Product browsing. complete",
      }),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Switch theme" }));
    expect(document.documentElement.dataset.theme).toBe("dark");
  });

  it("persists deliverable checkboxes independently and restores their saved states", async () => {
    let savedAnalysis = createAnalysisWithOutput(createCompleteOutput());
    mockedGetAnalysisById.mockImplementation(async () => savedAnalysis);
    mockedUpdateDeliverableChecklist.mockImplementation(
      async (_analysisId, deliverableId, checklistState) => {
        const output = savedAnalysis.extraction.analysisOutput;
        if (!output) {
          throw new Error("Test analysis is missing v1 output.");
        }
        savedAnalysis = {
          ...savedAnalysis,
          extraction: {
            ...savedAnalysis.extraction,
            analysisOutput: {
              ...output,
              deliverables: output.deliverables.map((deliverable) =>
                deliverable.id === deliverableId
                  ? { ...deliverable, checklistState }
                  : deliverable,
              ),
            },
          },
        };
        return savedAnalysis;
      },
    );

    const { unmount } = render(<SavedAnalysisPage analysisId={analysis.id} />);
    const productCheckbox = await screen.findByRole("checkbox", {
      name: "Mark Product browsing. complete",
    });
    const ordersCheckbox = screen.getByRole("checkbox", {
      name: "Mark Online ordering. complete",
    });
    expect((productCheckbox as HTMLInputElement).checked).toBe(false);
    expect((ordersCheckbox as HTMLInputElement).checked).toBe(true);

    fireEvent.click(productCheckbox);
    await waitFor(() => {
      expect((productCheckbox as HTMLInputElement).checked).toBe(true);
    });
    expect((ordersCheckbox as HTMLInputElement).checked).toBe(true);
    expect(mockedUpdateDeliverableChecklist).toHaveBeenLastCalledWith(
      analysis.id,
      "deliverable-pending",
      "complete",
    );

    fireEvent.click(ordersCheckbox);
    await waitFor(() => {
      expect((ordersCheckbox as HTMLInputElement).checked).toBe(false);
    });
    expect((productCheckbox as HTMLInputElement).checked).toBe(true);
    expect(mockedUpdateDeliverableChecklist).toHaveBeenLastCalledWith(
      analysis.id,
      "deliverable-complete",
      "pending",
    );

    unmount();
    render(<SavedAnalysisPage analysisId={analysis.id} />);
    const restoredProductCheckbox = await screen.findByRole("checkbox", {
      name: "Mark Product browsing. complete",
    });
    const restoredOrdersCheckbox = screen.getByRole("checkbox", {
      name: "Mark Online ordering. complete",
    });
    expect((restoredProductCheckbox as HTMLInputElement).checked).toBe(true);
    expect((restoredOrdersCheckbox as HTMLInputElement).checked).toBe(false);
  });

  it("keeps a deliverable unchecked and reports an error when saving fails", async () => {
    const analysisWithOutput = createAnalysisWithOutput(createCompleteOutput());
    mockedGetAnalysisById.mockResolvedValue(analysisWithOutput);
    mockedUpdateDeliverableChecklist.mockRejectedValue(
      new AnalysisRequestError(
        "That checklist change couldn't be saved. Please try again.",
        "API_ERROR",
        500,
      ),
    );

    render(<SavedAnalysisPage analysisId={analysis.id} />);
    const checkbox = await screen.findByRole("checkbox", {
      name: "Mark Product browsing. complete",
    });
    fireEvent.click(checkbox);

    expect(await screen.findByRole("alert")).toBeTruthy();
    expect((checkbox as HTMLInputElement).checked).toBe(false);
  });

  it("shows original descriptions and available decision history", async () => {
    const output = createCompleteOutput();
    const analysisWithOutput = createAnalysisWithOutput(output);
    analysisWithOutput.reviewItems = [
      {
        temporaryId: "requirement-1",
        status: "accepted",
        editedDescription: "Customers can browse and order bakery products.",
      },
      {
        temporaryId: "gap-1",
        status: "pending",
        editedDescription: null,
      },
    ];
    mockedGetAnalysisById.mockResolvedValue(analysisWithOutput);
    mockedGetReviewHistory.mockResolvedValue({
      analysisId: analysis.id,
      events: [
        {
          id: "event-1",
          candidateTemporaryId: "requirement-1",
          actorUserId: "owner-1",
          actorEmail: "owner@example.test",
          occurredAt: "2026-12-11T10:00:00.000Z",
          eventType: "status_and_description_changed",
          beforeStatus: "pending",
          afterStatus: "accepted",
          beforeDescription: "Customers can browse products.",
          afterDescription: "Customers can browse and order bakery products.",
        },
      ],
    });

    render(<SavedAnalysisPage analysisId={analysis.id} />);

    const classifiedRequirements = await screen.findByRole("region", {
      name: "Classified requirements",
    });
    expect(
      within(classifiedRequirements).getAllByText(
        /AI classified requirement:/,
      ).length,
    ).toBeGreaterThan(0);
    expect(
      within(classifiedRequirements).getAllByText(
        /Original AI candidate description:/,
      ).length,
    ).toBeGreaterThan(0);
    expect(
      within(classifiedRequirements).getAllByText(
        /Current edited candidate description:/,
      ).length,
    ).toBeGreaterThan(0);

    fireEvent.click(
      await screen.findByText("Review extracted candidates"),
    );
    expect(await screen.findByText(/Original AI description:/)).toBeTruthy();
    expect(
      screen.getAllByText(/Customers can browse and order bakery products/).length,
    ).toBeGreaterThan(0);
    expect(
      screen.getAllByText(/owner@example\.test/).length,
    ).toBeGreaterThan(0);
    expect(screen.getAllByText(/Status changed:/).length).toBeGreaterThan(0);
  });

  it("copies each v1 section and the complete analysis", async () => {
    const output = createCompleteOutput();
    const analysisWithOutput = createAnalysisWithOutput(output);
    analysisWithOutput.extraction.qualityReview = createQualityReview();
    mockedGetClarificationResponses.mockResolvedValue([
      {
        id: "response-1",
        analysisId: analysis.id,
        invitationId: "invitation-private",
        clarificationId: "clarification-1",
        answerText: "Include seasonal products.",
        status: "accepted",
        ownerNote: "Thanks for confirming.",
        submittedAt: "2026-12-11T09:00:00.000Z",
        updatedAt: "2026-12-11T10:00:00.000Z",
      },
    ]);
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    mockedGetAnalysisById.mockResolvedValue(analysisWithOutput);
    render(<SavedAnalysisPage analysisId={analysis.id} />);

    await screen.findByRole("region", { name: "Project brief" });
    await screen.findByText("Include seasonal products.");
    for (const [label, successText] of [
      ["Project Brief", "Project Brief copied to clipboard."],
      [
        "Classified Requirements",
        "Classified Requirements copied to clipboard.",
      ],
      [
        "Deliverables Checklist",
        "Deliverables Checklist copied to clipboard.",
      ],
      [
        "Clarification Questions",
        "Clarification Questions copied to clipboard.",
      ],
      ["AI Quality Report", "AI Quality Report copied to clipboard."],
      ["Complete Analysis", "Complete Analysis copied to clipboard."],
    ]) {
      fireEvent.click(
        screen.getByRole("button", { name: `Copy ${label}` }),
      );
      expect(await screen.findByText(successText)).toBeTruthy();
    }

    expect(writeText).toHaveBeenCalledTimes(6);
    expect(writeText.mock.calls[0][0]).toContain("# Project Brief");
    expect(writeText.mock.calls[1][0]).toContain("# Classified Requirements");
    expect(writeText.mock.calls[2][0]).toContain("[ ] Product browsing.");
    expect(writeText.mock.calls[3][0]).toContain(
      "Which products should be available to order?",
    );
    expect(writeText.mock.calls[4][0]).toContain("# AI Quality Report");
    expect(writeText.mock.calls[4][0]).toContain(
      "AI suggestion; human review required.",
    );
    expect(writeText.mock.calls[5][0]).toContain(analysis.inputText);
    expect(writeText.mock.calls[5][0]).toContain("# AI Quality Report");
    expect(writeText.mock.calls[5][0]).toContain(
      "# Client Clarification Responses",
    );
    expect(writeText.mock.calls[5][0]).toContain(
      "Client answer: Include seasonal products.",
    );
    expect(writeText.mock.calls[5][0]).toContain("Owner note: Thanks for confirming.");
    expect(writeText.mock.calls[5][0]).not.toContain("invitation-private");
  });

  it("opens the browser print dialog for the complete analysis and reports print failures", async () => {
    const output = createCompleteOutput();
    const analysisWithOutput = createAnalysisWithOutput(output);
    const qualityReview = createQualityReview();
    qualityReview.findings[0] = {
      ...qualityReview.findings[0],
      relatedCandidateTemporaryIds: ["requirement-1", "candidate-unavailable"],
      relatedRequirementIds: [
        "output-requirement-1",
        "requirement-unavailable",
      ],
      relatedDeliverableIds: ["deliverable-complete", "deliverable-unavailable"],
      relatedClarificationIds: ["clarification-1", "clarification-unavailable"],
      relatedSections: ["projectBrief", "requirements", "deliverables"],
    };
    analysisWithOutput.extraction.qualityReview = qualityReview;
    mockedGetClarificationResponses.mockResolvedValue([
      {
        id: "response-1",
        analysisId: analysis.id,
        invitationId: "invitation-private",
        clarificationId: "clarification-1",
        answerText: "Seasonal products.",
        status: "accepted",
        ownerNote: "Thanks for confirming.",
        submittedAt: "2026-12-11T09:00:00.000Z",
        updatedAt: "2026-12-11T10:00:00.000Z",
      },
    ]);
    mockedGetAnalysisById.mockResolvedValue(analysisWithOutput);
    const printSpy = vi.spyOn(window, "print").mockImplementation(() => {});
    const { container } = render(
      <SavedAnalysisPage analysisId={analysis.id} />,
    );

    await screen.findByRole("region", { name: "Project brief" });
    await screen.findByText("Seasonal products.");
    fireEvent.click(screen.getByRole("button", { name: "Export PDF" }));

    expect(printSpy).toHaveBeenCalledOnce();
    expect(await screen.findByRole("status")).toBeTruthy();
    expect(container.textContent).toContain(analysis.inputText);
    expect(container.textContent).toContain("Classified requirements");
    expect(container.textContent).toContain("Deliverables checklist");
    expect(container.textContent).toContain("Clarification questions");
    expect(container.textContent).toContain("AI Quality Report");
    expect(container.textContent).toContain("not client-confirmed facts");
    expect(container.textContent).toContain("Potentially missed requirement");
    expect(container.textContent).toContain(
      "AI suggestion · Human review required",
    );
    expect(container.textContent).toContain(
      "Project Brief, Classified Requirements, Deliverables",
    );
    expect(container.textContent).toContain("candidate-unavailable");
    expect(container.textContent).toContain("requirement-unavailable");
    expect(container.textContent).toContain("deliverable-unavailable");
    expect(container.textContent).toContain("clarification-unavailable");
    expect(container.textContent).toContain("Original request evidence");
    expect(container.textContent).toContain("order online");
    const evidenceStart = analysis.inputText.indexOf("order online");
    expect(container.textContent).toContain(
      `Source span ${evidenceStart}–${evidenceStart + "order online".length}`,
    );
    expect(
      container.querySelector(".br-print-review-summary")?.textContent,
    ).toContain("pending");
    expect(
      container.querySelector(".br-print-client-responses")?.textContent,
    ).toContain("Client answer: Seasonal products.");
    expect(
      container.querySelector(".br-print-client-responses")?.textContent,
    ).toContain("Owner note: Thanks for confirming.");
    expect(container.textContent).not.toContain("invitation-private");

    printSpy.mockImplementation(() => {
      throw new Error("Print dialog unavailable.");
    });
    fireEvent.click(screen.getByRole("button", { name: "Export PDF" }));
    expect((await screen.findByRole("alert")).textContent).toContain(
      "print dialog could not be opened",
    );
  });

  it("prints graceful quality-report states for empty and legacy analyses", async () => {
    const printSpy = vi.spyOn(window, "print").mockImplementation(() => {});
    mockedGetAnalysisById.mockResolvedValue(analysis);
    const legacyRender = render(
      <SavedAnalysisPage analysisId={analysis.id} />,
    );

    expect(
      await screen.findByText(/quality report is not available/i),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Export PDF" }));
    expect(printSpy).toHaveBeenCalledOnce();
    expect(legacyRender.container.textContent).not.toContain("# Project Brief");

    legacyRender.unmount();
    const emptyReportAnalysis = createAnalysisWithOutput(createCompleteOutput());
    emptyReportAnalysis.extraction.qualityReview = {
      version: 1,
      findings: [],
    };
    mockedGetAnalysisById.mockResolvedValue(emptyReportAnalysis);
    const emptyRender = render(
      <SavedAnalysisPage analysisId={analysis.id} />,
    );

    expect(
      await screen.findByText(/no potential issues were flagged/i),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Export PDF" }));
    expect(printSpy).toHaveBeenCalledTimes(2);
    expect(emptyRender.container.textContent).toContain(
      "does not guarantee that the analysis is complete or conflict-free",
    );
    expect(emptyRender.container.textContent).not.toContain(
      "Potentially missed requirement",
    );
  });
});
