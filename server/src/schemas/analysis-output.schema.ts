import { z } from "zod";
import type {
  AnalysisOutputV1,
  ProjectBriefStatement,
  SourceEvidenceReference,
} from "../types/analysis-output.types.js";

const sourceEvidenceReferenceSchema: z.ZodType<SourceEvidenceReference> = z
  .object({
    quotation: z.string().min(1).max(2_000),
    startPosition: z.number().int().min(0),
    endPosition: z.number().int().min(1),
  })
  .strict();

const statementNatureSchema = z.enum(["fact", "interpretation"]);

const projectBriefStatementSchema = z
  .object({
    text: z.string().min(1).max(1_000),
    statementNature: statementNatureSchema,
    sourceReferences: z.array(sourceEvidenceReferenceSchema).max(20),
    requiresHumanReview: z.boolean(),
  })
  .strict();

const projectBriefSchema = z
  .object({
    objective: projectBriefStatementSchema.nullable(),
    scope: projectBriefStatementSchema.nullable(),
    targetUsers: z.array(projectBriefStatementSchema).max(40),
    keyCapabilities: z.array(projectBriefStatementSchema).max(40),
    constraints: z.array(projectBriefStatementSchema).max(40),
  })
  .strict();

const classifiedRequirementSchema = z
  .object({
    id: z.string().min(1).max(64),
    candidateTemporaryId: z.string().min(1).max(64),
    description: z.string().min(1).max(500),
    category: z.enum(["Functional", "Non-functional"]),
    statementNature: statementNatureSchema,
    sourceReferences: z.array(sourceEvidenceReferenceSchema).max(20),
    requiresHumanReview: z.boolean(),
  })
  .strict();

const deliverableSchema = z
  .object({
    id: z.string().min(1).max(64),
    candidateTemporaryId: z.string().min(1).max(64),
    description: z.string().min(1).max(500),
    sourceReferences: z.array(sourceEvidenceReferenceSchema).max(20),
    checklistState: z.enum(["pending", "complete"]),
  })
  .strict();

const clarificationSchema = z
  .object({
    id: z.string().min(1).max(64),
    question: z.string().min(1).max(1_000),
    relatedRequirementIds: z.array(z.string().min(1).max(64)).max(40),
    sourceReferences: z.array(sourceEvidenceReferenceSchema).max(20),
    reason: z.string().min(1).max(1_000),
  })
  .strict();

export const analysisOutputV1Schema: z.ZodType<AnalysisOutputV1> = z
  .object({
    version: z.literal(1),
    projectBrief: projectBriefSchema,
    requirements: z.array(classifiedRequirementSchema).max(40),
    deliverables: z.array(deliverableSchema).max(40),
    clarifications: z.array(clarificationSchema).max(40),
  })
  .strict();

function addIssue(
  context: z.RefinementCtx,
  path: (string | number)[],
  message: string,
): void {
  context.addIssue({ code: "custom", path, message });
}

export function validateSourceReferences(
  references: SourceEvidenceReference[],
  originalInputText: string,
  context: z.RefinementCtx,
  path: (string | number)[],
): void {
  references.forEach((reference, index) => {
    if (
      reference.endPosition <= reference.startPosition ||
      reference.endPosition > originalInputText.length ||
      originalInputText.slice(
        reference.startPosition,
        reference.endPosition,
      ) !== reference.quotation
    ) {
      addIssue(
        context,
        [...path, index],
        "Source references must match the exact original input range.",
      );
    }
  });
}

function validateBriefStatement(
  statement: ProjectBriefStatement,
  originalInputText: string,
  context: z.RefinementCtx,
  path: (string | number)[],
): void {
  validateSourceReferences(
    statement.sourceReferences,
    originalInputText,
    context,
    [...path, "sourceReferences"],
  );
  if (
    (statement.statementNature === "interpretation" ||
      statement.sourceReferences.length === 0) &&
    !statement.requiresHumanReview
  ) {
    addIssue(
      context,
      [...path, "requiresHumanReview"],
      "Interpretations and statements without source references require human review.",
    );
  }
  if (statement.statementNature === "fact" && statement.sourceReferences.length === 0) {
    addIssue(
      context,
      [...path, "sourceReferences"],
      "Facts must include at least one source reference.",
    );
  }
}

