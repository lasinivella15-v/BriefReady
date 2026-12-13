import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AnalysisRequestError,
  getAnalysisHistory,
} from "../services/analysisService";
import type { AnalysisHistoryPage } from "../types/analysis";
import AnalysisHistoryPageView from "./AnalysisHistoryPage";

vi.mock("../services/analysisService", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../services/analysisService")>();
  return {
    ...actual,
    getAnalysisHistory: vi.fn(),
  };
});

const mockedGetAnalysisHistory = vi.mocked(getAnalysisHistory);

function createHistoryPage(
  analyses: AnalysisHistoryPage["analyses"],
  options: Partial<AnalysisHistoryPage["pagination"]> = {},
): AnalysisHistoryPage {
  return {
    analyses,
    pagination: {
      limit: 10,
      offset: 0,
      total: analyses.length,
      hasMore: false,
      ...options,
    },
  };
}

const sampleAnalyses: AnalysisHistoryPage["analyses"] = [
  {
    id: "analysis-1",
    description: "Bakery website with online ordering.",
    createdAt: "2026-12-10T12:00:00.000Z",
    status: "needs_review",
    requirementCount: 4,
  },
  {
    id: "analysis-2",
    description: "Mobile app for a local bookshop.",
    createdAt: "2026-12-09T12:00:00.000Z",
    status: "reviewed",
    requirementCount: 7,
  },
  {
    id: "analysis-3",
    description: "Bakery loyalty programme.",
    createdAt: "2026-12-08T12:00:00.000Z",
    status: "reviewed",
    requirementCount: 2,
  },
];

afterEach(() => {
  cleanup();
  mockedGetAnalysisHistory.mockReset();
});

