import { z } from "zod";
import type {
  AnalysisOutputV1,
  SourceEvidenceReference,
} from "../types/analysis-output.types.js";
import type {
  AnalysisQualityReviewV1,
  QualityFindingV1,
  RiskFindingV1,
} from "../types/quality-review.types.js";
import type { RequirementCandidate } from "../types/extraction.types.js";
import { validateSourceReferences } from "./analysis-output.schema.js";

const sourceEvidenceReferenceSchema: z.ZodType<SourceEvidenceReference> = z
  .object({
    quotation: z.string().min(1).max(2_000),
    startPosition: z.number().int().min(0),
    endPosition: z.number().int().min(1),
  })
  .strict();

const qualityFindingFields = {
  id: z.string().min(1).max(64),
  summary: z.string().min(1).max(1_000),
  sourceReferences: z.array(sourceEvidenceReferenceSchema).max(20),
  relatedCandidateTemporaryIds: z.array(z.string().min(1).max(64)).max(40),
  relatedRequirementIds: z.array(z.string().min(1).max(64)).max(40),
  relatedDeliverableIds: z.array(z.string().min(1).max(64)).max(40),
  relatedClarificationIds: z.array(z.string().min(1).max(64)).max(40),
  relatedSections: z
    .array(z.enum(["projectBrief", "requirements", "deliverables"]))
    .max(3),
  requiresHumanReview: z.literal(true),
};

const qualityFindingSchema: z.ZodType<QualityFindingV1> = z
  .object({
    ...qualityFindingFields,
    kind: z.enum([
      "potential_omission",
      "potential_conflict",
      "missing_information",
      "cross_section_inconsistency",
      "vague_language",
    ]),
  })
  .strict();

const generatedQualityFindingSchema = z
  .object({
    ...qualityFindingFields,
    kind: z.enum([
      "potential_omission",
      "potential_conflict",
      "missing_information",
      "cross_section_inconsistency",
      "vague_language",
    ]),
  })
  .strict();

const riskFindingSchema: z.ZodType<RiskFindingV1> = z
  .object({
    id: z
      .string()
      .min(1)
      .max(64)
      .refine((id) => id.trim().length > 0),
    title: z.string().trim().min(1).max(160),
    explanation: z.string().trim().min(1).max(1_000),
    sourceReferences: z.array(sourceEvidenceReferenceSchema).min(1).max(20),
    suggestedMitigations: z
      .array(z.string().trim().min(1).max(500))
      .min(1)
      .max(8),
    origin: z.literal("ai_generated"),
    requiresHumanReview: z.literal(true),
  })
  .strict();

const analysisQualityReviewObjectSchema = z
  .object({
    version: z.literal(1),
    findings: z.array(qualityFindingSchema).max(40),
    risks: z.array(riskFindingSchema).max(40).optional(),
  })
  .strict();

export const analysisQualityReviewV1Schema: z.ZodType<AnalysisQualityReviewV1> =
  analysisQualityReviewObjectSchema;

export const generatedAnalysisQualityReviewV1Schema = z
  .object({
    version: z.literal(1),
    findings: z.array(generatedQualityFindingSchema).max(40),
    risks: z.array(riskFindingSchema).max(40),
  })
  .strict();

function addIssue(
  context: z.RefinementCtx,
  path: (string | number)[],
  message: string,
): void {
  context.addIssue({ code: "custom", path, message });
}

function validateUniqueReferences(
  values: string[],
  context: z.RefinementCtx,
  path: (string | number)[],
): void {
  if (new Set(values).size !== values.length) {
    addIssue(context, path, "Related item identifiers must be unique.");
  }
}

