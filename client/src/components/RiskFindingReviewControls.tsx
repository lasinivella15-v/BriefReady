import { useEffect, useId, useRef, useState } from "react";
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
  RiskFindingDecisionStatus,
} from "../types/review";

const historyPageSize = 20;

const decisionLabels: Record<RiskFindingDecisionStatus, string> = {
  accepted: "Accepted",
  rejected: "Rejected",
  needs_clarification: "Needs clarification",
};

function formatTimestamp(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "Time unavailable";
  }
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function sortEvents(events: RiskFindingDecisionEvent[]) {
  return [...events].sort(
    (first, second) =>
      first.occurredAt.localeCompare(second.occurredAt) ||
      first.id.localeCompare(second.id),
  );
}

function getReviewErrorMessage(error: unknown): string {
  if (!(error instanceof AnalysisRequestError)) {
    return "The risk review couldn't be saved. Check your connection and try again.";
  }

  if (error.status === 401) {
    return "Your session has expired. Sign in again to continue.";
  }
  if (error.status === 403) {
    return "You aren't authorized to review this finding.";
  }
  if (error.status === 404) {
    return "This risk finding is no longer available. Reload the saved analysis.";
  }
  if (error.status === 409) {
    return "This risk finding has changed. Reload the saved analysis before reviewing it.";
  }
  return error.message;
}

