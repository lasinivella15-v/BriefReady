import { useEffect, useState } from "react";
import { Check, CircleDot, Pencil, Save, X } from "lucide-react";
import type { CheckedRequirementCandidate } from "../types/analysis";
import type {
  CandidateReviewItem,
  CandidateReviewStatus,
  ReviewHistoryEvent,
} from "../types/review";

interface RequirementReviewProps {
  items: CandidateReviewItem[];
  originalCandidates?: CheckedRequirementCandidate[];
  reviewHistory?: ReviewHistoryEvent[];
  isReviewHistoryLoading?: boolean;
  reviewHistoryError?: string;
  disabled?: boolean;
  onStatusChange: (
    temporaryId: string,
    status: Exclude<CandidateReviewStatus, "pending">,
    reviewNote: string | null,
  ) => void;
  onCandidateUpdate: (candidate: CheckedRequirementCandidate) => void;
}

const statusPresentation: Record<
  CandidateReviewStatus,
  { label: string; className: string }
> = {
  pending: {
    label: "Pending review",
    className: "br-status-pending",
  },
  accepted: {
    label: "Accepted",
    className: "br-status-accepted",
  },
  rejected: {
    label: "Rejected",
    className: "br-status-rejected",
  },
};

function getCardClassName(status: CandidateReviewStatus): string {
  const statusClassName = {
    pending: "br-review-card-pending",
    accepted: "br-review-card-accepted",
    rejected: "br-review-card-rejected",
  } satisfies Record<CandidateReviewStatus, string>;

  return `br-review-card ${statusClassName[status]}`;
}

function formatReviewTimestamp(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "Timestamp unavailable";
  }
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function formatEventLabel(event: ReviewHistoryEvent): string {
  switch (event.eventType) {
    case "status_changed":
      return `Status changed: ${event.beforeStatus} → ${event.afterStatus}`;
    case "description_edited":
      return "Description edited";
    case "review_note_updated":
      return "Review note updated";
    case "status_and_description_changed":
      return `Status changed: ${event.beforeStatus} → ${event.afterStatus}; description edited`;
    case "status_and_review_note_changed":
      return `Status changed: ${event.beforeStatus} → ${event.afterStatus}; review note updated`;
    case "description_and_review_note_changed":
      return "Description and review note updated";
    case "status_description_and_review_note_changed":
      return `Status changed: ${event.beforeStatus} → ${event.afterStatus}; description and review note updated`;
  }
}

interface CandidateListProps {
  title: string;
  items: CandidateReviewItem[];
  originalCandidates: CheckedRequirementCandidate[];
  reviewHistory: ReviewHistoryEvent[];
  isReviewHistoryLoading: boolean;
  reviewHistoryError: string;
  disabled?: boolean;
  onStatusChange: RequirementReviewProps["onStatusChange"];
  onCandidateUpdate: RequirementReviewProps["onCandidateUpdate"];
}

