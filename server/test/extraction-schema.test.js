import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createValidatedPersistedExtractionSchema,
  createValidatedExtractionSchema,
  createValidatedGeminiAnalysisSchema,
  extractionResponseJsonSchema,
  geminiAnalysisResponseJsonSchema,
} from "../dist/schemas/extraction.schema.js";

const originalInputText =
  "Users can reset their passwords using their registered email address.";

function createCandidate(overrides = {}) {
  return {
    temporaryId: "candidate-1",
    description: "Users can reset their passwords.",
    category: "Functional Requirement",
    statementNature: "Explicit Statement",
    sourceQuotation: originalInputText,
    startPosition: 0,
    endPosition: originalInputText.length,
    explanation: "The request explicitly describes password reset.",
    unresolvedDetails: [],
    ambiguityForReview: null,
    requiresHumanReview: false,
    ...overrides,
  };
}

function createAnalysisOutput(overrides = {}) {
  function reference(quotation) {
    const startPosition = originalInputText.indexOf(quotation);
    assert.notEqual(startPosition, -1);
    return {
      quotation,
      startPosition,
      endPosition: startPosition + quotation.length,
    };
  }

  return {
    version: 1,
    projectBrief: {
      objective: {
        text: "Users can reset their passwords.",
        statementNature: "fact",
        sourceReferences: [reference("reset their passwords")],
        requiresHumanReview: false,
      },
      scope: null,
      targetUsers: [],
      keyCapabilities: [],
      constraints: [],
    },
    requirements: [
      {
        id: "requirement-1",
        candidateTemporaryId: "candidate-1",
        description: "Users can reset their passwords.",
        category: "Functional",
        statementNature: "fact",
        sourceReferences: [reference("reset their passwords")],
        requiresHumanReview: false,
      },
    ],
    deliverables: [
      {
        id: "deliverable-1",
        candidateTemporaryId: "candidate-1",
        description: "Password-reset capability.",
        sourceReferences: [reference("reset their passwords")],
        checklistState: "pending",
      },
    ],
    clarifications: [
      {
        id: "clarification-1",
        question: "Which email address should receive the reset link?",
        relatedRequirementIds: ["requirement-1"],
        sourceReferences: [],
        reason: "The request does not specify the destination address.",
      },
    ],
    ...overrides,
  };
}

function createRiskFinding(overrides = {}) {
  const quotation = "registered email address";
  const startPosition = originalInputText.indexOf(quotation);
  return {
    id: "risk-1",
    title: "Password reset delivery depends on email access",
    explanation:
      "The reset flow depends on access to the user's registered email address.",
    sourceReferences: [
      {
        quotation,
        startPosition,
        endPosition: startPosition + quotation.length,
      },
    ],
    suggestedMitigations: [
      "Confirm an alternative recovery process with the project owner.",
    ],
    origin: "ai_generated",
    requiresHumanReview: true,
    ...overrides,
  };
}

function createPersistedCandidate(overrides = {}) {
  return {
    ...createCandidate(),
    sourceReferenceCheck: {
      quotation: "exact_match",
      positions: "matches_quote",
    },
    ...overrides,
  };
}

test("Gemini schema represents nullable values with JSON Schema type unions", () => {
  const candidateSchema =
    extractionResponseJsonSchema.properties.candidates.items;
  const sourceQuotationSchema = candidateSchema.properties.sourceQuotation;
  const startPositionSchema = candidateSchema.properties.startPosition;
  const ambiguitySchema = candidateSchema.properties.ambiguityForReview;

  assert.deepEqual(sourceQuotationSchema.type, ["string", "null"]);
  assert.deepEqual(startPositionSchema.type, ["integer", "null"]);
  assert.deepEqual(ambiguitySchema.type, ["string", "null"]);

  function assertNoOpenApiNullable(schema) {
    if (Array.isArray(schema)) {
      schema.forEach(assertNoOpenApiNullable);
      return;
    }

    if (schema !== null && typeof schema === "object") {
      assert.equal("nullable" in schema, false);
      Object.values(schema).forEach(assertNoOpenApiNullable);
    }
  }

  assertNoOpenApiNullable(extractionResponseJsonSchema);
  assertNoOpenApiNullable(geminiAnalysisResponseJsonSchema);
});

