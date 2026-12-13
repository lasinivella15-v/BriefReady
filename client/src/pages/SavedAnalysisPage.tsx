import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  CalendarDays,
  Check,
  Clock3,
  Printer,
  Layers3,
  Sparkles,
  X,
} from "lucide-react";
import RequirementReview from "../components/RequirementReview";
import AnalysisOutputSections from "../components/AnalysisOutputSections";
import AnalysisQualityReport from "../components/AnalysisQualityReport";
import CopyTextButton from "../components/CopyTextButton";
import ClientCollaborationPanel from "../components/ClientCollaborationPanel";
import {
  AnalysisRequestError,
  getAnalysisById,
  saveReviewItems,
  updateDeliverableChecklist,
  getReviewHistory,
} from "../services/analysisService";
import { navigateTo } from "../services/navigation";
import {
  restoreReviewItems,
  toPersistedReviewItems,
} from "../utils/analysisReview";
import { formatCompleteAnalysis } from "../utils/analysisExport";
import type { PersistedAnalysisResponse } from "../types/analysis";
import type {
  CandidateReviewItem,
  CandidateReviewStatus,
  ClarificationResponse,
  ReviewHistoryEvent,
} from "../types/review";
import type { DeliverableChecklistState } from "../types/analysisOutput";

interface SavedAnalysisPageProps {
  analysisId: string;
}

function formatCreatedAt(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "Date unavailable";
  }
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

const clientResponseStatusLabels: Record<
  ClarificationResponse["status"],
  string
> = {
  submitted: "Submitted",
  reviewed: "Reviewed",
  accepted: "Accepted",
  requiring_clarification: "Changes requested",
};

