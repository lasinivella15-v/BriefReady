import type { DatabaseSync, SQLOutputValue } from "node:sqlite";

interface Migration {
  version: number;
  name: string;
  up: (database: DatabaseSync) => void;
}

function tableHasColumn(
  database: DatabaseSync,
  tableName: string,
  columnName: string,
): boolean {
  const columns = database
    .prepare(`PRAGMA table_info(${tableName})`)
    .all() as Array<Record<string, SQLOutputValue>>;
  return columns.some((column) => column.name === columnName);
}

function assertForeignKeyIntegrity(database: DatabaseSync): void {
  const violations = database
    .prepare("PRAGMA foreign_key_check")
    .all() as Array<Record<string, SQLOutputValue>>;
  if (violations.length > 0) {
    throw new Error(
      `SQLite foreign-key check found ${violations.length} violation(s).`,
    );
  }
}

const migrations: Migration[] = [
  {
    version: 1,
    name: "create-analysis-storage",
    up(database) {
      database.exec(`
        CREATE TABLE IF NOT EXISTS analyses (
          id TEXT PRIMARY KEY NOT NULL,
          input_text TEXT NOT NULL,
          extraction_json TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS analyses_created_at_idx
          ON analyses (created_at DESC);
        CREATE TABLE IF NOT EXISTS analysis_review_items (
          analysis_id TEXT NOT NULL REFERENCES analyses(id) ON DELETE CASCADE,
          temporary_id TEXT NOT NULL,
          status TEXT NOT NULL CHECK (status IN ('pending', 'accepted', 'rejected')),
          edited_description TEXT
            CHECK (
              edited_description IS NULL OR
              (length(edited_description) <= 500 AND length(trim(edited_description)) > 0)
            ),
          PRIMARY KEY (analysis_id, temporary_id)
        );
      `);
    },
  },
  {
    version: 2,
    name: "add-user-authentication-schema",
    up(database) {
      database.exec(`
        CREATE TABLE IF NOT EXISTS users (
          id TEXT PRIMARY KEY NOT NULL,
          email TEXT NOT NULL COLLATE NOCASE UNIQUE
            CHECK (length(trim(email)) BETWEEN 3 AND 320),
          password_hash TEXT NOT NULL
            CHECK (password_hash GLOB '$argon2id$*'),
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS sessions (
          session_token_hash TEXT PRIMARY KEY NOT NULL
            CHECK (
              length(session_token_hash) = 64 AND
              session_token_hash NOT GLOB '*[^0-9a-f]*'
            ),
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          expires_at TEXT NOT NULL CHECK (julianday(expires_at) IS NOT NULL),
          created_at TEXT NOT NULL,
          revoked_at TEXT
        );
        CREATE INDEX IF NOT EXISTS sessions_user_id_idx
          ON sessions (user_id);
        CREATE INDEX IF NOT EXISTS sessions_expires_at_idx
          ON sessions (expires_at);
      `);

      if (!tableHasColumn(database, "analyses", "user_id")) {
        database.exec(`
          ALTER TABLE analyses
          ADD COLUMN user_id TEXT REFERENCES users(id) ON DELETE RESTRICT;
        `);
      }

      database.exec(`
        CREATE INDEX IF NOT EXISTS analyses_user_created_at_idx
          ON analyses (user_id, created_at DESC);
      `);
    },
  },
  {
    version: 3,
    name: "add-deliverable-checklist-storage",
    up(database) {
      database.exec(`
        CREATE TABLE IF NOT EXISTS analysis_deliverable_checklist_items (
          analysis_id TEXT NOT NULL REFERENCES analyses(id) ON DELETE CASCADE,
          deliverable_id TEXT NOT NULL
            CHECK (length(deliverable_id) BETWEEN 1 AND 64),
          checklist_state TEXT NOT NULL
            CHECK (checklist_state IN ('pending', 'complete')),
          PRIMARY KEY (analysis_id, deliverable_id)
        );
      `);
    },
  },
  {
    version: 4,
    name: "add-analysis-review-history",
    up(database) {
      database.exec(`
        CREATE TABLE IF NOT EXISTS analysis_review_events (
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
        CREATE INDEX IF NOT EXISTS analysis_review_events_analysis_candidate_idx
          ON analysis_review_events (analysis_id, candidate_temporary_id, occurred_at);
      `);
    },
  },
  {
    version: 5,
    name: "add-client-collaboration",
    up(database) {
      database.exec(`
        CREATE TABLE IF NOT EXISTS analysis_client_invitations (
          id TEXT PRIMARY KEY NOT NULL,
          analysis_id TEXT NOT NULL REFERENCES analyses(id) ON DELETE CASCADE,
          created_by_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
          token_hash TEXT NOT NULL UNIQUE
            CHECK (
              length(token_hash) = 64
              AND token_hash NOT GLOB '*[^0-9a-f]*'
            ),
          invited_email TEXT
            CHECK (
              invited_email IS NULL
              OR length(trim(invited_email)) BETWEEN 3 AND 320
            ),
          expires_at TEXT NOT NULL CHECK (julianday(expires_at) IS NOT NULL),
          revoked_at TEXT,
          created_at TEXT NOT NULL CHECK (julianday(created_at) IS NOT NULL)
        );
        CREATE INDEX IF NOT EXISTS analysis_client_invitations_analysis_idx
          ON analysis_client_invitations (analysis_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS analysis_client_invitations_hash_idx
          ON analysis_client_invitations (token_hash);

        CREATE TABLE IF NOT EXISTS analysis_clarification_responses (
          id TEXT PRIMARY KEY NOT NULL,
          analysis_id TEXT NOT NULL REFERENCES analyses(id) ON DELETE CASCADE,
          invitation_id TEXT NOT NULL
            REFERENCES analysis_client_invitations(id) ON DELETE CASCADE,
          clarification_id TEXT NOT NULL
            CHECK (length(clarification_id) BETWEEN 1 AND 64),
          answer_text TEXT NOT NULL
            CHECK (
              length(answer_text) <= 4000
              AND length(trim(answer_text)) > 0
            ),
          status TEXT NOT NULL
            CHECK (status IN (
              'submitted',
              'reviewed',
              'accepted',
              'requiring_clarification'
            )),
          owner_note TEXT
            CHECK (
              owner_note IS NULL
              OR (
                length(owner_note) <= 2000
                AND length(trim(owner_note)) > 0
              )
            ),
          submitted_at TEXT NOT NULL CHECK (julianday(submitted_at) IS NOT NULL),
          updated_at TEXT NOT NULL CHECK (julianday(updated_at) IS NOT NULL),
          UNIQUE (invitation_id, clarification_id)
        );
        CREATE INDEX IF NOT EXISTS analysis_clarification_responses_analysis_idx
          ON analysis_clarification_responses (analysis_id, submitted_at DESC);

        CREATE TABLE IF NOT EXISTS analysis_clarification_response_events (
          id TEXT PRIMARY KEY NOT NULL,
          response_id TEXT NOT NULL
            REFERENCES analysis_clarification_responses(id) ON DELETE CASCADE,
          actor_user_id TEXT,
          event_type TEXT NOT NULL
            CHECK (event_type IN ('submitted', 'resubmitted', 'reviewed', 'accepted', 'requiring_clarification')),
          before_status TEXT,
          after_status TEXT NOT NULL
            CHECK (after_status IN (
              'submitted',
              'reviewed',
              'accepted',
              'requiring_clarification'
            )),
          note TEXT
            CHECK (
              note IS NULL
              OR (
                length(note) <= 2000
                AND length(trim(note)) > 0
              )
            ),
          occurred_at TEXT NOT NULL CHECK (julianday(occurred_at) IS NOT NULL)
        );
        CREATE INDEX IF NOT EXISTS clarification_response_events_response_idx
          ON analysis_clarification_response_events (response_id, occurred_at);
      `);
    },
  },
  {
    version: 6,
    name: "add-user-notifications",
    up(database) {
      database.exec(`
        CREATE TABLE IF NOT EXISTS notifications (
          id TEXT PRIMARY KEY NOT NULL,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          type TEXT NOT NULL CHECK (type IN (
            'analysis_completed',
            'client_answer_submitted',
            'collaboration_status_changed'
          )),
          title TEXT NOT NULL
            CHECK (length(trim(title)) BETWEEN 1 AND 120),
          message TEXT NOT NULL
            CHECK (length(trim(message)) BETWEEN 1 AND 500),
          analysis_id TEXT REFERENCES analyses(id) ON DELETE CASCADE,
          response_id TEXT
            REFERENCES analysis_clarification_responses(id) ON DELETE CASCADE,
          dedupe_key TEXT NOT NULL
            CHECK (length(trim(dedupe_key)) BETWEEN 1 AND 200),
          read_at TEXT CHECK (read_at IS NULL OR julianday(read_at) IS NOT NULL),
          created_at TEXT NOT NULL CHECK (julianday(created_at) IS NOT NULL),
          UNIQUE (user_id, dedupe_key)
        );
        CREATE INDEX IF NOT EXISTS notifications_user_created_idx
          ON notifications (user_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS notifications_user_unread_idx
          ON notifications (user_id, read_at, created_at DESC);
      `);
    },
  },
  {
    version: 7,
    name: "add-password-reset-tokens",
    up(database) {
      database.exec(`
        CREATE TABLE IF NOT EXISTS password_reset_tokens (
          token_hash TEXT PRIMARY KEY NOT NULL
            CHECK (
              length(token_hash) = 64 AND
              token_hash NOT GLOB '*[^0-9a-f]*'
            ),
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          expires_at TEXT NOT NULL CHECK (julianday(expires_at) IS NOT NULL),
          created_at TEXT NOT NULL CHECK (julianday(created_at) IS NOT NULL),
          used_at TEXT CHECK (used_at IS NULL OR julianday(used_at) IS NOT NULL)
        );
        CREATE INDEX IF NOT EXISTS password_reset_tokens_user_idx
          ON password_reset_tokens (user_id, expires_at);
        CREATE INDEX IF NOT EXISTS password_reset_tokens_expiry_idx
          ON password_reset_tokens (expires_at);
      `);
    },
  },
  {
    version: 8,
    name: "add-password-reset-rate-limits",
    up(database) {
      database.exec(`
        CREATE TABLE IF NOT EXISTS password_reset_rate_limits (
          key_hash TEXT PRIMARY KEY NOT NULL
            CHECK (
              length(key_hash) = 64 AND
              key_hash NOT GLOB '*[^0-9a-f]*'
            ),
          request_count INTEGER NOT NULL CHECK (request_count > 0),
          reset_at TEXT NOT NULL CHECK (julianday(reset_at) IS NOT NULL)
        );
        CREATE INDEX IF NOT EXISTS password_reset_rate_limits_reset_idx
          ON password_reset_rate_limits (reset_at);
      `);
    },
  },
  {
    version: 9,
    name: "add-risk-finding-review-tracking",
    up(database) {
      database.exec(`
        CREATE TABLE IF NOT EXISTS analysis_risk_finding_reviews (
          analysis_id TEXT NOT NULL
            REFERENCES analyses(id) ON DELETE CASCADE,
          risk_finding_id TEXT NOT NULL
            CHECK (
              length(risk_finding_id) BETWEEN 1 AND 64
              AND length(trim(risk_finding_id)) > 0
            ),
          finding_fingerprint TEXT NOT NULL
            CHECK (
              length(finding_fingerprint) = 64
              AND finding_fingerprint NOT GLOB '*[^0-9a-f]*'
            ),
          status TEXT NOT NULL
            CHECK (status IN ('accepted', 'rejected', 'needs_clarification')),
          owner_note TEXT
            CHECK (
              owner_note IS NULL
              OR (
                length(owner_note) <= 2000
                AND length(trim(owner_note)) > 0
              )
            ),
          updated_by_user_id TEXT NOT NULL
            REFERENCES users(id) ON DELETE RESTRICT,
          updated_at TEXT NOT NULL
            CHECK (julianday(updated_at) IS NOT NULL),
          PRIMARY KEY (analysis_id, risk_finding_id)
        );

        CREATE TABLE IF NOT EXISTS analysis_risk_finding_review_events (
          id TEXT PRIMARY KEY NOT NULL,
          analysis_id TEXT NOT NULL,
          risk_finding_id TEXT NOT NULL
            CHECK (
              length(risk_finding_id) BETWEEN 1 AND 64
              AND length(trim(risk_finding_id)) > 0
            ),
          finding_fingerprint TEXT NOT NULL
            CHECK (
              length(finding_fingerprint) = 64
              AND finding_fingerprint NOT GLOB '*[^0-9a-f]*'
            ),
          actor_user_id TEXT NOT NULL
            REFERENCES users(id) ON DELETE RESTRICT,
          occurred_at TEXT NOT NULL
            CHECK (julianday(occurred_at) IS NOT NULL),
          before_status TEXT
            CHECK (
              before_status IS NULL
              OR before_status IN ('accepted', 'rejected', 'needs_clarification')
            ),
          after_status TEXT NOT NULL
            CHECK (after_status IN ('accepted', 'rejected', 'needs_clarification')),
          before_owner_note TEXT
            CHECK (
              before_owner_note IS NULL
              OR (
                length(before_owner_note) <= 2000
                AND length(trim(before_owner_note)) > 0
              )
            ),
          after_owner_note TEXT
            CHECK (
              after_owner_note IS NULL
              OR (
                length(after_owner_note) <= 2000
                AND length(trim(after_owner_note)) > 0
              )
            ),
          CHECK (before_status IS NOT NULL OR before_owner_note IS NULL),
          FOREIGN KEY (analysis_id, risk_finding_id)
            REFERENCES analysis_risk_finding_reviews(analysis_id, risk_finding_id)
            ON DELETE CASCADE
        );

        CREATE TRIGGER IF NOT EXISTS analysis_risk_finding_review_events_no_update
          BEFORE UPDATE ON analysis_risk_finding_review_events
        BEGIN
          SELECT RAISE(ABORT, 'risk-finding review events are append-only');
        END;

        CREATE TRIGGER IF NOT EXISTS analysis_risk_finding_review_events_no_delete
          BEFORE DELETE ON analysis_risk_finding_review_events
          WHEN EXISTS (
            SELECT 1 FROM analyses WHERE id = OLD.analysis_id
          )
        BEGIN
          SELECT RAISE(ABORT, 'risk-finding review events are append-only');
        END;

        CREATE INDEX IF NOT EXISTS analysis_risk_finding_review_events_history_idx
          ON analysis_risk_finding_review_events
             (analysis_id, risk_finding_id, occurred_at, id);
      `);
    },
  },
  {
    version: 10,
    name: "add-analysis-idempotency-records",
    up(database) {
      database.exec(`
        CREATE TABLE analysis_idempotency_records (
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          key_hash TEXT NOT NULL
            CHECK (
              length(key_hash) = 64
              AND key_hash NOT GLOB '*[^0-9a-f]*'
            ),
          request_fingerprint TEXT NOT NULL
            CHECK (
              length(request_fingerprint) = 64
              AND request_fingerprint NOT GLOB '*[^0-9a-f]*'
            ),
          analysis_id TEXT NOT NULL UNIQUE
            REFERENCES analyses(id) ON DELETE CASCADE,
          created_at TEXT NOT NULL CHECK (julianday(created_at) IS NOT NULL),
          PRIMARY KEY (user_id, key_hash)
        );
      `);
    },
  },
  {
    version: 11,
    name: "add-analysis-rate-limits",
    up(database) {
      database.exec(`
        CREATE TABLE analysis_rate_limit_counters (
          user_id TEXT PRIMARY KEY NOT NULL
            REFERENCES users(id) ON DELETE CASCADE,
          window_start INTEGER NOT NULL CHECK (window_start >= 0),
          request_count INTEGER NOT NULL CHECK (request_count > 0)
        );

        CREATE TABLE analysis_idempotency_claims (
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          key_hash TEXT NOT NULL
            CHECK (
              length(key_hash) = 64
              AND key_hash NOT GLOB '*[^0-9a-f]*'
            ),
          request_fingerprint TEXT NOT NULL
            CHECK (
              length(request_fingerprint) = 64
              AND request_fingerprint NOT GLOB '*[^0-9a-f]*'
            ),
          owner_token TEXT NOT NULL UNIQUE,
          lease_expires_at INTEGER NOT NULL CHECK (lease_expires_at >= 0),
          PRIMARY KEY (user_id, key_hash)
        );
        CREATE INDEX analysis_idempotency_claims_expiry_idx
          ON analysis_idempotency_claims (lease_expires_at);
      `);
    },
  },
  {
    version: 12,
    name: "add-candidate-review-notes",
    up(database) {
      database.exec(`
        ALTER TABLE analysis_review_items
        ADD COLUMN review_note TEXT
          CHECK (
            review_note IS NULL
            OR (
              length(review_note) <= 2000
              AND length(trim(review_note)) > 0
            )
          );

        CREATE TABLE analysis_review_events_v12 (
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
              'review_note_updated',
              'status_and_description_changed',
              'status_and_review_note_changed',
              'description_and_review_note_changed',
              'status_description_and_review_note_changed'
            )),
          before_status TEXT NOT NULL
            CHECK (before_status IN ('pending', 'accepted', 'rejected')),
          after_status TEXT NOT NULL
            CHECK (after_status IN ('pending', 'accepted', 'rejected')),
          before_description TEXT,
          after_description TEXT,
          before_review_note TEXT
            CHECK (
              before_review_note IS NULL
              OR (
                length(before_review_note) <= 2000
                AND length(trim(before_review_note)) > 0
              )
            ),
          after_review_note TEXT
            CHECK (
              after_review_note IS NULL
              OR (
                length(after_review_note) <= 2000
                AND length(trim(after_review_note)) > 0
              )
            )
        );

        INSERT INTO analysis_review_events_v12
          (id, analysis_id, candidate_temporary_id, actor_user_id, occurred_at,
           event_type, before_status, after_status, before_description,
           after_description, before_review_note, after_review_note)
        SELECT id, analysis_id, candidate_temporary_id, actor_user_id, occurred_at,
               event_type, before_status, after_status, before_description,
               after_description, NULL, NULL
        FROM analysis_review_events;

        DROP TABLE analysis_review_events;
        ALTER TABLE analysis_review_events_v12 RENAME TO analysis_review_events;
        CREATE INDEX analysis_review_events_analysis_candidate_idx
          ON analysis_review_events
             (analysis_id, candidate_temporary_id, occurred_at);
      `);
    },
  },
];

export function migrateDatabase(database: DatabaseSync): void {
  database.exec("PRAGMA foreign_keys = ON");

  const foreignKeysSetting = database
    .prepare("PRAGMA foreign_keys")
    .get() as Record<string, SQLOutputValue> | undefined;
  if (foreignKeysSetting?.foreign_keys !== 1) {
    throw new Error("SQLite foreign-key enforcement could not be enabled.");
  }

  database.exec("PRAGMA busy_timeout = 5000");
  database.exec("PRAGMA journal_mode = WAL");
  database.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  const hasMigration = database.prepare(
    "SELECT 1 FROM schema_migrations WHERE version = ?",
  );
  const recordMigration = database.prepare(
    "INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)",
  );

  for (const migration of migrations) {
    database.exec("BEGIN IMMEDIATE");
    try {
      if (hasMigration.get(migration.version)) {
        database.exec("COMMIT");
        continue;
      }

      migration.up(database);
      assertForeignKeyIntegrity(database);
      recordMigration.run(
        migration.version,
        migration.name,
        new Date().toISOString(),
      );
      database.exec("COMMIT");
    } catch (error) {
      database.exec("ROLLBACK");
      throw error;
    }
  }

  assertForeignKeyIntegrity(database);
}
