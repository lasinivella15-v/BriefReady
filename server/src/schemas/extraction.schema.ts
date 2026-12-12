import { z } from "zod";
import type {
  ExtractionCategory,
  RequirementCandidate,
  RequirementExtraction,
  StatementNature,
} from "../types/extraction.types.js";
import {
  analysisOutputV1Schema,
  createValidatedAnalysisOutputSchema,
} from "./analysis-output.schema.js";
import {
  generatedAnalysisQualityReviewV1Schema,
  analysisQualityReviewV1Schema,
  createValidatedAnalysisQualityReviewSchema,
} from "./quality-review.schema.js";

const categories: [ExtractionCategory, ...ExtractionCategory[]] = [
  "Project Objective",
  "Functional Requirement",
  "Non-functional Requirement",
  "Constraint",
  "Deliverable",
  "Dependency",
  "Deadline or Time Detail",
  "Explicit Project Detail",
  "Potentially Unclear Statement",
  "Potential Information Gap",
];

const statementNatures: [StatementNature, ...StatementNature[]] = [
  "Explicit Statement",
  "Possible Interpretation",
  "Information Gap",
];

const requirementCandidateSchema: z.ZodType<RequirementCandidate> = z
  .object({
    temporaryId: z.string().min(1).max(64),
    description: z.string().min(1).max(500),
    category: z.enum(categories),
    statementNature: z.enum(statementNatures),
    sourceQuotation: z.string().min(1).max(2_000).nullable(),
    startPosition: z.number().int().min(0).nullable(),
    endPosition: z.number().int().min(0).nullable(),
    explanation: z.string().min(1).max(1_000),
    unresolvedDetails: z.array(z.string().min(1).max(300)).max(12),
    ambiguityForReview: z.string().min(1).max(1_000).nullable(),
    requiresHumanReview: z.boolean(),
  })
  .strict();

export const extractionResponseSchema = z
  .object({
    candidates: z.array(requirementCandidateSchema).min(1).max(40),
  })
  .strict();

export const geminiAnalysisResponseSchema = z
  .object({
    candidates: z.array(requirementCandidateSchema).min(1).max(40),
    analysisOutput: analysisOutputV1Schema,
    qualityReview: generatedAnalysisQualityReviewV1Schema,
  })
  .strict();

const sourceReferenceCheckSchema = z
  .object({
    quotation: z.enum(["exact_match", "not_found", "not_provided"]),
    positions: z.enum([
      "matches_quote",
      "does_not_match_quote",
      "not_provided",
    ]),
  })
  .strict();

const checkedRequirementCandidateSchema = z
  .object({
    temporaryId: z.string().min(1).max(64),
    description: z.string().min(1).max(500),
    category: z.enum(categories),
    statementNature: z.enum(statementNatures),
    sourceQuotation: z.string().min(1).max(2_000).nullable(),
    startPosition: z.number().int().min(0).nullable(),
    endPosition: z.number().int().min(0).nullable(),
    explanation: z.string().min(1).max(1_000),
    unresolvedDetails: z.array(z.string().min(1).max(300)).max(12),
    ambiguityForReview: z.string().min(1).max(1_000).nullable(),
    requiresHumanReview: z.boolean(),
    sourceReferenceCheck: sourceReferenceCheckSchema,
  })
  .strict();

export const persistedExtractionSchema: z.ZodType<RequirementExtraction> = z
  .object({
    candidates: z.array(checkedRequirementCandidateSchema).min(1).max(40),
    analysisOutput: analysisOutputV1Schema.optional(),
    qualityReview: analysisQualityReviewV1Schema.optional(),
  })
  .strict();

