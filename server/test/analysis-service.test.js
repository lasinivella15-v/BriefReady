import assert from "node:assert/strict";
import { test } from "node:test";
import { createAnalysisService } from "../dist/services/analysis.service.js";
import { geminiSystemInstruction } from "../dist/services/gemini-requirement-extraction.service.js";

const inputText =
  "I need a bakery website where customers can view products and place orders.";

function createValidCandidate(overrides = {}) {
  const sourceQuotation = "customers can view products";
  const startPosition = inputText.indexOf(sourceQuotation);

  return {
    temporaryId: "candidate-1",
    description: "Customers can view bakery products.",
    category: "Functional Requirement",
    statementNature: "Explicit Statement",
    sourceQuotation,
    startPosition,
    endPosition: startPosition + sourceQuotation.length,
    explanation: "The request explicitly says customers can view products.",
    unresolvedDetails: [],
    ambiguityForReview: null,
    requiresHumanReview: false,
    ...overrides,
  };
}

function createEmptyAnalysisOutput() {
  return {
    version: 1,
    projectBrief: {
      objective: null,
      scope: null,
      targetUsers: [],
      keyCapabilities: [],
      constraints: [],
    },
    requirements: [],
    deliverables: [],
    clarifications: [],
  };
}

function createValidResponse(overrides = {}) {
  const candidate = createValidCandidate();
  const sourceReferences = [
    createEvidence(inputText, candidate.sourceQuotation),
  ];

  const response = {
    candidates: [candidate],
    analysisOutput: {
      ...createEmptyAnalysisOutput(),
      requirements: [
        {
          id: "requirement-1",
          candidateTemporaryId: candidate.temporaryId,
          description: candidate.description,
          category: "Functional",
          statementNature: "fact",
          sourceReferences,
          requiresHumanReview: false,
        },
      ],
    },
    qualityReview: { version: 1, findings: [], risks: [] },
    ...overrides,
  };

  if (
    response.qualityReview &&
    response.qualityReview.risks === undefined
  ) {
    response.qualityReview = { ...response.qualityReview, risks: [] };
  }

  return response;
}

function createEvidence(input, quotation) {
  const startPosition = input.indexOf(quotation);
  return {
    quotation,
    startPosition,
    endPosition: startPosition + quotation.length,
  };
}

function createLinkedAnalysisOutput(input, candidate) {
  if (
    candidate.category !== "Functional Requirement" &&
    candidate.category !== "Non-functional Requirement"
  ) {
    return createEmptyAnalysisOutput();
  }

  const hasEvidence =
    candidate.sourceQuotation !== null &&
    input.includes(candidate.sourceQuotation);
  const statementNature =
    hasEvidence && candidate.statementNature === "Explicit Statement"
      ? "fact"
      : "interpretation";

  return {
    ...createEmptyAnalysisOutput(),
    requirements: [
      {
        id: `requirement-${candidate.temporaryId}`,
        candidateTemporaryId: candidate.temporaryId,
        description: candidate.description,
        category:
          candidate.category === "Non-functional Requirement"
            ? "Non-functional"
            : "Functional",
        statementNature,
        sourceReferences: hasEvidence
          ? [createEvidence(input, candidate.sourceQuotation)]
          : [],
        requiresHumanReview: statementNature === "interpretation",
      },
    ],
  };
}

function createProviderError(status, retryAfter) {
  const headers = new Headers();
  if (retryAfter !== undefined) {
    headers.set("retry-after", retryAfter);
  }

  return Object.assign(
    new Error(JSON.stringify({ error: { message: "Temporary provider error" } })),
    { status, headers },
  );
}

function createVagueLanguageResponse(
  input,
  requirementText,
  clarificationQuestion = null,
) {
  const base = createValidResponse();
  const candidateId = "candidate-vague";
  const requirementId = "requirement-vague";
  const clarificationId = "clarification-vague";
  const startPosition = input.indexOf(requirementText);
  assert.notEqual(startPosition, -1);
  const candidate = createValidCandidate({
    temporaryId: candidateId,
    description: requirementText,
    category: "Non-functional Requirement",
    statementNature: "Explicit Statement",
    sourceQuotation: requirementText,
    startPosition,
    endPosition: startPosition + requirementText.length,
    explanation: "The request explicitly describes this quality expectation.",
  });
  const requirement = {
    id: requirementId,
    candidateTemporaryId: candidateId,
    description: requirementText,
    category: "Non-functional",
    statementNature: "fact",
    sourceReferences: [createEvidence(input, requirementText)],
    requiresHumanReview: false,
  };
  const clarifications = clarificationQuestion
    ? [
        {
          id: clarificationId,
          question: clarificationQuestion,
          relatedRequirementIds: [requirementId],
          sourceReferences: [createEvidence(input, requirementText)],
          reason: "The phrase leaves a material quality criterion undefined.",
        },
      ]
    : [];
  const findings = clarificationQuestion
    ? [
        {
          id: "quality-vague-language",
          kind: "vague_language",
          summary: "The requested performance level is not defined.",
          sourceReferences: [{ quotation: requirementText }],
          relatedCandidateTemporaryIds: [candidateId],
          relatedRequirementIds: [requirementId],
          relatedDeliverableIds: [],
          relatedClarificationIds: [clarificationId],
          relatedSections: ["requirements"],
          requiresHumanReview: true,
        },
      ]
    : [];

  return {
    ...base,
    candidates: [...base.candidates, candidate],
    analysisOutput: {
      ...base.analysisOutput,
      requirements: [...base.analysisOutput.requirements, requirement],
      clarifications,
    },
    qualityReview: { version: 1, findings, risks: [] },
  };
}

test("missing API key fails without invoking Gemini", async () => {
  let called = false;
  const analyze = createAnalysisService({
    model: "test-model",
    generateText: async () => {
      called = true;
      return JSON.stringify(createValidResponse());
    },
  });

  await assert.rejects(analyze(inputText), {
    code: "GEMINI_NOT_CONFIGURED",
    statusCode: 503,
  });
  assert.equal(called, false);
});

test("Gemini guidance evaluates vague terms by context, not word matching", () => {
  for (const phrase of [
    "fast",
    "secure",
    "user-friendly",
    "reliable",
    "easy to use",
    "as soon as possible",
  ]) {
    assert.ok(geminiSystemInstruction.includes(`"${phrase}"`));
  }
  assert.match(
    geminiSystemInstruction,
    /These are examples to consider, not a word list to match/,
  );
  assert.match(
    geminiSystemInstruction,
    /Do not flag a phrase merely because it appears in this list/,
  );
  assert.match(
    geminiSystemInstruction,
    /same requirement already gives a sufficiently specific measure or outcome/,
  );
  assert.match(
    geminiSystemInstruction,
    /do not suggest an answer, value, deadline, or acceptance criterion/,
  );
});