test("Gemini schema omits array and numeric bounds that inflate constrained decoding", () => {
  const removedConstraints = new Set([
    "minItems",
    "maxItems",
    "minimum",
    "maximum",
  ]);

  function assertNoComplexityConstraints(schema) {
    if (Array.isArray(schema)) {
      schema.forEach(assertNoComplexityConstraints);
      return;
    }

    if (schema !== null && typeof schema === "object") {
      for (const constraint of removedConstraints) {
        assert.equal(constraint in schema, false);
      }
      Object.values(schema).forEach(assertNoComplexityConstraints);
    }
  }

  assertNoComplexityConstraints(extractionResponseJsonSchema);
  assertNoComplexityConstraints(geminiAnalysisResponseJsonSchema);
});

test("application-side Zod validation retains extraction constraints", async (t) => {
  const schema = createValidatedExtractionSchema(originalInputText);
  const validCandidate = createCandidate();

  assert.equal(schema.safeParse({ candidates: [validCandidate] }).success, true);

  const invalidResponses = [
    { candidates: [createCandidate({ temporaryId: "x".repeat(65) })] },
    { candidates: [createCandidate({ description: "x".repeat(501) })] },
    { candidates: [createCandidate({ category: "Unapproved Category" })] },
    {
      candidates: [
        createCandidate({ endPosition: originalInputText.length + 1 }),
      ],
    },
    { candidates: [createCandidate({ startPosition: -1 })] },
    {
      candidates: Array.from({ length: 41 }, (_, index) =>
        createCandidate({ temporaryId: `candidate-${index}` }),
      ),
    },
    {
      candidates: [
        createCandidate({
          unresolvedDetails: Array.from({ length: 13 }, () => "Detail."),
        }),
      ],
    },
    {
      candidates: [
        validCandidate,
        createCandidate({ temporaryId: validCandidate.temporaryId }),
      ],
    },
  ];

  invalidResponses.forEach((response) => {
    assert.equal(schema.safeParse(response).success, false);
  });

  await t.test("persisted extraction accepts legacy candidate-only records", () => {
    const schema = createValidatedPersistedExtractionSchema(originalInputText);
    const result = schema.safeParse({
      candidates: [createPersistedCandidate()],
    });

    assert.equal(result.success, true);
    assert.equal(result.data.analysisOutput, undefined);
    assert.equal(
      result.data.candidates[0].temporaryId,
      "candidate-1",
    );
  });

  await t.test("persisted extraction validates the additive versioned analysis output", () => {
    const schema = createValidatedPersistedExtractionSchema(originalInputText);
    const candidate = createPersistedCandidate();
    const result = schema.safeParse({
      candidates: [candidate],
      analysisOutput: createAnalysisOutput(),
      qualityReview: { version: 1, findings: [] },
    });

    assert.equal(result.success, true);
    assert.equal(result.data.analysisOutput.version, 1);
    assert.deepEqual(result.data.qualityReview, {
      version: 1,
      findings: [],
    });
    assert.equal(
      result.data.candidates[0].temporaryId,
      candidate.temporaryId,
    );
    assert.equal(result.data.analysisOutput.deliverables[0].checklistState, "pending");
  });

  await t.test("persisted extraction rejects incomplete or unsupported analysis output", () => {
    const schema = createValidatedPersistedExtractionSchema(originalInputText);
    const candidate = createPersistedCandidate();
    const validOutput = createAnalysisOutput();
    const incompleteOutput = structuredClone(validOutput);
    delete incompleteOutput.projectBrief.scope;
    const unsupportedConstraintOutput = structuredClone(validOutput);
    unsupportedConstraintOutput.projectBrief.constraints.push({
      text: "The service must use a particular hosting provider.",
      statementNature: "fact",
      sourceReferences: [],
      requiresHumanReview: false,
    });
    const unlinkedRequirementOutput = structuredClone(validOutput);
    unlinkedRequirementOutput.requirements[0].candidateTemporaryId =
      "missing-candidate";
    const invalidReferenceOutput = structuredClone(validOutput);
    invalidReferenceOutput.requirements[0].sourceReferences[0].quotation =
      "fabricated source text";

    for (const analysisOutput of [
      { ...validOutput, version: 2 },
      incompleteOutput,
      unsupportedConstraintOutput,
      unlinkedRequirementOutput,
      invalidReferenceOutput,
    ]) {
      assert.equal(
        schema.safeParse({ candidates: [candidate], analysisOutput }).success,
        false,
      );
    }
  });

  await t.test("interpretations must require human review", () => {
    const schema = createValidatedPersistedExtractionSchema(originalInputText);
    const analysisOutput = createAnalysisOutput();
    analysisOutput.requirements[0].statementNature = "interpretation";
    analysisOutput.requirements[0].requiresHumanReview = false;

    assert.equal(
      schema.safeParse({
        candidates: [createPersistedCandidate()],
        analysisOutput,
      }).success,
      false,
    );
  });
});

