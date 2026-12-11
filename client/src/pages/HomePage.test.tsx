import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AnalysisRequestError,
  getAnalysisHistory,
  getLatestAnalysis,
} from "../services/analysisService";
import type { AnalysisHistoryPage } from "../types/analysis";
import HomePage from "./HomePage";

const mocks = vi.hoisted(() => ({
  getAnalysisHistory: vi.fn(),
  getLatestAnalysis: vi.fn(),
}));

vi.mock("../services/analysisService", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../services/analysisService")>();
  return {
    ...actual,
    getAnalysisHistory: mocks.getAnalysisHistory,
    getLatestAnalysis: mocks.getLatestAnalysis,
  };
});

const recentAnalysis: AnalysisHistoryPage["analyses"][number] = {
  id: "analysis-1",
  description: "Bakery website and online ordering.",
  createdAt: "2026-12-10T12:00:00.000Z",
  status: "needs_review",
  requirementCount: 4,
};

function historyPage(
  analyses: AnalysisHistoryPage["analyses"],
): AnalysisHistoryPage {
  return {
    analyses,
    pagination: {
      limit: 5,
      offset: 0,
      total: analyses.length,
      hasMore: false,
    },
  };
}

afterEach(() => {
  cleanup();
  vi.mocked(getAnalysisHistory).mockReset();
  vi.mocked(getLatestAnalysis).mockReset().mockResolvedValue(null);
});

describe("authenticated dashboard", () => {
  it("shows a personalized welcome, loading state, and recent analysis", async () => {
    let resolveHistory: (page: AnalysisHistoryPage) => void = () => {};
    vi.mocked(getAnalysisHistory).mockReturnValue(
      new Promise((resolve) => {
        resolveHistory = resolve;
      }),
    );
    vi.mocked(getLatestAnalysis).mockResolvedValue(null);
    render(<HomePage />);

    expect(screen.getByRole("heading", { name: "Welcome back" })).toBeTruthy();
    expect(
      screen.getByText(
        "Your projects and review decisions live in one private workspace.",
      ),
    ).toBeTruthy();
    expect(screen.getByText("Loading recent analyses...")).toBeTruthy();
    expect(
      screen.getByRole("heading", { name: "Start with your client's request" }),
    ).toBeTruthy();

    await act(async () => {
      resolveHistory(historyPage([recentAnalysis]));
    });

    expect(
      screen.getByText("Bakery website and online ordering."),
    ).toBeTruthy();
    expect(screen.getAllByText("Needs review")).toHaveLength(2);
    expect(screen.getByText("4 requirements")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: /view all history/i }),
    ).toBeTruthy();
    expect(getAnalysisHistory).toHaveBeenCalledWith(5, 0);
  });

  it("uses only available history data for the workspace metrics", async () => {
    const reviewedAnalysis: AnalysisHistoryPage["analyses"][number] = {
      ...recentAnalysis,
      id: "analysis-2",
      status: "reviewed",
      requirementCount: 2,
    };
    vi.mocked(getAnalysisHistory).mockResolvedValue({
      analyses: [recentAnalysis, reviewedAnalysis],
      pagination: {
        limit: 5,
        offset: 0,
        total: 12,
        hasMore: true,
      },
    });
    vi.mocked(getLatestAnalysis).mockResolvedValue(null);
    render(<HomePage />);

    expect(await screen.findByText("12")).toBeTruthy();
    const metrics = screen.getByRole("region", {
      name: "Workspace statistics",
    });
    expect(metrics.textContent).toContain("12");
    expect(metrics.textContent).toContain("Among the latest 2");
    expect(metrics.textContent).toContain("In the latest 2 analyses");
    expect(metrics.textContent).toContain("6");
  });

  it("shows an empty state and keeps the new-analysis workflow available", async () => {
    vi.mocked(getAnalysisHistory).mockResolvedValue(historyPage([]));
    vi.mocked(getLatestAnalysis).mockResolvedValue(null);
    render(<HomePage />);

    expect(await screen.findByText("Your workspace is ready")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Start your first analysis" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("heading", { name: "Start with your client's request" }),
    ).toBeTruthy();
  });

  it("shows a retryable recent-history error", async () => {
    vi.mocked(getAnalysisHistory)
      .mockRejectedValueOnce(
        new AnalysisRequestError(
          "Could not connect to BriefReady. Check your connection and try again.",
          "NETWORK_ERROR",
          null,
        ),
      )
      .mockResolvedValueOnce(historyPage([recentAnalysis]));
    vi.mocked(getLatestAnalysis).mockResolvedValue(null);
    render(<HomePage />);

    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain(
      "Could not connect to BriefReady. Check your connection and try again.",
    );
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByText("Bakery website and online ordering."),
    ).toBeTruthy();
    expect(getAnalysisHistory).toHaveBeenCalledTimes(2);
  });
});