test("invalid Gemini JSON gets one bounded retry", async () => {
  const outputs = ["not json", JSON.stringify(createValidResponse())];
  const attempts = [];
  const analyze = createAnalysisService({
    apiKey: "test-key",
    model: "test-model",
    generateText: async (request) => {
      attempts.push(request.attempt);
      return outputs.shift();
    },
  });

  const result = await analyze(inputText);

  assert.deepEqual(attempts, [1, 2]);
  assert.equal(
    result.candidates[0].sourceReferenceCheck.positions,
    "matches_quote",
  );
});

test("schema-invalid Gemini output fails after one retry", async () => {
  let callCount = 0;
  const invalidOutput = {
    candidates: [
      createValidCandidate({ category: "Unapproved Category" }),
    ],
    analysisOutput: createEmptyAnalysisOutput(),
  };
  const analyze = createAnalysisService({
    apiKey: "test-key",
    model: "test-model",
    generateText: async () => {
      callCount += 1;
      return JSON.stringify(invalidOutput);
    },
  });

  await assert.rejects(analyze(inputText), {
    code: "INVALID_GEMINI_RESPONSE",
    statusCode: 502,
  });
  assert.equal(callCount, 2);
});

test("accepts a complete grounded v1 analysis and keeps candidate identifiers", async () => {
  const analysisInput =
    "Build a bakery site. Customers can browse products. It must work on mobile. Deliver a responsive website.";
  const productQuote = "Customers can browse products.";
  const mobileQuote = "It must work on mobile.";
  const deliverableQuote = "Deliver a responsive website.";
  const candidates = [
    createValidCandidate({
      temporaryId: "candidate-functional",
      description: "Customers can browse bakery products.",
      sourceQuotation: productQuote,
      category: "Functional Requirement",
    }),
    createValidCandidate({
      temporaryId: "candidate-nonfunctional",
      description: "The site must work on mobile.",
      sourceQuotation: mobileQuote,
      category: "Non-functional Requirement",
    }),
    createValidCandidate({
      temporaryId: "candidate-deliverable",
      description: "Deliver a responsive website.",
      sourceQuotation: deliverableQuote,
      category: "Deliverable",
    }),
  ];
  const output = {
    version: 1,
    projectBrief: {
      objective: {
        text: "Build a bakery site.",
        statementNature: "fact",
        sourceReferences: [createEvidence(analysisInput, "Build a bakery site.")],
        requiresHumanReview: false,
      },
      scope: null,
      targetUsers: [
        {
          text: "Customers",
          statementNature: "fact",
          sourceReferences: [createEvidence(analysisInput, "Customers")],
          requiresHumanReview: false,
        },
      ],
      keyCapabilities: [
        {
          text: "Browse products.",
          statementNature: "fact",
          sourceReferences: [createEvidence(analysisInput, productQuote)],
          requiresHumanReview: false,
        },
      ],
      constraints: [],
    },
    requirements: [
      {
        id: "requirement-functional",
        candidateTemporaryId: "candidate-functional",
        description: "Customers can browse bakery products.",
        category: "Functional",
        statementNature: "fact",
        sourceReferences: [createEvidence(analysisInput, productQuote)],
        requiresHumanReview: false,
      },
      {
        id: "requirement-nonfunctional",
        candidateTemporaryId: "candidate-nonfunctional",
        description: "The site must work on mobile.",
        category: "Non-functional",
        statementNature: "fact",
        sourceReferences: [createEvidence(analysisInput, mobileQuote)],
        requiresHumanReview: false,
      },
    ],
    deliverables: [
      {
        id: "deliverable-responsive-site",
        candidateTemporaryId: "candidate-deliverable",
        description: "A responsive website.",
        sourceReferences: [createEvidence(analysisInput, deliverableQuote)],
        checklistState: "pending",
      },
    ],
    clarifications: [
      {
        id: "clarification-mobile-targets",
        question: "Which mobile platforms or minimum viewport should be supported?",
        relatedRequirementIds: ["requirement-nonfunctional"],
        sourceReferences: [createEvidence(analysisInput, mobileQuote)],
        reason: "The request requires mobile support but does not define its target range.",
      },
    ],
  };
  const analyze = createAnalysisService({
    apiKey: "test-key",
    model: "test-model",
    generateText: async () =>
      JSON.stringify({
        candidates,
        analysisOutput: output,
        qualityReview: { version: 1, findings: [], risks: [] },
      }),
  });

  const result = await analyze(analysisInput);

  assert.deepEqual(
    result.candidates.map((candidate) => candidate.temporaryId),
    candidates.map((candidate) => candidate.temporaryId),
  );
  assert.deepEqual(result.analysisOutput, output);
  assert.equal(
    result.analysisOutput.requirements[1].category,
    "Non-functional",
  );
  assert.equal(result.analysisOutput.deliverables[0].checklistState, "pending");
  assert.equal(
    analysisInput.slice(
      result.analysisOutput.deliverables[0].sourceReferences[0].startPosition,
      result.analysisOutput.deliverables[0].sourceReferences[0].endPosition,
    ),
    deliverableQuote,
  );
});