export default function RiskFindingReviewControls({
  analysisId,
  riskFindingId,
  riskTitle,
}: {
  analysisId: string;
  riskFindingId: string;
  riskTitle: string;
}) {
  const regionId = useId();
  const [decision, setDecision] = useState<RiskFindingDecision | null>(null);
  const [noteDraft, setNoteDraft] = useState("");
  const [events, setEvents] = useState<RiskFindingDecisionEvent[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [historyError, setHistoryError] = useState("");
  const [actionError, setActionError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [retryCount, setRetryCount] = useState(0);
  const saveInProgressRef = useRef(false);

  useEffect(() => {
    let active = true;
    setIsLoading(true);
    setLoadError("");
    setHistoryError("");
    setActionError("");
    setSuccessMessage("");

    void Promise.all([
      getRiskFindingDecision(analysisId, riskFindingId),
      getRiskFindingDecisionHistory(
        analysisId,
        riskFindingId,
        historyPageSize,
      ),
    ])
      .then(([savedDecision, history]) => {
        if (!active) {
          return;
        }
        setDecision(savedDecision);
        setNoteDraft(savedDecision?.ownerNote ?? "");
        setEvents(sortEvents(history.events));
        setNextCursor(history.pagination.nextCursor);
      })
      .catch((error: unknown) => {
        if (active) {
          setLoadError(getReviewErrorMessage(error));
        }
      })
      .finally(() => {
        if (active) {
          setIsLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [analysisId, riskFindingId, retryCount]);

  function applySavedDecision(
    savedDecision: RiskFindingDecision,
    event: RiskFindingDecisionEvent | null,
    message: string,
  ) {
    setDecision(savedDecision);
    setNoteDraft(savedDecision.ownerNote ?? "");
    if (event) {
      setEvents((current) => sortEvents([...current, event]));
    }
    setActionError("");
    setSuccessMessage(message);
  }

  async function submitDecision(status: RiskFindingDecisionStatus) {
    if (saveInProgressRef.current || isLoading || loadError) {
      return;
    }
    saveInProgressRef.current = true;
    setIsSaving(true);
    setActionError("");
    setSuccessMessage("");
    try {
      const result = await saveRiskFindingDecision(
        analysisId,
        riskFindingId,
        status,
      );
      applySavedDecision(result.decision, result.event, "Decision saved.");
    } catch (error) {
      setActionError(getReviewErrorMessage(error));
    } finally {
      saveInProgressRef.current = false;
      setIsSaving(false);
    }
  }

  async function submitNote(ownerNote: string | null) {
    if (
      saveInProgressRef.current ||
      isLoading ||
      loadError ||
      !decision
    ) {
      return;
    }
    if (
      ownerNote !== null &&
      (!ownerNote.trim() || ownerNote.trim().length > 2000)
    ) {
      setActionError("Review notes must contain 1–2,000 non-space characters.");
      return;
    }

    saveInProgressRef.current = true;
    setIsSaving(true);
    setActionError("");
    setSuccessMessage("");
    try {
      const result = await updateRiskFindingReviewNote(
        analysisId,
        riskFindingId,
        ownerNote?.trim() ?? null,
      );
      applySavedDecision(
        result.decision,
        result.event,
        ownerNote === null ? "Review note cleared." : "Review note saved.",
      );
    } catch (error) {
      setActionError(getReviewErrorMessage(error));
    } finally {
      saveInProgressRef.current = false;
      setIsSaving(false);
    }
  }

  async function loadOlderHistory() {
    if (!nextCursor || isLoadingMore) {
      return;
    }
    setIsLoadingMore(true);
    setHistoryError("");
    try {
      const page = await getRiskFindingDecisionHistory(
        analysisId,
        riskFindingId,
        historyPageSize,
        nextCursor,
      );
      setEvents((current) => sortEvents([...current, ...page.events]));
      setNextCursor(page.pagination.nextCursor);
    } catch (error) {
      setHistoryError(getReviewErrorMessage(error));
    } finally {
      setIsLoadingMore(false);
    }
  }

  return (
    <section
      className="br-risk-review"
      aria-labelledby={regionId}
      aria-busy={isLoading || isSaving || isLoadingMore}
    >
      <h5 id={regionId} className="br-risk-review-heading">
        Owner review
      </h5>
      <p className="br-risk-review-description">
        This recorded decision is separate from the AI-generated suggestion.
      </p>

      {isLoading && (
        <p role="status" className="br-risk-review-message">
          Loading owner review…
        </p>
      )}

      {!isLoading && loadError && (
        <div>
          <p role="alert" className="br-risk-review-error">
            {loadError}
          </p>
          <button
            type="button"
            className="br-btn br-btn-quiet br-btn-sm"
            onClick={() => setRetryCount((count) => count + 1)}
          >
            Retry loading review
          </button>
        </div>
      )}

      {!isLoading && !loadError && (
        <>
          <div className="br-risk-review-current" aria-live="polite">
            {decision ? (
              <>
                <p>
                  <strong>Current decision:</strong>{" "}
                  {decisionLabels[decision.status]}
                </p>
                <p>
                  Reviewed by account {decision.updatedByUserId} ·{" "}
                  <time dateTime={decision.updatedAt}>
                    {formatTimestamp(decision.updatedAt)}
                  </time>
                </p>
              </>
            ) : (
              <p>No owner decision recorded.</p>
            )}
          </div>

          <div
            className="br-risk-review-actions"
            role="group"
            aria-label={`Decision for ${riskTitle}`}
          >
            <button
              type="button"
              className="br-btn br-btn-secondary br-btn-sm"
              aria-pressed={decision?.status === "accepted"}
              disabled={isSaving}
              onClick={() => void submitDecision("accepted")}
            >
              Accept
            </button>
            <button
              type="button"
              className="br-btn br-btn-secondary br-btn-sm"
              aria-pressed={decision?.status === "rejected"}
              disabled={isSaving}
              onClick={() => void submitDecision("rejected")}
            >
              Reject
            </button>
            <button
              type="button"
              className="br-btn br-btn-secondary br-btn-sm"
              aria-pressed={decision?.status === "needs_clarification"}
              disabled={isSaving}
              onClick={() => void submitDecision("needs_clarification")}
            >
              Needs clarification
            </button>
          </div>

          <div className="br-risk-review-note">
            <label htmlFor={`${regionId}-note`}>Owner review note</label>
            <textarea
              id={`${regionId}-note`}
              value={noteDraft}
              maxLength={2000}
              disabled={!decision || isSaving}
              onChange={(event) => {
                setNoteDraft(event.target.value);
                setActionError("");
                setSuccessMessage("");
              }}
              aria-describedby={`${regionId}-note-help`}
            />
            <p id={`${regionId}-note-help`}>
              Record your own context; this note is not an AI suggestion.
            </p>
            {noteDraft.length > 0 && !noteDraft.trim() && (
              <p role="alert" className="br-risk-review-error">
                Review notes cannot be blank. Use Clear note to remove a saved
                note.
              </p>
            )}
            <div className="br-risk-review-actions">
              <button
                type="button"
                className="br-btn br-btn-primary br-btn-sm"
                disabled={
                  !decision ||
                  isSaving ||
                  noteDraft.trim() === (decision?.ownerNote ?? "")
                }
                onClick={() => void submitNote(noteDraft)}
              >
                Save note
              </button>
              {decision &&
                (decision.ownerNote !== null || noteDraft.length > 0) && (
                  <button
                    type="button"
                    className="br-btn br-btn-quiet br-btn-sm"
                    disabled={isSaving}
                    onClick={() => void submitNote(null)}
                  >
                    Clear note
                  </button>
                )}
            </div>
          </div>

          {actionError && (
            <p role="alert" className="br-risk-review-error">
              {actionError}
            </p>
          )}
          {isSaving && (
            <p role="status" className="br-risk-review-message">
              Saving owner review…
            </p>
          )}
          {successMessage && (
            <p role="status" className="br-risk-review-success">
              {successMessage}
            </p>
          )}

          <div className="br-risk-review-history">
            <h6>Decision history</h6>
            {events.length === 0 ? (
              <p>No decision history yet.</p>
            ) : (
              <ol>
                {events.map((event) => (
                  <li key={event.id}>
                    <p>
                      <time dateTime={event.occurredAt}>
                        {formatTimestamp(event.occurredAt)}
                      </time>{" "}
                      · Recorded by account {event.actorUserId}
                    </p>
                    <p>
                      {event.beforeStatus
                        ? decisionLabels[event.beforeStatus]
                        : "No decision"}{" "}
                      → {decisionLabels[event.afterStatus]}
                    </p>
                    {event.beforeOwnerNote !== null && (
                      <p>
                        Previous note: <q>{event.beforeOwnerNote}</q>
                      </p>
                    )}
                    {event.afterOwnerNote !== null && (
                      <p>
                        Owner note: <q>{event.afterOwnerNote}</q>
                      </p>
                    )}
                  </li>
                ))}
              </ol>
            )}
            {historyError && (
              <p role="alert" className="br-risk-review-error">
                {historyError}
              </p>
            )}
            {nextCursor && (
              <button
                type="button"
                className="br-btn br-btn-quiet br-btn-sm"
                disabled={isLoadingMore}
                onClick={() => void loadOlderHistory()}
              >
                {isLoadingMore
                  ? "Loading older history…"
                  : historyError
                    ? "Retry loading older history"
                    : "Load older history"}
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