test("Gemini full-response schema requires and validates the v1 analysis output", () => {
  const schema = createValidatedGeminiAnalysisSchema(originalInputText);
  const candidate = createCandidate();
  const validResponse = {
    candidates: [candidate],
    analysisOutput: createAnalysisOutput(),
    qualityReview: { version: 1, findings: [], risks: [] },
  };

  assert.equal(schema.safeParse(validResponse).success, true);
  assert.equal(
    "analysisOutput" in geminiAnalysisResponseJsonSchema.properties,
    true,
  );
  assert.equal(
    geminiAnalysisResponseJsonSchema.properties.qualityReview.required.includes(
      "risks",
    ),
    true,
  );
  assert.equal(
    schema.safeParse({ candidates: [candidate] }).success,
    false,
  );
  const missingQualityReport = { ...validResponse };
  delete missingQualityReport.qualityReview;
  assert.equal(schema.safeParse(missingQualityReport).success, false);
  assert.equal(
    schema.safeParse({
      ...validResponse,
      qualityReview: { version: 1, findings: [] },
    }).success,
    false,
  );
  assert.equal(
    schema.safeParse({
      ...validResponse,
      unexpected: true,
    }).success,
    false,
  );

  const fabricatedOutput = createAnalysisOutput();
  fabricatedOutput.projectBrief.objective.sourceReferences[0].quotation =
    "fabricated quotation";
  assert.equal(
    schema.safeParse({
      ...validResponse,
      analysisOutput: fabricatedOutput,
    }).success,
    false,
  );
});

test("Gemini output must classify each explicit functional and non-functional candidate", () => {
  const schema = createValidatedGeminiAnalysisSchema(originalInputText);
  const candidate = createCandidate({
    temporaryId: "candidate-nonfunctional",
    category: "Non-functional Requirement",
    description: "Use the registered email address.",
    sourceQuotation: "registered email address",
    startPosition: originalInputText.indexOf("registered email address"),
    endPosition:
      originalInputText.indexOf("registered email address") +
      "registered email address".length,
  });
  const output = createAnalysisOutput();
  const incompleteResponse = {
    candidates: [createCandidate(), candidate],
    analysisOutput: output,
    qualityReview: { version: 1, findings: [], risks: [] },
  };

  assert.equal(schema.safeParse(incompleteResponse).success, false);

  output.requirements.push({
    id: "requirement-nonfunctional",
    candidateTemporaryId: candidate.temporaryId,
    description: candidate.description,
    category: "Functional",
    statementNature: "fact",
    sourceReferences: [
      {
        quotation: "registered email address",
        startPosition: originalInputText.indexOf("registered email address"),
        endPosition:
          originalInputText.indexOf("registered email address") +
          "registered email address".length,
      },
    ],
    requiresHumanReview: false,
  });

  assert.equal(
    schema.safeParse({
      ...incompleteResponse,
      analysisOutput: output,
    }).success,
    false,
  );
});

test("Gemini clarification questions cannot be duplicates", () => {
  const analysisOutput = createAnalysisOutput();
  analysisOutput.clarifications.push({
    ...analysisOutput.clarifications[0],
    id: "clarification-duplicate",
    question: analysisOutput.clarifications[0].question
      .toLowerCase()
      .replace(/\?$/, ""),
  });

  const result = createValidatedGeminiAnalysisSchema(originalInputText).safeParse({
    candidates: [createCandidate()],
    analysisOutput,
    qualityReview: { version: 1, findings: [], risks: [] },
  });

  assert.equal(result.success, false);
});