export function createValidatedPersistedExtractionSchema(
  originalInputText: string,
) {
  return persistedExtractionSchema.superRefine((extraction, context) => {
    if (!extraction.analysisOutput) {
      if (extraction.qualityReview) {
        context.addIssue({
          code: "custom",
          path: ["qualityReview"],
          message: "Quality reviews require a versioned analysis output.",
        });
      }
      return;
    }

    const outputResult = createValidatedAnalysisOutputSchema(
      originalInputText,
      extraction.candidates,
    ).safeParse(extraction.analysisOutput);
    if (!outputResult.success) {
      outputResult.error.issues.forEach((issue) => {
        context.addIssue({
          code: "custom",
          path: ["analysisOutput", ...issue.path],
          message: issue.message,
        });
      });
    }

    if (extraction.qualityReview) {
      const qualityResult = createValidatedAnalysisQualityReviewSchema(
        originalInputText,
        extraction.candidates,
        extraction.analysisOutput,
      ).safeParse(extraction.qualityReview);
      if (!qualityResult.success) {
        qualityResult.error.issues.forEach((issue) => {
          context.addIssue({
            code: "custom",
            path: ["qualityReview", ...issue.path],
            message: issue.message,
          });
        });
      }
    }
  });
}

const generatedExtractionJsonSchema = z.toJSONSchema(
  extractionResponseSchema,
  { target: "openapi-3.0" },
);
const generatedGeminiAnalysisJsonSchema = z.toJSONSchema(
  geminiAnalysisResponseSchema,
  { target: "openapi-3.0" },
);

const providerComplexityConstraints = [
  "minItems",
  "maxItems",
  "minimum",
  "maximum",
] as const;

function simplifyGeminiJsonSchema(schema: unknown): void {
  if (Array.isArray(schema)) {
    schema.forEach(simplifyGeminiJsonSchema);
    return;
  }

  if (schema === null || typeof schema !== "object") {
    return;
  }

  const schemaObject = schema as Record<string, unknown>;
  if (
    schemaObject.nullable === true &&
    typeof schemaObject.type === "string"
  ) {
    schemaObject.type = [schemaObject.type, "null"];
    delete schemaObject.nullable;
  }

  providerComplexityConstraints.forEach((constraint) => {
    delete schemaObject[constraint];
  });

  Object.values(schemaObject).forEach(simplifyGeminiJsonSchema);
}

simplifyGeminiJsonSchema(generatedExtractionJsonSchema);
simplifyGeminiJsonSchema(generatedGeminiAnalysisJsonSchema);

export const extractionResponseJsonSchema = generatedExtractionJsonSchema;
export const geminiAnalysisResponseJsonSchema =
  generatedGeminiAnalysisJsonSchema;

function validateCandidates(
  candidates: RequirementCandidate[],
  originalInputText: string,
  context: z.RefinementCtx,
): void {
  const temporaryIds = new Set<string>();

  candidates.forEach((candidate, index) => {
    if (temporaryIds.has(candidate.temporaryId)) {
      context.addIssue({
        code: "custom",
        path: ["candidates", index, "temporaryId"],
        message: "Temporary identifiers must be unique.",
      });
    }
    temporaryIds.add(candidate.temporaryId);

    const hasStart = candidate.startPosition !== null;
    const hasEnd = candidate.endPosition !== null;

    if (hasStart !== hasEnd) {
      context.addIssue({
        code: "custom",
        path: ["candidates", index, "startPosition"],
        message: "Source positions must both be provided or both be null.",
      });
    }

    if (candidate.sourceQuotation === null && (hasStart || hasEnd)) {
      context.addIssue({
        code: "custom",
        path: ["candidates", index, "sourceQuotation"],
        message: "Source positions require a source quotation.",
      });
    }

    const isInformationGap =
      candidate.category === "Potential Information Gap";
    if (
      isInformationGap !==
      (candidate.statementNature === "Information Gap")
    ) {
      context.addIssue({
        code: "custom",
        path: ["candidates", index, "statementNature"],
        message:
          "Information-gap category and statement nature must agree.",
      });
    }

    if (
      isInformationGap &&
      (candidate.sourceQuotation !== null || hasStart || hasEnd)
    ) {
      context.addIssue({
        code: "custom",
        path: ["candidates", index, "sourceQuotation"],
        message:
          "Information gaps must not include a source quotation or positions.",
      });
    }

    if (
      candidate.ambiguityForReview !== null &&
      !candidate.requiresHumanReview
    ) {
      context.addIssue({
        code: "custom",
        path: ["candidates", index, "requiresHumanReview"],
        message: "Ambiguous candidates must be flagged for human review.",
      });
    }

    if (candidate.startPosition !== null && candidate.endPosition !== null) {
      const startPosition = candidate.startPosition;
      const endPosition = candidate.endPosition;

      if (
        endPosition <= startPosition ||
        endPosition > originalInputText.length
      ) {
        context.addIssue({
          code: "custom",
          path: ["candidates", index, "endPosition"],
          message:
            "Source positions must be an increasing range within the original request.",
        });
      }
    }
  });
}

