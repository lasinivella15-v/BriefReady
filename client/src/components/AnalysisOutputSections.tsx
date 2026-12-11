import { AlertTriangle, Clock3 } from "lucide-react";
import type { ReactNode } from "react";
import CopyTextButton from "./CopyTextButton";
import type { CandidateReviewItem } from "../types/review";
import type { CheckedRequirementCandidate } from "../types/analysis";
import type {
  AnalysisOutputV1,
  DeliverableChecklistState,
  ProjectBriefStatement,
  SourceEvidenceReference,
} from "../types/analysisOutput";
import {
  formatClassifiedRequirements,
  formatClarificationQuestions,
  formatDeliverablesChecklist,
  formatProjectBrief,
} from "../utils/analysisExport";

interface AnalysisOutputSectionsProps {
  output: AnalysisOutputV1;
  reviewItems: CandidateReviewItem[];
  updatingDeliverableIds: ReadonlySet<string>;
  onChecklistStateChange: (
    deliverableId: string,
    checklistState: DeliverableChecklistState,
  ) => void;
  originalCandidates: CheckedRequirementCandidate[];
}

function EvidenceReferences({
  references,
}: {
  references: SourceEvidenceReference[];
}) {
  if (references.length === 0) {
    return null;
  }

  return (
    <div className="br-output-evidence">
      <p className="br-output-evidence-label">Source evidence</p>
      <ul className="space-y-2">
        {references.map((reference, index) => (
          <li key={`${reference.startPosition}-${reference.endPosition}-${index}`}>
            <blockquote className="br-output-quote">
              <span aria-hidden="true">“</span>
              {reference.quotation}
              <span aria-hidden="true">”</span>
            </blockquote>
          </li>
        ))}
      </ul>
    </div>
  );
}

function StatementCard({
  label,
  statement,
}: {
  label: string;
  statement: ProjectBriefStatement;
}) {
  return (
    <article className="br-output-card">
      <div className="br-output-card-meta">
        <h4 className="br-output-card-label">{label}</h4>
        <span
          className={`br-output-nature br-output-nature-${statement.statementNature}`}
        >
          {statement.statementNature === "fact" ? "Fact" : "Interpretation"}
        </span>
      </div>
      <p className="br-output-description">{statement.text}</p>
      {statement.requiresHumanReview && (
        <p className="br-output-review-flag" role="note">
          <AlertTriangle size={14} aria-hidden="true" />
          Needs human review
        </p>
      )}
      <EvidenceReferences references={statement.sourceReferences} />
    </article>
  );
}

function EmptySection({ children }: { children: ReactNode }) {
  return <p className="br-output-empty">{children}</p>;
}

function OutputSection({
  title,
  description,
  actions,
  children,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="br-output-section" aria-label={title}>
      <header className="br-output-section-heading">
        <div>
          <h3 className="br-section-title">{title}</h3>
          {description && <p className="br-output-section-description">{description}</p>}
        </div>
        {actions && (
          <div className="br-output-section-actions">{actions}</div>
        )}
      </header>
      {children}
    </section>
  );
}