test("quality findings require grounded evidence, valid links, and human review", () => {
  const schema = createValidatedPersistedExtractionSchema(originalInputText);
  const candidate = createPersistedCandidate();
  const analysisOutput = createAnalysisOutput();
  const finding = {
    id: "quality-1",
    kind: "potential_omission",
    summary: "A possible requirement may be missing.",
    sourceReferences: [
      {
        quotation: "registered email address",
        startPosition: originalInputText.indexOf("registered email address"),
        endPosition:
          originalInputText.indexOf("registered email address") +
          "registered email address".length,
      },
    ],
    relatedCandidateTemporaryIds: ["candidate-1"],
    relatedRequirementIds: ["requirement-1"],
    relatedDeliverableIds: [],
    relatedClarificationIds: [],
    relatedSections: ["requirements"],
    requiresHumanReview: true,
  };
  const validExtraction = {
    candidates: [candidate],
    analysisOutput,
    qualityReview: { version: 1, findings: [finding] },
  };

  assert.equal(schema.safeParse(validExtraction).success, true);
  assert.equal(
    schema.safeParse({
      ...validExtraction,
      qualityReview: {
        version: 1,
        findings: [{ ...finding, requiresHumanReview: false }],
      },
    }).success,
    false,
  );
  assert.equal(
    schema.safeParse({
      ...validExtraction,
      qualityReview: {
        version: 1,
        findings: [
          {
            ...finding,
            sourceReferences: [
              { ...finding.sourceReferences[0], quotation: "not in request" },
            ],
          },
        ],
      },
    }).success,
    false,
  );
  assert.equal(
    schema.safeParse({
      candidates: [candidate],
      qualityReview: { version: 1, findings: [] },
    }).success,
    false,
  );
});

test("vague-language findings require evidence and a linked clarification during generation", () => {
  const persistedSchema = createValidatedPersistedExtractionSchema(originalInputText);
  const quotation = "reset their passwords";
  const startPosition = originalInputText.indexOf(quotation);
  const finding = {
    id: "quality-vague-language",
    kind: "vague_language",
    summary: "The expected password-reset experience is not specified.",
    sourceReferences: [
      {
        quotation,
        startPosition,
        endPosition: startPosition + quotation.length,
      },
    ],
    relatedCandidateTemporaryIds: ["candidate-1"],
    relatedRequirementIds: ["requirement-1"],
    relatedDeliverableIds: [],
    relatedClarificationIds: ["clarification-1"],
    relatedSections: ["requirements"],
    requiresHumanReview: true,
  };
  const extraction = {
    candidates: [createPersistedCandidate()],
    analysisOutput: createAnalysisOutput(),
    qualityReview: { version: 1, findings: [finding] },
  };

  assert.equal(persistedSchema.safeParse(extraction).success, true);

  const invalidFindings = [
    { ...finding, sourceReferences: [] },
    {
      ...finding,
      sourceReferences: [
        { ...finding.sourceReferences[0], quotation: "not in the request" },
      ],
    },
    {
      ...finding,
      sourceReferences: [
        { ...finding.sourceReferences[0], startPosition: startPosition + 1 },
      ],
    },
  ];
  for (const invalidFinding of invalidFindings) {
    assert.equal(
      persistedSchema.safeParse({
        ...extraction,
        qualityReview: { version: 1, findings: [invalidFinding] },
      }).success,
      false,
    );
  }

  const generatedResponse = {
    candidates: [createCandidate()],
    analysisOutput: createAnalysisOutput(),
    qualityReview: { version: 1, findings: [finding], risks: [] },
  };
  assert.equal(
    createValidatedGeminiAnalysisSchema(originalInputText)
      .safeParse(generatedResponse).success,
    true,
  );
  assert.equal(
    createValidatedGeminiAnalysisSchema(originalInputText)
      .safeParse({
        ...generatedResponse,
        qualityReview: {
          ...generatedResponse.qualityReview,
          findings: [{ ...finding, relatedClarificationIds: [] }],
        },
      }).success,
    false,
  );
  assert.equal(
    createValidatedGeminiAnalysisSchema(originalInputText)
      .safeParse({
        ...generatedResponse,
        qualityReview: {
          ...generatedResponse.qualityReview,
          findings: [
            finding,
            {
              ...finding,
              id: "quality-vague-duplicate",
              summary: "The password-reset experience is unspecified.",
            },
          ],
        },
      }).success,
    false,
  );
});

