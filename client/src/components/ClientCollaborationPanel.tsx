import { useEffect, useState } from "react";
import { Copy, Link2, RotateCcw } from "lucide-react";
import {
  AnalysisRequestError,
  createClientInvitation,
  getClientInvitations,
  getClarificationResponses,
  revokeClientInvitation,
  reviewClarificationResponse,
} from "../services/analysisService";
import type {
  ClientInvitationSummary,
  ClarificationResponse,
} from "../types/review";

function formatInvitationExpiry(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Expiry unavailable"
    : `Expires ${new Intl.DateTimeFormat(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(date)}`;
}

function formatResponseStatus(
  status: ClarificationResponse["status"],
): string {
  const labels: Record<ClarificationResponse["status"], string> = {
    submitted: "Submitted",
    reviewed: "Reviewed",
    accepted: "Accepted",
    requiring_clarification: "Changes requested",
  };
  return labels[status];
}

function formatResponseDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Date unavailable"
    : new Intl.DateTimeFormat(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(date);
}

export default function ClientCollaborationPanel({
  analysisId,
  onResponsesChange,
}: {
  analysisId: string;
  onResponsesChange?: (responses: ClarificationResponse[]) => void;
}) {
  const [invitations, setInvitations] = useState<ClientInvitationSummary[]>([]);
  const [responses, setResponses] = useState<ClarificationResponse[]>([]);
  const [invitedEmail, setInvitedEmail] = useState("");
  const [expiresInHours, setExpiresInHours] = useState(168);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [rawToken, setRawToken] = useState("");
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [isCreatingInvitation, setIsCreatingInvitation] = useState(false);
  const [revokingInvitationIds, setRevokingInvitationIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [reviewingResponseIds, setReviewingResponseIds] = useState<Set<string>>(
    () => new Set(),
  );

  async function load() {
    setIsLoading(true);
    setErrorMessage("");
    try {
      const [nextInvitations, nextResponses] = await Promise.all([
        getClientInvitations(analysisId),
        getClarificationResponses(analysisId),
      ]);
      setInvitations(nextInvitations);
      setResponses(nextResponses);
      setNotes((current) => {
        const next = { ...current };
        for (const response of nextResponses) {
          if (next[response.id] === undefined) {
            next[response.id] = response.ownerNote ?? "";
          }
        }
        return next;
      });
    } catch (error) {
      setErrorMessage(
        error instanceof AnalysisRequestError
          ? error.message
          : "Couldn't load client collaboration.",
      );
    } finally {
      setIsLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, [analysisId]);

  useEffect(() => {
    onResponsesChange?.(responses);
  }, [responses, onResponsesChange]);

  async function createInvitation() {
    if (isCreatingInvitation) return;
    setErrorMessage("");
    setSuccessMessage("");
    setRawToken("");
    setIsCreatingInvitation(true);
    try {
      const invitation = await createClientInvitation(
        analysisId,
        invitedEmail.trim() || undefined,
        expiresInHours,
      );
      setRawToken(invitation.rawToken);
      setSuccessMessage("Invitation created. Copy the one-time link now.");
      await load();
    } catch (error) {
      setErrorMessage(
        error instanceof AnalysisRequestError
          ? error.message
          : "Couldn't create the invitation.",
      );
    } finally {
      setIsCreatingInvitation(false);
    }
  }

  async function revoke(invitationId: string) {
    if (revokingInvitationIds.has(invitationId)) return;
    setErrorMessage("");
    setRevokingInvitationIds((current) => new Set(current).add(invitationId));
    try {
      await revokeClientInvitation(analysisId, invitationId);
      setSuccessMessage("Invitation revoked.");
      await load();
    } catch (error) {
      setErrorMessage(
        error instanceof AnalysisRequestError
          ? error.message
          : "Couldn't revoke the invitation.",
      );
    } finally {
      setRevokingInvitationIds((current) => {
        const next = new Set(current);
        next.delete(invitationId);
        return next;
      });
    }
  }

  async function review(
    responseId: string,
    status: "reviewed" | "accepted" | "requiring_clarification",
  ) {
    if (reviewingResponseIds.has(responseId)) return;
    setErrorMessage("");
    setReviewingResponseIds((current) => new Set(current).add(responseId));
    try {
      const updatedResponse = await reviewClarificationResponse(
        analysisId,
        responseId,
        status,
        notes[responseId],
      );
      setResponses((current) =>
        current.map((response) =>
          response.id === updatedResponse.id ? updatedResponse : response,
        ),
      );
      setNotes((current) => ({
        ...current,
        [updatedResponse.id]: updatedResponse.ownerNote ?? "",
      }));
      setSuccessMessage("Client response updated.");
    } catch (error) {
      setErrorMessage(
        error instanceof AnalysisRequestError
          ? error.message
          : "Couldn't update the client response.",
      );
    } finally {
      setReviewingResponseIds((current) => {
        const next = new Set(current);
        next.delete(responseId);
        return next;
      });
    }
  }

  async function copyPortalLink() {
    if (!portalLink) return;
    setErrorMessage("");
    setSuccessMessage("");
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error("Clipboard access is unavailable.");
      }
      await navigator.clipboard.writeText(portalLink);
      setSuccessMessage("Invitation link copied to clipboard.");
    } catch {
      setErrorMessage(
        "Couldn't copy the link automatically. Select the link and copy it manually.",
      );
    }
  }

  const portalLink =
    rawToken && typeof window !== "undefined"
      ? `${window.location.origin}/portal/${rawToken}`
      : "";

  return (
    <section
      className="br-output-section br-client-collaboration"
      aria-labelledby="client-collaboration-heading"
    >
      <header className="br-output-section-heading">
        <div>
          <h3 id="client-collaboration-heading" className="br-section-title">
            Client collaboration
          </h3>
          <p className="br-output-section-description">
            Invite a client to answer clarification questions securely.
          </p>
        </div>
      </header>

      {errorMessage && (
        <p className="br-alert br-alert-error p-4" role="alert">
          {errorMessage}
        </p>
      )}
      {successMessage && (
        <p className="br-alert br-alert-success mt-3 p-4" role="status">
          {successMessage}
        </p>
      )}

      <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_180px_auto]">
        <label className="br-field-label">
          Invited email (optional)
          <input
            className="br-input mt-1"
            type="email"
            value={invitedEmail}
            onChange={(event) => setInvitedEmail(event.target.value)}
          />
        </label>
        <label className="br-field-label">
          Expiry
          <select
            className="br-input mt-1"
            value={expiresInHours}
            onChange={(event) => setExpiresInHours(Number(event.target.value))}
          >
            <option value={24}>24 hours</option>
            <option value={168}>7 days</option>
            <option value={720}>30 days</option>
          </select>
        </label>
        <button
          type="button"
          className="br-btn br-btn-primary self-end"
          onClick={() => void createInvitation()}
          disabled={isCreatingInvitation || isLoading}
        >
          <Link2 size={15} aria-hidden="true" />
          {isCreatingInvitation ? "Creating..." : "Create invitation"}
        </button>
      </div>

      {portalLink && (
        <div className="br-card mt-4 flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
          <input
            type="text"
            readOnly
            value={portalLink}
            aria-label="Client invitation link"
            onFocus={(event) => event.currentTarget.select()}
            className="br-input min-w-0 flex-1 font-mono text-xs"
          />
          <button
            type="button"
            className="br-btn br-btn-secondary br-btn-sm"
            onClick={() => void copyPortalLink()}
          >
            <Copy size={15} aria-hidden="true" />
            Copy link
          </button>
        </div>
      )}

      {isLoading ? (
        <p className="br-output-empty mt-5" role="status">
          Loading collaboration...
        </p>
      ) : (
        <>
          <h4 className="br-card-title mt-6">Invitations</h4>
          {invitations.length === 0 ? (
            <p className="br-output-empty mt-2">No invitations created.</p>
          ) : (
            <ul className="mt-2 space-y-2">
              {invitations.map((invitation) => (
                <li className="br-output-card" key={invitation.id}>
                  <p className="text-sm">
                    {invitation.invitedEmail ?? "No email specified"} ·{" "}
                    {invitation.revokedAt
                      ? "Revoked"
                      : invitation.active
                        ? "Active"
                        : "Expired"}
                  </p>
                  <p className="mt-1 text-xs text-slate-600">
                    {formatInvitationExpiry(invitation.expiresAt)}
                  </p>
                  {invitation.active && (
                    <button
                      type="button"
                      className="br-btn br-btn-danger br-btn-sm mt-3"
                      onClick={() => void revoke(invitation.id)}
                      disabled={revokingInvitationIds.has(invitation.id)}
                    >
                      {revokingInvitationIds.has(invitation.id)
                        ? "Revoking..."
                        : "Revoke"}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}

          <h4 className="br-card-title mt-6">Client responses</h4>
          {responses.length === 0 ? (
            <p className="br-output-empty mt-2">
              No clarification answers have been submitted.
            </p>
          ) : (
            <ul className="mt-2 space-y-3">
              {responses.map((response) => (
                <li className="br-output-card" key={response.id}>
                  <p className="text-xs text-slate-600">
                    Question ID: {response.clarificationId} · Status:{" "}
                    {formatResponseStatus(response.status)}
                  </p>
                  <p className="mt-1 text-xs text-slate-600">
                    Submitted {formatResponseDate(response.submittedAt)} ·
                    Updated {formatResponseDate(response.updatedAt)}
                  </p>
                  <p className="br-output-description mt-2">
                    {response.answerText}
                  </p>
                  {response.ownerNote && (
                    <p className="mt-2 text-sm">
                      Owner note: {response.ownerNote}
                    </p>
                  )}
                  <label
                    className="br-field-label mt-3"
                    htmlFor={`response-note-${response.id}`}
                  >
                    Owner note
                  </label>
                  <textarea
                    id={`response-note-${response.id}`}
                    className="br-input br-textarea mt-1"
                    rows={2}
                    maxLength={2000}
                    value={notes[response.id] ?? ""}
                    onChange={(event) =>
                      setNotes((current) => ({
                        ...current,
                        [response.id]: event.target.value,
                      }))
                    }
                  />
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="br-btn br-btn-secondary br-btn-sm"
                      onClick={() => void review(response.id, "reviewed")}
                      disabled={reviewingResponseIds.has(response.id)}
                    >
                      {reviewingResponseIds.has(response.id)
                        ? "Saving..."
                        : "Mark reviewed"}
                    </button>
                    <button
                      type="button"
                      className="br-btn br-btn-success br-btn-sm"
                      onClick={() => void review(response.id, "accepted")}
                      disabled={reviewingResponseIds.has(response.id)}
                    >
                      {reviewingResponseIds.has(response.id)
                        ? "Saving..."
                        : "Accept"}
                    </button>
                    <button
                      type="button"
                      className="br-btn br-btn-danger br-btn-sm"
                      onClick={() =>
                        void review(response.id, "requiring_clarification")
                      }
                      disabled={reviewingResponseIds.has(response.id)}
                    >
                      <RotateCcw size={14} aria-hidden="true" />
                      Request changes
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