export default function AnalysisOutputSections({
  output,
  reviewItems,
  updatingDeliverableIds,
  onChecklistStateChange,
  originalCandidates,
}: AnalysisOutputSectionsProps) {
  const projectBrief = output.projectBrief;
  const reviewById = new Map(
    reviewItems.map((item) => [item.candidate.temporaryId, item]),
  );
  const originalCandidateById = new Map(
    originalCandidates.map((candidate) => [
      candidate.temporaryId,
      candidate,
    ]),
  );
  const requirementById = new Map(
    output.requirements.map((requirement) => [requirement.id, requirement]),
  );

  return (
    <div className="br-analysis-output" aria-label="Complete analysis output">
      <OutputSection
        title="Project brief"
        description="A concise summary grounded in the original client request."
        actions={
          <CopyTextButton
            content={formatProjectBrief(output)}
            sectionLabel="Project Brief"
          />
        }
      >
        <div className="br-output-brief-grid grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {projectBrief.objective ? (
            <StatementCard label="Objective" statement={projectBrief.objective} />
          ) : (
            <div className="br-output-card">
              <h4 className="br-output-card-label">Objective</h4>
              <EmptySection>Not identified in the request.</EmptySection>
            </div>
          )}
          {projectBrief.scope ? (
            <StatementCard label="Scope" statement={projectBrief.scope} />
          ) : (
            <div className="br-output-card">
              <h4 className="br-output-card-label">Scope</h4>
              <EmptySection>Not identified in the request.</EmptySection>
            </div>
          )}
          {(
            [
              ["Target users", projectBrief.targetUsers],
              ["Key capabilities", projectBrief.keyCapabilities],
              ["Constraints", projectBrief.constraints],
            ] as const
          ).map(([title, statements]) => (
            <div className="br-output-card" key={title}>
              <h4 className="br-output-card-label">{title}</h4>
              {statements.length > 0 ? (
                <ul className="br-output-statement-list">
                  {statements.map((statement, index) => (
                    <li key={`${title}-${index}`}>
                      <StatementCard
                        label={`${title} ${index + 1}`}
                        statement={statement}
                      />
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptySection>
                  {title === "Constraints"
                    ? "No supported constraints identified."
                    : `No ${title.toLowerCase()} identified.`}
                </EmptySection>
              )}
            </div>
          ))}
        </div>
      </OutputSection>

      <OutputSection
        title="Classified requirements"
        description="Facts and interpretations are labeled separately. Interpretations are not confirmed client decisions."
        actions={
          <CopyTextButton
            content={formatClassifiedRequirements(
              output,
              reviewItems,
              originalCandidates,
            )}
            sectionLabel="Classified Requirements"
          />
        }
      >
        <div className="br-output-requirement-grid grid grid-cols-1 gap-3 sm:grid-cols-2">
          {(["Functional", "Non-functional"] as const).map((category) => {
            const requirements = output.requirements.filter(
              (requirement) => requirement.category === category,
            );
            return (
              <section
                className="br-output-category"
                aria-label={`${category} requirements`}
                key={category}
              >
                <header className="br-output-category-heading">
                  <h4>{category}</h4>
                  <span className="br-meta-chip">
                    {requirements.length}{" "}
                    {requirements.length === 1 ? "item" : "items"}
                  </span>
                </header>
                {requirements.length === 0 ? (
                  <EmptySection>No {category.toLowerCase()} requirements found.</EmptySection>
                ) : (
                  <ul className="br-output-card-list">
                    {requirements.map((requirement) => {
                      const reviewItem = reviewById.get(
                        requirement.candidateTemporaryId,
                      );
                      const originalCandidate = originalCandidateById.get(
                        requirement.candidateTemporaryId,
                      );
                      const hasEditedDescription =
                        reviewItem !== undefined &&
                        originalCandidate !== undefined &&
                        reviewItem.candidate.description !==
                          originalCandidate.description;
                      return (
                        <li key={requirement.id}>
                          <article className="br-output-card">
                            <div className="br-output-card-meta">
                              <span
                                className={`br-output-nature br-output-nature-${requirement.statementNature}`}
                              >
                                {requirement.statementNature === "fact"
                                  ? "Fact"
                                  : "Interpretation"}
                              </span>
                              {reviewItem && (
                                <span
                                  className={`br-status-badge br-status-${reviewItem.status}`}
                                >
                                  {reviewItem.status === "pending"
                                    ? "Pending review"
                                    : reviewItem.status === "accepted"
                                      ? "Accepted"
                                      : "Rejected"}
                                </span>
                              )}
                            </div>
                            <p className="br-output-description">
                              <strong>AI classified requirement:</strong>{" "}
                              {requirement.description}
                            </p>
                            {hasEditedDescription &&
                              reviewItem &&
                              originalCandidate && (
                              <div className="mt-2 space-y-1 text-sm leading-6">
                                <p>
                                  <strong>Original AI candidate description:</strong>{" "}
                                  {originalCandidate.description}
                                </p>
                                <p>
                                  <strong>Current edited candidate description:</strong>{" "}
                                  {reviewItem.candidate.description}
                                </p>
                              </div>
                            )}
                            {requirement.requiresHumanReview && (
                              <p className="br-output-review-flag" role="note">
                                <AlertTriangle size={14} aria-hidden="true" />
                                Needs human review
                              </p>
                            )}
                            <EvidenceReferences
                              references={requirement.sourceReferences}
                            />
                          </article>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      </OutputSection>

      <OutputSection
        title="Deliverables checklist"
        description="Mark each deliverable complete when it is done. Changes save automatically."
        actions={
          <CopyTextButton
            content={formatDeliverablesChecklist(output)}
            sectionLabel="Deliverables Checklist"
          />
        }
      >
        {output.deliverables.length === 0 ? (
          <EmptySection>No supported deliverables were identified.</EmptySection>
        ) : (
          <ul className="br-output-deliverables">
            {output.deliverables.map((deliverable) => {
              const isComplete = deliverable.checklistState === "complete";
              const isUpdating = updatingDeliverableIds.has(deliverable.id);
              return (
                <li
                  className="br-output-deliverable"
                  key={deliverable.id}
                  aria-busy={isUpdating}
                >
                  <input
                    className="br-output-checkbox"
                    type="checkbox"
                    checked={isComplete}
                    disabled={isUpdating}
                    aria-label={`Mark ${deliverable.description} complete`}
                    onChange={() =>
                      onChecklistStateChange(
                        deliverable.id,
                        isComplete ? "pending" : "complete",
                      )
                    }
                  />
                  <div className="min-w-0 flex-1">
                    <p className="br-output-description">
                      {deliverable.description}
                    </p>
                    <EvidenceReferences
                      references={deliverable.sourceReferences}
                    />
                    {isUpdating && (
                      <p className="br-output-saving" role="status">
                        Saving checklist state...
                      </p>
                    )}
                  </div>
                  <span
                    className={`br-status-badge br-status-${isComplete ? "accepted" : "pending"}`}
                    aria-label={`Checklist state: ${isComplete ? "completed" : "pending"}`}
                  >
                    {isComplete ? "Completed" : "Pending"}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </OutputSection>

      <OutputSection
        title="Clarification questions"
        description="Open questions highlight information that is not yet confirmed."
        actions={
          <CopyTextButton
            content={formatClarificationQuestions(output)}
            sectionLabel="Clarification Questions"
          />
        }
      >
        {output.clarifications.length === 0 ? (
          <EmptySection>No clarification questions were identified.</EmptySection>
        ) : (
          <ol className="br-output-clarifications">
            {output.clarifications.map((clarification) => (
              <li className="br-output-card" key={clarification.id}>
                <div className="br-output-card-meta">
                  <span className="br-output-question-label">
                    <Clock3 size={14} aria-hidden="true" />
                    Question
                  </span>
                  <span className="br-meta-chip">
                    {clarification.id}
                  </span>
                </div>
                <h4 className="br-output-question">{clarification.question}</h4>
                <p className="br-output-context">
                  <strong>Why we’re asking:</strong> {clarification.reason}
                </p>
                {clarification.relatedRequirementIds.length > 0 && (
                  <div className="br-output-related">
                    <p className="br-output-evidence-label">
                      Related requirements
                    </p>
                    <ul>
                      {clarification.relatedRequirementIds.map((id) => {
                        const requirement = requirementById.get(id);
                        return (
                          <li key={id}>
                            <span className="br-output-related-id">{id}</span>
                            {requirement && (
                              <span>{requirement.description}</span>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}
                <EvidenceReferences
                  references={clarification.sourceReferences}
                />
              </li>
            ))}
          </ol>
        )}
      </OutputSection>
    </div>
  );
}