test("accepts a complete evidence-backed AI risk finding", () => {
  const schema = createValidatedPersistedExtractionSchema(originalInputText);
  const risk = createRiskFinding();
  const result = schema.safeParse({
    candidates: [createPersistedCandidate()],
    analysisOutput: createAnalysisOutput(),
    qualityReview: {
      version: 1,
      findings: [],
      risks: [risk],
    },
  });

  assert.equal(result.success, true);
  assert.deepEqual(result.data.qualityReview.risks, [risk]);
});

test("risk IDs reject whitespace-only values without trimming valid IDs", () => {
  const schema = createValidatedPersistedExtractionSchema(originalInputText);
  const extraction = {
    candidates: [createPersistedCandidate()],
    analysisOutput: createAnalysisOutput(),
    qualityReview: {
      version: 1,
      findings: [],
      risks: [createRiskFinding({ id: "  risk-id  " })],
    },
  };
  const accepted = schema.safeParse(extraction);

  assert.equal(accepted.success, true);
  assert.equal(accepted.data.qualityReview.risks[0].id, "  risk-id  ");
  assert.equal(
    schema.safeParse({
      ...extraction,
      qualityReview: {
        ...extraction.qualityReview,
        risks: [createRiskFinding({ id: " \t " })],
      },
    }).success,
    false,
  );
});

test("rejects risk evidence that is not an exact original-request range", () => {
  const schema = createValidatedPersistedExtractionSchema(originalInputText);
  const risk = createRiskFinding();
  const invalidRisks = [
    [
      {
        ...risk,
        sourceReferences: [
          { ...risk.sourceReferences[0], quotation: "invented source text" },
        ],
      },
    ],
    [
      {
        ...risk,
        sourceReferences: [
          { ...risk.sourceReferences[0], startPosition: 0 },
        ],
      },
    ],
    [{ ...risk, sourceReferences: [] }],
  ];

  for (const risks of invalidRisks) {
    assert.equal(
      schema.safeParse({
        candidates: [createPersistedCandidate()],
        analysisOutput: createAnalysisOutput(),
        qualityReview: { version: 1, findings: [], risks },
      }).success,
      false,
    );
  }
});

test("rejects malformed or non-reviewable risk findings", () => {
  const schema = createValidatedPersistedExtractionSchema(originalInputText);
  const risk = createRiskFinding();
  const invalidRisks = [
    [{ ...risk, title: " " }],
    [{ ...risk, suggestedMitigations: [] }],
    [{ ...risk, origin: "client_confirmed" }],
    [{ ...risk, requiresHumanReview: false }],
    [{ ...risk, unexpected: true }],
  ];

  for (const risks of invalidRisks) {
    assert.equal(
      schema.safeParse({
        candidates: [createPersistedCandidate()],
        analysisOutput: createAnalysisOutput(),
        qualityReview: { version: 1, findings: [], risks },
      }).success,
      false,
    );
  }
});

test("accepts existing quality reports without the optional risks array", () => {
  const schema = createValidatedPersistedExtractionSchema(originalInputText);
  const quotation = "reset their passwords";
  const startPosition = originalInputText.indexOf(quotation);
  const legacyReport = {
    version: 1,
    findings: [
      {
        id: "quality-legacy",
        kind: "potential_omission",
        summary: "A possible requirement may be missing.",
        sourceReferences: [
          {
            quotation,
            startPosition,
            endPosition: startPosition + quotation.length,
          },
        ],
        relatedCandidateTemporaryIds: ["candidate-1"],
        relatedRequirementIds: ["requirement-1"],
        relatedDeliverableIds: [],
        relatedClarificationIds: [],
        relatedSections: ["requirements"],
        requiresHumanReview: true,
      },
    ],
  };
  const result = schema.safeParse({
    candidates: [createPersistedCandidate()],
    analysisOutput: createAnalysisOutput(),
    qualityReview: legacyReport,
  });

  assert.equal(result.success, true);
  assert.deepEqual(result.data.qualityReview, legacyReport);
});
