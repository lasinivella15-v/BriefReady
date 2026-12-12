import {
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
  getRiskFindingDecision,
  getRiskFindingDecisionHistory,
  saveRiskFindingDecision,
  updateRiskFindingReviewNote,
} from "../services/analysisService";
import type {
  RiskFindingDecision,
  RiskFindingDecisionEvent,
  RiskFindingDecisionHistoryResponse,
  RiskFindingDecisionStatus,
} from "../types/review";
import type { AnalysisOutputV1 } from "../types/analysisOutput";
import type { AnalysisQualityReviewV1 } from "../types/qualityReview";
import AnalysisQualityReport from "./AnalysisQualityReport";
import RiskFindingReviewControls from "./RiskFindingReviewControls";

vi.mock("../services/analysisService", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../services/analysisService")>();
  return {
    ...actual,
    getRiskFindingDecision: vi.fn(),
    getRiskFindingDecisionHistory: vi.fn(),
    saveRiskFindingDecision: vi.fn(),
    updateRiskFindingReviewNote: vi.fn(),
  };
});

const mockedGetDecision = vi.mocked(getRiskFindingDecision);
const mockedGetHistory = vi.mocked(getRiskFindingDecisionHistory);
const mockedSaveDecision = vi.mocked(saveRiskFindingDecision);
const mockedUpdateNote = vi.mocked(updateRiskFindingReviewNote);

const analysisId = "00000000-0000-4000-8000-000000000001";
const riskFindingId = "risk-payment-data";
const riskTitle = "Payment data exposure";

function createDecision(
  status: RiskFindingDecisionStatus = "accepted",
  ownerNote: string | null = null,
): RiskFindingDecision {
  return {
    analysisId,
    riskFindingId,
    status,
    ownerNote,
    updatedByUserId: "owner-user-1",
    updatedAt: "2026-12-10T12:00:00.000Z",
  };
}

function createEvent(
  id: string,
  occurredAt: string,
  afterStatus: RiskFindingDecisionStatus = "accepted",
  afterOwnerNote: string | null = null,
): RiskFindingDecisionEvent {
  return {
    id,
    analysisId,
    riskFindingId,
    actorUserId: "owner-user-1",
    occurredAt,
    beforeStatus: null,
    afterStatus,
    beforeOwnerNote: null,
    afterOwnerNote,
  };
}

function createHistory(
  events: RiskFindingDecisionEvent[] = [],
  hasMore = false,
  nextCursor: string | null = null,
): RiskFindingDecisionHistoryResponse {
  return {
    analysisId,
    riskFindingId,
    events,
    pagination: { limit: 20, hasMore, nextCursor },
  };
}

function renderControls() {
  return render(
    <RiskFindingReviewControls
      analysisId={analysisId}
      riskFindingId={riskFindingId}
      riskTitle={riskTitle}
    />,
  );
}

function findCurrentDecision(label: string) {
  return screen.findByText(
    (_content, element) =>
      element?.tagName === "P" &&
      element.textContent?.includes(`Current decision: ${label}`) === true,
  );
}

beforeEach(() => {
  mockedGetDecision.mockReset();
  mockedGetHistory.mockReset();
  mockedSaveDecision.mockReset();
  mockedUpdateNote.mockReset();
  mockedGetDecision.mockResolvedValue(createDecision());
  mockedGetHistory.mockResolvedValue(createHistory());
});

afterEach(cleanup);

