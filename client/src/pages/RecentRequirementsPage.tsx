import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowUpRight,
  ClipboardList,
  LoaderCircle,
} from "lucide-react";
import {
  AnalysisRequestError,
  getAnalysisHistory,
  getRequirementRecordsForAnalysisIds,
  getRequirementRecordsForAnalyses,
  updateRequirementReviewStatus,
} from "../services/analysisService";
import { navigateTo, shouldHandleClientNavigation } from "../services/navigation";
import type { RecentRequirementRecord } from "../types/analysis";

const reviewStatusLabels = {
  pending: "Needs review",
  accepted: "Accepted",
  rejected: "Rejected",
} as const;

const reviewStatusClasses = {
  pending: "br-status-pending",
  accepted: "br-status-accepted",
  rejected: "br-status-rejected",
} as const;

function readRecentRequirementsAnalysisIds(): string[] | null {
  const analysisIds = new URLSearchParams(window.location.search).getAll(
    "analysisId",
  );
  if (
    analysisIds.length === 0 ||
    analysisIds.length > 3 ||
    new Set(analysisIds).size !== analysisIds.length ||
    analysisIds.some((id) => id.trim().length === 0 || id.length > 64)
  ) {
    return null;
  }

  return analysisIds;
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

export default function RecentRequirementsPage() {
  const [requirements, setRequirements] = useState<RecentRequirementRecord[]>(
    [],
  );
  const [analysisCount, setAnalysisCount] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState("");
  const [retryCount, setRetryCount] = useState(0);
  const [savingAnalysisIds, setSavingAnalysisIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [activeActionKey, setActiveActionKey] = useState<string | null>(null);
  const [actionErrors, setActionErrors] = useState<
    Record<string, { message: string; isConflict: boolean }>
  >({});
  const inFlightAnalysisIds = useRef(new Set<string>());

  useEffect(() => {
    let active = true;
    setIsLoading(true);
    setErrorMessage("");

    const snapshotAnalysisIds = readRecentRequirementsAnalysisIds();

    void (async () => {
      try {
        let selectedAnalysisCount: number;
        let records: RecentRequirementRecord[];
        if (snapshotAnalysisIds) {
          selectedAnalysisCount = snapshotAnalysisIds.length;
          records =
            await getRequirementRecordsForAnalysisIds(snapshotAnalysisIds);
        } else {
          const page = await getAnalysisHistory(3, 0);
          selectedAnalysisCount = page.analyses.length;
          records = await getRequirementRecordsForAnalyses(page.analyses);
        }
        if (!active) {
          return;
        }
        setAnalysisCount(selectedAnalysisCount);
        setRequirements(records);
      } catch (error: unknown) {
        if (!active) {
          return;
        }
        setErrorMessage(
          error instanceof AnalysisRequestError
            ? error.message
            : "Couldn't load requirements from your latest analyses. Please try again.",
        );
      } finally {
        if (active) {
          setIsLoading(false);
        }
      }
    })();

    return () => {
      active = false;
    };
  }, [retryCount]);

  async function handleReviewAction(
    record: RecentRequirementRecord,
    status: "accepted" | "rejected",
  ) {
    const analysisId = record.analysisId;
    const candidateTemporaryId = record.requirement.candidateTemporaryId;
    const recordKey = `${analysisId}:${candidateTemporaryId}`;
    if (inFlightAnalysisIds.current.has(analysisId)) {
      return;
    }

    inFlightAnalysisIds.current.add(analysisId);
    setActiveActionKey(`${recordKey}:${status}`);
    setSavingAnalysisIds(new Set(inFlightAnalysisIds.current));
    setActionErrors((current) => {
      const next = { ...current };
      delete next[recordKey];
      return next;
    });

    try {
      const savedStatus = await updateRequirementReviewStatus(
        analysisId,
        candidateTemporaryId,
        status,
      );
      setRequirements((current) =>
        current.map((item) =>
          item.analysisId === analysisId &&
          item.requirement.candidateTemporaryId === candidateTemporaryId
            ? { ...item, reviewStatus: savedStatus }
            : item,
        ),
      );
    } catch (error) {
      setActionErrors((current) => ({
        ...current,
        [recordKey]: {
          message:
            error instanceof AnalysisRequestError
              ? error.message
              : "Couldn't save this review decision. Please try again.",
          isConflict:
            error instanceof AnalysisRequestError &&
            error.code === "REVIEW_CONFLICT",
        },
      }));
    } finally {
      inFlightAnalysisIds.current.delete(analysisId);
      setActiveActionKey(null);
      setSavingAnalysisIds(new Set(inFlightAnalysisIds.current));
    }
  }

  const groupedRequirements = Array.from(
    requirements.reduce((groups, record) => {
      const group = groups.get(record.analysisId) ?? {
        analysisId: record.analysisId,
        analysisDescription: record.analysisDescription,
        analysisCreatedAt: record.analysisCreatedAt,
        records: [],
      };
      group.records.push(record);
      groups.set(record.analysisId, group);
      return groups;
    }, new Map<string, {
      analysisId: string;
      analysisDescription: string;
      analysisCreatedAt: string;
      records: RecentRequirementRecord[];
    }>()),
  ).map(([, group]) => group);

  return (
    <section
      aria-labelledby="recent-requirements-heading"
      aria-busy={isLoading}
      className="br-history-page min-h-[65vh] bg-transparent"
    >
      <div className="br-page-shell">
        <header className="br-history-header">
          <div className="br-history-heading">
            <p className="br-eyebrow flex items-center gap-2">
              <ClipboardList size={15} aria-hidden="true" />
              Dashboard snapshot
            </p>
            <h1
              id="recent-requirements-heading"
              className="br-page-title mt-3"
            >
              Requirements from the latest three
            </h1>
            <p className="br-body-muted mt-3 max-w-2xl sm:text-base">
              {requirements.length} requirement{" "}
              {requirements.length === 1 ? "record" : "records"} across{" "}
              {analysisCount} latest{" "}
              {analysisCount === 1 ? "analysis" : "analyses"}.
            </p>
            <a
              href="/history"
              onClick={(event) => {
                if (!shouldHandleClientNavigation(event)) {
                  return;
                }
                event.preventDefault();
                navigateTo("/history");
              }}
              className="br-btn br-btn-quiet br-btn-sm mt-4 w-fit"
            >
              View full history
            </a>
          </div>
        </header>

        {isLoading && (
          <p className="br-history-state" role="status">
            <LoaderCircle
              className="animate-spin"
              size={17}
              aria-hidden="true"
            />
            Loading requirements from your latest analyses...
          </p>
        )}

        {!isLoading && errorMessage && (
          <div className="br-history-state br-history-state-error" role="alert">
            <AlertCircle size={18} aria-hidden="true" />
            <div>
              <p>{errorMessage}</p>
              <button
                type="button"
                onClick={() => setRetryCount((count) => count + 1)}
                className="br-btn br-btn-quiet br-btn-sm mt-3"
              >
                Try again
              </button>
            </div>
          </div>
        )}

        {!isLoading && !errorMessage && requirements.length === 0 && (
          <div className="br-history-state">
            <ClipboardList size={19} aria-hidden="true" />
            <p>
              {analysisCount === 0
                ? "No saved analyses are available yet."
                : "No classified requirement records were found in the latest analyses."}
            </p>
          </div>
        )}

        {!isLoading && !errorMessage && requirements.length > 0 && (
          <div className="mt-6 space-y-5">
            {groupedRequirements.map((group) => (
              <section
                key={group.analysisId}
                aria-label={`Requirements from ${group.analysisDescription}`}
                className="br-history-card p-4 sm:p-5"
              >
                <header className="flex flex-col gap-3 border-b border-[var(--br-color-border)] pb-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <h2 className="br-card-title break-words">
                      {group.analysisDescription}
                    </h2>
                    <p className="br-body-muted mt-1 text-sm">
                      Analysis created {formatCreatedAt(group.analysisCreatedAt)}
                    </p>
                  </div>
                  <span className="br-meta-chip w-fit shrink-0">
                    {group.records.length}{" "}
                    {group.records.length === 1 ? "requirement" : "requirements"}
                  </span>
                </header>

                <ul className="mt-4 space-y-3">
                  {group.records.map((record) => (
                    <li
                      key={`${record.analysisId}:${record.requirement.id}`}
                      data-requirement-id={record.requirement.id}
                      data-review-item-id={
                        record.requirement.candidateTemporaryId
                      }
                      className="br-output-card min-w-0"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="br-meta-chip">
                          {record.requirement.category}
                        </span>
                        <span
                          className={`br-status-badge ${reviewStatusClasses[record.reviewStatus]}`}
                        >
                          {reviewStatusLabels[record.reviewStatus]}
                        </span>
                        <span className="br-meta-chip max-w-full break-all">
                          Requirement ID: {record.requirement.id}
                        </span>
                      </div>
                      <p className="br-output-description mt-3 break-words">
                        {record.requirement.description}
                      </p>
                      {record.requirement.requiresHumanReview && (
                        <p className="br-output-review-flag mt-2" role="note">
                          This requirement needs human review.
                        </p>
                      )}
                      <div
                        className="mt-3 flex flex-wrap gap-2"
                        role="group"
                        aria-label={`Review actions for requirement ${record.requirement.id}`}
                        aria-busy={savingAnalysisIds.has(record.analysisId)}
                      >
                        <button
                          type="button"
                          className="br-btn br-btn-success br-btn-sm"
                          disabled={savingAnalysisIds.has(record.analysisId)}
                          onClick={() =>
                            void handleReviewAction(record, "accepted")
                          }
                        >
                          {activeActionKey ===
                          `${record.analysisId}:${record.requirement.candidateTemporaryId}:accepted`
                            ? "Saving..."
                            : "Accept"}
                        </button>
                        <button
                          type="button"
                          className="br-btn br-btn-danger br-btn-sm"
                          disabled={savingAnalysisIds.has(record.analysisId)}
                          onClick={() =>
                            void handleReviewAction(record, "rejected")
                          }
                        >
                          {activeActionKey ===
                          `${record.analysisId}:${record.requirement.candidateTemporaryId}:rejected`
                            ? "Saving..."
                            : "Reject"}
                        </button>
                      </div>
                      {actionErrors[
                        `${record.analysisId}:${record.requirement.candidateTemporaryId}`
                      ] && (
                        <p className="br-alert br-alert-error mt-3" role="alert">
                          {
                            actionErrors[
                              `${record.analysisId}:${record.requirement.candidateTemporaryId}`
                            ].message
                          }
                        </p>
                      )}
                      {actionErrors[
                        `${record.analysisId}:${record.requirement.candidateTemporaryId}`
                      ]?.isConflict && (
                        <button
                          type="button"
                          className="br-btn br-btn-secondary br-btn-sm mt-2"
                          onClick={() => {
                            setActionErrors({});
                            setRetryCount((count) => count + 1);
                          }}
                        >
                          Refresh latest review state
                        </button>
                      )}
                      <a
                        href={`/analyses/${encodeURIComponent(record.analysisId)}`}
                        onClick={(event) => {
                          if (!shouldHandleClientNavigation(event)) {
                            return;
                          }
                          event.preventDefault();
                          navigateTo(
                            `/analyses/${encodeURIComponent(record.analysisId)}`,
                          );
                        }}
                        className="br-link mt-3 inline-flex items-center gap-1 text-sm font-semibold"
                        aria-label={`Open review for requirement ${record.requirement.id} in ${record.analysisDescription}`}
                      >
                        Open analysis review
                        <ArrowUpRight size={14} aria-hidden="true" />
                      </a>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
