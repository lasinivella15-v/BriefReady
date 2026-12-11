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
    assert.deepEqual(migrations, [1, 2, 3, 4, 5, 6, 7, 8]);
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

    assert.deepEqual(versions, [1, 2, 3, 4, 5, 6, 7, 8]);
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
      ]),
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
