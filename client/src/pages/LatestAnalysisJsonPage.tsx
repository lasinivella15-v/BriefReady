import { useEffect, useState } from "react";
import { AlertCircle, LoaderCircle, RefreshCw } from "lucide-react";
import {
  AnalysisRequestError,
  getLatestAnalysis,
} from "../services/analysisService";
import type { PersistedAnalysisResponse } from "../types/analysis";
import type { AnalysisOutputV1 } from "../types/analysisOutput";

type OutputSectionKey =
  | "projectBrief"
  | "requirements"
  | "deliverables"
  | "clarifications";

const outputSections: Array<{ key: OutputSectionKey; label: string }> = [
  { key: "projectBrief", label: "Project Brief" },
  { key: "requirements", label: "Classified Requirements" },
  { key: "deliverables", label: "Deliverables Checklist" },
  { key: "clarifications", label: "Clarification Questions" },
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function redactSensitiveText(value: string): string {
  return value
    .replace(
      /\b(?:set-cookie|cookie)\s*[:=]\s*[^\r\n]*/gi,
      "[REDACTED COOKIE]",
    )
    .replace(
      /\b(password|passphrase|api[_ -]?key|session(?:[_ -]?token)?|access[_ -]?token|secret)\s*[:=]\s*(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi,
      "$1=[REDACTED]",
    )
    .replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, "Bearer [REDACTED]")
    .replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, "[REDACTED API KEY]")
    .replace(/\b[a-f0-9]{64}\b/gi, "[REDACTED TOKEN]");
}

function redactSensitiveValues(value: unknown): unknown {
  if (typeof value === "string") {
    return redactSensitiveText(value);
  }
  if (Array.isArray(value)) {
    return value.map(redactSensitiveValues);
  }
  if (isRecord(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, nestedValue]) => [
        key,
        redactSensitiveValues(nestedValue),
      ]),
    );
  }
  return value;
}

function formatJson(value: unknown): string {
  return JSON.stringify(redactSensitiveValues(value), null, 2) ?? "null";
}

function getErrorMessage(error: unknown): string {
  return error instanceof AnalysisRequestError
    ? error.message
    : "Couldn't load the latest saved analysis. Please try again.";
}

export default function LatestAnalysisJsonPage() {
  const [analysis, setAnalysis] =
    useState<PersistedAnalysisResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState("");
  const [retryCount, setRetryCount] = useState(0);
  const analysisOutput = analysis?.extraction.analysisOutput;

  useEffect(() => {
    let active = true;
    setIsLoading(true);
    setErrorMessage("");
    setAnalysis(null);

    void getLatestAnalysis()
      .then((latestAnalysis) => {
        if (active) {
          setAnalysis(latestAnalysis);
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setErrorMessage(getErrorMessage(error));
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
  }, [retryCount]);

  return (
    <section className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-8 sm:py-12">
      <header className="mb-7">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--br-color-primary-text)]">
          Development-only inspector
        </p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight text-[var(--br-color-text-strong)] sm:text-4xl">
          Latest saved analysis JSON
        </h1>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-[var(--br-color-text-muted)]">
          Read-only view of the latest analysis for your signed-in account. Only
          the v1 analysis output is shown; original input and review data are
          omitted.
        </p>
      </header>

      {isLoading ? (
        <div
          className="br-card flex items-center gap-3 p-5 text-sm text-[var(--br-color-text-muted)]"
          role="status"
        >
          <LoaderCircle
            className="animate-spin text-[var(--br-color-primary-text)]"
            size={18}
            aria-hidden="true"
          />
          Loading your latest saved analysis...
        </div>
      ) : errorMessage ? (
        <div className="br-empty-state p-5" role="alert">
          <div className="flex items-start gap-3">
            <AlertCircle
              className="mt-0.5 shrink-0 text-[var(--br-color-danger)]"
              size={19}
              aria-hidden="true"
            />
            <div>
              <h2 className="br-card-title">Analysis could not be loaded</h2>
              <p className="mt-2 text-sm leading-6 text-[var(--br-color-text-muted)]">
                {errorMessage}
              </p>
              <button
                type="button"
                className="br-btn br-btn-secondary br-btn-sm mt-4"
                onClick={() => setRetryCount((count) => count + 1)}
              >
                <RefreshCw size={15} aria-hidden="true" />
                Try again
              </button>
            </div>
          </div>
        </div>
      ) : !analysis ? (
        <div
          className="br-empty-state p-5 text-sm text-[var(--br-color-text-muted)]"
          role="status"
        >
          No saved analysis was found for this account.
        </div>
      ) : (
        <div className="space-y-4">
          {!analysisOutput && (
            <p
              className="br-card p-4 text-sm text-[var(--br-color-text-muted)]"
              role="status"
            >
              This saved analysis has no v1 analysis output. It may be a legacy
              candidate-only record.
            </p>
          )}

          {analysisOutput && (
            <details className="br-card overflow-hidden p-4 sm:p-5">
              <summary className="br-focusable cursor-pointer text-sm font-semibold text-[var(--br-color-text-strong)]">
                Complete analysisOutput JSON (version {analysisOutput.version})
              </summary>
              <pre className="mt-4 max-h-[34rem] overflow-auto whitespace-pre-wrap break-words rounded-xl border border-[var(--br-color-border)] bg-[var(--br-color-surface-muted)] p-4 font-mono text-xs leading-5 text-[var(--br-color-text)]">
                {formatJson(analysisOutput)}
              </pre>
            </details>
          )}

          <div className="space-y-3">
            {outputSections.map(({ key, label }) => {
              const sectionValue: AnalysisOutputV1[OutputSectionKey] | null =
                analysisOutput?.[key] ?? null;

              return (
                <details
                  className="br-card overflow-hidden p-4 sm:p-5"
                  key={key}
                >
                  <summary className="br-focusable cursor-pointer text-sm font-semibold text-[var(--br-color-text-strong)]">
                    {label}
                  </summary>
                  <pre className="mt-4 max-h-[28rem] overflow-auto whitespace-pre-wrap break-words rounded-xl border border-[var(--br-color-border)] bg-[var(--br-color-surface-muted)] p-4 font-mono text-xs leading-5 text-[var(--br-color-text)]">
                    {analysisOutput
                      ? formatJson(sectionValue)
                      : "Unavailable: this saved analysis has no v1 analysis output."}
                  </pre>
                </details>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
