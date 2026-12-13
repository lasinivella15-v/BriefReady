import {
  act,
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
  getAnalysisHistory,
  getRequirementRecordsForAnalysisIds,
  getRequirementRecordsForAnalyses,
  updateRequirementReviewStatus,
} from "../services/analysisService";
import type {
  AnalysisHistoryPage,
  AnalysisHistorySummary,
  RecentRequirementRecord,
} from "../types/analysis";
import RecentRequirementsPage from "./RecentRequirementsPage";

const mocks = vi.hoisted(() => ({
  getAnalysisHistory: vi.fn(),
  getRequirementRecordsForAnalysisIds: vi.fn(),
  getRequirementRecordsForAnalyses: vi.fn(),
  updateRequirementReviewStatus: vi.fn(),
}));

vi.mock("../services/analysisService", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../services/analysisService")>();
  return {
    ...actual,
    getAnalysisHistory: mocks.getAnalysisHistory,
    getRequirementRecordsForAnalysisIds:
      mocks.getRequirementRecordsForAnalysisIds,
    getRequirementRecordsForAnalyses:
      mocks.getRequirementRecordsForAnalyses,
    updateRequirementReviewStatus: mocks.updateRequirementReviewStatus,
  };
});

const analyses: AnalysisHistorySummary[] = [
  {
    id: "analysis-1",
    description: "Bakery ordering",
    createdAt: "2026-12-10T12:00:00.000Z",
    status: "needs_review",
    requirementCount: 1,
  },
  {
    id: "analysis-2",
    description: "Bookshop app",
    createdAt: "2026-12-09T12:00:00.000Z",
    status: "reviewed",
    requirementCount: 1,
  },
];

const records: RecentRequirementRecord[] = [
  {
    analysisId: "analysis-1",
    analysisDescription: "Bakery ordering",
    analysisCreatedAt: analyses[0].createdAt,
    requirement: {
      id: "requirement-bakery-1",
      candidateTemporaryId: "candidate-bakery-1",
      description: "Customers can place orders online.",
      category: "Functional",
      statementNature: "fact",
      sourceReferences: [],
      requiresHumanReview: false,
    },
    reviewStatus: "pending",
  },
  {
    analysisId: "analysis-2",
    analysisDescription: "Bookshop app",
    analysisCreatedAt: analyses[1].createdAt,
    requirement: {
      id: "requirement-bookshop-1",
      candidateTemporaryId: "candidate-bookshop-1",
      description: "Readers can browse books.",
      category: "Functional",
      statementNature: "fact",
      sourceReferences: [],
      requiresHumanReview: false,
    },
    reviewStatus: "accepted",
  },
];

function historyPage(
  history: AnalysisHistorySummary[],
): AnalysisHistoryPage {
  return {
    analyses: history,
    pagination: {
      limit: 3,
      offset: 0,
      total: history.length,
      hasMore: false,
    },
  };
}

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", window.location.pathname);
  vi.mocked(getAnalysisHistory).mockReset();
  vi.mocked(getRequirementRecordsForAnalysisIds).mockReset();
  vi.mocked(getRequirementRecordsForAnalyses).mockReset();
  vi.mocked(updateRequirementReviewStatus).mockReset();
});

