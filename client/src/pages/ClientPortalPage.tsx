import { useEffect, useState } from "react";
import {
  AnalysisRequestError,
  getClientPortal,
  submitClientClarificationAnswer,
} from "../services/analysisService";
import type {
  ClientPortalAnalysis,
} from "../types/review";

export default function ClientPortalPage({ token }: { token: string }) {
  const [portal, setPortal] = useState<ClientPortalAnalysis | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState("");
  const [saveMessage, setSaveMessage] = useState("");
  const [savingId, setSavingId] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [editedAnswerIds, setEditedAnswerIds] = useState<Set<string>>(
    () => new Set(),
  );

  async function refreshPortal() {
    setIsRefreshing(true);
    setErrorMessage("");
    try {
      const result = await getClientPortal(token);
      setPortal(result);
      setAnswers((current) => {
        const latestAnswers = Object.fromEntries(
          result.responses.map((response) => [
            response.clarificationId,
            response.answerText,
          ]),
        );
        for (const clarificationId of editedAnswerIds) {
          if (current[clarificationId] !== undefined) {
            latestAnswers[clarificationId] = current[clarificationId];
          }
        }
        return latestAnswers;
      });
    } catch (error) {
      setPortal(null);
      setAnswers({});
      setErrorMessage(
        error instanceof AnalysisRequestError
          ? error.message
          : "This invitation is unavailable.",
      );
    } finally {
      setIsRefreshing(false);
    }
  }

  useEffect(() => {
    let active = true;
    setIsLoading(true);
    setErrorMessage("");
    setPortal(null);
    setAnswers({});
    setEditedAnswerIds(new Set());
    void getClientPortal(token)
      .then((result) => {
        if (!active) return;
        setPortal(result);
        setAnswers(
          Object.fromEntries(
            result.responses.map((response) => [
              response.clarificationId,
              response.answerText,
            ]),
          ),
        );
      })
      .catch((error: unknown) => {
        if (!active) return;
        setErrorMessage(
          error instanceof AnalysisRequestError
            ? error.message
            : "This invitation is unavailable.",
        );
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  return (
    <section className="br-page-shell max-w-4xl" aria-labelledby="client-portal-heading">
      <header className="br-saved-heading">
        <p className="br-eyebrow">BriefReady client portal</p>
        <h1 id="client-portal-heading" className="br-page-title mt-2">
          Project clarification
        </h1>
      </header>
      {isLoading && (
        <p className="br-card mt-6 p-5" role="status">
          Loading invitation...
        </p>
      )}
      {!isLoading && errorMessage && (
        <p className="br-alert br-alert-error mt-6 p-5" role="alert">
          {errorMessage}
        </p>
      )}
      {!isLoading && portal && (
        <div className="mt-6 space-y-5">
          <div className="flex justify-end">
            <button
              type="button"
              className="br-btn br-btn-secondary br-btn-sm"
              onClick={() => void refreshPortal()}
              disabled={isRefreshing}
            >
              {isRefreshing ? "Refreshing..." : "Refresh response status"}
            </button>
          </div>
          <section className="br-card p-5" aria-labelledby="original-request-heading">
            <h2 id="original-request-heading" className="br-section-title">
              Original client request
            </h2>
            <p className="br-saved-request mt-3 whitespace-pre-wrap break-words">
              {portal.inputText}
            </p>
          </section>

          {saveMessage && (
            <p className="br-alert br-alert-success p-4" role="status">
              {saveMessage}
            </p>
          )}

          {portal.clarifications.length === 0 ? (
            <p className="br-empty-state p-5">
              No clarification questions were included in this analysis.
            </p>
          ) : (
            <div className="space-y-4">
              {portal.clarifications.map((clarification) => {
                const response = portal.responses.find(
                  (item) => item.clarificationId === clarification.id,
                );
                const isAccepted = response?.status === "accepted";
                return (
                  <form
                    className="br-card p-5"
                    key={clarification.id}
                    onSubmit={async (event) => {
                      event.preventDefault();
                      const answerText = answers[clarification.id] ?? "";
                      if (!answerText.trim()) return;
                      setSavingId(clarification.id);
                      setSaveMessage("");
                      try {
                        const saved =
                          await submitClientClarificationAnswer(
                            token,
                            clarification.id,
                            answerText,
                          );
                        setPortal((current) =>
                          current
                            ? {
                                ...current,
                                responses: [
                                  ...current.responses.filter(
                                    (item) =>
                                      item.clarificationId !==
                                      clarification.id,
                                  ),
                                  saved,
                                ],
                              }
                            : current,
                        );
                        setEditedAnswerIds((current) => {
                          const next = new Set(current);
                          next.delete(clarification.id);
                          return next;
                        });
                        setSaveMessage("Your answer was submitted.");
                      } catch (error) {
                        setErrorMessage(
                          error instanceof AnalysisRequestError
                            ? error.message
                            : "Your answer couldn't be submitted.",
                        );
                      } finally {
                        setSavingId(null);
                      }
                    }}
                  >
                    <h3 className="br-card-title">{clarification.question}</h3>
                    <p className="br-body-muted mt-2 text-sm">
                      {clarification.reason}
                    </p>
                    {response?.ownerNote && (
                      <p className="br-alert br-alert-warning mt-3 p-3 text-sm">
                        Project owner note: {response.ownerNote}
                      </p>
                    )}
                    {isAccepted ? (
                      <p className="br-output-empty mt-4">
                        This answer has been accepted and can no longer be changed.
                      </p>
                    ) : (
                      <>
                        <label
                          className="br-field-label mt-4"
                          htmlFor={`answer-${clarification.id}`}
                        >
                          Your answer
                        </label>
                        <textarea
                          id={`answer-${clarification.id}`}
                          className="br-input br-textarea mt-2"
                          rows={4}
                          maxLength={4000}
                          value={answers[clarification.id] ?? ""}
                          onChange={(event) => {
                            setAnswers((current) => ({
                              ...current,
                              [clarification.id]: event.target.value,
                            }));
                            setEditedAnswerIds((current) =>
                              new Set(current).add(clarification.id),
                            );
                          }}
                        />
                        <button
                          type="submit"
                          className="br-btn br-btn-primary mt-3"
                          disabled={
                            savingId === clarification.id ||
                            !(answers[clarification.id] ?? "").trim()
                          }
                        >
                          {savingId === clarification.id
                            ? "Submitting..."
                            : "Submit answer"}
                        </button>
                      </>
                    )}
                  </form>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
