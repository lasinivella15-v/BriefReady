import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createClientInvitation,
  getClientInvitations,
  getClarificationResponses,
  revokeClientInvitation,
  reviewClarificationResponse,
} from "../services/analysisService";
import ClientCollaborationPanel from "./ClientCollaborationPanel";

vi.mock("../services/analysisService", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../services/analysisService")>();
  return {
    ...actual,
    createClientInvitation: vi.fn(),
    getClientInvitations: vi.fn(),
    getClarificationResponses: vi.fn(),
    revokeClientInvitation: vi.fn(),
    reviewClarificationResponse: vi.fn(),
  };
});

const mockedCreate = vi.mocked(createClientInvitation);
const mockedGetInvitations = vi.mocked(getClientInvitations);
const mockedGetResponses = vi.mocked(getClarificationResponses);
const mockedRevoke = vi.mocked(revokeClientInvitation);
const mockedReview = vi.mocked(reviewClarificationResponse);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("ClientCollaborationPanel", () => {
  it("creates and revokes invitations and reviews client responses", async () => {
    mockedGetInvitations.mockResolvedValue([
      {
        id: "invitation-1",
        invitedEmail: "client@example.test",
        expiresAt: "2099-01-01T00:00:00.000Z",
        revokedAt: null,
        createdAt: "2026-12-11T12:00:00.000Z",
        active: true,
      },
    ]);
    mockedGetResponses.mockResolvedValue([
      {
        id: "response-1",
        analysisId: "analysis-1",
        invitationId: "invitation-1",
        clarificationId: "clarification-payment",
        answerText: "Support card payments.",
        status: "submitted",
        ownerNote: null,
        submittedAt: "2026-12-11T12:10:00.000Z",
        updatedAt: "2026-12-11T12:10:00.000Z",
      },
    ]);
    mockedCreate.mockResolvedValue({
      id: "invitation-2",
      invitedEmail: "client@example.test",
      expiresAt: "2099-01-01T00:00:00.000Z",
      revokedAt: null,
      createdAt: "2026-12-11T12:20:00.000Z",
      active: true,
      rawToken: "D".repeat(43),
    });
    mockedRevoke.mockResolvedValue(undefined);
    mockedReview.mockImplementation(async (_analysisId, _responseId, status, note) => ({
      id: "response-1",
      analysisId: "analysis-1",
      invitationId: "invitation-1",
      clarificationId: "clarification-payment",
      answerText: "Support card payments.",
      status,
      ownerNote: note ?? null,
      submittedAt: "2026-12-11T12:10:00.000Z",
      updatedAt: "2026-12-11T12:20:00.000Z",
    }));

    render(<ClientCollaborationPanel analysisId="analysis-1" />);

    expect(await screen.findByText(/No email|client@example\.test/i)).toBeTruthy();
    fireEvent.change(
      screen.getByLabelText(/Invited email/i),
      { target: { value: "client@example.test" } },
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Create invitation" }),
    );
    await waitFor(() => {
      expect(mockedCreate).toHaveBeenCalled();
    });
    expect(
      (screen.getByLabelText("Client invitation link") as HTMLInputElement)
        .value,
    ).toContain("/portal/");
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    fireEvent.click(screen.getByRole("button", { name: "Copy link" }));
    expect(await screen.findByText("Invitation link copied to clipboard.")).toBeTruthy();
    expect(writeText).toHaveBeenCalledWith(
      `${window.location.origin}/portal/${"D".repeat(43)}`,
    );

    fireEvent.change(
      screen.getByLabelText("Owner note"),
      { target: { value: "Confirmed." } },
    );
    fireEvent.click(screen.getByRole("button", { name: "Accept" }));
    await waitFor(() => {
      expect(mockedReview).toHaveBeenCalledWith(
        "analysis-1",
        "response-1",
        "accepted",
        "Confirmed.",
      );
    });
    expect(await screen.findByText(/Status: accepted/i)).toBeTruthy();
    expect(screen.getByText("Confirmed.")).toBeTruthy();

    fireEvent.change(
      screen.getByLabelText("Owner note"),
      { target: { value: "Please include online payment options." } },
    );
    fireEvent.click(screen.getByRole("button", { name: "Request changes" }));
    await waitFor(() => {
      expect(mockedReview).toHaveBeenLastCalledWith(
        "analysis-1",
        "response-1",
        "requiring_clarification",
        "Please include online payment options.",
      );
    });
    expect(await screen.findByText(/Status: Changes requested/i)).toBeTruthy();
    expect(
      screen.getByText("Owner note: Please include online payment options."),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Revoke" }));
    await waitFor(() => {
      expect(mockedRevoke).toHaveBeenCalledWith(
        "analysis-1",
        "invitation-1",
      );
    });
  });

  it("explains clipboard failures and shows invitation expiry and revocation", async () => {
    mockedGetInvitations.mockResolvedValue([
      {
        id: "expired-invitation",
        invitedEmail: "expired@example.test",
        expiresAt: "2020-01-01T00:00:00.000Z",
        revokedAt: null,
        createdAt: "2019-12-01T00:00:00.000Z",
        active: false,
      },
      {
        id: "revoked-invitation",
        invitedEmail: "revoked@example.test",
        expiresAt: "2099-01-01T00:00:00.000Z",
        revokedAt: "2026-12-01T00:00:00.000Z",
        createdAt: "2026-11-01T00:00:00.000Z",
        active: false,
      },
    ]);
    mockedGetResponses.mockResolvedValue([]);
    mockedCreate.mockResolvedValue({
      id: "invitation-3",
      invitedEmail: null,
      expiresAt: "2099-01-01T00:00:00.000Z",
      revokedAt: null,
      createdAt: "2026-12-11T12:20:00.000Z",
      active: true,
      rawToken: "E".repeat(43),
    });

    render(<ClientCollaborationPanel analysisId="analysis-1" />);
    expect(await screen.findByText("expired@example.test · Expired")).toBeTruthy();
    expect(screen.getByText("revoked@example.test · Revoked")).toBeTruthy();
    expect(screen.getAllByText(/Expires /).length).toBe(2);

    const writeText = vi.fn().mockRejectedValue(new Error("denied"));
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    fireEvent.click(screen.getByRole("button", { name: "Create invitation" }));
    fireEvent.click(await screen.findByRole("button", { name: "Copy link" }));
    expect(
      (await screen.findByRole("alert")).textContent,
    ).toContain("Select the link and copy it manually.");
  });

  it("keeps a saved owner note in the review field after loading responses", async () => {
    mockedGetInvitations.mockResolvedValue([]);
    mockedGetResponses.mockResolvedValue([
      {
        id: "response-1",
        analysisId: "analysis-1",
        invitationId: "invitation-1",
        clarificationId: "clarification-payment",
        answerText: "Cash payments.",
        status: "requiring_clarification",
        ownerNote: "Please include online payment options.",
        submittedAt: "2026-12-11T12:10:00.000Z",
        updatedAt: "2026-12-11T12:20:00.000Z",
      },
    ]);
    mockedReview.mockImplementation(
      async (_analysisId, _responseId, status, note) => ({
        id: "response-1",
        analysisId: "analysis-1",
        invitationId: "invitation-1",
        clarificationId: "clarification-payment",
        answerText: "Cash payments.",
        status,
        ownerNote: note ?? null,
        submittedAt: "2026-12-11T12:10:00.000Z",
        updatedAt: "2026-12-11T12:30:00.000Z",
      }),
    );

    render(<ClientCollaborationPanel analysisId="analysis-1" />);
    const ownerNote = await screen.findByLabelText("Owner note");
    expect((ownerNote as HTMLTextAreaElement).value).toBe(
      "Please include online payment options.",
    );
    fireEvent.click(screen.getByRole("button", { name: "Accept" }));

    await waitFor(() => {
      expect(mockedReview).toHaveBeenCalledWith(
        "analysis-1",
        "response-1",
        "accepted",
        "Please include online payment options.",
      );
    });
  });
});