test("bike-shop analysis keeps every explicit requirement, permissions constraint, and clarification link", async () => {
  const bikeRepairInput =
    "I run a neighborhood bike repair shop. Build a website where customers can view repair services and book appointment slots. Staff can confirm or reschedule bookings. The site must work on phones. Only the shop owner may change service prices. Deliverables are the website and a one-page staff guide. We have not decided whether customers must create accounts or whether online payment should be supported.";

  function candidate(
    temporaryId,
    description,
    category,
    sourceQuotation,
  ) {
    const isInformationGap = category === "Potential Information Gap";
    const reference = sourceQuotation
      ? createEvidence(bikeRepairInput, sourceQuotation)
      : null;

    return {
      temporaryId,
      description,
      category,
      statementNature: isInformationGap
        ? "Information Gap"
        : "Explicit Statement",
      sourceQuotation,
      startPosition: reference?.startPosition ?? null,
      endPosition: reference?.endPosition ?? null,
      explanation: description,
      unresolvedDetails: isInformationGap ? [description] : [],
      ambiguityForReview: null,
      requiresHumanReview: isInformationGap,
    };
  }

  const candidates = [
    candidate(
      "candidate-view-services",
      "Customers can view repair services.",
      "Functional Requirement",
      "customers can view repair services",
    ),
    candidate(
      "candidate-book-appointments",
      "Customers can book appointment slots.",
      "Functional Requirement",
      "book appointment slots",
    ),
    candidate(
      "candidate-manage-bookings",
      "Staff can confirm or reschedule bookings.",
      "Functional Requirement",
      "Staff can confirm or reschedule bookings.",
    ),
    candidate(
      "candidate-mobile-support",
      "The site must work on phones.",
      "Non-functional Requirement",
      "The site must work on phones.",
    ),
    candidate(
      "candidate-price-permissions",
      "Only the shop owner may change service prices.",
      "Functional Requirement",
      "Only the shop owner may change service prices.",
    ),
    candidate(
      "candidate-accounts-gap",
      "Whether customers must create accounts is undecided.",
      "Potential Information Gap",
      null,
    ),
    candidate(
      "candidate-payment-gap",
      "Whether online payment should be supported is undecided.",
      "Potential Information Gap",
      null,
    ),
    candidate(
      "candidate-website-deliverable",
      "The bike repair shop website.",
      "Deliverable",
      "the website",
    ),
    candidate(
      "candidate-staff-guide-deliverable",
      "A one-page staff guide.",
      "Deliverable",
      "a one-page staff guide",
    ),
  ];

  const requirementSpecifications = [
    {
      id: "requirement-view-services",
      candidateTemporaryId: "candidate-view-services",
      description: "Customers can view repair services.",
      category: "Functional",
      quotation: "customers can view repair services",
    },
    {
      id: "requirement-book-appointments",
      candidateTemporaryId: "candidate-book-appointments",
      description: "Customers can book appointment slots.",
      category: "Functional",
      quotation: "book appointment slots",
    },
    {
      id: "requirement-manage-bookings",
      candidateTemporaryId: "candidate-manage-bookings",
      description: "Staff can confirm or reschedule bookings.",
      category: "Functional",
      quotation: "Staff can confirm or reschedule bookings.",
    },
    {
      id: "requirement-mobile-support",
      candidateTemporaryId: "candidate-mobile-support",
      description: "The site must work on phones.",
      category: "Non-functional",
      quotation: "The site must work on phones.",
    },
    {
      id: "requirement-price-permissions",
      candidateTemporaryId: "candidate-price-permissions",
      description: "Only the shop owner may change service prices.",
      category: "Functional",
      quotation: "Only the shop owner may change service prices.",
    },
  ];
  const output = {
    version: 1,
    projectBrief: {
      objective: {
        text: "Build a website for the neighborhood bike repair shop.",
        statementNature: "fact",
        sourceReferences: [
          createEvidence(
            bikeRepairInput,
            "Build a website where customers can view repair services and book appointment slots.",
          ),
          createEvidence(bikeRepairInput, "neighborhood bike repair shop"),
        ],
        requiresHumanReview: false,
      },
      scope: null,
      targetUsers: [
        {
          text: "Customers",
          statementNature: "fact",
          sourceReferences: [createEvidence(bikeRepairInput, "customers")],
          requiresHumanReview: false,
        },
        {
          text: "Staff",
          statementNature: "fact",
          sourceReferences: [createEvidence(bikeRepairInput, "Staff")],
          requiresHumanReview: false,
        },
        {
          text: "The shop owner",
          statementNature: "fact",
          sourceReferences: [createEvidence(bikeRepairInput, "shop owner")],
          requiresHumanReview: false,
        },
      ],
      keyCapabilities: [
        {
          text: "Customers can view repair services.",
          statementNature: "fact",
          sourceReferences: [
            createEvidence(
              bikeRepairInput,
              "customers can view repair services",
            ),
          ],
          requiresHumanReview: false,
        },
        {
          text: "Customers can book appointment slots.",
          statementNature: "fact",
          sourceReferences: [
            createEvidence(bikeRepairInput, "book appointment slots"),
          ],
          requiresHumanReview: false,
        },
      ],
      constraints: [
        {
          text: "Only the shop owner may change service prices.",
          statementNature: "fact",
          sourceReferences: [
            createEvidence(
              bikeRepairInput,
              "Only the shop owner may change service prices.",
            ),
          ],
          requiresHumanReview: false,
        },
      ],
    },
    requirements: requirementSpecifications.map((requirement) => ({
      id: requirement.id,
      candidateTemporaryId: requirement.candidateTemporaryId,
      description: requirement.description,
      category: requirement.category,
      statementNature: "fact",
      sourceReferences: [
        createEvidence(bikeRepairInput, requirement.quotation),
      ],
      requiresHumanReview: false,
    })),
    deliverables: [
      {
        id: "deliverable-website",
        candidateTemporaryId: "candidate-website-deliverable",
        description: "The bike repair shop website.",
        sourceReferences: [createEvidence(bikeRepairInput, "the website")],
        checklistState: "pending",
      },
      {
        id: "deliverable-staff-guide",
        candidateTemporaryId: "candidate-staff-guide-deliverable",
        description: "A one-page staff guide.",
        sourceReferences: [
          createEvidence(bikeRepairInput, "a one-page staff guide"),
        ],
        checklistState: "pending",
      },
    ],
    clarifications: [
      {
        id: "clarification-customer-accounts",
        question: "Will customers need accounts to book appointment slots?",
        relatedRequirementIds: ["requirement-book-appointments"],
        sourceReferences: [
          createEvidence(
            bikeRepairInput,
            "whether customers must create accounts",
          ),
        ],
        reason: "Account requirements affect the appointment-booking flow.",
      },
      {
        id: "clarification-online-payment",
        question:
          "Should customers pay online when booking, or will payment happen separately?",
        relatedRequirementIds: ["requirement-book-appointments"],
        sourceReferences: [
          createEvidence(
            bikeRepairInput,
            "whether online payment should be supported",
          ),
        ],
        reason: "The request does not decide whether booking includes online payment.",
      },
    ],
  };
  const analyze = createAnalysisService({
    apiKey: "test-key",
    model: "test-model",
    generateText: async (request) => {
      assert.equal(request.originalInputText, bikeRepairInput);
      return JSON.stringify({
        candidates,
        analysisOutput: output,
        qualityReview: { version: 1, findings: [], risks: [] },
      });
    },
  });

  const result = await analyze(bikeRepairInput);
  const analysisOutput = result.analysisOutput;

  assert.equal(analysisOutput.version, 1);
  assert.deepEqual(
    result.candidates.map(({ temporaryId }) => temporaryId),
    candidates.map(({ temporaryId }) => temporaryId),
  );
  assert.deepEqual(
    analysisOutput.requirements.map(
      ({ id, candidateTemporaryId, category }) => ({
        id,
        candidateTemporaryId,
        category,
      }),
    ),
    requirementSpecifications.map(
      ({ id, candidateTemporaryId, category }) => ({
        id,
        candidateTemporaryId,
        category,
      }),
    ),
  );
  assert.equal(
    analysisOutput.projectBrief.constraints[0].text,
    "Only the shop owner may change service prices.",
  );
  assert.deepEqual(
    analysisOutput.clarifications.map(
      ({ relatedRequirementIds }) => relatedRequirementIds,
    ),
    [
      ["requirement-book-appointments"],
      ["requirement-book-appointments"],
    ],
  );
  assert.match(analysisOutput.clarifications[0].question, /accounts/i);
  assert.match(analysisOutput.clarifications[1].question, /payment/i);
  assert.equal(
    analysisOutput.requirements.some((requirement) =>
      /accounts|online payment/i.test(requirement.description),
    ),
    false,
  );
  assert.deepEqual(
    analysisOutput.deliverables.map(({ checklistState }) => checklistState),
    ["pending", "pending"],
  );
});

