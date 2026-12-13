import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import {
  AnalysisRepository,
  InvalidRiskFindingHistoryQueryError,
  StaleRiskFindingReviewError,
} from "../dist/repositories/analysis.repository.js";

function createRiskBackedExtraction(inputText, riskId = "risk-reports") {
  const sourceReference = {
    quotation: inputText,
    startPosition: 0,
    endPosition: inputText.length,
  };
  return {
    candidates: [
      {
        temporaryId: "candidate-export",
        description: inputText,
        category: "Functional Requirement",
        statementNature: "Explicit Statement",
        sourceQuotation: inputText,
        startPosition: 0,
        endPosition: inputText.length,
        explanation: "The request explicitly describes report export.",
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
          text: inputText,
          statementNature: "fact",
          sourceReferences: [sourceReference],
          requiresHumanReview: false,
        },
        scope: null,
        targetUsers: [],
        keyCapabilities: [],
        constraints: [],
      },
      requirements: [
        {
          id: "requirement-export",
          candidateTemporaryId: "candidate-export",
          description: inputText,
          category: "Functional",
          statementNature: "fact",
          sourceReferences: [sourceReference],
          requiresHumanReview: false,
        },
      ],
      deliverables: [],
      clarifications: [],
    },
    qualityReview: {
      version: 1,
      findings: [],
      risks: [
        {
          id: riskId,
          title: "Exported records need access controls",
          explanation:
            "The request describes exporting confidential customer records, which could expose sensitive information.",
          sourceReferences: [sourceReference],
          suggestedMitigations: [
            "Limit export access to authorized roles.",
          ],
          origin: "ai_generated",
          requiresHumanReview: true,
        },
      ],
    },
  };
}

