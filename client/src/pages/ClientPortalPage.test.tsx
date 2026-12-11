import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getClientPortal,
  submitClientClarificationAnswer,
  AnalysisRequestError,
} from "../services/analysisService";
import ClientPortalPage from "./ClientPortalPage";

vi.mock("../services/analysisService", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../services/analysisService")>();
  return {
    ...actual,
    getClientPortal: vi.fn(),
    submitClientClarificationAnswer: vi.fn(),
  };
});

const mockedGetClientPortal = vi.mocked(getClientPortal);
const mockedSubmitAnswer = vi.mocked(submitClientClarificationAnswer);

afterEach(() => {
  cleanup();
  mockedGetClientPortal.mockReset();
  mockedSubmitAnswer.mockReset();
});

describe("ClientPortalPage", () => {
  it("shows only the invited request and clarification questions", async () => {
    mockedGetClientPortal.mockResolvedValue({
      analysisId: "analysis-1",
      inputText: "Customers can place bakery orders.",
      clarifications: [
        {
          id: "clarification-payment",
          question: "Which payment methods should be supported?",
          reason: "Payment methods were not specified.",
          relatedRequirementIds: [],
        },
      ],
      responses: [],
      invitation: {
        invitedEmail: "client@example.test",
        expiresAt: "2099-01-01T00:00:00.000Z",
      },
    });

    render(<ClientPortalPage token={"A".repeat(43)} />);

    expect(
      await screen.findByText("Customers can place bakery orders."),
    ).toBeTruthy();
    expect(
      screen.getByText("Which payment methods should be supported?"),
    ).toBeTruthy();
  });

  it("submits a clarification answer and handles unavailable invitations", async () => {
    mockedGetClientPortal
      .mockResolvedValueOnce({
        analysisId: "analysis-1",
        inputText: "Customers can place orders.",
        clarifications: [
          {
            id: "clarification-payment",
            question: "Which payment methods?",
            reason: "Missing information.",
            relatedRequirementIds: [],
          },
        ],
        responses: [],
        invitation: {
          invitedEmail: null,
          expiresAt: "2099-01-01T00:00:00.000Z",
        },
      })
      .mockRejectedValueOnce(
        new AnalysisRequestError(
          "This invitation is expired or revoked.",
          "INVITATION_UNAVAILABLE",
          410,
        ),
      );
    mockedSubmitAnswer.mockResolvedValue({
      id: "response-1",
      analysisId: "analysis-1",
      invitationId: "invitation-1",
      clarificationId: "clarification-payment",
      answerText: "Card and cash.",
      status: "submitted",
      ownerNote: null,
      submittedAt: "2026-12-11T12:00:00.000Z",
      updatedAt: "2026-12-11T12:00:00.000Z",
    });

    const { rerender } = render(
      <ClientPortalPage token={"B".repeat(43)} />,
    );
    const answer = await screen.findByLabelText("Your answer");
    fireEvent.change(answer, { target: { value: "Card and cash." } });
    fireEvent.click(screen.getByRole("button", { name: "Submit answer" }));

    await waitFor(() => {
      expect(mockedSubmitAnswer).toHaveBeenCalledWith(
        "B".repeat(43),
        "clarification-payment",
        "Card and cash.",
      );
    });
    expect(await screen.findByRole("status")).toBeTruthy();

    rerender(<ClientPortalPage token={"C".repeat(43)} />);
    expect(
      await screen.findByText(/invitation is expired or revoked/i),
    ).toBeTruthy();
  });

  it("refreshes an accepted response to show the owner's request note and allow resubmission", async () => {
    const acceptedPortal = {
      analysisId: "analysis-1",
      inputText: "Customers can place orders.",
      clarifications: [
        {
          id: "clarification-payment",
          question: "Which payment methods?",
          reason: "Missing information.",
          relatedRequirementIds: [],
        },
      ],
      responses: [
        {
          id: "response-1",
          analysisId: "analysis-1",
          invitationId: "invitation-1",
          clarificationId: "clarification-payment",
          answerText: "Cash.",
          status: "accepted" as const,
          ownerNote: "Please include online payment options.",
          submittedAt: "2026-12-11T12:00:00.000Z",
          updatedAt: "2026-12-11T12:00:00.000Z",
        },
      ],
      invitation: {
        invitedEmail: null,
        expiresAt: "2099-01-01T00:00:00.000Z",
      },
    };
    const requestedChangesPortal = {
      ...acceptedPortal,
      responses: [
        {
          ...acceptedPortal.responses[0],
          status: "requiring_clarification" as const,
        },
      ],
    };
    mockedGetClientPortal
      .mockResolvedValueOnce(acceptedPortal)
      .mockResolvedValueOnce(requestedChangesPortal);
    mockedSubmitAnswer.mockResolvedValue({
      ...requestedChangesPortal.responses[0],
      answerText: "Cash and credit cards.",
      status: "submitted",
      ownerNote: null,
      updatedAt: "2026-12-11T12:05:00.000Z",
    });

    render(<ClientPortalPage token={"R".repeat(43)} />);
    expect(
      await screen.findByText(/accepted and can no longer be changed/i),
    ).toBeTruthy();

    fireEvent.click(
      screen.getByRole("button", { name: "Refresh response status" }),
    );
    expect(
      await screen.findByText("Project owner note: Please include online payment options."),
    ).toBeTruthy();
    const answer = screen.getByLabelText("Your answer");
    fireEvent.change(answer, {
      target: { value: "Cash and credit cards." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Submit answer" }));

    await waitFor(() => {
      expect(mockedSubmitAnswer).toHaveBeenCalledWith(
        "R".repeat(43),
        "clarification-payment",
        "Cash and credit cards.",
      );
    });
    expect(
      await screen.findByText("Cash and credit cards."),
    ).toBeTruthy();
  });

  it("preserves an unsaved answer draft when refreshing a portal", async () => {
    const portal = {
      analysisId: "analysis-1",
      inputText: "Customers can place orders.",
      clarifications: [
        {
          id: "clarification-payment",
          question: "Which payment methods?",
          reason: "Missing information.",
          relatedRequirementIds: [],
        },
      ],
      responses: [
        {
          id: "response-1",
          analysisId: "analysis-1",
          invitationId: "invitation-1",
          clarificationId: "clarification-payment",
          answerText: "Cash.",
          status: "requiring_clarification" as const,
          ownerNote: "Please include online payment options.",
          submittedAt: "2026-12-11T12:00:00.000Z",
          updatedAt: "2026-12-11T12:00:00.000Z",
        },
      ],
      invitation: {
        invitedEmail: null,
        expiresAt: "2099-01-01T00:00:00.000Z",
      },
    };
    mockedGetClientPortal
      .mockResolvedValueOnce(portal)
      .mockResolvedValueOnce(portal);

    render(<ClientPortalPage token={"S".repeat(43)} />);
    const answer = await screen.findByLabelText("Your answer");
    fireEvent.change(answer, {
      target: { value: "Cash, credit and debit cards." },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Refresh response status" }),
    );

    await waitFor(() => {
      expect(
        (screen.getByLabelText("Your answer") as HTMLTextAreaElement).value,
      ).toBe("Cash, credit and debit cards.");
    });
  });
});