export function createValidatedAnalysisOutputSchema(
  originalInputText: string,
  candidates: readonly { temporaryId: string }[],
) {
  const candidateIds = new Set(
    candidates.map((candidate) => candidate.temporaryId),
  );

  return analysisOutputV1Schema.superRefine((output, context) => {
    const allIds = [
      ...output.requirements.map((requirement) => requirement.id),
      ...output.deliverables.map((deliverable) => deliverable.id),
      ...output.clarifications.map((clarification) => clarification.id),
    ];
    const seenIds = new Set<string>();
    allIds.forEach((id, index) => {
      if (seenIds.has(id)) {
        addIssue(context, ["ids", index], "Output identifiers must be unique.");
      }
      seenIds.add(id);
    });

    const validateBrief = (
      statement: AnalysisOutputV1["projectBrief"]["objective"],
      path: (string | number)[],
    ) => {
      if (statement) {
        validateBriefStatement(
          statement,
          originalInputText,
          context,
          path,
        );
      }
    };

    validateBrief(output.projectBrief.objective, [
      "projectBrief",
      "objective",
    ]);
    validateBrief(output.projectBrief.scope, ["projectBrief", "scope"]);
    for (const [field, statements] of [
      ["targetUsers", output.projectBrief.targetUsers],
      ["keyCapabilities", output.projectBrief.keyCapabilities],
      ["constraints", output.projectBrief.constraints],
    ] as const) {
      statements.forEach((statement, index) => {
        const path = ["projectBrief", field, index] as (string | number)[];
        validateBriefStatement(
          statement,
          originalInputText,
          context,
          path,
        );
        if (
          field === "constraints" &&
          (statement.statementNature !== "fact" ||
            statement.sourceReferences.length === 0)
        ) {
          addIssue(
            context,
            path,
            "Constraints must be facts supported by source references.",
          );
        }
      });
    }

    const requirementIds = new Set(
      output.requirements.map((requirement) => requirement.id),
    );
    output.requirements.forEach((requirement, index) => {
      const path = ["requirements", index] as (string | number)[];
      if (!candidateIds.has(requirement.candidateTemporaryId)) {
        addIssue(
          context,
          [...path, "candidateTemporaryId"],
          "Requirements must retain a reference to an existing candidate.",
        );
      }
      validateSourceReferences(
        requirement.sourceReferences,
        originalInputText,
        context,
        [...path, "sourceReferences"],
      );
      if (
        requirement.statementNature === "fact" &&
        requirement.sourceReferences.length === 0
      ) {
        addIssue(
          context,
          [...path, "sourceReferences"],
          "Facts must include at least one source reference.",
        );
      }
      if (
        (requirement.statementNature === "interpretation" ||
          requirement.sourceReferences.length === 0) &&
        !requirement.requiresHumanReview
      ) {
        addIssue(
          context,
          [...path, "requiresHumanReview"],
          "Interpretations and unsupported requirements require human review.",
        );
      }
    });

    output.deliverables.forEach((deliverable, index) => {
      const path = ["deliverables", index] as (string | number)[];
      if (!candidateIds.has(deliverable.candidateTemporaryId)) {
        addIssue(
          context,
          [...path, "candidateTemporaryId"],
          "Deliverables must retain a reference to an existing candidate.",
        );
      }
      validateSourceReferences(
        deliverable.sourceReferences,
        originalInputText,
        context,
        [...path, "sourceReferences"],
      );
      if (deliverable.sourceReferences.length === 0) {
        addIssue(
          context,
          [...path, "sourceReferences"],
          "Deliverables must include supporting source references.",
        );
      }
    });

    output.clarifications.forEach((clarification, index) => {
      const path = ["clarifications", index] as (string | number)[];
      clarification.relatedRequirementIds.forEach((requirementId, idIndex) => {
        if (!requirementIds.has(requirementId)) {
          addIssue(
            context,
            [...path, "relatedRequirementIds", idIndex],
            "Clarifications must reference an output requirement.",
          );
        }
      });
      validateSourceReferences(
        clarification.sourceReferences,
        originalInputText,
        context,
        [...path, "sourceReferences"],
      );
    });
  });
}
