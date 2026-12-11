import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { AnalysisRepository } from "../dist/repositories/analysis.repository.js";

test("analysis and review data survive reopening the SQLite database", () => {
  const directory = mkdtempSync(join(tmpdir(), "briefready-analysis-"));
  const databasePath = join(directory, "briefready.sqlite");
  let repository;

  try {
    repository = new AnalysisRepository(databasePath);
    const inputText = "Customers can view bakery products.";
    const sourceQuotation = "Customers can view bakery products.";
    const extraction = {
      candidates: [
        {
          temporaryId: "candidate-1",
          description: "Customers can view bakery products.",
          category: "Functional Requirement",
          statementNature: "Explicit Statement",
          sourceQuotation,
          startPosition: 0,
          endPosition: sourceQuotation.length,
          explanation: "The request explicitly asks customers to view products.",
          unresolvedDetails: [],
          ambiguityForReview: null,
          requiresHumanReview: false,
          sourceReferenceCheck: {
            quotation: "exact_match",
            positions: "matches_quote",
          },
        },
      ],
    };

    const created = repository.saveAnalysis(inputText, extraction);
    repository.updateReviewItems(created.id, [
      {
        temporaryId: "candidate-1",
        status: "accepted",
        editedDescription: "Customers can browse bakery products.",
      },
    ]);
    repository.close();

    repository = new AnalysisRepository(databasePath);
    const restored = repository.getLatest();

    assert.ok(restored);
    assert.equal(restored.id, created.id);
    assert.equal(restored.inputText, inputText);
    assert.equal(
      restored.extraction.candidates[0].description,
      "Customers can view bakery products.",
    );
    assert.deepEqual(restored.reviewItems, [
      {
        temporaryId: "candidate-1",
        status: "accepted",
        editedDescription: "Customers can browse bakery products.",
      },
    ]);
  } finally {
    repository?.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("versioned analysis output roundtrips without changing candidate review state", () => {
  const directory = mkdtempSync(join(tmpdir(), "briefready-analysis-output-"));
  const databasePath = join(directory, "briefready.sqlite");
  let repository;

  try {
    repository = new AnalysisRepository(databasePath);
    const inputText =
      "Customers can view bakery products. Staff can export reports.";
    const sourceQuotation = "Customers can view bakery products.";
    const extraction = {
      candidates: [
        {
          temporaryId: "candidate-stable-1",
          description: "Customers can view bakery products.",
          category: "Functional Requirement",
          statementNature: "Explicit Statement",
          sourceQuotation,
          startPosition: 0,
          endPosition: sourceQuotation.length,
          explanation: "The request explicitly asks customers to view products.",
          unresolvedDetails: [],
          ambiguityForReview: null,
          requiresHumanReview: false,
          sourceReferenceCheck: {
            quotation: "exact_match",
            positions: "matches_quote",
          },
        },
      ],
      analysisOutput: {
        version: 1,
        projectBrief: {
          objective: {
            text: "Customers can view bakery products.",
            statementNature: "fact",
            sourceReferences: [
              {
                quotation: sourceQuotation,
                startPosition: 0,
                endPosition: sourceQuotation.length,
              },
            ],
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
            candidateTemporaryId: "candidate-stable-1",
            description: "Customers can view bakery products.",
            category: "Functional",
            statementNature: "fact",
            sourceReferences: [
              {
                quotation: sourceQuotation,
                startPosition: 0,
                endPosition: sourceQuotation.length,
              },
            ],
            requiresHumanReview: false,
          },
        ],
        deliverables: [
          {
            id: "deliverable-1",
            candidateTemporaryId: "candidate-stable-1",
            description: "Bakery product catalogue.",
            sourceReferences: [
              {
                quotation: sourceQuotation,
                startPosition: 0,
                endPosition: sourceQuotation.length,
              },
            ],
            checklistState: "pending",
          },
        ],
        clarifications: [],
      },
      qualityReview: {
        version: 1,
        findings: [
          {
            id: "quality-missed-export",
            kind: "potential_omission",
            summary:
              "The request also says staff can export reports, but no classified requirement appears to cover it.",
            sourceReferences: [
              {
                quotation: "Staff can export reports.",
                startPosition: inputText.indexOf("Staff can export reports."),
                endPosition:
                  inputText.indexOf("Staff can export reports.") +
                  "Staff can export reports.".length,
              },
            ],
            relatedCandidateTemporaryIds: [],
            relatedRequirementIds: [],
            relatedDeliverableIds: [],
            relatedClarificationIds: [],
            relatedSections: ["requirements"],
            requiresHumanReview: true,
          },
        ],
      },
    };

    const invalidExtraction = {
      ...extraction,
      analysisOutput: {
        ...extraction.analysisOutput,
        requirements: [
          {
            ...extraction.analysisOutput.requirements[0],
            candidateTemporaryId: "missing-candidate",
          },
        ],
      },
    };
    assert.throws(
      () => repository.saveAnalysis(inputText, invalidExtraction),
      /Analysis extraction is invalid/,
    );
    assert.equal(repository.getLatest(), null);

    const created = repository.saveAnalysis(inputText, extraction);
    repository.updateReviewItems(created.id, [
      {
        temporaryId: "candidate-stable-1",
        status: "accepted",
        editedDescription: "Customers can browse bakery products.",
      },
    ]);
    repository.close();

    repository = new AnalysisRepository(databasePath);
    const restored = repository.getById(created.id);

    assert.ok(restored);
    assert.equal(
      restored.extraction.candidates[0].temporaryId,
      "candidate-stable-1",
    );
    assert.deepEqual(restored.extraction.analysisOutput, extraction.analysisOutput);
    assert.deepEqual(restored.extraction.qualityReview, extraction.qualityReview);
    assert.deepEqual(restored.reviewItems, [
      {
        temporaryId: "candidate-stable-1",
        status: "accepted",
        editedDescription: "Customers can browse bakery products.",
      },
    ]);
  } finally {
    repository?.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("deliverable checklist states persist independently and preserve review decisions", () => {
  const directory = mkdtempSync(join(tmpdir(), "briefready-checklist-"));
  const databasePath = join(directory, "briefready.sqlite");
  let repository;

  try {
    repository = new AnalysisRepository(databasePath);
    const database = new DatabaseSync(databasePath);
    database.exec("PRAGMA foreign_keys = ON");
    database
      .prepare(
        "INSERT INTO users (id, email, password_hash, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
      )
      .run(
        "checklist-owner",
        "checklist@example.test",
        "$argon2id$v=19$m=65536,t=3,p=4$test-salt$test-hash",
        "2026-01-01T00:00:00.000Z",
        "2026-01-01T00:00:00.000Z",
      );
    database.close();

    const inputText = "Customers can view products and place orders.";
    const quote = "Customers can view products";
    const startPosition = inputText.indexOf(quote);
    const sourceReferences = [
      {
        quotation: quote,
        startPosition,
        endPosition: startPosition + quote.length,
      },
    ];
    const extraction = {
      candidates: [
        {
          temporaryId: "stable-candidate-1",
          description: "Customers can view products.",
          category: "Functional Requirement",
          statementNature: "Explicit Statement",
          sourceQuotation: quote,
          startPosition,
          endPosition: startPosition + quote.length,
          explanation: "The request explicitly mentions product viewing.",
          unresolvedDetails: [],
          ambiguityForReview: null,
          requiresHumanReview: false,
          sourceReferenceCheck: {
            quotation: "exact_match",
            positions: "matches_quote",
          },
        },
      ],
      analysisOutput: {
        version: 1,
        projectBrief: {
          objective: null,
          scope: null,
          targetUsers: [],
          keyCapabilities: [],
          constraints: [],
        },
        requirements: [
          {
            id: "requirement-1",
            candidateTemporaryId: "stable-candidate-1",
            description: "Customers can view products.",
            category: "Functional",
            statementNature: "fact",
            sourceReferences,
            requiresHumanReview: false,
          },
        ],
        deliverables: [
          {
            id: "deliverable-products",
            candidateTemporaryId: "stable-candidate-1",
            description: "Product browsing.",
            sourceReferences,
            checklistState: "pending",
          },
          {
            id: "deliverable-orders",
            candidateTemporaryId: "stable-candidate-1",
            description: "Online ordering.",
            sourceReferences: [
              {
                quotation: "place orders",
                startPosition: inputText.indexOf("place orders"),
                endPosition: inputText.indexOf("place orders") + "place orders".length,
              },
            ],
            checklistState: "pending",
          },
        ],
        clarifications: [],
      },
      qualityReview: { version: 1, findings: [] },
    };
    const created = repository.saveAnalysis(
      inputText,
      extraction,
      "checklist-owner",
    );
    repository.updateReviewItemsForUser(created.id, "checklist-owner", [
      {
        temporaryId: "stable-candidate-1",
        status: "accepted",
        editedDescription: null,
      },
    ]);

    const firstUpdate = repository.updateDeliverableChecklistForUser(
      created.id,
      "checklist-owner",
      "deliverable-products",
      "complete",
    );
    assert.equal(
      firstUpdate.extraction.analysisOutput.deliverables[0].checklistState,
      "complete",
    );
    assert.equal(
      firstUpdate.extraction.analysisOutput.deliverables[1].checklistState,
      "pending",
    );
    assert.equal(firstUpdate.reviewItems[0].status, "accepted");
    assert.deepEqual(firstUpdate.extraction.qualityReview, {
      version: 1,
      findings: [],
    });
    assert.equal(
      firstUpdate.extraction.candidates[0].temporaryId,
      "stable-candidate-1",
    );

    repository.updateDeliverableChecklistForUser(
      created.id,
      "checklist-owner",
      "deliverable-orders",
      "complete",
    );
    repository.close();

    repository = new AnalysisRepository(databasePath);
    const restored = repository.getByIdForUser(created.id, "checklist-owner");
    assert.ok(restored);
    assert.deepEqual(
      restored.extraction.analysisOutput.deliverables.map(
        ({ id, checklistState }) => ({ id, checklistState }),
      ),
      [
        { id: "deliverable-products", checklistState: "complete" },
        { id: "deliverable-orders", checklistState: "complete" },
      ],
    );
    assert.equal(restored.reviewItems[0].status, "accepted");
    assert.deepEqual(restored.extraction.qualityReview, {
      version: 1,
      findings: [],
    });
  } finally {
    repository?.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("review history records actor and ordered changes atomically", () => {
  const directory = mkdtempSync(join(tmpdir(), "briefready-review-history-"));
  const databasePath = join(directory, "briefready.sqlite");
  let repository;
  try {
    repository = new AnalysisRepository(databasePath);
    const database = new DatabaseSync(databasePath);
    database.exec("PRAGMA foreign_keys = ON");
    database
      .prepare(
        "INSERT INTO users (id, email, password_hash, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
      )
      .run(
        "history-owner",
        "history@example.test",
        "$argon2id$v=19$m=65536,t=3,p=4$test-salt$test-hash",
        "2026-01-01T00:00:00.000Z",
        "2026-01-01T00:00:00.000Z",
      );
    database.close();

    const inputText = "Customers can view bakery products.";
    const candidate = {
      temporaryId: "history-candidate",
      description: "Customers can view bakery products.",
      category: "Functional Requirement",
      statementNature: "Explicit Statement",
      sourceQuotation: inputText,
      startPosition: 0,
      endPosition: inputText.length,
      explanation: "The request explicitly asks customers to view products.",
      unresolvedDetails: [],
      ambiguityForReview: null,
      requiresHumanReview: false,
      sourceReferenceCheck: {
        quotation: "exact_match",
        positions: "matches_quote",
      },
    };
    const created = repository.saveAnalysis(
      inputText,
      { candidates: [candidate] },
      "history-owner",
    );
    repository.updateReviewItemsForUser(created.id, "history-owner", [
      {
        temporaryId: "history-candidate",
        status: "accepted",
        editedDescription: "Customers can browse bakery products.",
      },
    ]);
    repository.updateReviewItemsForUser(created.id, "history-owner", [
      {
        temporaryId: "history-candidate",
        status: "rejected",
        editedDescription: "Customers can browse bakery products.",
      },
    ]);

    const history = repository.getReviewHistoryForUser(
      created.id,
      "history-owner",
    );
    assert.ok(history);
    assert.equal(history.events.length, 2);
    assert.equal(history.events[0].eventType, "status_and_description_changed");
    assert.equal(history.events[0].actorUserId, "history-owner");
    assert.equal(history.events[0].beforeStatus, "pending");
    assert.equal(history.events[0].afterStatus, "accepted");
    assert.equal(history.events[1].eventType, "status_changed");
    assert.equal(history.events[1].beforeStatus, "accepted");
    assert.equal(history.events[1].afterStatus, "rejected");

    assert.throws(
      () =>
        repository.updateReviewItemsForUser(created.id, "history-owner", [
          {
            temporaryId: "history-candidate",
            status: "invalid-status",
            editedDescription: "This update must roll back.",
          },
        ]),
      /Review item could not be read|status|invalid/,
    );
    const unchanged = repository.getByIdForUser(created.id, "history-owner");
    assert.ok(unchanged);
    assert.equal(unchanged.reviewItems[0].status, "rejected");
    assert.equal(
      unchanged.reviewItems[0].editedDescription,
      "Customers can browse bakery products.",
    );
    const historyAfterRollback =
      repository.getReviewHistoryForUser(created.id, "history-owner");
    assert.equal(historyAfterRollback.events.length, 2);
  } finally {
    repository?.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("legacy candidate-only analyses remain readable and have no checklist items", () => {
  const repository = new AnalysisRepository(":memory:");
  const inputText = "Customers can view bakery products.";
  const candidate = {
    temporaryId: "legacy-candidate",
    description: inputText,
    category: "Functional Requirement",
    statementNature: "Explicit Statement",
    sourceQuotation: inputText,
    startPosition: 0,
    endPosition: inputText.length,
    explanation: "The request explicitly asks customers to view products.",
    unresolvedDetails: [],
    ambiguityForReview: null,
    requiresHumanReview: false,
    sourceReferenceCheck: {
      quotation: "exact_match",
      positions: "matches_quote",
    },
  };

  try {
    const legacy = repository.saveAnalysis(inputText, {
      candidates: [candidate],
    });

    assert.equal(legacy.extraction.analysisOutput, undefined);
    assert.equal(
      repository.updateDeliverableChecklistForUser(
        legacy.id,
        "legacy-owner",
        "missing-deliverable",
        "complete",
      ),
      null,
    );
    assert.equal(
      repository.getById(legacy.id).extraction.analysisOutput,
      undefined,
    );
  } finally {
    repository.close();
  }
});