function addOutputValidation(
  output: unknown,
  candidates: RequirementCandidate[],
  originalInputText: string,
  context: z.RefinementCtx,
): void {
  const outputResult = createValidatedAnalysisOutputSchema(
    originalInputText,
    candidates,
  ).safeParse(output);
  if (!outputResult.success) {
    outputResult.error.issues.forEach((issue) => {
      context.addIssue({
        code: "custom",
        path: ["analysisOutput", ...issue.path],
        message: issue.message,
      });
    });
  }
}

export function createValidatedExtractionSchema(originalInputText: string) {
  return extractionResponseSchema.superRefine((response, context) => {
    validateCandidates(response.candidates, originalInputText, context);
  });
}

export function createValidatedGeminiAnalysisSchema(
  originalInputText: string,
) {
  return geminiAnalysisResponseSchema.superRefine((response, context) => {
    validateCandidates(response.candidates, originalInputText, context);
    addOutputValidation(
      response.analysisOutput,
      response.candidates,
      originalInputText,
      context,
    );

    for (const [candidateIndex, candidate] of response.candidates.entries()) {
      if (
        candidate.category !== "Functional Requirement" &&
        candidate.category !== "Non-functional Requirement"
      ) {
        continue;
      }

      const expectedCategory =
        candidate.category === "Functional Requirement"
          ? "Functional"
          : "Non-functional";
      const linkedRequirements = response.analysisOutput.requirements.filter(
        (requirement) =>
          requirement.candidateTemporaryId === candidate.temporaryId,
      );

      if (linkedRequirements.length === 0) {
        context.addIssue({
          code: "custom",
          path: ["analysisOutput", "requirements"],
          message: `Explicit ${candidate.category.toLowerCase()} candidate at index ${candidateIndex} must be included in classified requirements.`,
        });
      } else if (
        linkedRequirements.some(
          (requirement) => requirement.category !== expectedCategory,
        )
      ) {
        context.addIssue({
          code: "custom",
          path: ["analysisOutput", "requirements"],
          message: `Classified requirements linked to candidate "${candidate.temporaryId}" must use the "${expectedCategory}" category.`,
        });
      }
    }

    const qualityResult = createValidatedAnalysisQualityReviewSchema(
      originalInputText,
      response.candidates,
      response.analysisOutput,
      "generated",
    ).safeParse(response.qualityReview);
    if (!qualityResult.success) {
      qualityResult.error.issues.forEach((issue) => {
        context.addIssue({
          code: "custom",
          path: ["qualityReview", ...issue.path],
          message: issue.message,
        });
      });
    }

    const seenQuestions = new Set<string>();
    response.analysisOutput.clarifications.forEach((clarification, index) => {
      const normalizedQuestion = clarification.question
        .trim()
        .toLowerCase()
        .replace(/\s+/g, " ")
        .replace(/[?.!]+$/g, "");
      if (seenQuestions.has(normalizedQuestion)) {
        context.addIssue({
          code: "custom",
          path: ["analysisOutput", "clarifications", index, "question"],
          message: "Clarification questions must not be duplicated.",
        });
      }
      seenQuestions.add(normalizedQuestion);
    });
  });
}