describe("RecentRequirementsPage", () => {
  it("lists actual requirements with their IDs, analysis, review state, and detail destination", async () => {
    vi.mocked(getAnalysisHistory).mockResolvedValue(historyPage(analyses));
    vi.mocked(getRequirementRecordsForAnalyses).mockResolvedValue(records);
    vi.mocked(updateRequirementReviewStatus).mockResolvedValue("accepted");
    render(<RecentRequirementsPage />);

    expect(
      await screen.findByText("2 requirement records across 2 latest analyses."),
    ).toBeTruthy();
    expect(screen.getByText("Requirement ID: requirement-bakery-1"))
      .toBeTruthy();
    expect(screen.getByText("Requirement ID: requirement-bookshop-1"))
      .toBeTruthy();
    expect(screen.getByText("Customers can place orders online.")).toBeTruthy();
    expect(screen.getByText("Readers can browse books.")).toBeTruthy();
    expect(screen.getByText("Bakery ordering")).toBeTruthy();
    expect(screen.getByText("Bookshop app")).toBeTruthy();
    expect(screen.getByText("Needs review")).toBeTruthy();
    expect(screen.getByText("Accepted")).toBeTruthy();

    const bakeryRequirement = document.querySelector<HTMLElement>(
      '[data-requirement-id="requirement-bakery-1"]',
    );
    expect(bakeryRequirement).toBeTruthy();
    fireEvent.click(
      within(bakeryRequirement!).getByRole("button", { name: "Accept" }),
    );
    await waitFor(() => {
      expect(
        within(bakeryRequirement!).getByText("Accepted"),
      ).toBeTruthy();
    });
    expect(updateRequirementReviewStatus).toHaveBeenCalledWith(
      "analysis-1",
      "candidate-bakery-1",
      "accepted",
    );

    const reviewLink = screen.getByRole("link", {
      name: /requirement requirement-bakery-1 in bakery ordering/i,
    });
    expect(reviewLink.getAttribute("href")).toBe("/analyses/analysis-1");
    fireEvent.click(reviewLink);
    expect(window.location.pathname).toBe("/analyses/analysis-1");
    expect(getAnalysisHistory).toHaveBeenCalledWith(3, 0);
    expect(getRequirementRecordsForAnalyses).toHaveBeenCalledWith(analyses);
  });

  it("uses the dashboard's fixed latest-three snapshot if history changes before navigation completes", async () => {
    const dashboardSnapshot = [
      ...analyses,
      {
        id: "analysis-3",
        description: "Third project",
        createdAt: "2026-12-08T12:00:00.000Z",
        status: "needs_review" as const,
        requirementCount: 0,
      },
    ];
    const newlyCreatedAnalysis: AnalysisHistorySummary = {
      id: "analysis-new",
      description: "Created after dashboard load",
      createdAt: "2026-12-11T12:00:00.000Z",
      status: "needs_review",
      requirementCount: 5,
    };
    const snapshotQuery = new URLSearchParams();
    dashboardSnapshot.forEach(({ id }) =>
      snapshotQuery.append("analysisId", id),
    );
    window.history.replaceState(
      null,
      "",
      `/history/recent/requirements?${snapshotQuery}`,
    );
    vi.mocked(getAnalysisHistory).mockResolvedValue(
      historyPage([newlyCreatedAnalysis, ...dashboardSnapshot.slice(0, 2)]),
    );
    vi.mocked(getRequirementRecordsForAnalysisIds).mockResolvedValue(records);
    render(<RecentRequirementsPage />);

    expect(
      await screen.findByText("2 requirement records across 3 latest analyses."),
    ).toBeTruthy();
    expect(screen.queryByText("Created after dashboard load")).toBeNull();
    expect(getAnalysisHistory).not.toHaveBeenCalled();
    expect(getRequirementRecordsForAnalysisIds).toHaveBeenCalledWith(
      dashboardSnapshot.map(({ id }) => id),
    );
    expect(getRequirementRecordsForAnalyses).not.toHaveBeenCalled();
  });

  it("prevents duplicate review submissions and shows a retryable decision error", async () => {
    let rejectUpdate: (error: Error) => void = () => {};
    vi.mocked(getAnalysisHistory).mockResolvedValue(historyPage(analyses));
    vi.mocked(getRequirementRecordsForAnalyses).mockResolvedValue(records);
    vi.mocked(updateRequirementReviewStatus).mockReturnValue(
      new Promise((_resolve, reject) => {
        rejectUpdate = reject;
      }),
    );
    render(<RecentRequirementsPage />);

    expect(
      await screen.findByText("2 requirement records across 2 latest analyses."),
    ).toBeTruthy();
    const bakeryRequirement = document.querySelector<HTMLElement>(
      '[data-requirement-id="requirement-bakery-1"]',
    );
    expect(bakeryRequirement).toBeTruthy();
    const accept = within(bakeryRequirement!).getByRole("button", {
      name: "Accept",
    });
    fireEvent.click(accept);
    const savingButton = within(bakeryRequirement!).getByRole("button", {
      name: "Saving...",
    });
    expect((savingButton as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(accept);
    expect(updateRequirementReviewStatus).toHaveBeenCalledTimes(1);
    await act(async () => {
      rejectUpdate(
        new AnalysisRequestError("Review unavailable.", "API_ERROR", 503),
      );
    });

    expect((await screen.findByRole("alert")).textContent).toContain(
      "Review unavailable.",
    );
    expect(within(bakeryRequirement!).getByText("Needs review")).toBeTruthy();
  });

  it("refreshes the selected analysis snapshot after a stale review conflict", async () => {
    vi.mocked(getAnalysisHistory).mockResolvedValue(historyPage(analyses));
    vi.mocked(getRequirementRecordsForAnalyses)
      .mockResolvedValueOnce(records)
      .mockResolvedValueOnce([
        { ...records[0], reviewStatus: "rejected" },
        records[1],
      ]);
    vi.mocked(updateRequirementReviewStatus).mockRejectedValue(
      new AnalysisRequestError(
        "This review changed elsewhere. Refresh the latest review state before trying again.",
        "REVIEW_CONFLICT",
        409,
      ),
    );
    render(<RecentRequirementsPage />);

    expect(
      await screen.findByText("2 requirement records across 2 latest analyses."),
    ).toBeTruthy();
    const bakeryRequirement = document.querySelector<HTMLElement>(
      '[data-requirement-id="requirement-bakery-1"]',
    );
    expect(bakeryRequirement).toBeTruthy();
    fireEvent.click(
      within(bakeryRequirement!).getByRole("button", { name: "Accept" }),
    );
    expect((await screen.findByRole("alert")).textContent).toContain(
      "changed elsewhere",
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Refresh latest review state" }),
    );

    await waitFor(() => {
      expect(getRequirementRecordsForAnalyses).toHaveBeenCalledTimes(2);
      expect(
        document
          .querySelector('[data-requirement-id="requirement-bakery-1"]')
          ?.textContent,
      ).toContain("Rejected");
    });
  });

  it("shows loading, empty, and retryable error states", async () => {
    let resolveHistory: (page: AnalysisHistoryPage) => void = () => {};
    vi.mocked(getRequirementRecordsForAnalyses).mockResolvedValue([]);
    vi.mocked(getAnalysisHistory).mockReturnValue(
      new Promise((resolve) => {
        resolveHistory = resolve;
      }),
    );
    render(<RecentRequirementsPage />);

    expect(screen.getByRole("status").textContent).toContain(
      "Loading requirements",
    );
    await act(async () => {
      resolveHistory(historyPage([]));
    });
    expect(
      await screen.findByText("No saved analyses are available yet."),
    ).toBeTruthy();
    expect(getRequirementRecordsForAnalyses).toHaveBeenCalledWith([]);
  });

  it("shows a clear error and retries the latest-three request", async () => {
    vi.mocked(getAnalysisHistory)
      .mockRejectedValueOnce(
        new AnalysisRequestError("History unavailable.", "API_ERROR", 503),
      )
      .mockResolvedValueOnce(historyPage(analyses));
    vi.mocked(getRequirementRecordsForAnalyses).mockResolvedValue([]);
    render(<RecentRequirementsPage />);

    expect((await screen.findByRole("alert")).textContent).toContain(
      "History unavailable.",
    );
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByText(
        "No classified requirement records were found in the latest analyses.",
      ),
    ).toBeTruthy();
    expect(getAnalysisHistory).toHaveBeenCalledTimes(2);
  });
});