describe("AnalysisHistoryPage", () => {
  it("shows loading state then displays analysis summaries", async () => {
    let resolvePage: (page: AnalysisHistoryPage) => void = () => {};
    mockedGetAnalysisHistory.mockReturnValue(
      new Promise((resolve) => {
        resolvePage = resolve;
      }),
    );
    render(<AnalysisHistoryPageView />);

    expect(screen.getByRole("status").textContent).toContain(
      "Loading analysis history",
    );
    await act(async () => {
      resolvePage(createHistoryPage(sampleAnalyses));
    });

    expect(
      screen.getByRole("heading", { name: "Analysis history" }),
    ).toBeTruthy();
    expect(
      screen.getByText("Bakery website with online ordering."),
    ).toBeTruthy();
    expect(screen.getAllByText("Needs review").length).toBeGreaterThan(1);
    expect(screen.getAllByText("Reviewed").length).toBeGreaterThan(1);
    expect(screen.getByText("4 requirements")).toBeTruthy();
    expect(screen.getByText(/Showing 1–3 of 3/)).toBeTruthy();
    expect(mockedGetAnalysisHistory).toHaveBeenCalledWith(10, 0, {
      search: "",
      status: "all",
      sort: "newest",
    });
  });

  it("links each saved analysis to its detail view", async () => {
    mockedGetAnalysisHistory.mockResolvedValue(createHistoryPage(sampleAnalyses));
    render(<AnalysisHistoryPageView />);

    const openAnalysis = await screen.findByRole("link", {
      name: "Open analysis: Bakery website with online ordering.",
    });
    expect(openAnalysis.getAttribute("href")).toBe(
      "/analyses/analysis-1",
    );
    fireEvent.click(openAnalysis);
    expect(window.location.pathname).toBe("/analyses/analysis-1");
  });

  it("filters review status only after loading the latest three analyses", async () => {
    mockedGetAnalysisHistory.mockResolvedValue(createHistoryPage(sampleAnalyses));
    render(<AnalysisHistoryPageView scope="needs-review" />);

    expect(
      await screen.findByRole("heading", {
        name: "Needs review in the latest three",
      }),
    ).toBeTruthy();
    expect(
      screen.getByRole("link", {
        name: "Open analysis: Bakery website with online ordering.",
      }),
    ).toBeTruthy();
    expect(
      screen.queryByRole("link", {
        name: "Open analysis: Mobile app for a local bookshop.",
      }),
    ).toBeNull();
    expect(mockedGetAnalysisHistory).toHaveBeenCalledWith(3, 0);
    expect(screen.queryByRole("navigation", {
      name: "Analysis history pagination",
    })).toBeNull();
  });

  it("searches descriptions and filters by review status", async () => {
    mockedGetAnalysisHistory.mockImplementation(
      async (_limit, _offset, filters) => {
        const query = filters?.search?.toLowerCase() ?? "";
        const status = filters?.status ?? "all";
        const matches = sampleAnalyses.filter(
          (analysis) =>
            analysis.description.toLowerCase().includes(query) &&
            (status === "all" || analysis.status === status),
        );
        return createHistoryPage(matches);
      },
    );
    render(<AnalysisHistoryPageView />);

    await screen.findByText("Bakery website with online ordering.");
    fireEvent.change(
      screen.getByRole("searchbox", {
        name: "Search all saved client requests",
      }),
      { target: { value: "bakery" } },
    );
    await waitFor(() => {
      expect(mockedGetAnalysisHistory).toHaveBeenLastCalledWith(10, 0, {
        search: "bakery",
        status: "all",
        sort: "newest",
      });
    });
    expect(await screen.findByText("Bakery website with online ordering.")).toBeTruthy();
    expect(await screen.findByText("Bakery loyalty programme.")).toBeTruthy();
    expect(screen.queryByText("Mobile app for a local bookshop.")).toBeNull();

    fireEvent.change(screen.getByLabelText("Filter by analysis status"), {
      target: { value: "needs_review" },
    });
    await waitFor(() => {
      expect(mockedGetAnalysisHistory).toHaveBeenLastCalledWith(10, 0, {
        search: "bakery",
        status: "needs_review",
        sort: "newest",
      });
    });
    expect(await screen.findByText("Bakery website with online ordering.")).toBeTruthy();
    expect(screen.queryByText("Bakery loyalty programme.")).toBeNull();

    fireEvent.change(
      screen.getByRole("searchbox", {
        name: "Search all saved client requests",
      }),
      { target: { value: "does not exist" } },
    );
    expect(await screen.findByRole("heading", { name: "No matching analyses" })).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "Clear search and filters" }),
    );
    expect(await screen.findByText("Bakery website with online ordering.")).toBeTruthy();
  });

  it("shows an empty state when the user has no analyses", async () => {
    mockedGetAnalysisHistory.mockResolvedValue(createHistoryPage([]));
    render(<AnalysisHistoryPageView />);

    expect(await screen.findByText("No analyses yet")).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Start an analysis" }),
    ).toBeTruthy();
  });

  it("shows a retryable error state", async () => {
    mockedGetAnalysisHistory
      .mockRejectedValueOnce(
        new AnalysisRequestError(
          "Could not connect to BriefReady. Check your connection and try again.",
          "NETWORK_ERROR",
          null,
        ),
      )
      .mockResolvedValueOnce(createHistoryPage(sampleAnalyses));
    render(<AnalysisHistoryPageView />);

    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain(
      "Could not connect to BriefReady. Check your connection and try again.",
    );
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByText("Bakery website with online ordering."),
    ).toBeTruthy();
    expect(mockedGetAnalysisHistory).toHaveBeenCalledTimes(2);
  });

  it("paginates through the backend results", async () => {
    mockedGetAnalysisHistory.mockImplementation(async (_limit, offset) => {
      if (offset === 10) {
        return createHistoryPage([sampleAnalyses[2]], {
          offset: 10,
          total: 11,
          hasMore: false,
        });
      }
      return createHistoryPage(sampleAnalyses.slice(0, 2), {
        total: 11,
        hasMore: true,
      });
    });
    render(<AnalysisHistoryPageView />);

    await screen.findByText("Bakery website with online ordering.");
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByText("Bakery loyalty programme.");
    expect(mockedGetAnalysisHistory).toHaveBeenLastCalledWith(10, 10, {
      search: "",
      status: "all",
      sort: "newest",
    });
    expect(screen.getByText(/Page\s+2\s+of\s+2/)).toBeTruthy();
    expect(screen.getByText(/Showing 11–11 of 11/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Previous" }));
    await screen.findByText("Bakery website with online ordering.");
    expect(mockedGetAnalysisHistory).toHaveBeenLastCalledWith(10, 0, {
      search: "",
      status: "all",
      sort: "newest",
    });
  });

  it("applies the selected sort across page requests and resets pagination", async () => {
    mockedGetAnalysisHistory.mockImplementation(async (_limit, offset) =>
      createHistoryPage(
        offset === 10 ? [sampleAnalyses[2]] : sampleAnalyses.slice(0, 2),
        {
          offset,
          total: 11,
          hasMore: offset === 0,
        },
      ),
    );
    render(<AnalysisHistoryPageView />);

    await screen.findByText("Bakery website with online ordering.");
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByText("Bakery loyalty programme.");
    expect(mockedGetAnalysisHistory).toHaveBeenLastCalledWith(10, 10, {
      search: "",
      status: "all",
      sort: "newest",
    });

    fireEvent.change(screen.getByLabelText("Sort history"), {
      target: { value: "title_desc" },
    });
    await waitFor(() => {
      expect(mockedGetAnalysisHistory).toHaveBeenLastCalledWith(10, 0, {
        search: "",
        status: "all",
        sort: "title_desc",
      });
    });

    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    await waitFor(() => {
      expect(mockedGetAnalysisHistory).toHaveBeenLastCalledWith(10, 10, {
        search: "",
        status: "all",
        sort: "title_desc",
      });
    });
  });
});