function createRiskRepository(userIds) {
  const directory = mkdtempSync(join(tmpdir(), "briefready-risk-review-"));
  const databasePath = join(directory, "briefready.sqlite");
  const repository = new AnalysisRepository(databasePath);
  const database = new DatabaseSync(databasePath);

  for (const userId of userIds) {
    database
      .prepare(
        "INSERT INTO users (id, email, password_hash, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
      )
      .run(
        userId,
        `${userId}@example.test`,
        "$argon2id$v=19$m=65536,t=3,p=4$test-salt$test-hash",
        "2026-01-01T00:00:00.000Z",
        "2026-01-01T00:00:00.000Z",
      );
  }
  database.close();

  return { repository, directory, databasePath };
}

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
        reviewNote: null,
        reviewNote: null,
      },
    ], created.reviewRevision);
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
        reviewNote: null,
        reviewNote: null,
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
      "Customers can view bakery products. Staff can export reports containing confidential customer records.";
    const sourceQuotation = "Customers can view bakery products.";
    const exportRiskQuotation =
      "Staff can export reports containing confidential customer records.";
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
                quotation: exportRiskQuotation,
                startPosition: inputText.indexOf(exportRiskQuotation),
                endPosition:
                  inputText.indexOf(exportRiskQuotation) +
                  exportRiskQuotation.length,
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
        risks: [
          {
            id: "risk-report-access",
            title: "Report export may need access controls",
            explanation:
              "The request includes exporting confidential customer records, which could expose sensitive information if exports are mishandled.",
            sourceReferences: [
              {
                quotation: exportRiskQuotation,
                startPosition: inputText.indexOf(exportRiskQuotation),
                endPosition:
                  inputText.indexOf(exportRiskQuotation) +
                  exportRiskQuotation.length,
              },
            ],
            suggestedMitigations: [
              "Restrict export access to authorized roles and review exported-file protections.",
            ],
            origin: "ai_generated",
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
        reviewNote: null,
      },
    ], created.reviewRevision);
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
    assert.equal(
      restored.extraction.qualityReview.risks[0].origin,
      "ai_generated",
    );
    assert.deepEqual(restored.reviewItems, [
      {
        temporaryId: "candidate-stable-1",
        status: "accepted",
        editedDescription: "Customers can browse bakery products.",
        reviewNote: null,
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
    repository.updateReviewItemsForUser(
      created.id,
      "checklist-owner",
      [
        {
          temporaryId: "stable-candidate-1",
          status: "accepted",
          editedDescription: null,
        },
      ],
      created.reviewRevision,
    );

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
    const acceptedReview = repository.updateReviewItemsForUser(
      created.id,
      "history-owner",
      [
        {
          temporaryId: "history-candidate",
          status: "accepted",
          editedDescription: "Customers can browse bakery products.",
        },
      ],
      created.reviewRevision,
    );
    repository.updateReviewItemsForUser(
      created.id,
      "history-owner",
      [
        {
          temporaryId: "history-candidate",
          status: "rejected",
          editedDescription: "Customers can browse bakery products.",
        },
      ],
      acceptedReview.reviewRevision,
    );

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
        repository.updateReviewItemsForUser(
          created.id,
          "history-owner",
          [
            {
              temporaryId: "history-candidate",
              status: "invalid-status",
              editedDescription: "This update must roll back.",
            },
          ],
          repository.getByIdForUser(created.id, "history-owner")
            .reviewRevision,
        ),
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

test("risk decisions preserve notes and append ordered paginated actor history", () => {
  const { repository, directory } = createRiskRepository(["risk-owner"]);
  const inputText =
    "Staff can export reports containing confidential customer records.";

  try {
    const analysis = repository.saveAnalysis(
      inputText,
      createRiskBackedExtraction(inputText),
      "risk-owner",
    );

    assert.equal(
      repository.getRiskFindingDecisionForUser(
        analysis.id,
        "risk-reports",
        "risk-owner",
      ),
      null,
    );

    const created = repository.upsertRiskFindingDecisionForUser(
      analysis.id,
      "risk-reports",
      "risk-owner",
      "accepted",
      "Initial review note.",
    );
    assert.ok(created);
    assert.equal(created.decision.status, "accepted");
    assert.equal(created.decision.ownerNote, "Initial review note.");
    assert.equal(created.decision.updatedByUserId, "risk-owner");
    assert.equal("findingFingerprint" in created.decision, false);
    assert.equal(created.event.actorUserId, "risk-owner");
    assert.equal(created.event.beforeStatus, null);
    assert.equal(created.event.afterStatus, "accepted");
    assert.equal(created.event.beforeOwnerNote, null);
    assert.equal(created.event.afterOwnerNote, "Initial review note.");
    assert.equal(Number.isNaN(Date.parse(created.event.occurredAt)), false);

    const statusUpdate = repository.upsertRiskFindingDecisionForUser(
      analysis.id,
      "risk-reports",
      "risk-owner",
      "rejected",
    );
    assert.equal(statusUpdate.decision.ownerNote, "Initial review note.");
    assert.equal(statusUpdate.event.beforeStatus, "accepted");
    assert.equal(statusUpdate.event.afterStatus, "rejected");
    assert.equal(
      statusUpdate.event.beforeOwnerNote,
      statusUpdate.event.afterOwnerNote,
    );

    const noteUpdate = repository.upsertRiskFindingDecisionForUser(
      analysis.id,
      "risk-reports",
      "risk-owner",
      "rejected",
      "Updated review note.",
    );
    assert.equal(noteUpdate.event.beforeStatus, "rejected");
    assert.equal(noteUpdate.event.afterStatus, "rejected");
    assert.equal(noteUpdate.event.beforeOwnerNote, "Initial review note.");
    assert.equal(noteUpdate.event.afterOwnerNote, "Updated review note.");

    const noteCleared = repository.upsertRiskFindingDecisionForUser(
      analysis.id,
      "risk-reports",
      "risk-owner",
      "needs_clarification",
      null,
    );
    assert.equal(noteCleared.decision.ownerNote, null);
    assert.equal(noteCleared.event.beforeOwnerNote, "Updated review note.");
    assert.equal(noteCleared.event.afterOwnerNote, null);

    const noOp = repository.upsertRiskFindingDecisionForUser(
      analysis.id,
      "risk-reports",
      "risk-owner",
      "needs_clarification",
      null,
    );
    assert.equal(noOp.event, null);
    assert.equal(noOp.decision.updatedAt, noteCleared.decision.updatedAt);

    const latestPage = repository.getRiskFindingDecisionHistoryForUser(
      analysis.id,
      "risk-reports",
      "risk-owner",
      2,
    );
    assert.ok(latestPage);
    assert.equal(latestPage.events.length, 2);
    assert.equal(latestPage.pagination.hasMore, true);
    assert.ok(latestPage.pagination.nextCursor);
    assert.deepEqual(
      latestPage.events.map((event) => event.afterStatus),
      ["needs_clarification", "rejected"],
    );
    assert.ok(
      latestPage.events.every(
        (event) => event.actorUserId === "risk-owner",
      ),
    );
    assert.ok(
      latestPage.events.every(
        (event) => !Number.isNaN(Date.parse(event.occurredAt)),
      ),
    );
    for (let index = 1; index < latestPage.events.length; index += 1) {
      const previous = latestPage.events[index - 1];
      const current = latestPage.events[index];
      assert.ok(
        previous.occurredAt > current.occurredAt ||
          (previous.occurredAt === current.occurredAt &&
            previous.id > current.id),
      );
    }

    const earlierPage = repository.getRiskFindingDecisionHistoryForUser(
      analysis.id,
      "risk-reports",
      "risk-owner",
      2,
      latestPage.pagination.nextCursor,
    );
    assert.ok(earlierPage);
    assert.equal(earlierPage.pagination.hasMore, false);
    assert.equal(earlierPage.pagination.nextCursor, null);
    assert.deepEqual(
      earlierPage.events.map((event) => event.afterStatus),
      ["rejected", "accepted"],
    );
    assert.throws(
      () =>
        repository.getRiskFindingDecisionHistoryForUser(
          analysis.id,
          "risk-reports",
          "risk-owner",
          101,
        ),
      InvalidRiskFindingHistoryQueryError,
    );
    assert.throws(
      () =>
        repository.getRiskFindingDecisionHistoryForUser(
          analysis.id,
          "risk-reports",
          "risk-owner",
          10,
          "invalid-cursor",
        ),
      InvalidRiskFindingHistoryQueryError,
    );

    assert.deepEqual(
      repository.getRiskFindingDecisionForUser(
        analysis.id,
        "risk-reports",
        "risk-owner",
      ),
      noteCleared.decision,
    );
  } finally {
    repository.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("risk decision operations safely handle missing, unowned, and legacy findings", () => {
  const { repository, directory } = createRiskRepository([
    "risk-owner",
    "other-owner",
  ]);
  const inputText =
    "Staff can export reports containing confidential customer records.";

  try {
    const ownedAnalysis = repository.saveAnalysis(
      inputText,
      createRiskBackedExtraction(inputText),
      "risk-owner",
    );
    const legacyAnalysis = repository.saveAnalysis(
      inputText,
      { candidates: createRiskBackedExtraction(inputText).candidates },
      "risk-owner",
    );

    assert.equal(
      repository.getRiskFindingDecisionForUser(
        "missing-analysis",
        "risk-reports",
        "risk-owner",
      ),
      null,
    );
    assert.equal(
      repository.upsertRiskFindingDecisionForUser(
        "missing-analysis",
        "risk-reports",
        "risk-owner",
        "accepted",
      ),
      null,
    );
    assert.equal(
      repository.getRiskFindingDecisionHistoryForUser(
        "missing-analysis",
        "risk-reports",
        "risk-owner",
      ),
      null,
    );

    assert.equal(
      repository.getRiskFindingDecisionForUser(
        ownedAnalysis.id,
        "missing-risk",
        "risk-owner",
      ),
      null,
    );
    assert.equal(
      repository.upsertRiskFindingDecisionForUser(
        ownedAnalysis.id,
        "missing-risk",
        "risk-owner",
        "accepted",
      ),
      null,
    );
    assert.equal(
      repository.getRiskFindingDecisionHistoryForUser(
        ownedAnalysis.id,
        "missing-risk",
        "risk-owner",
      ),
      null,
    );

    assert.equal(
      repository.getRiskFindingDecisionForUser(
        ownedAnalysis.id,
        "risk-reports",
        "other-owner",
      ),
      null,
    );
    assert.equal(
      repository.upsertRiskFindingDecisionForUser(
        ownedAnalysis.id,
        "risk-reports",
        "other-owner",
        "accepted",
      ),
      null,
    );
    assert.equal(
      repository.getRiskFindingDecisionHistoryForUser(
        ownedAnalysis.id,
        "risk-reports",
        "other-owner",
      ),
      null,
    );

    assert.equal(
      repository.getRiskFindingDecisionForUser(
        legacyAnalysis.id,
        "risk-reports",
        "risk-owner",
      ),
      null,
    );
    assert.equal(
      repository.upsertRiskFindingDecisionForUser(
        legacyAnalysis.id,
        "risk-reports",
        "risk-owner",
        "accepted",
      ),
      null,
    );
    assert.equal(
      repository.getRiskFindingDecisionHistoryForUser(
        legacyAnalysis.id,
        "risk-reports",
        "risk-owner",
      ),
      null,
    );
  } finally {
    repository.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("risk decision and history writes roll back together when event insertion fails", () => {
  const { repository, directory, databasePath } = createRiskRepository([
    "risk-owner",
  ]);
  const inputText =
    "Staff can export reports containing confidential customer records.";

  try {
    const analysis = repository.saveAnalysis(
      inputText,
      createRiskBackedExtraction(inputText),
      "risk-owner",
    );
    const initial = repository.upsertRiskFindingDecisionForUser(
      analysis.id,
      "risk-reports",
      "risk-owner",
      "accepted",
      "Keep this note.",
    );
    const database = new DatabaseSync(databasePath);
    database.exec(`
      CREATE TRIGGER fail_risk_finding_event_insert
        BEFORE INSERT ON analysis_risk_finding_review_events
        WHEN NEW.after_status = 'rejected'
      BEGIN
        SELECT RAISE(ABORT, 'forced event insertion failure');
      END;
    `);
    database.close();

    assert.throws(
      () =>
        repository.upsertRiskFindingDecisionForUser(
          analysis.id,
          "risk-reports",
          "risk-owner",
          "rejected",
          "This update must roll back.",
        ),
      /forced event insertion failure/,
    );
    assert.deepEqual(
      repository.getRiskFindingDecisionForUser(
        analysis.id,
        "risk-reports",
        "risk-owner",
      ),
      initial.decision,
    );
    const history = repository.getRiskFindingDecisionHistoryForUser(
      analysis.id,
      "risk-reports",
      "risk-owner",
    );
    assert.equal(history.events.length, 1);
    assert.equal(history.events[0].afterStatus, "accepted");
    assert.equal(history.events[0].afterOwnerNote, "Keep this note.");
  } finally {
    repository.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("risk reviews reject stale finding IDs and mismatched event fingerprints", () => {
  const { repository, directory, databasePath } = createRiskRepository([
    "risk-owner",
  ]);
  const inputText =
    "Staff can export reports containing confidential customer records.";

  try {
    const extraction = createRiskBackedExtraction(inputText);
    const analysis = repository.saveAnalysis(
      inputText,
      extraction,
      "risk-owner",
    );
    repository.upsertRiskFindingDecisionForUser(
      analysis.id,
      "risk-reports",
      "risk-owner",
      "accepted",
    );

    const database = new DatabaseSync(databasePath);
    database
      .prepare(
        `INSERT INTO analysis_risk_finding_review_events
           (id, analysis_id, risk_finding_id, finding_fingerprint,
            actor_user_id, occurred_at, before_status, after_status,
            before_owner_note, after_owner_note)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        "mismatched-event",
        analysis.id,
        "risk-reports",
        "f".repeat(64),
        "risk-owner",
        "2026-01-03T00:00:00.000Z",
        "accepted",
        "rejected",
        null,
        null,
      );
    database.close();

    assert.throws(
      () =>
        repository.getRiskFindingDecisionHistoryForUser(
          analysis.id,
          "risk-reports",
          "risk-owner",
        ),
      StaleRiskFindingReviewError,
    );

    extraction.qualityReview.risks[0].explanation =
      "The reused risk ID now describes a different finding.";
    const updateDatabase = new DatabaseSync(databasePath);
    updateDatabase
      .prepare("UPDATE analyses SET extraction_json = ? WHERE id = ?")
      .run(JSON.stringify(extraction), analysis.id);
    updateDatabase.close();

    assert.throws(
      () =>
        repository.getRiskFindingDecisionForUser(
          analysis.id,
          "risk-reports",
          "risk-owner",
        ),
      StaleRiskFindingReviewError,
    );
    assert.throws(
      () =>
        repository.upsertRiskFindingDecisionForUser(
          analysis.id,
          "risk-reports",
          "risk-owner",
          "rejected",
        ),
      StaleRiskFindingReviewError,
    );
  } finally {
    repository.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