export function createValidatedAnalysisQualityReviewSchema(
  originalInputText: string,
  candidates: readonly RequirementCandidate[],
  analysisOutput: AnalysisOutputV1,
  validationMode: "persisted" | "generated" = "persisted",
) {
  const candidateIds = new Set(
    candidates.map((candidate) => candidate.temporaryId),
  );
  const requirementIds = new Set(
    analysisOutput.requirements.map((requirement) => requirement.id),
  );
  const deliverableIds = new Set(
    analysisOutput.deliverables.map((deliverable) => deliverable.id),
  );
  const clarificationIds = new Set(
    analysisOutput.clarifications.map((clarification) => clarification.id),
  );
  const outputIds = new Set([
    ...requirementIds,
    ...deliverableIds,
    ...clarificationIds,
  ]);

  return analysisQualityReviewV1Schema.superRefine((review, context) => {
    const findingIds = new Set<string>();
    const vagueFindingKeys = new Set<string>();
    review.findings.forEach((finding, index) => {
      const path = ["findings", index] as (string | number)[];
      if (findingIds.has(finding.id) || outputIds.has(finding.id)) {
        addIssue(
          context,
          [...path, "id"],
          "Quality finding identifiers must be unique and separate from output identifiers.",
        );
      }
      findingIds.add(finding.id);

      validateSourceReferences(
        finding.sourceReferences,
        originalInputText,
        context,
        [...path, "sourceReferences"],
      );

      const linkedIdentifiers = [
        ["relatedCandidateTemporaryIds", finding.relatedCandidateTemporaryIds, candidateIds],
        ["relatedRequirementIds", finding.relatedRequirementIds, requirementIds],
        ["relatedDeliverableIds", finding.relatedDeliverableIds, deliverableIds],
        ["relatedClarificationIds", finding.relatedClarificationIds, clarificationIds],
      ] as const;

      linkedIdentifiers.forEach(([field, values, allowedIds]) => {
        validateUniqueReferences(values, context, [...path, field]);
        values.forEach((value, valueIndex) => {
          if (!allowedIds.has(value)) {
            addIssue(
              context,
              [...path, field, valueIndex],
              "Quality findings must link only to items in this analysis.",
            );
          }
        });
      });

      validateUniqueReferences(finding.relatedSections, context, [
        ...path,
        "relatedSections",
      ]);

      if (
        finding.kind === "potential_omission" &&
        finding.sourceReferences.length === 0
      ) {
        addIssue(
          context,
          [...path, "sourceReferences"],
          "Potential omissions must reference the original request.",
        );
      }
      if (
        finding.kind === "vague_language" &&
        finding.sourceReferences.length === 0
      ) {
        addIssue(
          context,
          [...path, "sourceReferences"],
          "Vague-language findings must reference the original request.",
        );
      }
      if (finding.kind === "vague_language" && validationMode === "generated") {
        if (finding.relatedClarificationIds.length === 0) {
          addIssue(
            context,
            [...path, "relatedClarificationIds"],
            "Vague-language findings must link to a clarification question.",
          );
        } else if (
          finding.relatedRequirementIds.length > 0 &&
          !finding.relatedClarificationIds.some((clarificationId) => {
            const clarification = analysisOutput.clarifications.find(
              (item) => item.id === clarificationId,
            );
            return clarification?.relatedRequirementIds.some((requirementId) =>
              finding.relatedRequirementIds.includes(requirementId),
            );
          })
        ) {
          addIssue(
            context,
            [...path, "relatedClarificationIds"],
            "Vague-language findings must link to a clarification for a related requirement.",
          );
        }

        const duplicateKey = JSON.stringify({
          sourceSpans: finding.sourceReferences
            .map(({ startPosition, endPosition }) => ({
              startPosition,
              endPosition,
            }))
            .sort(
              (referenceA, referenceB) =>
                referenceA.startPosition - referenceB.startPosition ||
                referenceA.endPosition - referenceB.endPosition,
            ),
          candidateIds: [...finding.relatedCandidateTemporaryIds].sort(),
          requirementIds: [...finding.relatedRequirementIds].sort(),
        });
        if (vagueFindingKeys.has(duplicateKey)) {
          addIssue(
            context,
            path,
            "Duplicate vague-language findings are not allowed.",
          );
        }
        vagueFindingKeys.add(duplicateKey);
      }
      if (
        finding.kind === "potential_conflict" &&
        finding.sourceReferences.length < 2
      ) {
        addIssue(
          context,
          [...path, "sourceReferences"],
          "Potential conflicts must include evidence for both statements.",
        );
      }
      if (
        finding.kind === "missing_information" &&
        finding.relatedClarificationIds.length === 0
      ) {
        addIssue(
          context,
          [...path, "relatedClarificationIds"],
          "Missing-information findings must link to an existing clarification question.",
        );
      }
      if (
        finding.kind === "cross_section_inconsistency" &&
        (finding.relatedSections.length < 2 ||
          (finding.relatedRequirementIds.length === 0 &&
            finding.relatedDeliverableIds.length === 0))
      ) {
        addIssue(
          context,
          path,
          "Cross-section findings must link to at least two sections and a related requirement or deliverable.",
        );
      }
    });

    (review.risks ?? []).forEach((risk, index) => {
      const path = ["risks", index] as (string | number)[];
      if (findingIds.has(risk.id) || outputIds.has(risk.id)) {
        addIssue(
          context,
          [...path, "id"],
          "Risk identifiers must be unique and separate from output identifiers.",
        );
      }
      findingIds.add(risk.id);

      validateSourceReferences(
        risk.sourceReferences,
        originalInputText,
        context,
        [...path, "sourceReferences"],
      );
    });
  });
}
