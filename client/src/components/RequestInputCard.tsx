import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowRight,
  Check,
  Eraser,
  LoaderCircle,
  LockKeyhole,
  WandSparkles,
} from "lucide-react";
import {
  analyzeRequest,
  AnalysisRequestError,
  getAnalysisById,
  getLatestAnalysis,
  getReviewHistory,
  saveReviewItems,
} from "../services/analysisService";
import {
  restoreReviewItems,
  toPersistedReviewItems,
} from "../utils/analysisReview";
import AnalysisQualityReport from "./AnalysisQualityReport";
import RequirementReview from "./RequirementReview";
import type { CheckedRequirementCandidate, PersistedAnalysisResponse } from "../types/analysis";
import type {
  CandidateReviewItem,
  CandidateReviewStatus,
  ReviewHistoryEvent,
} from "../types/review";

const sampleRequest =
  "I need a website for my bakery where customers can see cakes and other products and order them online. I want an admin page to manage products. It should work on mobile too. I need it before the festival season.";
const minimumRequestCharacters = 50;
const maximumRequestCharacters = 500;

function getRequestValidationMessage(value: string): string {
  const characterCount = value.trim().length;
  if (characterCount < minimumRequestCharacters) {
    return "Enter at least 50 characters after trimming leading and trailing whitespace.";
  }
  if (characterCount > maximumRequestCharacters) {
    return "Keep your request to 500 characters or fewer after trimming leading and trailing whitespace.";
  }
  return "";
}