describe("RiskFindingReviewControls", () => {
  it.each([
    ["Accept", "accepted", "Accepted"],
    ["Reject", "rejected", "Rejected"],
    ["Needs clarification", "needs_clarification", "Needs clarification"],
  ] as const)("records the %s decision", async (buttonName, status, label) => {
    mockedSaveDecision.mockImplementation(async (_analysisId, _riskId, nextStatus) => ({
      decision: createDecision(nextStatus),
      event: createEvent(`event-${nextStatus}`, "2026-12-10T12:05:00.000Z", nextStatus),
    }));

    renderControls();
    fireEvent.click(await screen.findByRole("button", { name: buttonName }));

    expect(await findCurrentDecision(label)).toBeTruthy();
    expect(mockedSaveDecision).toHaveBeenCalledWith(
      analysisId,
      riskFindingId,
      status,
    );
    expect(
      screen.getByText("This recorded decision is separate from the AI-generated suggestion."),
    ).toBeTruthy();
    expect(screen.getByText(/Reviewed by account owner-user-1/)).toBeTruthy();
  });

  it("creates, edits, and clears an owner note", async () => {
    mockedUpdateNote.mockImplementation(async (_analysisId, _riskId, ownerNote) => ({
      decision: createDecision("accepted", ownerNote),
      event: createEvent(
        `note-${String(ownerNote)}`,
        ownerNote === null
          ? "2026-12-10T12:03:00.000Z"
          : "2026-12-10T12:02:00.000Z",
        "accepted",
        ownerNote,
      ),
    }));
    renderControls();

    const noteInput = await screen.findByRole("textbox", {
      name: "Owner review note",
    });
    fireEvent.change(noteInput, { target: { value: "Discussed with client." } });
    fireEvent.click(screen.getByRole("button", { name: "Save note" }));
    expect(await screen.findByText("Review note saved.")).toBeTruthy();
    expect(mockedUpdateNote).toHaveBeenLastCalledWith(
      analysisId,
      riskFindingId,
      "Discussed with client.",
    );

    fireEvent.change(noteInput, { target: { value: "Approved by the owner." } });
    fireEvent.click(screen.getByRole("button", { name: "Save note" }));
    expect(await screen.findByText("Approved by the owner.", { selector: "q" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Clear note" }));
    expect(await screen.findByText("Review note cleared.")).toBeTruthy();
    expect(mockedUpdateNote).toHaveBeenLastCalledWith(
      analysisId,
      riskFindingId,
      null,
    );
    expect((noteInput as HTMLTextAreaElement).value).toBe("");
  });

  it("validates blank notes locally and preserves retry after a failed save", async () => {
    mockedUpdateNote.mockRejectedValueOnce(
      new AnalysisRequestError("Network unavailable.", "NETWORK_ERROR", null),
    );
    mockedUpdateNote.mockResolvedValueOnce({
      decision: createDecision("accepted", "Follow up with owner."),
      event: createEvent("event-note", "2026-12-10T12:10:00.000Z", "accepted", "Follow up with owner."),
    });
    renderControls();

    const noteInput = await screen.findByRole("textbox", {
      name: "Owner review note",
    });
    fireEvent.change(noteInput, { target: { value: "   " } });
    expect(
      await screen.findByText(
        "Review notes cannot be blank. Use Clear note to remove a saved note.",
      ),
    ).toBeTruthy();
    expect(mockedUpdateNote).not.toHaveBeenCalled();

    fireEvent.change(noteInput, { target: { value: "Follow up with owner." } });
    fireEvent.click(screen.getByRole("button", { name: "Save note" }));
    expect(await screen.findByText("Network unavailable.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save note" }));
    expect(await screen.findByText("Review note saved.")).toBeTruthy();
    expect(mockedUpdateNote).toHaveBeenCalledTimes(2);
  });

  it("shows chronological history across pages and can retry a failed page", async () => {
    const newest = createEvent(
      "event-newest",
      "2026-12-10T12:03:00.000Z",
      "rejected",
    );
    const middle = createEvent(
      "event-middle",
      "2026-12-10T12:02:00.000Z",
      "accepted",
    );
    const oldest = createEvent(
      "event-oldest",
      "2026-12-10T12:01:00.000Z",
      "needs_clarification",
    );
    mockedGetHistory
      .mockResolvedValueOnce(createHistory([newest, middle], true, "cursor-older"))
      .mockRejectedValueOnce(
        new AnalysisRequestError("History unavailable.", "NETWORK_ERROR", null),
      )
      .mockResolvedValueOnce(createHistory([oldest]));

    renderControls();
    const historyList = await screen.findByRole("list");
    const initialRows = within(historyList).getAllByRole("listitem");
    expect(initialRows[0].textContent).toContain("Accepted");
    expect(initialRows[1].textContent).toContain("Rejected");

    fireEvent.click(screen.getByRole("button", { name: "Load older history" }));
    expect(await screen.findByText("History unavailable.")).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "Retry loading older history" }),
    );

    await waitFor(() => {
      expect(within(historyList).getAllByRole("listitem")).toHaveLength(3);
    });
    const allRows = within(historyList).getAllByRole("listitem");
    expect(allRows[0].textContent).toContain("Needs clarification");
    expect(allRows[1].textContent).toContain("Accepted");
    expect(allRows[2].textContent).toContain("Rejected");
  });

  it("shows the initial loading state", async () => {
    let resolveDecision!: (value: RiskFindingDecision | null) => void;
    mockedGetDecision.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveDecision = resolve;
      }),
    );
    renderControls();
    expect(screen.getByRole("status").textContent).toContain("Loading owner review");
    resolveDecision(createDecision());
    expect(await findCurrentDecision("Accepted")).toBeTruthy();
  });

  it("shows authorization failures and retries loading the review", async () => {
    mockedGetDecision
      .mockRejectedValueOnce(
        new AnalysisRequestError("Unauthorized.", "UNAUTHENTICATED", 401),
      )
      .mockResolvedValueOnce(createDecision());
    renderControls();

    expect(
      await screen.findByText("Your session has expired. Sign in again to continue."),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Retry loading review" }));
    expect(await findCurrentDecision("Accepted")).toBeTruthy();
  });

  it("prevents duplicate submissions while a decision request is pending", async () => {
    let resolveSave!: (value: {
      decision: RiskFindingDecision;
      event: RiskFindingDecisionEvent;
    }) => void;
    mockedSaveDecision.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveSave = resolve;
      }),
    );
    renderControls();
    const accept = await screen.findByRole("button", { name: "Accept" });
    fireEvent.click(accept);
    fireEvent.click(accept);
    expect(mockedSaveDecision).toHaveBeenCalledTimes(1);
    expect(accept.hasAttribute("disabled")).toBe(true);
    resolveSave({
      decision: createDecision(),
      event: createEvent("event-saved", "2026-12-10T12:10:00.000Z"),
    });
    expect(await screen.findByText("Decision saved.")).toBeTruthy();
  });

  it("allows a note only after an owner decision exists", async () => {
    mockedGetDecision.mockResolvedValueOnce(null);
    renderControls();

    expect(await screen.findByText("No owner decision recorded.")).toBeTruthy();
    expect(
      screen
        .getByRole("textbox", { name: "Owner review note" })
        .hasAttribute("disabled"),
    ).toBe(true);
  });

  it("shows owner controls within the saved analysis risk card", async () => {
    const quotation = "Store payment card details in plain text.";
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
    const qualityReview: AnalysisQualityReviewV1 = {
      version: 1,
      findings: [],
      risks: [
        {
          id: riskFindingId,
          title: riskTitle,
          explanation: "Plain-text card data could be exposed.",
          sourceReferences: [
            {
              quotation,
              startPosition: 0,
              endPosition: quotation.length,
            },
          ],
          suggestedMitigations: ["Review encryption with the owner."],
          origin: "ai_generated",
          requiresHumanReview: true,
        },
      ],
    };
    render(
      <AnalysisQualityReport
        analysisId={analysisId}
        qualityReview={qualityReview}
        output={output}
        candidates={[]}
      />,
    );

    const riskCard = screen
      .getByRole("heading", { level: 4, name: riskTitle })
      .closest("article");
    if (!riskCard) {
      throw new Error("The risk card should render.");
    }
    expect(
      await within(riskCard).findByRole("heading", {
        level: 5,
        name: "Owner review",
      }),
    ).toBeTruthy();
    expect(within(riskCard).getByText(quotation)).toBeTruthy();
    expect(
      within(riskCard).getByText("Suggestions only; not confirmed decisions."),
    ).toBeTruthy();
    expect(
      await within(riskCard).findByText(
        (_content, element) =>
          element?.tagName === "P" &&
          element.textContent?.includes("Current decision: Accepted") === true,
      ),
    ).toBeTruthy();
  });
});