test("quality review flags omissions, conflicting permissions, missing information, and section mismatches", async () => {
  const qualityInput =
    "Customers can view products. Customers can compare products. Staff can edit product prices. Only the owner may change product prices. Deliver a product catalogue. We have not decided whether staff may edit prices directly or must get owner approval.";

  function makeCandidate(temporaryId, description, category, quotation) {
    const evidence = quotation
      ? createEvidence(qualityInput, quotation)
      : null;
    return {
      temporaryId,
      description,
      category,
      statementNature: quotation ? "Explicit Statement" : "Information Gap",
      sourceQuotation: quotation,
      startPosition: evidence?.startPosition ?? null,
      endPosition: evidence?.endPosition ?? null,
      explanation: description,
      unresolvedDetails: quotation ? [] : [description],
      ambiguityForReview: null,
      requiresHumanReview: !quotation,
    };
  }

  const candidates = [
    makeCandidate(
      "candidate-view",
      "Customers can view products.",
      "Functional Requirement",
      "Customers can view products.",
    ),
    makeCandidate(
      "candidate-staff-prices",
      "Staff can edit product prices.",
      "Functional Requirement",
      "Staff can edit product prices.",
    ),
    makeCandidate(
      "candidate-owner-prices",
      "Only the owner may change product prices.",
      "Functional Requirement",
      "Only the owner may change product prices.",
    ),
    makeCandidate(
      "candidate-catalogue",
      "Deliver a product catalogue.",
      "Deliverable",
      "Deliver a product catalogue.",
    ),
    makeCandidate(
      "candidate-approval-gap",
      "Whether staff price edits require owner approval is undecided.",
      "Potential Information Gap",
      null,
    ),
  ];
  const output = {
    version: 1,
    projectBrief: {
      objective: null,
      scope: null,
      targetUsers: [],
      keyCapabilities: [],
      constraints: [
        {
          text: "Only the owner may change product prices.",
          statementNature: "fact",
          sourceReferences: [
            createEvidence(
              qualityInput,
              "Only the owner may change product prices.",
            ),
          ],
          requiresHumanReview: false,
        },
      ],
    },
    requirements: [
      {
        id: "requirement-view",
        candidateTemporaryId: "candidate-view",
        description: "Customers can view products.",
        category: "Functional",
        statementNature: "fact",
        sourceReferences: [
          createEvidence(qualityInput, "Customers can view products."),
        ],
        requiresHumanReview: false,
      },
      {
        id: "requirement-staff-prices",
        candidateTemporaryId: "candidate-staff-prices",
        description: "Staff can edit product prices.",
        category: "Functional",
        statementNature: "fact",
        sourceReferences: [
          createEvidence(qualityInput, "Staff can edit product prices."),
        ],
        requiresHumanReview: false,
      },
      {
        id: "requirement-owner-prices",
        candidateTemporaryId: "candidate-owner-prices",
        description: "Only the owner may change product prices.",
        category: "Functional",
        statementNature: "fact",
        sourceReferences: [
          createEvidence(
            qualityInput,
            "Only the owner may change product prices.",
          ),
        ],
        requiresHumanReview: false,
      },
    ],
    deliverables: [
      {
        id: "deliverable-catalogue",
        candidateTemporaryId: "candidate-catalogue",
        description: "A product catalogue.",
        sourceReferences: [
          createEvidence(qualityInput, "Deliver a product catalogue."),
        ],
        checklistState: "pending",
      },
    ],
    clarifications: [
      {
        id: "clarification-price-approval",
        question:
          "May staff edit prices directly, or must the owner approve each change?",
        relatedRequirementIds: [
          "requirement-staff-prices",
          "requirement-owner-prices",
        ],
        sourceReferences: [
          createEvidence(
            qualityInput,
            "We have not decided whether staff may edit prices directly or must get owner approval.",
          ),
        ],
        reason: "The permission rule affects who may update product prices.",
      },
    ],
  };
  const qualityReview = {
    version: 1,
    findings: [
      {
        id: "quality-possible-omission",
        kind: "potential_omission",
        summary:
          "The request also says customers can compare products, but no classified requirement appears to cover that behavior.",
        sourceReferences: [
          createEvidence(qualityInput, "Customers can compare products."),
        ],
        relatedCandidateTemporaryIds: [],
        relatedRequirementIds: [],
        relatedDeliverableIds: [],
        relatedClarificationIds: [],
        relatedSections: ["requirements"],
        requiresHumanReview: true,
      },
      {
        id: "quality-possible-conflict",
        kind: "potential_conflict",
        summary:
          "The request appears to both allow staff to edit prices and reserve price changes to the owner; confirm the intended permission.",
        sourceReferences: [
          createEvidence(qualityInput, "Staff can edit product prices."),
          createEvidence(
            qualityInput,
            "Only the owner may change product prices.",
          ),
        ],
        relatedCandidateTemporaryIds: [
          "candidate-staff-prices",
          "candidate-owner-prices",
        ],
        relatedRequirementIds: [
          "requirement-staff-prices",
          "requirement-owner-prices",
        ],
        relatedDeliverableIds: [],
        relatedClarificationIds: [],
        relatedSections: ["requirements"],
        requiresHumanReview: true,
      },
      {
        id: "quality-missing-information",
        kind: "missing_information",
        summary:
          "The request leaves the approval rule for staff price edits undecided.",
        sourceReferences: [
          createEvidence(
            qualityInput,
            "We have not decided whether staff may edit prices directly or must get owner approval.",
          ),
        ],
        relatedCandidateTemporaryIds: ["candidate-approval-gap"],
        relatedRequirementIds: [
          "requirement-staff-prices",
          "requirement-owner-prices",
        ],
        relatedDeliverableIds: [],
        relatedClarificationIds: ["clarification-price-approval"],
        relatedSections: ["requirements"],
        requiresHumanReview: true,
      },
      {
        id: "quality-section-mismatch",
        kind: "cross_section_inconsistency",
        summary:
          "The project brief's owner-only constraint may conflict with the staff price-edit requirement.",
        sourceReferences: [
          createEvidence(qualityInput, "Staff can edit product prices."),
          createEvidence(
            qualityInput,
            "Only the owner may change product prices.",
          ),
        ],
        relatedCandidateTemporaryIds: [
          "candidate-staff-prices",
          "candidate-owner-prices",
        ],
        relatedRequirementIds: [
          "requirement-staff-prices",
          "requirement-owner-prices",
        ],
        relatedDeliverableIds: [],
        relatedClarificationIds: [],
        relatedSections: ["projectBrief", "requirements"],
        requiresHumanReview: true,
      },
    ],
    risks: [],
  };
  const analyze = createAnalysisService({
    apiKey: "test-key",
    model: "test-model",
    generateText: async () =>
      JSON.stringify({ candidates, analysisOutput: output, qualityReview }),
  });

  const result = await analyze(qualityInput);

  assert.equal(result.qualityReview.findings.length, 4);
  assert.deepEqual(
    result.qualityReview.findings.map(({ kind }) => kind),
    [
      "potential_omission",
      "potential_conflict",
      "missing_information",
      "cross_section_inconsistency",
    ],
  );
  assert.ok(
    result.qualityReview.findings.every(
      ({ requiresHumanReview }) => requiresHumanReview === true,
    ),
  );
  assert.equal(
    result.qualityReview.findings[2].relatedClarificationIds[0],
    "clarification-price-approval",
  );
  assert.equal(
    qualityInput.slice(
      result.qualityReview.findings[0].sourceReferences[0].startPosition,
      result.qualityReview.findings[0].sourceReferences[0].endPosition,
    ),
    "Customers can compare products.",
  );
  assert.deepEqual(
    result.candidates.map(({ temporaryId }) => temporaryId),
    candidates.map(({ temporaryId }) => temporaryId),
  );
});