export default function SavedAnalysisPage({
  analysisId,
}: SavedAnalysisPageProps) {
  const [analysis, setAnalysis] =
    useState<PersistedAnalysisResponse | null>(null);
  const [reviewItems, setReviewItems] = useState<CandidateReviewItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [isReviewConflict, setIsReviewConflict] = useState(false);
  const [isNotFound, setIsNotFound] = useState(false);
  const [saveMessage, setSaveMessage] = useState("");
  const [pdfFeedback, setPdfFeedback] = useState<
    { type: "success" | "error"; message: string } | null
  >(null);
  const [retryCount, setRetryCount] = useState(0);
  const [updatingDeliverableIds, setUpdatingDeliverableIds] = useState<
    Set<string>
  >(() => new Set());
  const [reviewHistory, setReviewHistory] = useState<ReviewHistoryEvent[]>([]);
  const [clientResponses, setClientResponses] = useState<
    ClarificationResponse[]
  >([]);
  const [isReviewHistoryLoading, setIsReviewHistoryLoading] =
    useState(false);
  const [reviewHistoryError, setReviewHistoryError] = useState("");
  const saveInProgressRef = useRef(false);

  useEffect(() => {
    let active = true;
    setIsLoading(true);
    setErrorMessage("");
    setIsNotFound(false);
    setAnalysis(null);
    setReviewItems([]);
    setReviewHistory([]);
    setClientResponses([]);
    setReviewHistoryError("");

    void getAnalysisById(analysisId)
      .then((savedAnalysis) => {
        if (!active) {
          return;
        }
        setAnalysis(savedAnalysis);
        setReviewItems(restoreReviewItems(savedAnalysis));
        setIsReviewHistoryLoading(true);
        void getReviewHistory(savedAnalysis.id)
          .then((history) => {
            if (active) {
              setReviewHistory(history.events);
              setReviewHistoryError("");
            }
          })
          .catch(() => {
            if (active) {
              setReviewHistory([]);
              setReviewHistoryError(
                "Decision history couldn't be loaded.",
              );
            }
          })
          .finally(() => {
            if (active) {
              setIsReviewHistoryLoading(false);
            }
          });
      })
      .catch((error: unknown) => {
        if (!active) {
          return;
        }
        if (
          error instanceof AnalysisRequestError &&
          (error.status === 404 || error.code === "ANALYSIS_NOT_FOUND")
        ) {
          setIsNotFound(true);
          return;
        }
        setErrorMessage(
          error instanceof AnalysisRequestError
            ? error.message
            : "Couldn't load this saved analysis. Please try again.",
        );
      })
      .finally(() => {
        if (active) {
          setIsLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [analysisId, retryCount]);

  async function persistReviewChanges(nextItems: CandidateReviewItem[]) {
    if (!analysis || saveInProgressRef.current) {
      return;
    }

    const previousItems = reviewItems;
    saveInProgressRef.current = true;
    setReviewItems(nextItems);
    setIsSaving(true);
    setSaveMessage("");
    setErrorMessage("");
    setIsReviewConflict(false);

    try {
      const savedAnalysis = await saveReviewItems(
        analysis.id,
        toPersistedReviewItems(nextItems, analysis.extraction.candidates),
        analysis.reviewRevision,
      );
      setAnalysis(savedAnalysis);
      setReviewItems(restoreReviewItems(savedAnalysis));
      try {
        const history = await getReviewHistory(savedAnalysis.id);
        setReviewHistory(history.events);
        setReviewHistoryError("");
      } catch {
        setReviewHistory([]);
        setReviewHistoryError("Decision history couldn't be loaded.");
      }
      setSaveMessage("Review changes saved.");
    } catch (error) {
      setReviewItems(previousItems);
      setIsReviewConflict(
        error instanceof AnalysisRequestError &&
          error.code === "REVIEW_CONFLICT",
      );
      setErrorMessage(
        error instanceof AnalysisRequestError
          ? error.message
          : "Your review changes couldn't be saved. Please try again.",
      );
    } finally {
      saveInProgressRef.current = false;
      setIsSaving(false);
    }
  }

  function handleReviewStatusChange(
    temporaryId: string,
    status: Exclude<CandidateReviewStatus, "pending">,
    reviewNote: string | null,
  ) {
    const nextItems = reviewItems.map((item) =>
      item.candidate.temporaryId === temporaryId
        ? { ...item, status, reviewNote }
        : item,
    );
    void persistReviewChanges(nextItems);
  }

  function handleCandidateUpdate(
    updatedCandidate: CandidateReviewItem["candidate"],
  ) {
    const nextItems = reviewItems.map((item) =>
      item.candidate.temporaryId === updatedCandidate.temporaryId &&
      item.status === "pending"
        ? { ...item, candidate: updatedCandidate }
        : item,
    );
    void persistReviewChanges(nextItems);
  }

  async function persistDeliverableChecklist(
    deliverableId: string,
    checklistState: DeliverableChecklistState,
  ) {
    if (!analysis || updatingDeliverableIds.has(deliverableId)) {
      return;
    }

    setUpdatingDeliverableIds((current) =>
      new Set(current).add(deliverableId),
    );
    setErrorMessage("");
    setIsReviewConflict(false);

    try {
      const savedAnalysis = await updateDeliverableChecklist(
        analysis.id,
        deliverableId,
        checklistState,
      );
      const savedChecklistState =
        savedAnalysis.extraction.analysisOutput?.deliverables.find(
          (deliverable) => deliverable.id === deliverableId,
        )?.checklistState;
      if (!savedChecklistState) {
        throw new AnalysisRequestError(
          "BriefReady received an unexpected response. Please try again.",
          "INVALID_RESPONSE",
          null,
        );
      }
      setAnalysis((current) => {
        const output = current?.extraction.analysisOutput;
        if (!current || !output) {
          return current;
        }

        return {
          ...current,
          extraction: {
            ...current.extraction,
            analysisOutput: {
              ...output,
              deliverables: output.deliverables.map((deliverable) =>
                deliverable.id === deliverableId
                  ? { ...deliverable, checklistState: savedChecklistState }
                  : deliverable,
              ),
            },
          },
        };
      });
    } catch (error) {
      setErrorMessage(
        error instanceof AnalysisRequestError
          ? error.message
          : "That checklist change couldn't be saved. Please try again.",
      );
    } finally {
      setUpdatingDeliverableIds((current) => {
        const next = new Set(current);
        next.delete(deliverableId);
        return next;
      });
    }
  }

  function exportAnalysisAsPdf() {
    setPdfFeedback(null);
    try {
      if (typeof window.print !== "function") {
        throw new Error("Printing is not available in this browser.");
      }
      window.print();
      setPdfFeedback({
        type: "success",
        message: "Print dialog opened. Choose Save as PDF to export this analysis.",
      });
    } catch {
      setPdfFeedback({
        type: "error",
        message: "The print dialog could not be opened. Check your browser settings and try again.",
      });
    }
  }

  const reviewCounts = {
    pending: reviewItems.filter((item) => item.status === "pending").length,
    accepted: reviewItems.filter((item) => item.status === "accepted").length,
    rejected: reviewItems.filter((item) => item.status === "rejected").length,
  };
  const reviewedCount = reviewCounts.accepted + reviewCounts.rejected;
  const reviewProgress =
    reviewItems.length === 0 ? 0 : (reviewedCount / reviewItems.length) * 100;

  return (
    <section
      aria-labelledby="saved-analysis-heading"
      className="br-saved-analysis-page min-h-[65vh] bg-transparent"
    >
      <div className="br-page-shell max-w-5xl">
        <button
          type="button"
          onClick={() => navigateTo("/history")}
          className="br-btn br-btn-quiet br-btn-sm br-saved-back"
        >
          <ArrowLeft size={16} aria-hidden="true" />
          Back to analysis history
        </button>

        <header className="br-saved-heading mt-5">
          <p className="br-eyebrow flex items-center gap-2">
            <Layers3 size={15} aria-hidden="true" />
            Saved analysis
          </p>
          <h1 id="saved-analysis-heading" className="br-page-title mt-2">
            Analysis details
          </h1>
          <p className="br-body-muted mt-2 max-w-2xl sm:text-base">
            Review the original client request and refine each extracted
            requirement.
          </p>
        </header>

        {isLoading && (
          <div
            className="br-card br-saved-loading mt-7 p-5 sm:p-7"
            role="status"
            aria-live="polite"
          >
            <div className="w-full">
              <span className="sr-only">Loading saved analysis...</span>
              <div className="space-y-3" aria-hidden="true">
                <div className="br-skeleton h-5 w-1/3 rounded" />
                <div className="br-skeleton h-4 w-full rounded" />
                <div className="br-skeleton h-4 w-2/3 rounded" />
              </div>
            </div>
          </div>
        )}

        {!isLoading && isNotFound && (
          <div
            className="br-empty-state br-saved-message mt-7 p-6"
            role="status"
          >
            <h2 className="br-section-title">
              Analysis not found
            </h2>
            <p className="br-body-muted mt-2">
              This analysis may have been removed or may not be available to
              your account.
            </p>
          </div>
        )}

        {!isLoading && errorMessage && !isNotFound && !analysis && (
          <div
            className="br-alert br-alert-error br-saved-message mt-7 flex flex-col items-start gap-3 p-5 sm:flex-row sm:items-center sm:justify-between"
            role="alert"
          >
            <p className="flex items-start gap-2 text-sm leading-6">
              <AlertCircle
                size={17}
                className="mt-0.5 shrink-0"
                aria-hidden="true"
              />
              {errorMessage}
            </p>
            <button
              type="button"
              onClick={() => setRetryCount((count) => count + 1)}
              className="br-btn br-btn-secondary br-btn-sm"
            >
              Try again
            </button>
          </div>
        )}

        {!isLoading && analysis && (
          <article
            className="br-card br-saved-analysis-card mt-7 p-4 sm:p-6"
            aria-busy={isSaving}
          >
            <header className="br-saved-overview-header">
              <div className="br-saved-overview-title">
                <span className="br-saved-overview-icon">
                  <Sparkles size={19} aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="br-eyebrow">Original client request</p>
                  <h2 className="br-section-title mt-1">
                    Source text
                  </h2>
                </div>
              </div>
              <span className="br-meta-chip br-saved-date">
                  <CalendarDays size={14} aria-hidden="true" />
                  <time dateTime={analysis.createdAt}>
                    Saved {formatCreatedAt(analysis.createdAt)}
                  </time>
              </span>
              <span className="br-meta-chip br-saved-analysis-id">
                Analysis ID: {analysis.id}
              </span>
            </header>
            <p className="br-saved-request mt-5 whitespace-pre-wrap break-words">
              {analysis.inputText}
            </p>

            <div className="br-analysis-export-actions" aria-label="Copy and export actions">
              <CopyTextButton
                content={formatCompleteAnalysis(
                  analysis,
                  reviewItems,
                  reviewHistory,
                  clientResponses,
                )}
                sectionLabel="Complete Analysis"
              />
              <button
                type="button"
                className="br-btn br-btn-primary br-btn-sm br-pdf-export-button"
                onClick={exportAnalysisAsPdf}
              >
                <Printer size={15} aria-hidden="true" />
                Export PDF
              </button>
              {pdfFeedback && (
                <p
                  className={
                    pdfFeedback.type === "success"
                      ? "br-copy-feedback"
                      : "br-copy-feedback br-copy-feedback-error"
                  }
                  role={pdfFeedback.type === "success" ? "status" : "alert"}
                >
                  {pdfFeedback.message}
                </p>
              )}
            </div>

            <AnalysisQualityReport
              qualityReview={analysis.extraction.qualityReview}
              output={analysis.extraction.analysisOutput}
              candidates={analysis.extraction.candidates}
              analysisId={analysis.id}
            />

            <ClientCollaborationPanel
              analysisId={analysis.id}
              onResponsesChange={setClientResponses}
            />

            {analysis.extraction.analysisOutput && (
              <AnalysisOutputSections
                output={analysis.extraction.analysisOutput}
                reviewItems={reviewItems}
                originalCandidates={analysis.extraction.candidates}
                updatingDeliverableIds={updatingDeliverableIds}
                onChecklistStateChange={(deliverableId, checklistState) =>
                  void persistDeliverableChecklist(
                    deliverableId,
                    checklistState,
                  )
                }
              />
            )}

            <section
              className="br-print-review-summary"
              aria-label="Candidate review decisions"
            >
              <h3>Candidate review decisions</h3>
              <ul>
                {reviewItems.map((item) => {
                  const original = analysis.extraction.candidates.find(
                    (candidate) =>
                      candidate.temporaryId === item.candidate.temporaryId,
                  );
                  const isEdited =
                    original?.description !== item.candidate.description;
                  return (
                    <li key={item.candidate.temporaryId}>
                      <p>
                        <strong>{item.candidate.description}</strong>
                      </p>
                      <p>
                        Category: {item.candidate.category} · Review status:{" "}
                        {item.status}
                      </p>
                      {isEdited && original && (
                        <p>
                          Original candidate: {original.description}
                        </p>
                      )}
                      {!isEdited && original && (
                        <p>
                          Original/current AI description: {original.description}
                        </p>
                      )}
                      {reviewHistory.filter(
                        (event) =>
                          event.candidateTemporaryId === item.candidate.temporaryId,
                      ).length === 0 ? (
                        <p>
                          Historical decision tracking unavailable for this record.
                        </p>
                      ) : (
                        reviewHistory
                          .filter(
                            (event) =>
                              event.candidateTemporaryId ===
                              item.candidate.temporaryId,
                          )
                          .map((event) => (
                            <p key={event.id}>
                              {event.eventType} · {event.actorEmail} ·{" "}
                              {event.occurredAt} · {event.beforeStatus} →{" "}
                              {event.afterStatus}
                              {event.beforeDescription !==
                                event.afterDescription &&
                                ` · Before: ${event.beforeDescription ?? "Not set"} · After: ${event.afterDescription ?? "Not set"}`}
                            </p>
                          ))
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>

            {clientResponses.length > 0 && (
              <section
                className="br-print-client-responses"
                aria-label="Client clarification responses"
              >
                <h3>Client clarification responses</h3>
                <ul>
                  {clientResponses.map((response) => {
                    const clarification =
                      analysis.extraction.analysisOutput?.clarifications.find(
                        (item) => item.id === response.clarificationId,
                      );
                    return (
                      <li key={response.id}>
                        <p>
                          <strong>
                            {clarification?.question ??
                              `Clarification ${response.clarificationId}`}
                          </strong>
                        </p>
                        <p>Question ID: {response.clarificationId}</p>
                        <p>Client answer: {response.answerText}</p>
                        <p>
                          Owner review status:{" "}
                          {clientResponseStatusLabels[response.status]}
                        </p>
                        <p>Last updated: {response.updatedAt}</p>
                        {response.ownerNote && (
                          <p>Owner note: {response.ownerNote}</p>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}

            <section
              aria-label="Requirement review status summary"
              className="br-review-progress mt-6"
            >
              <div className="br-review-progress-header">
                <div>
                  <p className="br-eyebrow">Decision overview</p>
                  <h3 className="br-section-title mt-1">Review progress</h3>
                </div>
                <span className="br-review-total">
                  {reviewItems.length}{" "}
                  {reviewItems.length === 1 ? "candidate" : "candidates"}
                </span>
              </div>
              <div className="br-review-progress-counts">
                <span className="br-status-badge br-status-pending">
                  <Clock3 size={13} aria-hidden="true" />
                  {reviewCounts.pending} pending
                </span>
                <span className="br-status-badge br-status-accepted">
                  <Check size={13} aria-hidden="true" />
                  {reviewCounts.accepted} accepted
                </span>
                <span className="br-status-badge br-status-rejected">
                  <X size={13} aria-hidden="true" />
                  {reviewCounts.rejected} rejected
                </span>
              </div>
              {reviewItems.length > 0 && (
                <div
                  className="br-review-progress-track"
                  role="progressbar"
                  aria-label="Review completion"
                  aria-valuemin={0}
                  aria-valuemax={reviewItems.length}
                  aria-valuenow={reviewedCount}
                  aria-valuetext={`${reviewedCount} of ${reviewItems.length} candidates reviewed`}
                >
                  <span style={{ width: `${reviewProgress}%` }} />
                </div>
              )}
            </section>

            {analysis.extraction.analysisOutput ? (
              <details className="br-candidate-review-details mt-6">
                <summary>
                  <span>
                    <strong>Review extracted candidates</strong>
                    <span className="br-candidate-review-hint">
                      Accept, reject, or edit the original candidate records.
                    </span>
                  </span>
                </summary>
                <RequirementReview
                  items={reviewItems}
                  originalCandidates={analysis.extraction.candidates}
                  reviewHistory={reviewHistory}
                  isReviewHistoryLoading={isReviewHistoryLoading}
                  reviewHistoryError={reviewHistoryError}
                  disabled={isSaving}
                  onStatusChange={handleReviewStatusChange}
                  onCandidateUpdate={handleCandidateUpdate}
                />
              </details>
            ) : (
              <RequirementReview
                items={reviewItems}
                originalCandidates={analysis.extraction.candidates}
                reviewHistory={reviewHistory}
                isReviewHistoryLoading={isReviewHistoryLoading}
                reviewHistoryError={reviewHistoryError}
                disabled={isSaving}
                onStatusChange={handleReviewStatusChange}
                onCandidateUpdate={handleCandidateUpdate}
              />
            )}

            {isSaving && (
              <p className="br-saved-save-message mt-3" role="status">
                Saving your review decisions...
              </p>
            )}
            {saveMessage && (
              <p className="br-alert br-alert-success mt-3" role="status">
                {saveMessage}
              </p>
            )}
            {errorMessage && (
              <div className="br-alert br-alert-error mt-3">
                <p role="alert">{errorMessage}</p>
                {isReviewConflict && (
                  <button
                    type="button"
                    className="br-btn br-btn-secondary br-btn-sm mt-3"
                    onClick={() => setRetryCount((count) => count + 1)}
                  >
                    Refresh latest review state
                  </button>
                )}
              </div>
            )}
          </article>
        )}
      </div>
    </section>
  );
}
