import type { CheckedRequirementCandidate } from "../types/analysis";
import type { AnalysisOutputV1 } from "../types/analysisOutput";
import type {
  AnalysisQualityReviewV1,
  QualityFindingV1,
  RiskFindingV1,
} from "../types/qualityReview";
import CopyTextButton from "./CopyTextButton";
import RiskFindingReviewControls from "./RiskFindingReviewControls";
import { formatAnalysisQualityReview } from "../utils/analysisExport";

const findingLabels: Record<QualityFindingV1["kind"], string> = {
  potential_omission: "Potentially missed requirement",
  potential_conflict: "Possible conflicting statements",
  missing_information: "Information to clarify",
  cross_section_inconsistency: "Possible section inconsistency",
  vague_language: "Potentially vague language",
};

const sectionLabels: Record<
  QualityFindingV1["relatedSections"][number],
  string
> = {
  projectBrief: "Project Brief",
  requirements: "Classified Requirements",
  deliverables: "Deliverables",
};

function SourceEvidence({
  references,
}: {
  references: QualityFindingV1["sourceReferences"];
}) {
  return (
    <div className="br-output-evidence">
      <p className="br-output-evidence-label">Original request evidence</p>
      <ul className="space-y-2">
        {references.map((reference, index) => (
          <li
            key={`${reference.startPosition}-${reference.endPosition}-${index}`}
          >
            <blockquote className="br-output-quote">
              <span aria-hidden="true">“</span>
              {reference.quotation}
              <span aria-hidden="true">”</span>
            </blockquote>
            <p className="br-output-evidence-label">
              Source span {reference.startPosition}–{reference.endPosition}{" "}
              (zero-based, end-exclusive)
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}

function RelatedItems({
  finding,
  output,
  candidates,
}: {
  finding: QualityFindingV1;
  output: AnalysisOutputV1;
  candidates: CheckedRequirementCandidate[];
}) {
  if (
    finding.relatedSections.length === 0 &&
    finding.relatedCandidateTemporaryIds.length === 0 &&
    finding.relatedRequirementIds.length === 0 &&
    finding.relatedDeliverableIds.length === 0 &&
    finding.relatedClarificationIds.length === 0
  ) {
    return null;
  }

  return (
    <div className="br-output-related">
      {finding.relatedSections.length > 0 && (
        <p>
          <strong>Sections to review:</strong>{" "}
          {finding.relatedSections
            .map((section) => sectionLabels[section])
            .join(", ")}
        </p>
      )}
      {(finding.relatedCandidateTemporaryIds.length > 0 ||
        finding.relatedRequirementIds.length > 0 ||
        finding.relatedDeliverableIds.length > 0 ||
        finding.relatedClarificationIds.length > 0) && (
        <ul className="mt-2">
          {finding.relatedCandidateTemporaryIds.map((id) => {
            const candidate = candidates.find(
              (item) => item.temporaryId === id,
            );
            return (
              <li key={`candidate-${id}`}>
                <span className="br-output-related-id">{id}</span>
                <span>
                  Candidate{candidate ? `: ${candidate.description}` : ""}
                </span>
              </li>
            );
          })}
          {finding.relatedRequirementIds.map((id) => {
            const item = output.requirements.find(
              (requirement) => requirement.id === id,
            );
            return (
              <li key={`requirement-${id}`}>
                <span className="br-output-related-id">{id}</span>
                <span>
                  Requirement{item ? `: ${item.description}` : ""}
                </span>
              </li>
            );
          })}
          {finding.relatedDeliverableIds.map((id) => {
            const item = output.deliverables.find(
              (deliverable) => deliverable.id === id,
            );
            return (
              <li key={`deliverable-${id}`}>
                <span className="br-output-related-id">{id}</span>
                <span>
                  Deliverable{item ? `: ${item.description}` : ""}
                </span>
              </li>
            );
          })}
          {finding.relatedClarificationIds.map((id) => {
            const item = output.clarifications.find(
              (clarification) => clarification.id === id,
            );
            return (
              <li key={`clarification-${id}`}>
                <span className="br-output-related-id">{id}</span>
                <span>
                  Clarification{item ? `: ${item.question}` : ""}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function QualityFinding({
  finding,
  output,
  candidates,
}: {
  finding: QualityFindingV1;
  output: AnalysisOutputV1;
  candidates: CheckedRequirementCandidate[];
}) {
  return (
    <li>
      <article className="br-output-card">
        <div className="br-output-card-meta">
          <h4 className="br-output-card-label">
            {findingLabels[finding.kind]}
          </h4>
          <span className="br-output-nature br-output-nature-interpretation">
            AI suggestion · Human review required
          </span>
        </div>
        <p className="br-output-description">{finding.summary}</p>
        <RelatedItems
          finding={finding}
          output={output}
          candidates={candidates}
        />
        {finding.sourceReferences.length > 0 && (
          <SourceEvidence references={finding.sourceReferences} />
        )}
      </article>
    </li>
  );
}

function RiskFinding({
  risk,
  analysisId,
}: {
  risk: RiskFindingV1;
  analysisId?: string;
}) {
  return (
    <li>
      <article className="br-output-card br-output-risk-card">
        <div className="br-output-card-meta">
          <h4 className="br-output-card-label">{risk.title}</h4>
          <span className="br-output-nature br-output-nature-interpretation">
            AI-generated · Human review required
          </span>
        </div>
        <p className="br-output-description">{risk.explanation}</p>
        <div className="br-output-evidence">
          <p className="br-output-evidence-label">Suggested mitigations</p>
          <p>Suggestions only; not confirmed decisions.</p>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {risk.suggestedMitigations.map((mitigation, index) => (
              <li key={`${risk.id}-mitigation-${index}`}>{mitigation}</li>
            ))}
          </ul>
        </div>
        <SourceEvidence references={risk.sourceReferences} />
        {analysisId && (
          <RiskFindingReviewControls
            analysisId={analysisId}
            riskFindingId={risk.id}
            riskTitle={risk.title}
          />
        )}
      </article>
    </li>
  );
}

export default function AnalysisQualityReport({
  qualityReview,
  output,
  candidates,
  analysisId,
}: {
  qualityReview: AnalysisQualityReviewV1 | undefined;
  output: AnalysisOutputV1 | undefined;
  candidates: CheckedRequirementCandidate[];
  analysisId?: string;
}) {
  const risks = qualityReview?.risks ?? [];

  return (
    <section
      className="br-output-section br-quality-report"
      aria-labelledby="analysis-quality-report-heading"
    >
      <header className="br-output-section-heading">
        <div>
          <h3
            id="analysis-quality-report-heading"
            className="br-section-title"
          >
            AI Quality Report
          </h3>
          <p className="br-output-section-description">
            These are AI suggestions, not client-confirmed facts. Review them
            with the client. A report with no flagged items does not guarantee
            completeness or the absence of conflicts.
          </p>
        </div>
        {qualityReview && output && (
          <div className="br-output-section-actions">
            <CopyTextButton
              content={formatAnalysisQualityReview(qualityReview, output)}
              sectionLabel="AI Quality Report"
            />
          </div>
        )}
      </header>

      {!qualityReview || !output ? (
        <p className="br-output-empty">
          A quality report is not available for this saved analysis. Existing
          analyses are not reanalyzed.
        </p>
      ) : qualityReview.findings.length === 0 && risks.length === 0 ? (
        <p className="br-output-empty">
          No potential issues were flagged. This does not guarantee that the
          analysis is complete or conflict-free.
        </p>
      ) : (
        <ul className="br-output-card-list">
          {qualityReview.findings.map((finding) => (
            <QualityFinding
              key={finding.id}
              finding={finding}
              output={output}
              candidates={candidates}
            />
          ))}
          {risks.map((risk) => (
            <RiskFinding
              key={`risk-${risk.id}`}
              risk={risk}
              analysisId={analysisId}
            />
          ))}
        </ul>
      )}
    </section>
  );
}
