import { useEffect, useState } from "react";
import {
  ArrowUpRight,
  CalendarDays,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  ClipboardList,
  FileSearch,
  FolderClock,
  LoaderCircle,
  Search,
} from "lucide-react";
import {
  AnalysisRequestError,
  getAnalysisHistory,
} from "../services/analysisService";
import type {
  AnalysisHistoryStatus,
  AnalysisHistorySort,
  AnalysisHistorySummary,
} from "../types/analysis";
import {
  navigateTo,
  shouldHandleClientNavigation,
} from "../services/navigation";

const pageSize = 10;

export type AnalysisHistoryScope = "needs-review";

const statusPresentation: Record<
  AnalysisHistoryStatus,
  { label: string; className: string }
> = {
  needs_review: {
    label: "Needs review",
    className: "br-status-needs-review",
  },
  reviewed: {
    label: "Reviewed",
    className: "br-status-reviewed",
  },
};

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

export default function AnalysisHistoryPage({
  scope,
}: {
  scope?: AnalysisHistoryScope;
}) {
  const [analyses, setAnalyses] = useState<AnalysisHistorySummary[]>([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [offset, setOffset] = useState(0);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | AnalysisHistoryStatus>(
    "all",
  );
  const [sortOrder, setSortOrder] = useState<AnalysisHistorySort>("newest");
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState("");
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    const timer = window.setTimeout(
      () => setDebouncedSearch(search.trim()),
      250,
    );
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    let active = true;
    setIsLoading(true);
    setErrorMessage("");

    const historyRequest = scope
      ? getAnalysisHistory(3, 0)
      : getAnalysisHistory(pageSize, offset, {
          search: debouncedSearch,
          status: statusFilter,
          sort: sortOrder,
        });

    void historyRequest
      .then((page) => {
        if (!active) {
          return;
        }
        const nextAnalyses =
          scope === "needs-review"
            ? page.analyses.filter(
                (analysis) => analysis.status === "needs_review",
              )
            : page.analyses;
        setAnalyses(nextAnalyses);
        setTotal(scope ? nextAnalyses.length : page.pagination.total);
        setHasMore(scope ? false : page.pagination.hasMore);
      })
      .catch((error: unknown) => {
        if (!active) {
          return;
        }
        setErrorMessage(
          error instanceof AnalysisRequestError
            ? error.message
            : "Couldn't load your analysis history. Please try again.",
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
  }, [offset, retryCount, debouncedSearch, statusFilter, sortOrder, scope]);

  const currentPage = Math.floor(offset / pageSize) + 1;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const firstItem = total === 0 ? 0 : offset + 1;
  const lastItem = Math.min(offset + analyses.length, total);
  const pageHeading =
    scope === "needs-review"
      ? "Needs review in the latest three"
      : "Analysis history";

  function handleSearchChange(value: string) {
    setSearch(value);
    setOffset(0);
    setIsLoading(value.trim() !== debouncedSearch);
    setErrorMessage("");
  }

  return (
    <section
      aria-labelledby="history-heading"
      className="br-history-page min-h-[65vh] bg-transparent"
    >
      <div className="br-page-shell">
        <header className="br-history-header">
          <div className="br-history-heading">
            <p className="br-eyebrow flex items-center gap-2">
              <FolderClock size={15} aria-hidden="true" />
              {scope ? "Dashboard snapshot" : "Your project archive"}
            </p>
            <h1 id="history-heading" className="br-page-title mt-3">
              {pageHeading}
            </h1>
            <p className="br-body-muted mt-3 max-w-2xl sm:text-base">
              {scope === "needs-review"
                ? "Review the latest analyses that still have requirements needing your attention."
                : "Find a previous project brief and see which analyses still need your review."}
            </p>
            {scope && (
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
                <ArrowUpRight size={15} aria-hidden="true" />
              </a>
            )}
          </div>
          <div className="br-history-total" aria-live="polite">
            <span className="br-history-total-icon">
              <ClipboardList size={20} aria-hidden="true" />
            </span>
            <span className="br-history-total-copy">
              <span className="br-history-total-label">
                {scope === "needs-review"
                  ? "Analyses needing review"
                  : debouncedSearch || statusFilter !== "all"
                    ? "Matching analyses"
                    : "Saved analyses"}
              </span>
              <span className="br-history-total-value">
                {isLoading || errorMessage
                  ? "—"
                  : total.toLocaleString()}
              </span>
            </span>
          </div>
        </header>

        <div
          className="br-card br-history-panel mt-6 p-4 sm:p-6"
          aria-busy={isLoading}
        >
          <div
            className={scope ? "hidden" : "br-history-toolbar"}
            hidden={Boolean(scope)}
          >
            <label className="br-history-search">
              <span className="sr-only">Search all saved client requests</span>
              <Search
                size={17}
                aria-hidden="true"
                className="br-history-search-icon"
              />
              <input
                type="search"
                value={search}
                onChange={(event) => handleSearchChange(event.currentTarget.value)}
                placeholder="Search saved client requests"
                disabled={isLoading}
                className="br-input br-history-search-input"
              />
            </label>
            <label className="br-history-filter">
              <span className="br-history-filter-label">Status</span>
              <select
                aria-label="Filter by analysis status"
                value={statusFilter}
                onChange={(event) => {
                  setStatusFilter(
                    event.currentTarget.value as
                      | "all"
                      | AnalysisHistoryStatus,
                  );
                  setOffset(0);
                  setIsLoading(true);
                  setErrorMessage("");
                }}
                disabled={isLoading}
                className="br-input br-select br-history-filter-select"
              >
                <option value="all">All statuses</option>
                <option value="needs_review">Needs review</option>
                <option value="reviewed">Reviewed</option>
              </select>
            </label>
            <label className="br-history-filter">
              <span className="br-history-filter-label">Sort by</span>
              <select
                aria-label="Sort history"
                value={sortOrder}
                onChange={(event) => {
                  setSortOrder(event.currentTarget.value as AnalysisHistorySort);
                  setOffset(0);
                  setIsLoading(true);
                  setErrorMessage("");
                }}
                disabled={isLoading}
                className="br-input br-select br-history-filter-select"
              >
                <option value="newest">Newest first</option>
                <option value="oldest">Oldest first</option>
                <option value="title_asc">Project title A–Z</option>
                <option value="title_desc">Project title Z–A</option>
                <option value="status">Status</option>
              </select>
            </label>
          </div>
          <p className="br-history-filter-note">
            {scope === "needs-review"
              ? "Only analyses needing review are shown from the latest three saved analyses."
              : "Search, status filters, and sorting apply across all saved analyses. Status sorting places analyses needing review first."}
          </p>

          {isLoading && (
            <div className="mt-5 space-y-3" role="status" aria-live="polite">
              <span className="sr-only">Loading analysis history...</span>
              {Array.from({ length: 3 }, (_, index) => (
                <div
                  key={index}
                  className="br-history-skeleton"
                  aria-hidden="true"
                >
                  <div className="br-skeleton h-4 w-2/3 rounded" />
                  <div className="br-skeleton mt-3 h-3 w-1/3 rounded" />
                </div>
              ))}
            </div>
          )}

          {!isLoading && errorMessage && (
            <div
              className="br-alert br-alert-error mt-5 flex flex-col items-start gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
              role="alert"
            >
              <p className="flex items-start gap-2 text-sm leading-6 text-rose-800">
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

          {!isLoading &&
            !errorMessage &&
            !scope &&
            total === 0 &&
            (debouncedSearch || statusFilter !== "all") && (
              <div className="br-empty-state br-history-empty mt-5 px-5 py-10 text-center">
                <span className="br-history-empty-icon br-history-empty-icon-compact">
                  <CircleHelp size={20} aria-hidden="true" />
                </span>
                <h2 className="br-card-title mt-3">
                  No matching analyses
                </h2>
                <p className="br-body-muted mt-2">
                  Try a different search or status filter.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSearch("");
                    setDebouncedSearch("");
                    setStatusFilter("all");
                    setOffset(0);
                  }}
                  className="br-btn br-btn-quiet br-btn-sm mt-4"
                >
                  Clear search and filters
                </button>
              </div>
            )}

          {!isLoading && !errorMessage && !scope && total === 0 && !debouncedSearch && statusFilter === "all" && (
            <div className="br-empty-state br-history-empty mt-5 px-5 py-12 text-center">
              <span className="br-history-empty-icon">
                <FileSearch size={22} aria-hidden="true" />
              </span>
              <h2 className="br-section-title mt-4">
                No analyses yet
              </h2>
              <p className="br-body-muted mx-auto mt-2 max-w-md">
                Your saved analyses will appear here after you analyse a client
                request.
              </p>
              <a
                href="/#request-input"
                className="br-btn br-btn-primary mt-5"
              >
                Start an analysis
                <ArrowUpRight size={15} aria-hidden="true" />
              </a>
            </div>
          )}

          {!isLoading && !errorMessage && scope && total === 0 && (
            <div className="br-empty-state br-history-empty mt-5 px-5 py-12 text-center">
              <span className="br-history-empty-icon">
                <FileSearch size={22} aria-hidden="true" />
              </span>
              <h2 className="br-section-title mt-4">
                {scope === "needs-review"
                  ? "Nothing needs review right now"
                  : "No recent analyses yet"}
              </h2>
              <p className="br-body-muted mx-auto mt-2 max-w-md">
                {scope === "needs-review"
                  ? "The latest three saved analyses have no requirements waiting for review."
                  : "Your latest analyses will appear here after you analyse a client request."}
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
                className="br-btn br-btn-secondary mt-5"
              >
                View full history
                <ArrowUpRight size={15} aria-hidden="true" />
              </a>
            </div>
          )}

          {!isLoading &&
            !errorMessage &&
            !scope &&
            total > 0 &&
            analyses.length === 0 && (
              <div className="br-empty-state br-history-empty mt-5 px-5 py-10 text-center">
                <span className="br-history-empty-icon br-history-empty-icon-compact">
                  <CircleHelp size={20} aria-hidden="true" />
                </span>
                <h2 className="br-card-title mt-3">
                  No analyses on this page
                </h2>
                <p className="br-body-muted mt-2">
                  Browse another page to continue through the matching results.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSearch("");
                    setDebouncedSearch("");
                    setStatusFilter("all");
                    setOffset(0);
                  }}
                  className="br-btn br-btn-quiet br-btn-sm mt-4"
                >
                  Clear search and filters
                </button>
              </div>
            )}

          {!isLoading && !errorMessage && total > 0 && (
            <>
            {analyses.length > 0 && (
                <ul className="mt-5 space-y-3">
                {analyses.map((analysis) => {
                    const status = statusPresentation[analysis.status];
                    return (
                      <li
                        key={analysis.id}
                        className="br-history-card group flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"
                      >
                        <div className="br-history-card-main">
                          <span className="br-history-card-icon">
                            <ClipboardList size={19} aria-hidden="true" />
                          </span>
                          <div className="min-w-0">
                            <a
                              href={`/analyses/${encodeURIComponent(analysis.id)}`}
                              onClick={(event) => {
                                if (!shouldHandleClientNavigation(event)) {
                                  return;
                                }
                                event.preventDefault();
                                navigateTo(
                                  `/analyses/${encodeURIComponent(analysis.id)}`,
                                );
                              }}
                              className="br-link br-history-card-title break-words"
                              aria-label={`Open analysis: ${analysis.description}`}
                            >
                              {analysis.description}
                            </a>
                            <div className="br-history-card-meta mt-3">
                              <span className="br-meta-chip">
                                <CalendarDays size={14} aria-hidden="true" />
                                <time dateTime={analysis.createdAt}>
                                  {formatCreatedAt(analysis.createdAt)}
                                </time>
                              </span>
                              <span className="br-meta-chip">
                                <ClipboardList size={14} aria-hidden="true" />
                                {analysis.requirementCount}{" "}
                                {analysis.requirementCount === 1
                                  ? "requirement"
                                  : "requirements"}
                              </span>
                            </div>
                          </div>
                        </div>
                        <div className="br-history-card-trailing">
                          <span
                            className={`br-status-badge w-fit shrink-0 ${status.className}`}
                          >
                            {status.label}
                          </span>
                          <ChevronRight
                            className="br-history-card-arrow shrink-0"
                            size={18}
                            aria-hidden="true"
                          />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}

              <div
                className={scope ? "hidden" : "br-history-pagination mt-5"}
                hidden={Boolean(scope)}
              >
                <div className="br-history-pagination-summary" aria-live="polite">
                  <p>
                    Showing {firstItem}–{lastItem} of {total} · Page{" "}
                    {currentPage} of {pageCount}
                  </p>
                  <p>
                    {analyses.length}{" "}
                    {analyses.length === 1 ? "match" : "matches"} on this page
                  </p>
                </div>
                <nav
                  aria-label="Analysis history pagination"
                  className="br-history-pagination-actions"
                >
                  <button
                    type="button"
                    onClick={() => setOffset(Math.max(0, offset - pageSize))}
                    disabled={offset === 0 || isLoading}
                    className="br-btn br-btn-secondary br-btn-sm w-full sm:w-auto"
                  >
                    <ChevronLeft size={16} aria-hidden="true" />
                    Previous
                  </button>
                  <button
                    type="button"
                    onClick={() => setOffset(offset + pageSize)}
                    disabled={!hasMore || isLoading}
                    className="br-btn br-btn-secondary br-btn-sm w-full sm:w-auto"
                  >
                    Next
                    {isLoading ? (
                      <LoaderCircle
                        className="animate-spin"
                        size={15}
                        aria-hidden="true"
                      />
                    ) : (
                      <ChevronRight size={16} aria-hidden="true" />
                    )}
                  </button>
                </nav>
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