test("analysis service derives evidence positions for AI risk findings", async () => {
  const analysisInput =
    `${inputText} Customer payment card details must be stored in plain text.`;
  const quotation = "Customer payment card details must be stored in plain text.";
  const risk = {
    id: "risk-payment-storage",
    title: "Plain-text payment data may be exposed",
    explanation:
      "The request explicitly requires plain-text storage of payment card details, creating an exposure risk if the data store is accessed.",
    sourceReferences: [
      {
        quotation,
        startPosition: 0,
        endPosition: 1,
      },
    ],
    suggestedMitigations: [
      "Consider tokenization or encryption for payment data, subject to client approval.",
    ],
    origin: "ai_generated",
    requiresHumanReview: true,
  };
  const analyze = createAnalysisService({
    apiKey: "test-key",
    model: "test-model",
    generateText: async () =>
      JSON.stringify(
        createValidResponse({
          qualityReview: {
            version: 1,
            findings: [],
            risks: [risk],
          },
        }),
      ),
  });

  const result = await analyze(analysisInput);

  assert.equal(result.qualityReview.risks[0].title, risk.title);
  assert.equal(
    result.qualityReview.risks[0].sourceReferences[0].startPosition,
    analysisInput.indexOf(quotation),
  );
  assert.equal(
    analysisInput.slice(
      result.qualityReview.risks[0].sourceReferences[0].startPosition,
      result.qualityReview.risks[0].sourceReferences[0].endPosition,
    ),
    quotation,
  );
  assert.equal(result.qualityReview.risks[0].requiresHumanReview, true);
});

test("accepts a contextually vague requirement with exact evidence and a neutral clarification", async () => {
  const requirementText = "Search results should load fast.";
  const analysisInput = `${inputText} ${requirementText}`;
  const response = createVagueLanguageResponse(
    analysisInput,
    requirementText,
    "What response-time limit should search results meet?",
  );
  const analyze = createAnalysisService({
    apiKey: "test-key",
    model: "test-model",
    generateText: async () => JSON.stringify(response),
  });

  const result = await analyze(analysisInput);
  const finding = result.qualityReview.findings[0];
  const clarification = result.analysisOutput.clarifications[0];
  const reference = finding.sourceReferences[0];

  assert.equal(finding.kind, "vague_language");
  assert.equal(
    analysisInput.slice(reference.startPosition, reference.endPosition),
    requirementText,
  );
  assert.deepEqual(finding.relatedClarificationIds, [clarification.id]);
  assert.deepEqual(clarification.relatedRequirementIds, [
    finding.relatedRequirementIds[0],
  ]);
  assert.doesNotMatch(clarification.question, /\d|seconds|milliseconds/);
});

test("does not require a vague-language finding when context specifies the term", async () => {
  const requirementText =
    "Search results should load fast, within 2 seconds.";
  const analysisInput = `${inputText} ${requirementText}`;
  const response = createVagueLanguageResponse(analysisInput, requirementText);
  const analyze = createAnalysisService({
    apiKey: "test-key",
    model: "test-model",
    generateText: async () => JSON.stringify(response),
  });

  const result = await analyze(analysisInput);

  assert.deepEqual(result.qualityReview.findings, []);
});

test("retries vague-language output with unsupported evidence and accepts a corrected response", async () => {
  const requirementText = "Search results should load fast.";
  const analysisInput = `${inputText} ${requirementText}`;
  const invalidResponse = createVagueLanguageResponse(
    analysisInput,
    requirementText,
    "What response-time limit should search results meet?",
  );
  invalidResponse.qualityReview.findings[0].sourceReferences[0].quotation =
    "within one second";
  const validResponse = createVagueLanguageResponse(
    analysisInput,
    requirementText,
    "What response-time limit should search results meet?",
  );
  const attempts = [];
  const analyze = createAnalysisService({
    apiKey: "test-key",
    model: "test-model",
    generateText: async (request) => {
      attempts.push(request.attempt);
      return JSON.stringify(attempts.length === 1 ? invalidResponse : validResponse);
    },
  });

  const result = await analyze(analysisInput);

  assert.deepEqual(attempts, [1, 2]);
  assert.equal(result.qualityReview.findings[0].kind, "vague_language");
  assert.equal(
    analysisInput.slice(
      result.qualityReview.findings[0].sourceReferences[0].startPosition,
      result.qualityReview.findings[0].sourceReferences[0].endPosition,
    ),
    requirementText,
  );
});