export default function RequestInputCard() {
  const [request, setRequest] = useState("");
  const [validationMessage, setValidationMessage] = useState("");
  const [submissionMessage, setSubmissionMessage] = useState("");
  const [serverErrorMessage, setServerErrorMessage] = useState("");
  const [persistenceErrorMessage, setPersistenceErrorMessage] = useState("");
  const [analysis, setAnalysis] =
    useState<PersistedAnalysisResponse | null>(null);
  const [reviewItems, setReviewItems] = useState<CandidateReviewItem[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isRestoring, setIsRestoring] = useState(true);
  const [isSavingReview, setIsSavingReview] = useState(false);
  const [isReviewConflict, setIsReviewConflict] = useState(false);
  const [isRefreshingReview, setIsRefreshingReview] = useState(false);
  const [reviewHistory, setReviewHistory] = useState<ReviewHistoryEvent[]>([]);
  const [isReviewHistoryLoading, setIsReviewHistoryLoading] = useState(false);
  const [reviewHistoryError, setReviewHistoryError] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const submissionInProgressRef = useRef(false);
  const idempotencyKeyRef = useRef<string | null>(null);
  const reviewSaveInProgressRef = useRef(false);
  const isBusy =
    isRestoring || isSubmitting || isSavingReview || isRefreshingReview;
  const requestCharacterCount = request.trim().length;
  const isRequestValid =
    requestCharacterCount >= minimumRequestCharacters &&
    requestCharacterCount <= maximumRequestCharacters;
  const textareaDescriptionIds = [
    "request-instructions",
    "request-character-count",
    "request-preservation-note",
    ...(validationMessage ? ["request-validation-message"] : []),
    ...(serverErrorMessage ? ["request-server-error"] : []),
  ].join(" ");

  useEffect(() => {
    let isMounted = true;

    async function restoreLatestAnalysis() {
      try {
        const latestAnalysis = await getLatestAnalysis();
        if (!isMounted || !latestAnalysis) {
          return;
        }

        setRequest(latestAnalysis.inputText);
        setValidationMessage(
          getRequestValidationMessage(latestAnalysis.inputText),
        );
        setAnalysis(latestAnalysis);
        setReviewItems(restoreReviewItems(latestAnalysis));
        setIsReviewHistoryLoading(true);
        try {
          const history = await getReviewHistory(latestAnalysis.id);
          if (isMounted) {
            setReviewHistory(history.events);
            setReviewHistoryError("");
          }
        } catch {
          if (isMounted) {
            setReviewHistory([]);
            setReviewHistoryError("Decision history couldn't be loaded.");
          }
        } finally {
          if (isMounted) {
            setIsReviewHistoryLoading(false);
          }
        }
        setSubmissionMessage(
          "Restored your previous analysis and review decisions.",
        );
      } catch {
        if (isMounted) {
          setPersistenceErrorMessage(
            "Couldn't restore your previous analysis. You can still submit a new request.",
          );
        }
      } finally {
        if (isMounted) {
          setIsRestoring(false);
        }
      }
    }

    void restoreLatestAnalysis();
    return () => {
      isMounted = false;
    };
  }, []);

  async function persistReviewChanges(nextItems: CandidateReviewItem[]) {
    if (!analysis || reviewSaveInProgressRef.current) {
      return;
    }

    const previousItems = reviewItems;
    reviewSaveInProgressRef.current = true;
    setReviewItems(nextItems);
    setIsSavingReview(true);
    setPersistenceErrorMessage("");
    setIsReviewConflict(false);
    setSubmissionMessage("");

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
      setSubmissionMessage("Review changes saved.");
    } catch (error) {
      setReviewItems(previousItems);
      const isConflict =
        error instanceof AnalysisRequestError &&
        error.code === "REVIEW_CONFLICT";
      setIsReviewConflict(isConflict);
      setPersistenceErrorMessage(
        isConflict
          ? error.message
          : "Your review changes couldn't be saved. Please try again.",
      );
    } finally {
      reviewSaveInProgressRef.current = false;
      setIsSavingReview(false);
    }
  }

  async function refreshReviewState() {
    if (!analysis || isRefreshingReview) {
      return;
    }

    setIsRefreshingReview(true);
    try {
      const latestAnalysis = await getAnalysisById(analysis.id);
      setAnalysis(latestAnalysis);
      setReviewItems(restoreReviewItems(latestAnalysis));
      setPersistenceErrorMessage("");
      setIsReviewConflict(false);
      setIsReviewHistoryLoading(true);
      try {
        const history = await getReviewHistory(latestAnalysis.id);
        setReviewHistory(history.events);
        setReviewHistoryError("");
      } catch {
        setReviewHistory([]);
        setReviewHistoryError("Decision history couldn't be loaded.");
      } finally {
        setIsReviewHistoryLoading(false);
      }
      setSubmissionMessage("Latest review state loaded.");
    } catch (error) {
      setPersistenceErrorMessage(
        error instanceof AnalysisRequestError
          ? error.message
          : "Couldn't refresh the latest review state. Please try again.",
      );
      setIsReviewConflict(true);
    } finally {
      setIsRefreshingReview(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      submissionInProgressRef.current ||
      isRestoring ||
      reviewSaveInProgressRef.current
    ) {
      return;
    }

    setSubmissionMessage("");
    setServerErrorMessage("");
    setPersistenceErrorMessage("");
    setIsReviewConflict(false);
    setAnalysis(null);
    setReviewItems([]);

    const requestError = getRequestValidationMessage(request);
    if (requestError) {
      setValidationMessage(requestError);
      textareaRef.current?.focus();
      return;
    }

    setValidationMessage("");
    submissionInProgressRef.current = true;
    setIsSubmitting(true);

    try {
      const idempotencyKey =
        idempotencyKeyRef.current ?? window.crypto.randomUUID();
      idempotencyKeyRef.current = idempotencyKey;
      const result = await analyzeRequest(request, idempotencyKey);
      idempotencyKeyRef.current = null;
      setAnalysis(result);
      setReviewItems(restoreReviewItems(result));
      setReviewHistory([]);
      setReviewHistoryError("");
      setIsReviewHistoryLoading(true);
      try {
        const history = await getReviewHistory(result.id);
        setReviewHistory(history.events);
      } catch {
        setReviewHistoryError("Decision history couldn't be loaded.");
      } finally {
        setIsReviewHistoryLoading(false);
      }
      const candidateCount = result.extraction.candidates.length;
      setSubmissionMessage(
        `Analysis complete. ${candidateCount} candidate requirement${candidateCount === 1 ? "" : "s"} ready for review.`,
      );
    } catch (error) {
      if (
        error instanceof AnalysisRequestError &&
        error.code === "VALIDATION_ERROR"
      ) {
        setValidationMessage(error.message);
      } else {
        setServerErrorMessage(
          error instanceof AnalysisRequestError
            ? error.message
            : "BriefReady couldn't complete the analysis right now. Please try again.",
        );
      }
    } finally {
      submissionInProgressRef.current = false;
      setIsSubmitting(false);
    }
  }

  function handleRequestChange(value: string) {
    setRequest(value);
    setValidationMessage(getRequestValidationMessage(value));
    idempotencyKeyRef.current = null;
    setSubmissionMessage("");
    setServerErrorMessage("");
    setPersistenceErrorMessage("");
    setAnalysis(null);
    setReviewItems([]);
  }

  function handleSampleRequest() {
    setRequest(sampleRequest);
    idempotencyKeyRef.current = null;
    setValidationMessage(getRequestValidationMessage(sampleRequest));
    setSubmissionMessage("");
    setServerErrorMessage("");
    setPersistenceErrorMessage("");
    setAnalysis(null);
    setReviewItems([]);
    textareaRef.current?.focus();
  }

  function handleClearRequest() {
    setRequest("");
    idempotencyKeyRef.current = null;
    setValidationMessage(getRequestValidationMessage(""));
    setSubmissionMessage("");
    setServerErrorMessage("");
    setPersistenceErrorMessage("");
    setAnalysis(null);
    setReviewItems([]);
    textareaRef.current?.focus();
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

  function handleCandidateUpdate(updatedCandidate: CheckedRequirementCandidate) {
    const nextItems = reviewItems.map((item) =>
      item.candidate.temporaryId === updatedCandidate.temporaryId &&
      item.status === "pending"
        ? { ...item, candidate: updatedCandidate }
        : item,
    );
    void persistReviewChanges(nextItems);
  }

  return (
    <section
      id="request-input"
      aria-labelledby="request-heading"
      className="scroll-mt-6 bg-transparent"
    >
      <div className="mx-auto max-w-5xl px-5 py-14 sm:px-8 sm:py-20">
        <div className="mx-auto mb-7 max-w-2xl text-center">
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-indigo-700">
            Your starting point
          </p>
          <h2
            id="request-heading"
            className="br-section-title mt-2 text-2xl sm:text-3xl"
          >
            Start with your client&apos;s request
          </h2>
          <p className="mt-3 text-sm leading-6 text-slate-600 sm:text-base">
            Paste the original message exactly as you received it. BriefReady
            will help organise it into clear, reviewable requirements.
          </p>
        </div>

        <form
          noValidate
          onSubmit={handleSubmit}
          aria-busy={isBusy}
          className="br-card br-card-raised p-4 sm:p-7"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="client-request"
              className="br-field-label"
            >
              Client request
            </label>
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
              <span className="size-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
              Original wording stays unchanged
            </span>
          </div>
          <p id="request-instructions" className="mt-1 text-sm text-slate-500">
            Include the message in its original words, even if some details are
            still unclear.
          </p>
          <textarea
            ref={textareaRef}
            id="client-request"
            name="clientRequest"
            rows={7}
            value={request}
            disabled={isBusy}
            onChange={(event) => handleRequestChange(event.currentTarget.value)}
            placeholder="For example: I need a website for my bakery where customers can browse products and place orders..."
            aria-invalid={
              Boolean(validationMessage) ||
              (request.length > 0 && !isRequestValid)
            }
            aria-describedby={textareaDescriptionIds}
            className="br-input br-textarea mt-4 min-h-52 bg-slate-100 px-4 py-3.5 text-sm leading-6 focus:bg-slate-100 disabled:opacity-70 sm:min-h-60 sm:p-5 sm:text-base"
          />
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <p
              id="request-character-count"
              className="text-xs tabular-nums text-slate-500"
              aria-live="polite"
            >
              {requestCharacterCount} / {maximumRequestCharacters}
            </p>
            <button
              type="button"
              onClick={handleClearRequest}
              disabled={!request || isBusy}
              className="br-btn br-btn-quiet br-btn-sm px-2"
            >
              <Eraser size={15} aria-hidden="true" />
              Clear request
            </button>
          </div>

          {validationMessage && (
            <p
              id="request-validation-message"
              className="br-alert br-alert-error mt-2"
              role="alert"
            >
              {validationMessage}
            </p>
          )}

          {serverErrorMessage && (
            <p
              id="request-server-error"
              className="br-alert br-alert-error mt-2"
              role="alert"
            >
              {serverErrorMessage}
            </p>
          )}

          <div className="mt-4 flex flex-col gap-3 border-t border-slate-200 pt-5 sm:flex-row sm:items-center sm:justify-between">
            <button
              type="button"
              onClick={handleSampleRequest}
              disabled={isBusy}
              className="br-btn br-btn-quiet br-btn-sm w-fit"
            >
              <WandSparkles size={16} aria-hidden="true" />
              Use sample request
            </button>
            <button
              type="submit"
              disabled={isBusy || !isRequestValid}
              className="br-btn br-btn-primary br-btn-lg w-full sm:w-auto"
            >
              {isSubmitting ? (
                <>
                  Analysing...
                  <LoaderCircle
                    className="animate-spin"
                    size={16}
                    aria-hidden="true"
                  />
                </>
              ) : (
                <>
                  Analyse Request
                  <ArrowRight size={16} aria-hidden="true" />
                </>
              )}
            </button>
          </div>

          <div
            id="request-preservation-note"
            className="br-card-muted mt-4 flex items-start gap-2.5 px-3.5 py-3 text-xs leading-5 text-slate-600 sm:px-4"
          >
            <LockKeyhole
              size={15}
              className="mt-0.5 shrink-0 text-slate-500"
              aria-hidden="true"
            />
            <p>
              <span className="font-semibold text-slate-700">
                Saved on this BriefReady server.
              </span>{" "}
              Your original wording stays unchanged in this box. Analysis
              results, edits, and review decisions are saved so they can be
              restored after a refresh.
            </p>
          </div>

          {isRestoring && (
            <p className="mt-4 text-sm text-slate-600" role="status">
              Restoring your previous analysis...
            </p>
          )}

          {isSubmitting && (
            <p
              className="mt-4 text-sm text-slate-600"
              role="status"
              aria-live="polite"
            >
              Sending your request to BriefReady for analysis...
            </p>
          )}

          {submissionMessage && (
            <p
              className="br-alert br-alert-info mt-4 flex items-start gap-2"
              role="status"
            >
              <Check
                size={17}
                className="mt-0.5 shrink-0 text-indigo-700"
                aria-hidden="true"
              />
              {submissionMessage}
            </p>
          )}

          {persistenceErrorMessage && (
            <div className="br-alert br-alert-error mt-4">
              <p role="alert">{persistenceErrorMessage}</p>
              {isReviewConflict && (
                <button
                  type="button"
                  className="br-btn br-btn-secondary br-btn-sm mt-3"
                  onClick={() => void refreshReviewState()}
                  disabled={isRefreshingReview}
                >
                  {isRefreshingReview
                    ? "Refreshing..."
                    : "Refresh latest review state"}
                </button>
              )}
            </div>
          )}

          {analysis && (
            <>
              <RequirementReview
                items={reviewItems}
                originalCandidates={analysis.extraction.candidates}
                reviewHistory={reviewHistory}
                isReviewHistoryLoading={isReviewHistoryLoading}
                reviewHistoryError={reviewHistoryError}
                disabled={isBusy}
                onStatusChange={handleReviewStatusChange}
                onCandidateUpdate={handleCandidateUpdate}
              />
              <AnalysisQualityReport
                qualityReview={analysis.extraction.qualityReview}
                output={analysis.extraction.analysisOutput}
                candidates={analysis.extraction.candidates}
              />
            </>
          )}

          {isSavingReview && (
            <p className="mt-3 text-sm text-slate-600" role="status">
              Saving your review decisions...
            </p>
          )}
        </form>
      </div>
    </section>
  );
}
