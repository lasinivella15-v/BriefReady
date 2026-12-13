import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import argon2 from "argon2";
import { AnalysisRepository } from "../dist/repositories/analysis.repository.js";
import { AuthRepository } from "../dist/repositories/auth.repository.js";
import { migrateDatabase } from "../dist/repositories/database-migrations.js";

function createCandidate(inputText) {
  const sourceQuotation = "Customers can view bakery products.";
  return {
    temporaryId: "candidate-1",
    description: sourceQuotation,
    category: "Functional Requirement",
    statementNature: "Explicit Statement",
    sourceQuotation,
    startPosition: inputText.indexOf(sourceQuotation),
    endPosition: inputText.indexOf(sourceQuotation) + sourceQuotation.length,
    explanation: "The request explicitly mentions product browsing.",
    unresolvedDetails: [],
    ambiguityForReview: null,
    requiresHumanReview: false,
    sourceReferenceCheck: {
      quotation: "exact_match",
      positions: "matches_quote",
    },
  };
}

function insertUser(database, id, email, passwordHash) {
  database
    .prepare(
      "INSERT INTO users (id, email, password_hash, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
    )
    .run(id, email, passwordHash, "2026-01-01T00:00:00.000Z", "2026-01-01T00:00:00.000Z");
}

test("migrates a legacy analysis database without changing or claiming its rows", () => {
  const directory = mkdtempSync(join(tmpdir(), "briefready-legacy-migration-"));
  const databasePath = join(directory, "briefready.sqlite");
  const inputText = "Customers can view bakery products.";
  const extraction = {
    candidates: [createCandidate(inputText)],
  };
  let repository;

  try {
    const legacyDatabase = new DatabaseSync(databasePath);
    legacyDatabase.exec(`
      CREATE TABLE analyses (
        id TEXT PRIMARY KEY NOT NULL,
        input_text TEXT NOT NULL,
        extraction_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE analysis_review_items (
        analysis_id TEXT NOT NULL REFERENCES analyses(id) ON DELETE CASCADE,
        temporary_id TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('pending', 'accepted', 'rejected')),
        edited_description TEXT,
        PRIMARY KEY (analysis_id, temporary_id)
      );
    `);
    legacyDatabase
      .prepare(
        "INSERT INTO analyses (id, input_text, extraction_json, created_at) VALUES (?, ?, ?, ?)",
      )
      .run(
        "legacy-analysis",
        inputText,
        JSON.stringify(extraction),
        "2025-01-02T03:04:05.000Z",
      );
    legacyDatabase
      .prepare(
        "INSERT INTO analysis_review_items (analysis_id, temporary_id, status, edited_description) VALUES (?, ?, ?, ?)",
      )
      .run(
        "legacy-analysis",
        "candidate-1",
        "accepted",
        "Customers can browse bakery products.",
      );
    legacyDatabase.close();

    repository = new AnalysisRepository(databasePath);
    const migrated = repository.getById("legacy-analysis");
    assert.ok(migrated);
    assert.equal(migrated.inputText, inputText);
    assert.equal(migrated.createdAt, "2025-01-02T03:04:05.000Z");
    assert.deepEqual(migrated.reviewItems, [
      {
        temporaryId: "candidate-1",
        status: "accepted",
        editedDescription: "Customers can browse bakery products.",
        reviewNote: null,
      },
    ]);

    const database = new DatabaseSync(databasePath, { readOnly: true });
    const row = database
      .prepare("SELECT user_id FROM analyses WHERE id = ?")
      .get("legacy-analysis");
    const columns = database
      .prepare("PRAGMA table_info(analyses)")
      .all()
      .map((column) => column.name);
    const migrations = database
      .prepare("SELECT version FROM schema_migrations ORDER BY version")
      .all()
      .map((migration) => migration.version);
    const reviewCount = database
      .prepare(
        "SELECT COUNT(*) AS count FROM analysis_review_items WHERE analysis_id = ?",
      )
      .get("legacy-analysis").count;
    const checklistCount = database
      .prepare(
        "SELECT COUNT(*) AS count FROM analysis_deliverable_checklist_items WHERE analysis_id = ?",
      )
      .get("legacy-analysis").count;
    const reviewEventCount = database
      .prepare(
        "SELECT COUNT(*) AS count FROM analysis_review_events WHERE analysis_id = ?",
      )
      .get("legacy-analysis").count;
    const collaborationTableCount = database
      .prepare(
        "SELECT COUNT(*) AS count FROM sqlite_master WHERE type = 'table' AND name IN ('analysis_client_invitations', 'analysis_clarification_responses', 'analysis_clarification_response_events')",
      )
      .get().count;
    const resetTokenTableCount = database
      .prepare(
        "SELECT COUNT(*) AS count FROM sqlite_master WHERE type = 'table' AND name = 'password_reset_tokens'",
      )
      .get().count;
    database.close();

    assert.ok(columns.includes("user_id"));
    assert.equal(row.user_id, null);
    assert.deepEqual(migrations, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    assert.equal(checklistCount, 0);
    assert.equal(reviewCount, 1);
    assert.equal(reviewEventCount, 0);
    assert.equal(collaborationTableCount, 3);
    assert.equal(resetTokenTableCount, 1);
    assert.equal(repository.getLatestForUser("new-user"), null);
  } finally {
    repository?.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("fresh schema enforces foreign keys, unique emails, and nullable legacy ownership", () => {
  const database = new DatabaseSync(":memory:");

  try {
    migrateDatabase(database);
    assert.equal(database.prepare("PRAGMA foreign_keys").get().foreign_keys, 1);
    const reviewEventTable = database
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'analysis_review_events'",
      )
      .get();
    assert.ok(reviewEventTable);
    const notificationTable = database
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'notifications'",
      )
      .get();
    assert.ok(notificationTable);
    const reviewItemColumns = database
      .prepare("PRAGMA table_info(analysis_review_items)")
      .all();
    assert.ok(reviewItemColumns.some((column) => column.name === "review_note"));
    const reviewEventColumns = database
      .prepare("PRAGMA table_info(analysis_review_events)")
      .all();
    assert.ok(
      reviewEventColumns.some((column) => column.name === "before_review_note"),
    );
    assert.ok(
      reviewEventColumns.some((column) => column.name === "after_review_note"),
    );

    const columns = database
      .prepare("PRAGMA table_info(analyses)")
      .all();
    const userIdColumn = columns.find((column) => column.name === "user_id");
    assert.ok(userIdColumn);
    assert.equal(userIdColumn.notnull, 0);

    insertUser(
      database,
      "user-1",
      "user@example.test",
      "$argon2id$v=19$m=65536,t=3,p=4$test-salt$test-hash-value",
    );
    assert.throws(
      () =>
        insertUser(
          database,
          "user-2",
          "USER@example.test",
          "$argon2id$v=19$m=65536,t=3,p=4$test-salt$another-test-hash",
        ),
      /UNIQUE constraint failed/,
    );

    assert.throws(
      () =>
        insertUser(
          database,
          "user-plain-password",
          "plaintext@example.test",
          "this-is-not-a-password-hash",
        ),
      /CHECK constraint failed/,
    );

    assert.throws(
      () =>
        database
          .prepare(
            "INSERT INTO sessions (session_token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)",
          )
          .run(
            "a".repeat(64),
            "missing-user",
            "2027-01-01T00:00:00.000Z",
            "2026-12-10T00:00:00.000Z",
          ),
      /FOREIGN KEY constraint failed/,
    );

    assert.throws(
      () =>
      database
        .prepare(
          "INSERT INTO sessions (session_token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)",
        )
        .run(
          "raw-session-token",
          "user-1",
          "2027-01-01T00:00:00.000Z",
          "2026-12-10T00:00:00.000Z",
        ),
      /CHECK constraint failed/,
    );

    assert.throws(
      () =>
        database
          .prepare(
            "INSERT INTO analyses (id, input_text, extraction_json, created_at, user_id) VALUES (?, ?, ?, ?, ?)",
          )
          .run("analysis-invalid-owner", "text", "{}", "2026-12-10", "missing-user"),
      /FOREIGN KEY constraint failed/,
    );

    database
      .prepare(
        "INSERT INTO sessions (session_token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)",
      )
      .run(
        "b".repeat(64),
        "user-1",
        "2027-01-01T00:00:00.000Z",
        "2026-12-10T00:00:00.000Z",
      );
    database
      .prepare(
        "INSERT INTO analyses (id, input_text, extraction_json, created_at, user_id) VALUES (?, ?, ?, ?, ?)",
      )
      .run("analysis-owned", "text", "{}", "2026-12-10", "user-1");

    assert.throws(
      () => database.prepare("DELETE FROM users WHERE id = ?").run("user-1"),
      /FOREIGN KEY constraint failed/,
    );
    assert.deepEqual(database.prepare("PRAGMA foreign_key_check").all(), []);

    migrateDatabase(database);
    assert.equal(
      database.prepare("SELECT COUNT(*) AS count FROM schema_migrations").get()
        .count,
      12,
    );
  } finally {
    database.close();
  }
});

test("migration 9 is recorded once and creates risk review tables, index, and immutable events", () => {
  const database = new DatabaseSync(":memory:");

  try {
    migrateDatabase(database);

    const migration = database
      .prepare("SELECT name, applied_at FROM schema_migrations WHERE version = 9")
      .get();
    assert.ok(migration);
    assert.equal(migration.name, "add-risk-finding-review-tracking");
    assert.equal(typeof migration.applied_at, "string");
    assert.equal(database.prepare("PRAGMA foreign_keys").get().foreign_keys, 1);
    assert.equal(
      database
        .prepare(
          "SELECT COUNT(*) AS count FROM sqlite_master WHERE type = 'table' AND name IN ('analysis_risk_finding_reviews', 'analysis_risk_finding_review_events')",
        )
        .get().count,
      2,
    );
    assert.equal(
      database
        .prepare(
          "SELECT COUNT(*) AS count FROM sqlite_master WHERE type = 'index' AND name = 'analysis_risk_finding_review_events_history_idx'",
        )
        .get().count,
      1,
    );
    assert.equal(
      database
        .prepare(
          "SELECT COUNT(*) AS count FROM sqlite_master WHERE type = 'trigger' AND name IN ('analysis_risk_finding_review_events_no_update', 'analysis_risk_finding_review_events_no_delete')",
        )
        .get().count,
      2,
    );

    migrateDatabase(database);

    assert.equal(
      database
        .prepare("SELECT COUNT(*) AS count FROM schema_migrations WHERE version = 9")
        .get().count,
      1,
    );
    assert.equal(
      database.prepare("SELECT applied_at FROM schema_migrations WHERE version = 9").get()
        .applied_at,
      migration.applied_at,
    );
  } finally {
    database.close();
  }
});

test("migration 10 stores idempotency records with user-scoped unique keys", () => {
  const database = new DatabaseSync(":memory:");

  try {
    migrateDatabase(database);
    const migration = database
      .prepare("SELECT name FROM schema_migrations WHERE version = 10")
      .get();
    assert.equal(migration.name, "add-analysis-idempotency-records");
    insertUser(
      database,
      "idempotency-user-1",
      "idempotency-1@example.test",
      "$argon2id$v=19$m=65536,t=3,p=4$salt$hash",
    );
    insertUser(
      database,
      "idempotency-user-2",
      "idempotency-2@example.test",
      "$argon2id$v=19$m=65536,t=3,p=4$salt$hash",
    );
    database
      .prepare(
        "INSERT INTO analyses (id, input_text, extraction_json, created_at, user_id) VALUES (?, ?, ?, ?, ?)",
      )
      .run(
        "idempotency-analysis-1",
        "Existing request",
        '{"candidates":[]}',
        "2026-12-10T00:00:00.000Z",
        "idempotency-user-1",
      );
    database
      .prepare(
        "INSERT INTO analyses (id, input_text, extraction_json, created_at, user_id) VALUES (?, ?, ?, ?, ?)",
      )
      .run(
        "idempotency-analysis-2",
        "Other user's request",
        '{"candidates":[]}',
        "2026-12-10T00:00:00.000Z",
        "idempotency-user-2",
      );
    database
      .prepare(
        "INSERT INTO analyses (id, input_text, extraction_json, created_at, user_id) VALUES (?, ?, ?, ?, ?)",
      )
      .run(
        "idempotency-analysis-3",
        "Another request",
        '{"candidates":[]}',
        "2026-12-10T00:00:00.000Z",
        "idempotency-user-1",
      );

    const insertIdempotencyRecord = database.prepare(
      `INSERT INTO analysis_idempotency_records
         (user_id, key_hash, request_fingerprint, analysis_id, created_at)
       VALUES (?, ?, ?, ?, ?)`,
    );
    const keyHash = "a".repeat(64);
    insertIdempotencyRecord.run(
      "idempotency-user-1",
      keyHash,
      "b".repeat(64),
      "idempotency-analysis-1",
      "2026-12-10T00:00:00.000Z",
    );
    insertIdempotencyRecord.run(
      "idempotency-user-2",
      keyHash,
      "c".repeat(64),
      "idempotency-analysis-2",
      "2026-12-10T00:00:00.000Z",
    );

    assert.throws(
      () =>
        insertIdempotencyRecord.run(
          "idempotency-user-1",
          keyHash,
          "d".repeat(64),
          "idempotency-analysis-3",
          "2026-12-10T00:00:00.000Z",
        ),
      /UNIQUE constraint failed/,
    );
    assert.equal(
      database
        .prepare(
          "SELECT COUNT(*) AS count FROM analysis_idempotency_records WHERE key_hash = ?",
        )
        .get(keyHash).count,
      2,
    );
    migrateDatabase(database);
    assert.equal(
      database
        .prepare("SELECT COUNT(*) AS count FROM schema_migrations WHERE version = 10")
        .get().count,
      1,
    );
    assert.deepEqual(database.prepare("PRAGMA foreign_key_check").all(), []);
  } finally {
    database.close();
  }
});

test("migration 11 adds rate-limit storage without changing existing records", () => {
  const directory = mkdtempSync(join(tmpdir(), "briefready-rate-limit-migration-"));
  const databasePath = join(directory, "briefready.sqlite");
  let repository;

  try {
    const versionTenDatabase = new DatabaseSync(databasePath);
    migrateDatabase(versionTenDatabase);
    insertUser(
      versionTenDatabase,
      "rate-limit-user",
      "rate-limit@example.test",
      "$argon2id$v=19$m=65536,t=3,p=4$salt$hash",
    );
    versionTenDatabase
      .prepare(
        "INSERT INTO analyses (id, input_text, extraction_json, created_at, user_id) VALUES (?, ?, ?, ?, ?)",
      )
      .run(
        "preserved-rate-limit-analysis",
        "Customers can view bakery products.",
        '{"candidates":[]}',
        "2026-12-10T00:00:00.000Z",
        "rate-limit-user",
      );
    versionTenDatabase
      .prepare(
        "INSERT INTO analysis_review_items (analysis_id, temporary_id, status, edited_description) VALUES (?, ?, ?, ?)",
      )
      .run(
        "preserved-rate-limit-analysis",
        "candidate-1",
        "accepted",
        null,
      );
    versionTenDatabase
      .prepare(
        `INSERT INTO analysis_idempotency_records
           (user_id, key_hash, request_fingerprint, analysis_id, created_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(
        "rate-limit-user",
        "a".repeat(64),
        "b".repeat(64),
        "preserved-rate-limit-analysis",
        "2026-12-10T00:00:00.000Z",
      );
    versionTenDatabase.exec(`
      DROP TABLE analysis_idempotency_claims;
      DROP TABLE analysis_rate_limit_counters;
      DELETE FROM schema_migrations WHERE version = 11;
    `);
    versionTenDatabase.close();

    repository = new AnalysisRepository(databasePath);
    const database = new DatabaseSync(databasePath, { readOnly: true });
    const versions = database
      .prepare("SELECT version FROM schema_migrations ORDER BY version")
      .all()
      .map((row) => row.version);
    const analysis = database
      .prepare("SELECT id, user_id FROM analyses WHERE id = ?")
      .get("preserved-rate-limit-analysis");
    const review = database
      .prepare(
        "SELECT status FROM analysis_review_items WHERE analysis_id = ? AND temporary_id = ?",
      )
      .get("preserved-rate-limit-analysis", "candidate-1");
    const idempotency = database
      .prepare(
        "SELECT analysis_id FROM analysis_idempotency_records WHERE user_id = ? AND key_hash = ?",
      )
      .get("rate-limit-user", "a".repeat(64));
    const newTables = database
      .prepare(
        "SELECT COUNT(*) AS count FROM sqlite_master WHERE type = 'table' AND name IN ('analysis_rate_limit_counters', 'analysis_idempotency_claims')",
      )
      .get().count;
    database.close();

    assert.deepEqual(versions, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    assert.equal(analysis.id, "preserved-rate-limit-analysis");
    assert.equal(analysis.user_id, "rate-limit-user");
    assert.equal(review.status, "accepted");
    assert.equal(idempotency.analysis_id, "preserved-rate-limit-analysis");
    assert.equal(newTables, 2);
  } finally {
    repository?.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("risk review tables enforce foreign keys, unique identities, and field checks", () => {
  const database = new DatabaseSync(":memory:");

  try {
    migrateDatabase(database);
    insertUser(
      database,
      "risk-owner",
      "risk-owner@example.test",
      "$argon2id$v=19$m=65536,t=3,p=4$salt$hash",
    );
    database
      .prepare(
        "INSERT INTO analyses (id, input_text, extraction_json, created_at, user_id) VALUES (?, ?, ?, ?, ?)",
      )
      .run(
        "risk-analysis",
        "Original request",
        '{"candidates":[]}',
        "2026-01-01T00:00:00.000Z",
        "risk-owner",
      );

    const review = {
      analysisId: "risk-analysis",
      riskFindingId: "risk-1",
      findingFingerprint: "a".repeat(64),
      status: "accepted",
      ownerNote: "Reviewed by the owner.",
      updatedByUserId: "risk-owner",
      updatedAt: "2026-01-02T00:00:00.000Z",
    };
    const insertReview = database.prepare(`
      INSERT INTO analysis_risk_finding_reviews
        (analysis_id, risk_finding_id, finding_fingerprint, status,
         owner_note, updated_by_user_id, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    const insertReviewRow = (overrides = {}) => {
      const row = { ...review, ...overrides };
      return insertReview.run(
        row.analysisId,
        row.riskFindingId,
        row.findingFingerprint,
        row.status,
        row.ownerNote,
        row.updatedByUserId,
        row.updatedAt,
      );
    };

    insertReviewRow();
    assert.throws(() => insertReviewRow(), /UNIQUE constraint failed/);
    assert.throws(
      () => insertReviewRow({ analysisId: "missing-analysis", riskFindingId: "risk-2" }),
      /FOREIGN KEY constraint failed/,
    );
    assert.throws(
      () => insertReviewRow({ riskFindingId: "   " }),
      /CHECK constraint failed/,
    );
    assert.throws(
      () => insertReviewRow({ riskFindingId: "r".repeat(65) }),
      /CHECK constraint failed/,
    );
    assert.throws(
      () => insertReviewRow({ findingFingerprint: "A".repeat(64) }),
      /CHECK constraint failed/,
    );
    assert.throws(
      () => insertReviewRow({ status: "pending" }),
      /CHECK constraint failed/,
    );
    assert.throws(
      () => insertReviewRow({ ownerNote: "x".repeat(2001) }),
      /CHECK constraint failed/,
    );
    assert.throws(
      () => insertReviewRow({ ownerNote: "  " }),
      /CHECK constraint failed/,
    );
    assert.throws(
      () =>
        insertReviewRow({
          riskFindingId: "risk-missing-actor",
          updatedByUserId: "missing-user",
        }),
      /FOREIGN KEY constraint failed/,
    );
    assert.throws(
      () =>
        insertReviewRow({
          riskFindingId: "risk-invalid-time",
          updatedAt: "not-a-date",
        }),
      /CHECK constraint failed/,
    );

    const event = {
      id: "risk-event-1",
      analysisId: review.analysisId,
      riskFindingId: review.riskFindingId,
      findingFingerprint: review.findingFingerprint,
      actorUserId: "risk-owner",
      occurredAt: "2026-01-02T00:00:00.000Z",
      beforeStatus: null,
      afterStatus: "accepted",
      beforeOwnerNote: null,
      afterOwnerNote: review.ownerNote,
    };
    const insertEvent = database.prepare(`
      INSERT INTO analysis_risk_finding_review_events
        (id, analysis_id, risk_finding_id, finding_fingerprint, actor_user_id,
         occurred_at, before_status, after_status, before_owner_note, after_owner_note)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insertEventRow = (overrides = {}) => {
      const row = { ...event, ...overrides };
      return insertEvent.run(
        row.id,
        row.analysisId,
        row.riskFindingId,
        row.findingFingerprint,
        row.actorUserId,
        row.occurredAt,
        row.beforeStatus,
        row.afterStatus,
        row.beforeOwnerNote,
        row.afterOwnerNote,
      );
    };

    insertEventRow();
    assert.throws(
      () => insertEventRow({ id: "missing-review-event", riskFindingId: "missing-risk" }),
      /FOREIGN KEY constraint failed/,
    );
    assert.throws(
      () => insertEventRow({ id: "invalid-event-status", afterStatus: "pending" }),
      /CHECK constraint failed/,
    );
    assert.throws(
      () =>
        insertEventRow({
          id: "invalid-initial-note",
          beforeOwnerNote: "Cannot have a previous note without a previous decision.",
        }),
      /CHECK constraint failed/,
    );
    assert.throws(
      () =>
        database
          .prepare(
            "UPDATE analysis_risk_finding_review_events SET after_status = 'rejected' WHERE id = ?",
          )
          .run(event.id),
      /append-only/,
    );
    assert.throws(
      () =>
        database
          .prepare(
            "DELETE FROM analysis_risk_finding_review_events WHERE id = ?",
          )
          .run(event.id),
      /append-only/,
    );
    assert.deepEqual(database.prepare("PRAGMA foreign_key_check").all(), []);

    database
      .prepare("DELETE FROM analyses WHERE id = ?")
      .run(review.analysisId);
    assert.equal(
      database
        .prepare("SELECT COUNT(*) AS count FROM analysis_risk_finding_review_events")
        .get().count,
      0,
    );
  } finally {
    database.close();
  }
});

test("migration 9 preserves existing users, analyses, review events, and extraction JSON", () => {
  const database = new DatabaseSync(":memory:");

  try {
    migrateDatabase(database);
    database.exec(`
      DROP TRIGGER analysis_risk_finding_review_events_no_update;
      DROP TRIGGER analysis_risk_finding_review_events_no_delete;
      DROP TABLE analysis_risk_finding_review_events;
      DROP TABLE analysis_risk_finding_reviews;
      DELETE FROM schema_migrations WHERE version = 9;
    `);

    insertUser(
      database,
      "preserved-user",
      "preserved@example.test",
      "$argon2id$v=19$m=65536,t=3,p=4$salt$hash",
    );
    const extractionJson = '{ "candidates": [], "legacy": true }';
    database
      .prepare(
        "INSERT INTO analyses (id, input_text, extraction_json, created_at, user_id) VALUES (?, ?, ?, ?, ?)",
      )
      .run(
        "preserved-analysis",
        "Existing request",
        extractionJson,
        "2026-02-01T00:00:00.000Z",
        "preserved-user",
      );
    database
      .prepare(
        `INSERT INTO analysis_review_events
           (id, analysis_id, candidate_temporary_id, actor_user_id, occurred_at,
            event_type, before_status, after_status, before_description, after_description)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        "preserved-review-event",
        "preserved-analysis",
        "candidate-1",
        "preserved-user",
        "2026-02-02T00:00:00.000Z",
        "status_changed",
        "pending",
        "accepted",
        null,
        null,
      );

    const before = {
      users: database.prepare("SELECT * FROM users").all(),
      analyses: database.prepare("SELECT * FROM analyses").all(),
      reviewEvents: database
        .prepare("SELECT * FROM analysis_review_events")
        .all(),
    };

    migrateDatabase(database);

    const after = {
      users: database.prepare("SELECT * FROM users").all(),
      analyses: database.prepare("SELECT * FROM analyses").all(),
      reviewEvents: database
        .prepare("SELECT * FROM analysis_review_events")
        .all(),
    };
    assert.deepEqual(after, before);
    assert.equal(after.analyses[0].extraction_json, extractionJson);
    assert.equal(
      database
        .prepare("SELECT COUNT(*) AS count FROM schema_migrations WHERE version = 9")
        .get().count,
      1,
    );
  } finally {
    database.close();
  }
});

test("migration 9 rolls back all schema changes when migration recording fails", () => {
  const database = new DatabaseSync(":memory:");

  try {
    migrateDatabase(database);
    database.exec(`
      DROP TRIGGER analysis_risk_finding_review_events_no_update;
      DROP TRIGGER analysis_risk_finding_review_events_no_delete;
      DROP TABLE analysis_risk_finding_review_events;
      DROP TABLE analysis_risk_finding_reviews;
      DROP TABLE analysis_idempotency_claims;
      DROP TABLE analysis_rate_limit_counters;
      DROP TABLE analysis_idempotency_records;
      ALTER TABLE analysis_review_items DROP COLUMN review_note;
      DROP TABLE analysis_review_events;
      CREATE TABLE analysis_review_events (
        id TEXT PRIMARY KEY NOT NULL,
        analysis_id TEXT NOT NULL REFERENCES analyses(id) ON DELETE CASCADE,
        candidate_temporary_id TEXT NOT NULL
          CHECK (length(candidate_temporary_id) BETWEEN 1 AND 64),
        actor_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        occurred_at TEXT NOT NULL CHECK (julianday(occurred_at) IS NOT NULL),
        event_type TEXT NOT NULL
          CHECK (event_type IN (
            'status_changed',
            'description_edited',
            'status_and_description_changed'
          )),
        before_status TEXT NOT NULL
          CHECK (before_status IN ('pending', 'accepted', 'rejected')),
        after_status TEXT NOT NULL
          CHECK (after_status IN ('pending', 'accepted', 'rejected')),
        before_description TEXT,
        after_description TEXT
      );
      DELETE FROM schema_migrations WHERE version = 11;
      DELETE FROM schema_migrations WHERE version = 12;
      DELETE FROM schema_migrations WHERE version = 9;
      DELETE FROM schema_migrations WHERE version = 10;
      CREATE TRIGGER fail_risk_review_migration_record
        BEFORE INSERT ON schema_migrations
        WHEN NEW.version = 9
      BEGIN
        SELECT RAISE(ABORT, 'forced migration recording failure');
      END;
    `);

    assert.throws(
      () => migrateDatabase(database),
      /forced migration recording failure/,
    );
    assert.equal(
      database
        .prepare(
          "SELECT COUNT(*) AS count FROM schema_migrations WHERE version = 9",
        )
        .get().count,
      0,
    );
    assert.equal(
      database
        .prepare(
          "SELECT COUNT(*) AS count FROM sqlite_master WHERE type = 'table' AND name IN ('analysis_risk_finding_reviews', 'analysis_risk_finding_review_events')",
        )
        .get().count,
      0,
    );
    assert.equal(
      database.prepare("SELECT COUNT(*) AS count FROM schema_migrations").get()
        .count,
      8,
    );
  } finally {
    database.close();
  }
});

test("migration 8 adds persistent reset rate limits without changing version 7 user data", () => {
  const directory = mkdtempSync(join(tmpdir(), "briefready-reset-rate-migration-"));
  const databasePath = join(directory, "briefready.sqlite");
  let repository;

  try {
    const versionSevenDatabase = new DatabaseSync(databasePath);
    migrateDatabase(versionSevenDatabase);
    insertUser(
      versionSevenDatabase,
      "reset-user",
      "reset@example.test",
      "$argon2id$v=19$m=65536,t=3,p=1$salt$hash",
    );
    versionSevenDatabase
      .prepare(
        "INSERT INTO sessions (session_token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)",
      )
      .run(
        "a".repeat(64),
        "reset-user",
        "2099-01-01T00:00:00.000Z",
        "2026-01-01T00:00:00.000Z",
      );
    versionSevenDatabase
      .prepare(
        "INSERT INTO analyses (id, input_text, extraction_json, created_at, user_id) VALUES (?, ?, ?, ?, ?)",
      )
      .run(
        "preserved-analysis",
        "Existing client request",
        '{"candidates":[]}',
        "2026-01-01T00:00:00.000Z",
        "reset-user",
      );
    versionSevenDatabase
      .prepare(
        "INSERT INTO password_reset_tokens (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)",
      )
      .run(
        "b".repeat(64),
        "reset-user",
        "2099-01-01T00:20:00.000Z",
        "2099-01-01T00:00:00.000Z",
      );
    versionSevenDatabase.exec(`
      DROP TABLE analysis_risk_finding_review_events;
      DROP TABLE analysis_risk_finding_reviews;
      DROP TABLE analysis_idempotency_records;
      DELETE FROM schema_migrations WHERE version = 10;
      DELETE FROM schema_migrations WHERE version = 9;
      DROP TABLE password_reset_rate_limits;
      DELETE FROM schema_migrations WHERE version = 8;
    `);
    versionSevenDatabase.close();

    repository = new AuthRepository(databasePath);
    const upgradedDatabase = new DatabaseSync(databasePath, {
      readOnly: true,
    });
    const versions = upgradedDatabase
      .prepare("SELECT version FROM schema_migrations ORDER BY version")
      .all()
      .map((row) => row.version);
    const preservedRows = {
      users: upgradedDatabase.prepare("SELECT * FROM users").all(),
      sessions: upgradedDatabase.prepare("SELECT * FROM sessions").all(),
      analyses: upgradedDatabase.prepare("SELECT * FROM analyses").all(),
      resetTokens: upgradedDatabase
        .prepare("SELECT * FROM password_reset_tokens")
        .all(),
    };
    const rateLimitTableCount = upgradedDatabase
      .prepare(
        "SELECT COUNT(*) AS count FROM sqlite_master WHERE type = 'table' AND name = 'password_reset_rate_limits'",
      )
      .get().count;
    upgradedDatabase.close();

    assert.deepEqual(versions, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    assert.equal(preservedRows.users.length, 1);
    assert.equal(preservedRows.sessions.length, 1);
    assert.equal(preservedRows.analyses[0].id, "preserved-analysis");
    assert.equal(preservedRows.resetTokens[0].token_hash, "b".repeat(64));
    assert.equal(rateLimitTableCount, 1);
  } finally {
    repository?.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("owner-scoped analysis queries do not return legacy or another user's records", () => {
  const directory = mkdtempSync(join(tmpdir(), "briefready-owner-scope-"));
  const databasePath = join(directory, "briefready.sqlite");
  let repository;

  try {
    repository = new AnalysisRepository(databasePath);
    const database = new DatabaseSync(databasePath);
    database.exec("PRAGMA foreign_keys = ON");
    insertUser(
      database,
      "user-1",
      "owner@example.test",
      "$argon2id$v=19$m=65536,t=3,p=4$owner-salt$owner-test-hash",
    );
    insertUser(
      database,
      "user-2",
      "other@example.test",
      "$argon2id$v=19$m=65536,t=3,p=4$other-salt$other-test-hash",
    );
    database.close();

    const inputText = "Customers can view bakery products.";
    const extraction = { candidates: [createCandidate(inputText)] };
    const legacy = repository.saveAnalysis(inputText, extraction);
    const owned = repository.saveAnalysis(inputText, extraction, "user-1");
    assert.throws(
      () => repository.saveAnalysis(inputText, extraction, "missing-user"),
      /FOREIGN KEY constraint failed/,
    );

    assert.equal(repository.getLatest()?.id, owned.id);
    assert.equal(repository.getLatestForUser("user-1")?.id, owned.id);
    assert.equal(repository.getLatestForUser("user-2"), null);
    assert.equal(repository.getByIdForUser(legacy.id, "user-1"), null);
    assert.equal(repository.getByIdForUser(owned.id, "user-2"), null);
    assert.equal(repository.getByIdForUser(owned.id, "user-1")?.id, owned.id);
    assert.equal(
      repository.updateReviewItemsForUser(owned.id, "user-2", [
        {
          temporaryId: "candidate-1",
          status: "accepted",
          editedDescription: null,
        },
      ], owned.reviewRevision),
      null,
    );
  } finally {
    repository?.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("inactive session cleanup deletes expired and revoked sessions but preserves active sessions", async () => {
  const directory = mkdtempSync(join(tmpdir(), "briefready-session-cleanup-"));
  const databasePath = join(directory, "briefready.sqlite");
  let repository;

  try {
    repository = new AuthRepository(databasePath);
    const passwordHash = await argon2.hash("test-only-password", {
      type: argon2.argon2id,
      memoryCost: 8_192,
      timeCost: 1,
      parallelism: 1,
    });
    const user = repository.createUser(
      "session-cleanup-user",
      "session-cleanup@example.test",
      passwordHash,
      "2026-01-01T00:00:00.000Z",
    );
    assert.ok(user);

    const expiredHash = "1".repeat(64);
    const revokedHash = "2".repeat(64);
    const activeHash = "3".repeat(64);
    repository.createSession(
      expiredHash,
      user.id,
      "2026-01-01T00:00:00.000Z",
      "2026-02-01T00:00:00.000Z",
    );
    repository.createSession(
      revokedHash,
      user.id,
      "2026-01-01T00:00:00.000Z",
      "2027-01-01T00:00:00.000Z",
    );
    repository.createSession(
      activeHash,
      user.id,
      "2026-12-01T00:00:00.000Z",
      "2027-01-01T00:00:00.000Z",
    );
    repository.revokeSession(revokedHash, "2026-12-10T00:00:00.000Z");

    const removed = repository.cleanupInactiveSessions(
      "2026-12-11T00:00:00.000Z",
    );

    assert.equal(removed, 2);
    assert.equal(
      repository.getActiveSessionUser(activeHash, "2026-12-11T00:00:00.000Z")
        ?.id,
      user.id,
    );
    assert.equal(
      repository.getActiveSessionUser(expiredHash, "2026-12-11T00:00:00.000Z"),
      null,
    );
    assert.equal(
      repository.getActiveSessionUser(revokedHash, "2026-12-11T00:00:00.000Z"),
      null,
    );

    const database = new DatabaseSync(databasePath, { readOnly: true });
    const remaining = database
      .prepare("SELECT session_token_hash FROM sessions")
      .all()
      .map((row) => row.session_token_hash);
    database.close();
    assert.deepEqual(remaining, [activeHash]);
  } finally {
    repository?.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
