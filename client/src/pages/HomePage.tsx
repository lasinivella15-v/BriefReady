import { useEffect, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  Check,
  Clock3,
  ClipboardList,
  FilePlus2,
  History,
  Layers3,
  Sparkles,
} from "lucide-react";
import RequestInputCard from "../components/RequestInputCard";
import HowItWorksSection from "../components/HowItWorksSection";
import TrustSection from "../components/TrustSection";
import {
  AnalysisRequestError,
  getAnalysisHistory,
} from "../services/analysisService";
import {
  getPreferredScrollBehavior,
  navigateTo,
  shouldHandleClientNavigation,
} from "../services/navigation";
import type {
  AnalysisHistoryStatus,
  AnalysisHistorySummary,
} from "../types/analysis";

const recentAnalysisLimit = 5;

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

export default function HomePage() {
  const [analyses, setAnalyses] = useState<AnalysisHistorySummary[]>([]);
  const [total, setTotal] = useState(0);
  const [isLoadingHistory, setIsLoadingHistory] = useState(true);
  const [historyError, setHistoryError] = useState("");
  const [historyRetry, setHistoryRetry] = useState(0);
  const latestThreeAnalyses = analyses.slice(0, 3);
  const needsReviewCount = latestThreeAnalyses.filter(
    (analysis) => analysis.status === "needs_review",
  ).length;
  const recentRequirementCount = latestThreeAnalyses.reduce(
    (count, analysis) => count + analysis.requirementCount,
    0,
  );
  const requirementsQuery = new URLSearchParams();
  latestThreeAnalyses.forEach((analysis) => {
    requirementsQuery.append("analysisId", analysis.id);
  });
  const recentRequirementsHref =
    latestThreeAnalyses.length > 0
      ? `/history/recent/requirements?${requirementsQuery}`
      : "/history/recent/requirements";
  const metricsUnavailable = isLoadingHistory || Boolean(historyError);
  const metrics = [
    {
      label: "Saved analyses",
      value: metricsUnavailable ? "—" : total.toLocaleString(),
      detail: "Across your account",
      icon: History,
      className: "br-metric-violet",
      href: "/history",
    },
    {
      label: "Needs review",
      value: metricsUnavailable ? "—" : needsReviewCount.toLocaleString(),
      detail: `Among the latest ${latestThreeAnalyses.length}`,
      icon: Clock3,
      className: "br-metric-cyan",
      href: "/history/recent/needs-review",
    },
    {
      label: "Requirements",
      value: metricsUnavailable ? "—" : recentRequirementCount.toLocaleString(),
      detail: `In the latest ${latestThreeAnalyses.length} analyses`,
      icon: Layers3,
      className: "br-metric-indigo",
      href: recentRequirementsHref,
    },
  ];

  useEffect(() => {
    let active = true;
    setIsLoadingHistory(true);
    setHistoryError("");

    void getAnalysisHistory(recentAnalysisLimit, 0)
      .then((page) => {
        if (!active) {
          return;
        }
        setAnalyses(page.analyses);
        setTotal(page.pagination.total);
      })
      .catch((error: unknown) => {
        if (!active) {
          return;
        }
        setHistoryError(
          error instanceof AnalysisRequestError
            ? error.message
            : "Couldn't load your recent analyses. Please try again.",
        );
      })
      .finally(() => {
        if (active) {
          setIsLoadingHistory(false);
        }
      });

    return () => {
      active = false;
    };
  }, [historyRetry]);

  useEffect(() => {
    if (window.location.hash === "#request-input") {
      document.getElementById("request-input")?.scrollIntoView({
        behavior: getPreferredScrollBehavior(),
      });
    }
  }, []);

  function startAnalysis() {
    document.getElementById("request-input")?.scrollIntoView({
      behavior: getPreferredScrollBehavior(),
    });
  }

  return (
    <>
      <section
        id="top"
        aria-labelledby="dashboard-heading"
        className="bg-transparent"
      >
        <div className="br-page-shell">
          <div className="br-dashboard-hero">
            <div className="br-dashboard-hero-copy">
              <p className="br-eyebrow flex items-center gap-2">
                <Sparkles size={14} aria-hidden="true" />
                Your project workspace
              </p>
              <h1 id="dashboard-heading" className="br-page-title mt-3">
                Welcome back
              </h1>
              <p className="br-body-muted mt-3 max-w-2xl sm:text-base">
                Review saved requirements and keep your client projects moving.
              </p>
              <p className="mt-2 max-w-xl text-sm leading-6 text-slate-400">
                Your projects and review decisions live in one private workspace.
              </p>
              <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center">
                <button
                  type="button"
                  onClick={startAnalysis}
                  className="br-btn br-btn-primary br-btn-lg w-full sm:w-auto"
                >
                  <FilePlus2 size={17} aria-hidden="true" />
                  Start a new analysis
                  <ArrowRight size={16} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => navigateTo("/history")}
                  className="br-btn br-btn-quiet min-h-11 w-full sm:w-auto"
                >
                  Explore history
                  <ArrowUpRight size={15} aria-hidden="true" />
                </button>
              </div>
            </div>
            <div className="br-dashboard-signal" aria-hidden="true">
              <div className="br-signal-orbit br-signal-orbit-outer" />
              <div className="br-signal-orbit br-signal-orbit-inner" />
              <div className="br-signal-node br-signal-node-brief">
                <ClipboardList size={17} />
              </div>
              <div className="br-signal-node br-signal-node-ready">
                <Check size={17} />
              </div>
              <div className="br-signal-core">
                <Sparkles size={22} />
              </div>
              <div className="br-signal-caption">
                <span>BRIEF</span>
                <span className="br-signal-caption-line" />
                <span>READY</span>
              </div>
            </div>
          </div>

          <section
            aria-label="Workspace statistics"
            aria-busy={isLoadingHistory}
            className="br-dashboard-metrics"
          >
            {metrics.map((metric) => {
              const Icon = metric.icon;
              return (
                <a
                  key={metric.label}
                  href={metric.href}
                  aria-label={`${metric.label}: ${metric.value}. ${metric.detail}`}
                  onClick={(event) => {
                    if (!shouldHandleClientNavigation(event)) {
                      return;
                    }
                    event.preventDefault();
                    navigateTo(metric.href);
                  }}
                  className="br-metric-card br-metric-card-link"
                >
                  <span className={`br-metric-icon ${metric.className}`}>
                    <Icon size={17} aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="br-metric-label">{metric.label}</p>
                    <p className="br-metric-value">{metric.value}</p>
                    <p className="br-metric-detail">{metric.detail}</p>
                  </div>
                </a>
              );
            })}
          </section>

          <section
            aria-labelledby="recent-analyses-heading"
            aria-busy={isLoadingHistory}
            className="br-card br-dashboard-recent mt-8 p-4 sm:p-6"
          >
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
              <div>
                <p className="br-eyebrow">Your workspace</p>
                <h2
                  id="recent-analyses-heading"
                  className="br-section-title mt-1"
                >
                  Recent analyses
                </h2>
                <p className="mt-1 text-sm text-slate-600">
                  {isLoadingHistory
                    ? "Loading saved analyses..."
                    : historyError
                      ? "Saved analyses are temporarily unavailable."
                      : `${total.toLocaleString()} ${
                          total === 1 ? "saved analysis" : "saved analyses"
                        } across your account`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigateTo("/history")}
                className="br-btn br-btn-quiet br-btn-sm self-start sm:self-auto"
              >
                <History size={16} aria-hidden="true" />
                View all history
              </button>
            </div>

            {isLoadingHistory && (
              <div
                className="mt-5 space-y-3"
                role="status"
                aria-live="polite"
              >
                <span className="sr-only">Loading recent analyses...</span>
                {Array.from({ length: 3 }, (_, index) => (
                  <div
                    key={index}
                    className="br-dashboard-analysis p-4"
                    aria-hidden="true"
                  >
                    <div className="br-skeleton h-4 w-2/3 rounded" />
                    <div className="br-skeleton mt-3 h-3 w-1/3 rounded" />
                  </div>
                ))}
              </div>
            )}

            {!isLoadingHistory && historyError && (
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
                  {historyError}
                </p>
                <button
                  type="button"
                  onClick={() => setHistoryRetry((retry) => retry + 1)}
                  className="br-btn br-btn-secondary br-btn-sm"
                >
                  Try again
                </button>
              </div>
            )}

            {!isLoadingHistory && !historyError && total === 0 && (
              <div className="br-empty-state mt-5 flex flex-col items-center px-5 py-9 text-center">
                <span className="flex size-11 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700">
                  <ClipboardList size={21} aria-hidden="true" />
                </span>
                <h3 className="mt-3 text-base font-semibold text-slate-950">
                  Your workspace is ready
                </h3>
                <p className="mt-1 max-w-md text-sm leading-6 text-slate-600">
                  Start with an informal client request. Your analysis and
                  review decisions will be saved here.
                </p>
                <button
                  type="button"
                  onClick={startAnalysis}
                  className="br-btn br-btn-primary br-btn-sm mt-4"
                >
                  Start your first analysis
                  <ArrowRight size={15} aria-hidden="true" />
                </button>
              </div>
            )}

            {!isLoadingHistory && !historyError && analyses.length > 0 && (
              <ul className="mt-5 space-y-3">
                {analyses.map((analysis) => {
                  const status = statusPresentation[analysis.status];
                  return (
                    <li
                      key={analysis.id}
                      className="br-dashboard-analysis br-analysis-row group flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"
                    >
                      <div className="br-analysis-row-main">
                        <span className="br-analysis-row-icon">
                          <ClipboardList size={18} aria-hidden="true" />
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
                            className="br-link break-words text-sm font-semibold leading-6"
                            aria-label={`Open analysis: ${analysis.description}`}
                          >
                            {analysis.description}
                          </a>
                          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                            <time dateTime={analysis.createdAt}>
                              {formatCreatedAt(analysis.createdAt)}
                            </time>
                            <span aria-hidden="true">·</span>
                            <span>
                              {analysis.requirementCount}{" "}
                              {analysis.requirementCount === 1
                                ? "requirement"
                                : "requirements"}
                            </span>
                          </div>
                        </div>
                      </div>
                      <div className="br-analysis-row-end">
                        <span
                          className={`br-status-badge w-fit shrink-0 ${status.className}`}
                        >
                          {status.label}
                        </span>
                        <ArrowRight
                          className="br-analysis-row-arrow"
                          size={17}
                          aria-hidden="true"
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      </section>

      <RequestInputCard />
      <HowItWorksSection />
      <TrustSection />
    </>
  );
}