function CandidateList({
  title,
  items,
  originalCandidates,
  reviewHistory,
  isReviewHistoryLoading,
  reviewHistoryError,
  disabled = false,
  onStatusChange,
  onCandidateUpdate,
}: CandidateListProps) {
  const [editingTemporaryId, setEditingTemporaryId] = useState<string | null>(
    null,
  );
  const [draftDescription, setDraftDescription] = useState("");
  const [reviewNoteDrafts, setReviewNoteDrafts] = useState<
    Record<string, string>
  >({});

  useEffect(() => {
    setReviewNoteDrafts(
      Object.fromEntries(
        items.map((item) => [
          item.candidate.temporaryId,
          item.reviewNote ?? "",
        ]),
      ),
    );
  }, [items]);

  function startEditing(candidate: CheckedRequirementCandidate) {
    setEditingTemporaryId(candidate.temporaryId);
    setDraftDescription(candidate.description);
  }

  function cancelEditing() {
    setEditingTemporaryId(null);
    setDraftDescription("");
  }

  function saveEdit(candidate: CheckedRequirementCandidate) {
    const description = draftDescription.trim();
    if (!description) {
      return;
    }

    onCandidateUpdate({ ...candidate, description });
    cancelEditing();
  }

  return (
    <section aria-label={title} className="br-candidate-group">
      <div className="br-candidate-group-heading">
        <h4 className="br-card-title">{title}</h4>
        <span className="br-meta-chip br-candidate-group-count">
          {items.length} {items.length === 1 ? "item" : "items"}
        </span>
      </div>
      <ol className="br-review-list">
        {items.map(({ candidate, status, reviewNote }, index) => {
          const isEditing = editingTemporaryId === candidate.temporaryId;
          const statusStyle = statusPresentation[status];
          const originalCandidate = originalCandidates.find(
            (item) => item.temporaryId === candidate.temporaryId,
          );
          const originalDescription =
            originalCandidate?.description ?? candidate.description;
          const candidateEvents = reviewHistory.filter(
            (event) => event.candidateTemporaryId === candidate.temporaryId,
          );
          const descriptionInputId = `${title
            .toLowerCase()
            .replace(/\s+/g, "-")}-candidate-description-${index}`;
          const descriptionCountId = `${descriptionInputId}-count`;
          const reviewNoteInputId = `${title
            .toLowerCase()
            .replace(/\s+/g, "-")}-review-note-${index}`;
          const reviewNoteDraft =
            reviewNoteDrafts[candidate.temporaryId] ?? reviewNote ?? "";

          return (
            <li
              key={candidate.temporaryId}
              className={getCardClassName(status)}
              data-review-status={status}
            >
              <div className="br-review-card-top">
                <span className="br-meta-chip br-review-category">
                  {candidate.category}
                </span>
                <span
                  className={`br-status-badge ${statusStyle.className}`}
                >
                  {status === "pending" ? (
                    <CircleDot size={13} aria-hidden="true" />
                  ) : status === "accepted" ? (
                    <Check size={13} aria-hidden="true" />
                  ) : (
                    <X size={13} aria-hidden="true" />
                  )}
                  {statusStyle.label}
                </span>
              </div>

              {isEditing ? (
                <div className="mt-2">
                  <label
                    htmlFor={descriptionInputId}
                    className="br-field-label text-xs"
                  >
                    Edit candidate description
                  </label>
                  <textarea
                    id={descriptionInputId}
                    value={draftDescription}
                    maxLength={500}
                    rows={3}
                    disabled={disabled}
                    aria-describedby={descriptionCountId}
                    aria-invalid={!draftDescription.trim()}
                    onChange={(event) =>
                      setDraftDescription(event.currentTarget.value)
                    }
                    className="br-input br-textarea mt-1 px-3 py-2 text-sm leading-5"
                  />
                  <p
                    id={descriptionCountId}
                    className={`mt-1 text-right text-xs tabular-nums ${
                      draftDescription.trim()
                        ? "text-slate-500"
                        : "text-rose-700"
                    }`}
                    aria-live="polite"
                  >
                    {draftDescription.length}/500
                    {!draftDescription.trim() && " · A description is required"}
                  </p>
                </div>
              ) : (
                <>
                  {originalDescription !== candidate.description && (
                    <p className="mt-3 text-xs leading-5 text-slate-600">
                      <strong>Original AI description:</strong>{" "}
                      {originalDescription}
                    </p>
                  )}
                  <p className="br-card-title br-review-description mt-2">
                    {originalDescription !== candidate.description
                      ? `Current edited description: ${candidate.description}`
                      : candidate.description}
                  </p>
                </>
              )}

              {candidate.sourceQuotation !== null && (
                <blockquote className="br-review-quote mt-3 text-sm leading-5">
                  “{candidate.sourceQuotation}”
                </blockquote>
              )}

              {candidate.explanation && (
                <p className="mt-2 text-xs leading-5 text-slate-600">
                  {candidate.explanation}
                </p>
              )}

              {candidate.unresolvedDetails.length > 0 && (
                <ul className="mt-2 list-inside list-disc space-y-1 text-xs leading-5 text-slate-600">
                  {candidate.unresolvedDetails.map((detail, index) => (
                    <li key={`${candidate.temporaryId}-detail-${index}`}>
                      {detail}
                    </li>
                  ))}
                </ul>
              )}

              {candidate.ambiguityForReview !== null && (
                <p className="mt-2 text-xs leading-5 text-amber-800">
                  For review: {candidate.ambiguityForReview}
                </p>
              )}

              <div className="br-review-history mt-3" aria-label="Decision timeline">
                <p className="text-xs font-semibold text-slate-700">
                  Decision timeline
                </p>
                {isReviewHistoryLoading ? (
                  <p className="mt-1 text-xs text-slate-600" role="status">
                    Loading decision history...
                  </p>
                ) : reviewHistoryError ? (
                  <p className="mt-1 text-xs text-rose-700" role="alert">
                    {reviewHistoryError}
                  </p>
                ) : candidateEvents.length === 0 ? (
                  <p className="mt-1 text-xs text-slate-600">
                    Historical decision tracking is unavailable for this record.
                  </p>
                ) : (
                  <ol className="mt-2 space-y-2">
                    {candidateEvents.map((event) => (
                      <li
                        key={event.id}
                        className="rounded-md border border-slate-200 px-3 py-2 text-xs"
                      >
                        <p className="font-medium text-slate-800">
                          {formatEventLabel(event)}
                        </p>
                        <p className="mt-1 text-slate-600">
                          {event.actorEmail} · {formatReviewTimestamp(event.occurredAt)}
                        </p>
                        {event.beforeDescription !== event.afterDescription && (
                          <p className="mt-1 text-slate-600">
                            <strong>Before:</strong>{" "}
                            {event.beforeDescription ?? "Not set"}
                            {"\n"}
                            <strong>After:</strong>{" "}
                            {event.afterDescription ?? "Not set"}
                          </p>
                        )}
                        {event.beforeReviewNote !== event.afterReviewNote && (
                          <p className="mt-1 text-slate-600">
                            <strong>Review note:</strong>{" "}
                            {event.afterReviewNote ?? "Removed"}
                          </p>
                        )}
                      </li>
                    ))}
                  </ol>
                )}
              </div>

              <div className="mt-3">
                <label
                  htmlFor={reviewNoteInputId}
                  className="br-field-label text-xs"
                >
                  Review note (optional)
                </label>
                <textarea
                  id={reviewNoteInputId}
                  value={reviewNoteDraft}
                  maxLength={2000}
                  rows={2}
                  disabled={disabled}
                  onChange={(event) => {
                    const note = event.currentTarget.value;
                    setReviewNoteDrafts((current) => ({
                      ...current,
                      [candidate.temporaryId]: note,
                    }));
                  }}
                  className="br-input br-textarea mt-1 px-3 py-2 text-sm leading-5"
                />
              </div>

              <div
                className="br-review-actions mt-4 border-t border-slate-200 pt-3"
                role="group"
                aria-label={`Actions for: ${candidate.description}`}
              >
                  {isEditing ? (
                    <>
                      <button
                        type="button"
                        onClick={() => saveEdit(candidate)}
                        disabled={disabled || !draftDescription.trim()}
                        className="br-btn br-btn-primary br-btn-sm"
                      >
                        <Save size={15} aria-hidden="true" />
                        Save changes
                      </button>
                      <button
                        type="button"
                        onClick={cancelEditing}
                        disabled={disabled}
                        className="br-btn br-btn-secondary br-btn-sm"
                      >
                        <X size={15} aria-hidden="true" />
                        Cancel
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          onStatusChange(
                            candidate.temporaryId,
                            "accepted",
                            reviewNoteDraft.trim() || null,
                          )
                        }
                        disabled={disabled}
                        className="br-btn br-btn-success br-btn-sm"
                      >
                        <Check size={15} aria-hidden="true" />
                        Accept
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onStatusChange(
                            candidate.temporaryId,
                            "rejected",
                            reviewNoteDraft.trim() || null,
                          )
                        }
                        disabled={disabled}
                        className="br-btn br-btn-danger br-btn-sm"
                      >
                        <X size={15} aria-hidden="true" />
                        Reject
                      </button>
                      {status === "pending" && (
                        <button
                          type="button"
                          onClick={() => startEditing(candidate)}
                          disabled={disabled}
                          className="br-btn br-btn-secondary br-btn-sm"
                        >
                          <Pencil size={15} aria-hidden="true" />
                          Edit
                        </button>
                      )}
                    </>
                  )}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

export default function RequirementReview({
  items,
  originalCandidates = [],
  reviewHistory = [],
  isReviewHistoryLoading = false,
  reviewHistoryError = "",
  disabled = false,
  onStatusChange,
  onCandidateUpdate,
}: RequirementReviewProps) {
  const requirements = items.filter(
    ({ candidate }) => candidate.category !== "Potential Information Gap",
  );
  const informationGaps = items.filter(
    ({ candidate }) => candidate.category === "Potential Information Gap",
  );

  return (
    <section
      aria-labelledby="analysis-results-heading"
      aria-busy={disabled}
      className="br-card-muted br-review-results mt-5 p-4 sm:p-5"
    >
      <header className="br-review-results-header">
        <div>
          <h3 id="analysis-results-heading" className="br-section-title">
            Extracted requirement candidates
          </h3>
          <p className="mt-1 text-sm leading-5 text-slate-600">
            Review each item and confirm only what is supported by the request.
          </p>
        </div>
        <span className="br-meta-chip">
          {items.length} {items.length === 1 ? "candidate" : "candidates"}
        </span>
      </header>
      <div className="mt-4 space-y-5">
        {requirements.length > 0 && (
          <CandidateList
            title="Requirements"
            items={requirements}
            originalCandidates={originalCandidates}
            reviewHistory={reviewHistory}
            isReviewHistoryLoading={isReviewHistoryLoading}
            reviewHistoryError={reviewHistoryError}
            disabled={disabled}
            onStatusChange={onStatusChange}
            onCandidateUpdate={onCandidateUpdate}
          />
        )}
        {informationGaps.length > 0 && (
          <div className="br-alert br-alert-warning br-gap-group p-3.5 sm:p-4">
            <p className="mt-1 text-xs leading-5 text-amber-900">
              Clarify these details with the client; they are not confirmed
              requirements.
            </p>
            <div className="mt-3">
              <CandidateList
                title="Potential Information Gaps"
                items={informationGaps}
                originalCandidates={originalCandidates}
                reviewHistory={reviewHistory}
                isReviewHistoryLoading={isReviewHistoryLoading}
                reviewHistoryError={reviewHistoryError}
                disabled={disabled}
                onStatusChange={onStatusChange}
                onCandidateUpdate={onCandidateUpdate}
              />
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