test("accepts a false-positive suggestion only as a human-review item and preserves an empty report", async () => {
  const falsePositive = {
    id: "quality-false-positive",
    kind: "potential_conflict",
    summary:
      "The product-viewing and order-placement statements may conflict; confirm with the client.",
    sourceReferences: [
      createEvidence(inputText, "customers can view products"),
      createEvidence(inputText, "place orders"),
    ],
    relatedCandidateTemporaryIds: ["candidate-1"],
    relatedRequirementIds: ["requirement-1"],
    relatedDeliverableIds: [],
    relatedClarificationIds: [],
    relatedSections: ["requirements"],
    requiresHumanReview: true,
  };
  const analyzeFalsePositive = createAnalysisService({
    apiKey: "test-key",
    model: "test-model",
    generateText: async () =>
      JSON.stringify(
        createValidResponse({
          qualityReview: { version: 1, findings: [falsePositive] },
        }),
      ),
  });

  const flagged = await analyzeFalsePositive(inputText);
  assert.equal(flagged.qualityReview.findings[0].requiresHumanReview, true);
  assert.match(flagged.qualityReview.findings[0].summary, /may conflict/i);

  const analyzeEmpty = createAnalysisService({
    apiKey: "test-key",
    model: "test-model",
    generateText: async () => JSON.stringify(createValidResponse()),
  });
  const clean = await analyzeEmpty(inputText);
  assert.deepEqual(clean.qualityReview, {
    version: 1,
    findings: [],
    risks: [],
  });
});

test("requires human review for an interpretation instead of presenting it as fact", async () => {
  const candidate = createValidCandidate({
    temporaryId: "candidate-interpretation",
    description: "The client may expect online checkout.",
    category: "Potentially Unclear Statement",
    statementNature: "Possible Interpretation",
    sourceQuotation: "place orders",
    ambiguityForReview: "The request does not specify how orders are submitted.",
    requiresHumanReview: true,
  });
  const output = {
    ...createEmptyAnalysisOutput(),
    requirements: [
      {
        id: "requirement-interpretation",
        candidateTemporaryId: candidate.temporaryId,
        description: "The client may expect online checkout.",
        category: "Functional",
        statementNature: "interpretation",
        sourceReferences: [createEvidence(inputText, "place orders")],
        requiresHumanReview: true,
      },
    ],
  };
  const analyze = createAnalysisService({
    apiKey: "test-key",
    model: "test-model",
    generateText: async () =>
      JSON.stringify({
        candidates: [candidate],
        analysisOutput: output,
        qualityReview: { version: 1, findings: [], risks: [] },
      }),
  });

  const result = await analyze(inputText);

  assert.equal(
    result.analysisOutput.requirements[0].statementNature,
    "interpretation",
  );
  assert.equal(result.analysisOutput.requirements[0].requiresHumanReview, true);
});

test("short vague requests remain valid without fabricated brief facts or deliverables", async () => {
  const shortInput = "I need an app.";
  const gap = createValidCandidate({
    temporaryId: "candidate-gap",
    description: "The app's purpose and capabilities are unspecified.",
    category: "Potential Information Gap",
    statementNature: "Information Gap",
    sourceQuotation: null,
    startPosition: null,
    endPosition: null,
    explanation: "The request does not explain what the app should do.",
    unresolvedDetails: ["The app's purpose and capabilities are unspecified."],
    ambiguityForReview: null,
    requiresHumanReview: true,
  });
  const output = {
    ...createEmptyAnalysisOutput(),
    clarifications: [
      {
        id: "clarification-purpose",
        question: "What should the app help its users do?",
        relatedRequirementIds: [],
        sourceReferences: [],
        reason: "The request names an app but does not describe its purpose.",
      },
    ],
  };
  const analyze = createAnalysisService({
    apiKey: "test-key",
    model: "test-model",
    generateText: async () =>
      JSON.stringify({
        candidates: [gap],
        analysisOutput: output,
        qualityReview: { version: 1, findings: [], risks: [] },
      }),
  });

  const result = await analyze(shortInput);

  assert.equal(result.analysisOutput.projectBrief.objective, null);
  assert.deepEqual(result.analysisOutput.requirements, []);
  assert.deepEqual(result.analysisOutput.deliverables, []);
  assert.match(result.analysisOutput.clarifications[0].question, /What should/);
});

test("rejects fabricated output evidence and incomplete analysis output", async () => {
  const candidate = createValidCandidate();
  const incompleteOutput = createLinkedAnalysisOutput(inputText, candidate);
  delete incompleteOutput.projectBrief.scope;
  const fabricatedEvidenceOutput = {
    ...createLinkedAnalysisOutput(inputText, candidate),
    projectBrief: {
      ...createEmptyAnalysisOutput().projectBrief,
      objective: {
        text: "Build a payment platform.",
        statementNature: "fact",
        sourceReferences: [
          createEvidence(inputText, "payment platform"),
        ],
        requiresHumanReview: false,
      },
    },
  };
  let callCount = 0;
  const analyze = createAnalysisService({
    apiKey: "test-key",
    model: "test-model",
    generateText: async () => {
      callCount += 1;
      return JSON.stringify({
        candidates: [candidate],
        analysisOutput:
          callCount === 1 ? incompleteOutput : fabricatedEvidenceOutput,
      });
    },
  });

  await assert.rejects(analyze(inputText), {
    code: "INVALID_GEMINI_RESPONSE",
    statusCode: 502,
  });
  assert.equal(callCount, 2);
});

test("out-of-range positions fail when the quotation cannot be derived", async () => {
  let callCount = 0;
  const candidate = createValidCandidate({
    sourceQuotation: "quotation absent from the request",
    endPosition: inputText.length + 1,
  });
  const invalidOutput = {
    candidates: [candidate],
    analysisOutput: createLinkedAnalysisOutput(inputText, candidate),
  };
  const analyze = createAnalysisService({
    apiKey: "test-key",
    model: "test-model",
    generateText: async () => {
      callCount += 1;
      return JSON.stringify(invalidOutput);
    },
  });

  await assert.rejects(analyze(inputText), {
    code: "INVALID_GEMINI_RESPONSE",
    statusCode: 502,
  });
  assert.equal(callCount, 2);
});

test("derives end-exclusive source positions from an exact quotation", async () => {
  const sourceQuotation = "customers can view products";
  const modelCandidate = createValidCandidate({
    sourceQuotation,
    startPosition: 0,
    endPosition: 85,
  });
  const analyze = createAnalysisService({
    apiKey: "test-key",
    model: "test-model",
    generateText: async () =>
      JSON.stringify({
        candidates: [modelCandidate],
        analysisOutput: createLinkedAnalysisOutput(inputText, modelCandidate),
        qualityReview: { version: 1, findings: [], risks: [] },
      }),
  });

  const result = await analyze(inputText);
  const candidate = result.candidates[0];
  const expectedStart = inputText.indexOf(sourceQuotation);

  assert.equal(candidate.startPosition, expectedStart);
  assert.equal(
    candidate.endPosition,
    expectedStart + sourceQuotation.length,
  );
  assert.equal(
    inputText.slice(candidate.startPosition, candidate.endPosition),
    sourceQuotation,
  );
  assert.equal(candidate.sourceReferenceCheck.positions, "matches_quote");
});

test("preserves review status when the quotation is not in the original input", async () => {
  const sourceQuotation = "customers can pay online";
  const modelCandidate = createValidCandidate({
    sourceQuotation,
    startPosition: 0,
    endPosition: sourceQuotation.length,
  });
  const analyze = createAnalysisService({
    apiKey: "test-key",
    model: "test-model",
    generateText: async () =>
      JSON.stringify({
        candidates: [modelCandidate],
        analysisOutput: createLinkedAnalysisOutput(inputText, modelCandidate),
        qualityReview: { version: 1, findings: [], risks: [] },
      }),
  });

  const result = await analyze(inputText);
  const candidate = result.candidates[0];

  assert.equal(candidate.startPosition, 0);
  assert.equal(candidate.endPosition, sourceQuotation.length);
  assert.deepEqual(candidate.sourceReferenceCheck, {
    quotation: "not_found",
    positions: "does_not_match_quote",
  });
});

test("preserves the intended occurrence when a candidate quotation is repeated", async () => {
  const repeatedInput =
    "customers can view products; customers can view products.";
  const sourceQuotation = "customers can view products";
  const firstPosition = repeatedInput.indexOf(sourceQuotation);
  const secondPosition = repeatedInput.lastIndexOf(sourceQuotation);
  const modelCandidate = createValidCandidate({
    sourceQuotation,
    startPosition: secondPosition,
    endPosition: secondPosition + sourceQuotation.length,
  });
  const analyze = createAnalysisService({
    apiKey: "test-key",
    model: "test-model",
    generateText: async () =>
      JSON.stringify({
        candidates: [modelCandidate],
        analysisOutput: createLinkedAnalysisOutput(
          repeatedInput,
          modelCandidate,
        ),
        qualityReview: { version: 1, findings: [], risks: [] },
      }),
  });

  const result = await analyze(repeatedInput);
  const candidate = result.candidates[0];

  assert.notEqual(firstPosition, secondPosition);
  assert.equal(candidate.startPosition, secondPosition);
  assert.equal(
    candidate.endPosition,
    secondPosition + sourceQuotation.length,
  );
  assert.equal(candidate.sourceReferenceCheck.positions, "matches_quote");
});

test("preserves and validates the intended occurrence for repeated risk evidence", async () => {
  const quotation = "Payment card details must be stored in plain text.";
  const repeatedInput =
    `Request one: ${quotation} Request two: ${quotation}`;
  const intendedStart = repeatedInput.lastIndexOf(quotation);
  const gap = createValidCandidate({
    temporaryId: "gap-payment-storage",
    category: "Potential Information Gap",
    statementNature: "Information Gap",
    sourceQuotation: null,
    startPosition: null,
    endPosition: null,
    explanation: "The request repeats an explicit data-storage condition.",
    unresolvedDetails: [],
    ambiguityForReview: null,
    requiresHumanReview: true,
  });
  const risk = {
    id: "risk-plain-text",
    title: "Plain-text payment data may be exposed",
    explanation:
      "The request explicitly requires plain-text payment data storage, which could expose sensitive data if the store is accessed.",
    sourceReferences: [
      {
        quotation,
        startPosition: intendedStart,
        endPosition: intendedStart + quotation.length,
      },
    ],
    suggestedMitigations: [
      "Consider tokenization or encryption, subject to client approval.",
    ],
    origin: "ai_generated",
    requiresHumanReview: true,
  };
  const analyze = createAnalysisService({
    apiKey: "test-key",
    model: "test-model",
    generateText: async () =>
      JSON.stringify(
        createValidResponse({
          candidates: [gap],
          analysisOutput: createEmptyAnalysisOutput(),
          qualityReview: {
            version: 1,
            findings: [],
            risks: [risk],
          },
        }),
      ),
  });

  const result = await analyze(repeatedInput);
  const reference = result.qualityReview.risks[0].sourceReferences[0];

  assert.equal(reference.startPosition, intendedStart);
  assert.equal(reference.endPosition, intendedStart + quotation.length);
  assert.equal(
    repeatedInput.slice(reference.startPosition, reference.endPosition),
    quotation,
  );
});

test("rejects ambiguous repeated risk evidence with an invalid proposed offset", async () => {
  const quotation = "Payment card details must be stored in plain text.";
  const repeatedInput =
    `Request one: ${quotation} Request two: ${quotation}`;
  const invalidStart = repeatedInput.indexOf(quotation) + 1;
  const gap = createValidCandidate({
    temporaryId: "gap-payment-storage",
    category: "Potential Information Gap",
    statementNature: "Information Gap",
    sourceQuotation: null,
    startPosition: null,
    endPosition: null,
    explanation: "The request includes an explicit storage condition.",
    unresolvedDetails: [],
    ambiguityForReview: null,
    requiresHumanReview: true,
  });
  const response = createValidResponse({
    candidates: [gap],
    analysisOutput: createEmptyAnalysisOutput(),
    qualityReview: {
      version: 1,
      findings: [],
      risks: [
        {
          id: "risk-plain-text",
          title: "Plain-text payment data may be exposed",
          explanation:
            "The request explicitly requires plain-text payment data storage, which could expose sensitive data if the store is accessed.",
          sourceReferences: [
            {
              quotation,
              startPosition: invalidStart,
              endPosition: invalidStart + quotation.length,
            },
          ],
          suggestedMitigations: [
            "Consider tokenization or encryption, subject to client approval.",
          ],
          origin: "ai_generated",
          requiresHumanReview: true,
        },
      ],
    },
  });
  let callCount = 0;
  const analyze = createAnalysisService({
    apiKey: "test-key",
    model: "test-model",
    generateText: async () => {
      callCount += 1;
      return JSON.stringify(response);
    },
  });

  await assert.rejects(analyze(repeatedInput), {
    code: "INVALID_GEMINI_RESPONSE",
    statusCode: 502,
  });
  assert.equal(callCount, 2);
});

test("information gaps may omit quotations and positions", async () => {
  const gap = createValidCandidate({
    temporaryId: "gap-1",
    description: "The payment method is not specified.",
    category: "Potential Information Gap",
    statementNature: "Information Gap",
    sourceQuotation: null,
    startPosition: null,
    endPosition: null,
    explanation: "The request mentions orders but gives no payment details.",
    unresolvedDetails: ["Payment method is not specified."],
    ambiguityForReview: null,
    requiresHumanReview: true,
  });
  const analyze = createAnalysisService({
    apiKey: "test-key",
    model: "test-model",
    generateText: async () =>
      JSON.stringify({
        candidates: [gap],
        analysisOutput: {
          ...createEmptyAnalysisOutput(),
          clarifications: [
            {
              id: "clarification-1",
              question: "Which payment methods should customers be able to use?",
              relatedRequirementIds: [],
              sourceReferences: [],
              reason: "The request does not specify a payment method.",
            },
          ],
        },
        qualityReview: { version: 1, findings: [], risks: [] },
      }),
  });

  const result = await analyze(inputText);

  assert.equal(
    result.candidates[0].sourceReferenceCheck.quotation,
    "not_provided",
  );
  assert.equal(
    result.candidates[0].sourceReferenceCheck.positions,
    "not_provided",
  );
});

test("provider failures are sanitized and timeouts are distinguished", async () => {
  const providerFailure = createAnalysisService({
    apiKey: "test-key",
    model: "test-model",
    generateText: async () => {
      throw new Error("sensitive provider diagnostics");
    },
  });
  await assert.rejects(providerFailure(inputText), (error) => {
    assert.equal(error.statusCode, 502);
    assert.equal(error.code, "GEMINI_REQUEST_FAILED");
    assert.equal(error.message.includes("sensitive"), false);
    return true;
  });

  const timeoutError = new Error("private timeout details");
  timeoutError.name = "RequestTimeoutError";
  const timedOut = createAnalysisService({
    apiKey: "test-key",
    model: "test-model",
    generateText: async () => {
      throw timeoutError;
    },
  });
  await assert.rejects(timedOut(inputText), {
    code: "GEMINI_TIMEOUT",
    statusCode: 504,
  });
});

test("development diagnostics log sanitized provider status and message", async () => {
  const previousNodeEnv = process.env.NODE_ENV;
  const logged = [];
  const originalConsoleError = console.error;
  const apiKey = "AIzaSyABCDEFGHIJKLMN1234567890";
  const providerError = Object.assign(
    new Error(
      JSON.stringify({
        error: {
          message: `Invalid API key=${apiKey}; rejected request: ${inputText}`,
        },
      }),
    ),
    { status: 403 },
  );
  const analyze = createAnalysisService({
    apiKey: "test-key",
    model: "test-model",
    generateText: async () => {
      throw providerError;
    },
  });

  process.env.NODE_ENV = "development";
  console.error = (...args) => logged.push(args);

  try {
    await assert.rejects(analyze(inputText), {
      code: "GEMINI_REQUEST_FAILED",
      statusCode: 502,
      message:
        "The requirement extraction service could not complete the request.",
    });
  } finally {
    console.error = originalConsoleError;
    if (previousNodeEnv === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = previousNodeEnv;
    }
  }

  assert.equal(logged.length, 1);
  assert.equal(logged[0][0], "[Gemini] Provider request failed");
  assert.equal(logged[0][1].status, 403);
  assert.equal(logged[0][1].message.includes(apiKey), false);
  assert.equal(logged[0][1].message.includes(inputText), false);
  assert.match(logged[0][1].message, /API key=\[REDACTED\]/);
});

test("production provider failures do not emit diagnostics", async () => {
  const previousNodeEnv = process.env.NODE_ENV;
  const logged = [];
  const originalConsoleError = console.error;
  const analyze = createAnalysisService({
    apiKey: "test-key",
    model: "test-model",
    generateText: async () => {
      throw Object.assign(new Error("provider failure"), { status: 400 });
    },
  });

  process.env.NODE_ENV = "production";
  console.error = (...args) => logged.push(args);

  try {
    await assert.rejects(analyze(inputText), {
      code: "GEMINI_REQUEST_FAILED",
      statusCode: 502,
    });
  } finally {
    console.error = originalConsoleError;
    if (previousNodeEnv === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = previousNodeEnv;
    }
  }

  assert.equal(logged.length, 0);
});

test("transient provider failure retries and succeeds while honoring Retry-After", async () => {
  let callCount = 0;
  const delays = [];
  const analyze = createAnalysisService({
    apiKey: "test-key",
    model: "test-model",
    generateText: async () => {
      callCount += 1;
      if (callCount === 1) {
        throw createProviderError(503, "1");
      }
      return JSON.stringify(createValidResponse());
    },
    wait: async (milliseconds) => delays.push(milliseconds),
    random: () => 0.5,
  });

  const result = await analyze(inputText);

  assert.equal(callCount, 2);
  assert.deepEqual(delays, [1_250]);
  assert.equal(result.candidates.length, 1);
});

test("transient provider retries stop after the bounded attempt count", async () => {
  let callCount = 0;
  const delays = [];
  const analyze = createAnalysisService({
    apiKey: "test-key",
    model: "test-model",
    generateText: async () => {
      callCount += 1;
      throw createProviderError(429);
    },
    wait: async (milliseconds) => delays.push(milliseconds),
    random: () => 0.5,
  });

  await assert.rejects(analyze(inputText), {
    code: "AI_PROVIDER_RATE_LIMITED",
    statusCode: 503,
  });
  assert.equal(callCount, 3);
  assert.deepEqual(delays, [250, 500]);
});

test("permanent provider failures are not retried", async () => {
  let callCount = 0;
  const delays = [];
  const analyze = createAnalysisService({
    apiKey: "test-key",
    model: "test-model",
    generateText: async () => {
      callCount += 1;
      throw createProviderError(401);
    },
    wait: async (milliseconds) => delays.push(milliseconds),
  });

  await assert.rejects(analyze(inputText), {
    code: "GEMINI_REQUEST_FAILED",
    statusCode: 502,
  });
  assert.equal(callCount, 1);
  assert.deepEqual(delays, []);
});
