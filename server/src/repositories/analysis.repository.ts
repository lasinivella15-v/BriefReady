import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";
import { migrateDatabase } from "./database-migrations.js";
import { createValidatedPersistedExtractionSchema } from "../schemas/extraction.schema.js";
import type {
  AnalysisHistoryPage,
  PersistedAnalysisResponse,
  PersistedReviewItem,
  ReviewEventType,
  ReviewHistoryResponse,
  ClientInvitationSummary,
  CreatedClientInvitation,
  ClarificationResponse,
  ClarificationResponseStatus,
  ClientPortalAnalysis,
  NotificationPage,
  NotificationType,
  UserNotification,
} from "../types/api.types.js";
import type { RequirementExtraction } from "../types/extraction.types.js";
import type { DeliverableChecklistState } from "../types/analysis-output.types.js";
import type { RiskFindingV1 } from "../types/quality-review.types.js";
import type {
  RiskFindingDecision,
  RiskFindingDecisionEvent,
  RiskFindingDecisionHistoryResponse,
  RiskFindingDecisionResponse,
  RiskFindingDecisionStatus,
} from "../types/risk-finding-review.types.js";

interface RiskFindingHistoryCursor {
  occurredAt: string;
  id: string;
}

export class IdempotencyKeyConflictError extends Error {
  constructor() {
    super("The idempotency key was already used for a different request.");
    this.name = "IdempotencyKeyConflictError";
  }
}

export class ReviewRevisionConflictError extends Error {
  constructor() {
    super("The analysis review has changed since it was loaded.");
    this.name = "ReviewRevisionConflictError";
  }
}

function calculateReviewRevision(reviewItems: PersistedReviewItem[]): string {
  const canonicalReviewItems = reviewItems
    .map((item) => ({
      temporaryId: item.temporaryId,
      status: item.status,
      editedDescription: item.editedDescription,
      reviewNote: item.reviewNote ?? null,
    }))
    .sort((left, right) =>
      left.temporaryId < right.temporaryId
        ? -1
        : left.temporaryId > right.temporaryId
          ? 1
          : 0,
    );

  return createHash("sha256")
    .update(JSON.stringify(canonicalReviewItems))
    .digest("hex");
}

export interface AnalysisRateLimitConfig {
  maxRequests: number;
  windowMs: number;
}

export const defaultAnalysisRateLimitConfig: AnalysisRateLimitConfig = {
  maxRequests: 5,
  windowMs: 15 * 60 * 1000,
};

const analysisIdempotencyClaimLeaseMs = 120_000;

export type AnalysisAdmission =
  | { kind: "replay"; analysis: PersistedAnalysisResponse }
  | { kind: "admitted"; claimToken: string | null }
  | { kind: "in_progress"; leaseExpiresAt: number }
  | { kind: "rate_limited"; retryAfterSeconds: number };

export type AnalysisIdempotencyClaimStatus =
  | { kind: "active"; leaseExpiresAt: number }
  | { kind: "missing" };

export class IdempotencyClaimLostError extends Error {
  constructor() {
    super("The analysis idempotency claim is no longer owned by this request.");
    this.name = "IdempotencyClaimLostError";
  }
}

interface SavedRiskFinding {
  finding: RiskFindingV1;
  fingerprint: string;
}

export class StaleRiskFindingReviewError extends Error {
  readonly code = "STALE_RISK_FINDING_REVIEW";

  constructor() {
    super("The risk finding no longer matches its saved review.");
    this.name = "StaleRiskFindingReviewError";
  }
}

export class InvalidRiskFindingHistoryQueryError extends Error {
  readonly code = "INVALID_RISK_FINDING_HISTORY_QUERY";

  constructor() {
    super("Risk finding history query is invalid.");
    this.name = "InvalidRiskFindingHistoryQueryError";
  }
}

function isReviewStatus(value: string): value is PersistedReviewItem["status"] {
  return value === "pending" || value === "accepted" || value === "rejected";
}

function isReviewEventType(value: string): value is ReviewEventType {
  return (
    value === "status_changed" ||
    value === "description_edited" ||
    value === "review_note_updated" ||
    value === "status_and_description_changed" ||
    value === "status_and_review_note_changed" ||
    value === "description_and_review_note_changed" ||
    value === "status_description_and_review_note_changed"
  );
}

function getReviewEventType(
  statusChanged: boolean,
  descriptionChanged: boolean,
  reviewNoteChanged: boolean,
): ReviewEventType {
  if (statusChanged && descriptionChanged && reviewNoteChanged) {
    return "status_description_and_review_note_changed";
  }
  if (statusChanged && descriptionChanged) {
    return "status_and_description_changed";
  }
  if (statusChanged && reviewNoteChanged) {
    return "status_and_review_note_changed";
  }
  if (descriptionChanged && reviewNoteChanged) {
    return "description_and_review_note_changed";
  }
  if (statusChanged) {
    return "status_changed";
  }
  if (descriptionChanged) {
    return "description_edited";
  }
  return "review_note_updated";
}

function hashInvitationToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}

function hashIdempotencyValue(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function isClarificationResponseStatus(
  value: string,
): value is ClarificationResponseStatus {
  return (
    value === "submitted" ||
    value === "reviewed" ||
    value === "accepted" ||
    value === "requiring_clarification"
  );
}

function isDeliverableChecklistState(
  value: string,
): value is DeliverableChecklistState {
  return value === "pending" || value === "complete";
}

function requireText(value: SQLOutputValue | undefined, field: string): string {
  if (typeof value !== "string") {
    throw new Error(`Stored analysis has an invalid ${field} value.`);
  }

  return value;
}

function requireInteger(value: SQLOutputValue | undefined, field: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) {
    throw new Error(`Stored analysis has an invalid ${field} value.`);
  }

  return value;
}

function requireNullableText(
  value: SQLOutputValue | undefined,
  field: string,
): string | null {
  if (value !== null && typeof value !== "string") {
    throw new Error(`Stored risk-finding review has an invalid ${field} value.`);
  }

  return value;
}

function nullableText(value: SQLOutputValue | undefined): string | null {
  return typeof value === "string" ? value : null;
}

function isRiskFindingDecisionStatus(
  value: string,
): value is RiskFindingDecisionStatus {
  return (
    value === "accepted" ||
    value === "rejected" ||
    value === "needs_clarification"
  );
}

function assertRiskFindingId(riskFindingId: string): void {
  if (
    riskFindingId.length < 1 ||
    riskFindingId.length > 64 ||
    riskFindingId.trim().length === 0
  ) {
    throw new Error("Risk finding ID is invalid.");
  }
}

function normalizeRiskFindingOwnerNote(
  ownerNote: string | null | undefined,
): string | null | undefined {
  if (ownerNote === null || ownerNote === undefined) {
    return ownerNote;
  }

  const normalized = ownerNote.trim();
  if (normalized.length === 0 || normalized.length > 2000) {
    throw new Error("Risk finding owner note is invalid.");
  }

  return normalized;
}

function fingerprintRiskFinding(finding: RiskFindingV1): string {
  const canonicalFinding = {
    id: finding.id,
    title: finding.title,
    explanation: finding.explanation,
    sourceReferences: finding.sourceReferences.map((reference) => ({
      quotation: reference.quotation,
      startPosition: reference.startPosition,
      endPosition: reference.endPosition,
    })),
    suggestedMitigations: [...finding.suggestedMitigations],
    origin: finding.origin,
    requiresHumanReview: finding.requiresHumanReview,
  };
  return createHash("sha256")
    .update(JSON.stringify(canonicalFinding))
    .digest("hex");
}

function encodeRiskFindingHistoryCursor(
  cursor: RiskFindingHistoryCursor,
): string {
  return Buffer.from(JSON.stringify(cursor)).toString("base64url");
}

function decodeRiskFindingHistoryCursor(
  value: string,
): RiskFindingHistoryCursor {
  if (value.length > 512) {
    throw new InvalidRiskFindingHistoryQueryError();
  }

  const bytes = Buffer.from(value, "base64url");
  if (bytes.length === 0 || bytes.toString("base64url") !== value) {
    throw new InvalidRiskFindingHistoryQueryError();
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(bytes.toString("utf8"));
  } catch {
    throw new InvalidRiskFindingHistoryQueryError();
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new InvalidRiskFindingHistoryQueryError();
  }
  const cursor = parsed as Record<string, unknown>;
  if (
    Object.keys(cursor).length !== 2 ||
    typeof cursor.occurredAt !== "string" ||
    typeof cursor.id !== "string" ||
    cursor.id.length < 1 ||
    cursor.id.length > 64
  ) {
    throw new InvalidRiskFindingHistoryQueryError();
  }

  const timestamp = Date.parse(cursor.occurredAt);
  if (
    !Number.isFinite(timestamp) ||
    new Date(timestamp).toISOString() !== cursor.occurredAt
  ) {
    throw new InvalidRiskFindingHistoryQueryError();
  }

  return { occurredAt: cursor.occurredAt, id: cursor.id };
}

function isNotificationType(value: string): value is NotificationType {
  return (
    value === "analysis_completed" ||
    value === "client_answer_submitted" ||
    value === "collaboration_status_changed"
  );
}

function toUserNotification(
  row: Record<string, SQLOutputValue> | undefined,
): UserNotification {
  const type = requireText(row?.type, "notification type");
  if (!isNotificationType(type)) {
    throw new Error("Stored notification type is invalid.");
  }

  return {
    id: requireText(row?.id, "notification id"),
    type,
    title: requireText(row?.title, "notification title"),
    message: requireText(row?.message, "notification message"),
    analysisId: nullableText(row?.analysis_id),
    responseId: nullableText(row?.response_id),
    readAt: nullableText(row?.read_at),
    createdAt: requireText(row?.created_at, "notification creation date"),
  };
}

function insertNotification(
  database: DatabaseSync,
  notification: {
    userId: string;
    type: NotificationType;
    title: string;
    message: string;
    analysisId: string | null;
    responseId: string | null;
    dedupeKey: string;
    createdAt: string;
  },
): void {
  database
    .prepare(
      `INSERT INTO notifications
         (id, user_id, type, title, message, analysis_id, response_id,
          dedupe_key, read_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)
       ON CONFLICT (user_id, dedupe_key) DO NOTHING`,
    )
    .run(
      randomUUID(),
      notification.userId,
      notification.type,
      notification.title,
      notification.message,
      notification.analysisId,
      notification.responseId,
      notification.dedupeKey,
      notification.createdAt,
    );
}

function parseExtraction(
  value: string,
  originalInputText: string,
): RequirementExtraction {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new Error("Stored analysis extraction is not valid JSON.");
  }

  const result = createValidatedPersistedExtractionSchema(
    originalInputText,
  ).safeParse(parsed);
  if (!result.success) {
    throw new Error("Stored analysis extraction is invalid.");
  }

  return result.data;
}

export class AnalysisRepository {
  private readonly database: DatabaseSync;

  constructor(databasePath: string) {
    const resolvedPath =
      databasePath === ":memory:" ? databasePath : resolve(databasePath);
    if (resolvedPath !== ":memory:") {
      mkdirSync(dirname(resolvedPath), { recursive: true });
    }

    this.database = new DatabaseSync(resolvedPath);
    try {
      migrateDatabase(this.database);
    } catch (error) {
      this.database.close();
      throw error;
    }
  }

  admitAnalysisRequest(
    userId: string,
    inputText: string,
    idempotencyKey: string | undefined,
    config: AnalysisRateLimitConfig,
  ): AnalysisAdmission {
    if (
      !Number.isSafeInteger(config.maxRequests) ||
      config.maxRequests < 1 ||
      !Number.isSafeInteger(config.windowMs) ||
      config.windowMs < 1
    ) {
      throw new RangeError("Analysis rate-limit configuration is invalid.");
    }

    const keyHash = idempotencyKey
      ? hashIdempotencyValue(idempotencyKey)
      : null;
    const requestFingerprint = hashIdempotencyValue(inputText);

    this.database.exec("BEGIN IMMEDIATE");
    try {
      const now = Date.now();
      const windowStart = Math.floor(now / config.windowMs) * config.windowMs;
      const windowEnd = windowStart + config.windowMs;

      if (idempotencyKey && keyHash) {
        const replay = this.getIdempotentAnalysisForUser(
          userId,
          idempotencyKey,
          inputText,
        );
        if (replay) {
          this.database.exec("COMMIT");
          return { kind: "replay", analysis: replay };
        }

        const claim = this.database
          .prepare(
            `SELECT request_fingerprint, lease_expires_at
             FROM analysis_idempotency_claims
             WHERE user_id = ? AND key_hash = ?`,
          )
          .get(userId, keyHash) as
          | Record<string, SQLOutputValue>
          | undefined;

        if (claim) {
          if (
            requireText(claim.request_fingerprint, "request fingerprint") !==
            requestFingerprint
          ) {
            throw new IdempotencyKeyConflictError();
          }

          const leaseExpiresAt = requireInteger(
            claim.lease_expires_at,
            "idempotency claim lease expiry",
          );
          if (leaseExpiresAt > now) {
            this.database.exec("COMMIT");
            return { kind: "in_progress", leaseExpiresAt };
          }

          this.database
            .prepare(
              `DELETE FROM analysis_idempotency_claims
               WHERE user_id = ? AND key_hash = ?`,
            )
            .run(userId, keyHash);
        }
      }

      this.database
        .prepare(
          `DELETE FROM analysis_idempotency_claims
           WHERE rowid IN (
             SELECT rowid
             FROM analysis_idempotency_claims
             WHERE lease_expires_at <= ?
             LIMIT 100
           )`,
        )
        .run(now);

      const counterUpdate = this.database
        .prepare(
          `INSERT INTO analysis_rate_limit_counters
             (user_id, window_start, request_count)
           VALUES (?, ?, 1)
           ON CONFLICT(user_id) DO UPDATE SET
             window_start = excluded.window_start,
             request_count = CASE
               WHEN analysis_rate_limit_counters.window_start = excluded.window_start
                 THEN analysis_rate_limit_counters.request_count + 1
               ELSE 1
             END
           WHERE analysis_rate_limit_counters.window_start <> excluded.window_start
              OR analysis_rate_limit_counters.request_count < ?`,
        )
        .run(userId, windowStart, config.maxRequests);

      if (Number(counterUpdate.changes) === 0) {
        this.database.exec("ROLLBACK");
        return {
          kind: "rate_limited",
          retryAfterSeconds: Math.max(
            1,
            Math.ceil((windowEnd - now) / 1000),
          ),
        };
      }

      let claimToken: string | null = null;
      if (idempotencyKey && keyHash) {
        claimToken = randomUUID();
        this.database
          .prepare(
            `INSERT INTO analysis_idempotency_claims
               (user_id, key_hash, request_fingerprint, owner_token, lease_expires_at)
             VALUES (?, ?, ?, ?, ?)`,
          )
          .run(
            userId,
            keyHash,
            requestFingerprint,
            claimToken,
            now + analysisIdempotencyClaimLeaseMs,
          );
      }

      this.database.exec("COMMIT");
      return { kind: "admitted", claimToken };
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }
  }

  getAnalysisIdempotencyClaimStatus(
    userId: string,
    idempotencyKey: string,
    inputText: string,
  ): AnalysisIdempotencyClaimStatus {
    const row = this.database
      .prepare(
        `SELECT request_fingerprint, lease_expires_at
         FROM analysis_idempotency_claims
         WHERE user_id = ? AND key_hash = ?`,
      )
      .get(userId, hashIdempotencyValue(idempotencyKey)) as
      | Record<string, SQLOutputValue>
      | undefined;

    if (!row) {
      return { kind: "missing" };
    }
    if (
      requireText(row.request_fingerprint, "request fingerprint") !==
      hashIdempotencyValue(inputText)
    ) {
      throw new IdempotencyKeyConflictError();
    }

    return {
      kind: "active",
      leaseExpiresAt: requireInteger(
        row.lease_expires_at,
        "idempotency claim lease expiry",
      ),
    };
  }

  releaseAnalysisIdempotencyClaim(
    userId: string,
    idempotencyKey: string,
    claimToken: string,
  ): void {
    this.database
      .prepare(
        `DELETE FROM analysis_idempotency_claims
         WHERE user_id = ? AND key_hash = ? AND owner_token = ?`,
      )
      .run(userId, hashIdempotencyValue(idempotencyKey), claimToken);
  }

  saveAnalysis(
    inputText: string,
    extraction: RequirementExtraction,
    userId: string | null = null,
    idempotencyKey?: string,
    idempotencyClaimToken?: string,
  ): PersistedAnalysisResponse {
    const validatedExtraction = createValidatedPersistedExtractionSchema(
      inputText,
    ).safeParse(extraction);
    if (!validatedExtraction.success) {
      throw new Error("Analysis extraction is invalid and cannot be saved.");
    }
    if (idempotencyKey && !userId) {
      throw new Error("Idempotency keys require an authenticated user.");
    }
    if (idempotencyClaimToken && (!idempotencyKey || !userId)) {
      throw new Error("Idempotency claim tokens require a keyed user request.");
    }

    const safeExtraction = validatedExtraction.data;
    const id = randomUUID();
    const createdAt = new Date().toISOString();
    const insertAnalysis = this.database.prepare(
      "INSERT INTO analyses (id, input_text, extraction_json, created_at, user_id) VALUES (?, ?, ?, ?, ?)",
    );
    const insertReviewItem = this.database.prepare(
      "INSERT INTO analysis_review_items (analysis_id, temporary_id, status, edited_description) VALUES (?, ?, 'pending', NULL)",
    );
    const insertIdempotencyRecord = idempotencyKey
      ? this.database.prepare(
          `INSERT INTO analysis_idempotency_records
             (user_id, key_hash, request_fingerprint, analysis_id, created_at)
           VALUES (?, ?, ?, ?, ?)`,
        )
      : null;
    const findIdempotencyClaim =
      idempotencyKey && userId && idempotencyClaimToken
        ? this.database.prepare(
            `SELECT owner_token
             FROM analysis_idempotency_claims
             WHERE user_id = ? AND key_hash = ?`,
          )
        : null;
    const deleteIdempotencyClaim =
      idempotencyKey && userId && idempotencyClaimToken
        ? this.database.prepare(
            `DELETE FROM analysis_idempotency_claims
             WHERE user_id = ? AND key_hash = ? AND owner_token = ?`,
          )
        : null;

    this.database.exec("BEGIN IMMEDIATE");
    try {
      if (
        idempotencyKey &&
        userId &&
        idempotencyClaimToken &&
        findIdempotencyClaim
      ) {
        const claim = findIdempotencyClaim.get(
          userId,
          hashIdempotencyValue(idempotencyKey),
        ) as Record<string, SQLOutputValue> | undefined;
        if (claim?.owner_token !== idempotencyClaimToken) {
          throw new IdempotencyClaimLostError();
        }
      }

      insertAnalysis.run(
        id,
        inputText,
        JSON.stringify(safeExtraction),
        createdAt,
        userId,
      );
      for (const candidate of safeExtraction.candidates) {
        insertReviewItem.run(id, candidate.temporaryId);
      }
      if (userId) {
        insertNotification(this.database, {
          userId,
          type: "analysis_completed",
          title: "Analysis complete",
          message: "Your project request is ready to review.",
          analysisId: id,
          responseId: null,
          dedupeKey: `analysis:${id}`,
          createdAt,
        });
      }
      if (idempotencyKey && userId && insertIdempotencyRecord) {
        insertIdempotencyRecord.run(
          userId,
          hashIdempotencyValue(idempotencyKey),
          hashIdempotencyValue(inputText),
          id,
          createdAt,
        );
      }
      if (
        idempotencyKey &&
        userId &&
        idempotencyClaimToken &&
        deleteIdempotencyClaim
      ) {
        const deletedClaim = deleteIdempotencyClaim.run(
          userId,
          hashIdempotencyValue(idempotencyKey),
          idempotencyClaimToken,
        );
        if (deletedClaim.changes !== 1) {
          throw new IdempotencyClaimLostError();
        }
      }
      this.database.exec("COMMIT");
    } catch (error) {
      this.database.exec("ROLLBACK");
      if (idempotencyKey && userId) {
        const existing = this.getIdempotentAnalysisForUser(
          userId,
          idempotencyKey,
          inputText,
        );
        if (existing) {
          return existing;
        }
      }
      throw error;
    }

    const saved = this.getById(id);
    if (!saved) {
      throw new Error("Newly saved analysis could not be read.");
    }

    return saved;
  }

  getLatest(): PersistedAnalysisResponse | null {
    const row = this.database
      .prepare(
        "SELECT id, input_text, extraction_json, created_at FROM analyses ORDER BY created_at DESC, rowid DESC LIMIT 1",
      )
      .get();

    return row ? this.readAnalysis(row) : null;
  }

  getIdempotentAnalysisForUser(
    userId: string,
    idempotencyKey: string,
    inputText: string,
  ): PersistedAnalysisResponse | null {
    const row = this.database
      .prepare(
        `SELECT analysis_id, request_fingerprint
         FROM analysis_idempotency_records
         WHERE user_id = ? AND key_hash = ?`,
      )
      .get(userId, hashIdempotencyValue(idempotencyKey)) as
      | Record<string, SQLOutputValue>
      | undefined;

    if (!row) {
      return null;
    }
    if (
      requireText(row.request_fingerprint, "request fingerprint") !==
      hashIdempotencyValue(inputText)
    ) {
      throw new IdempotencyKeyConflictError();
    }

    const analysis = this.getByIdForUser(
      requireText(row.analysis_id, "analysis id"),
      userId,
    );
    if (!analysis) {
      throw new Error("The idempotency record references a missing analysis.");
    }
    return analysis;
  }

  getLatestForUser(userId: string): PersistedAnalysisResponse | null {
    const row = this.database
      .prepare(
        "SELECT id, input_text, extraction_json, created_at FROM analyses WHERE user_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1",
      )
      .get(userId);

    return row ? this.readAnalysis(row) : null;
  }

  getHistoryForUser(
    userId: string,
    limit: number,
    offset: number,
    search = "",
    status: "all" | "needs_review" | "reviewed" = "all",
    sort:
      | "newest"
      | "oldest"
      | "title_asc"
      | "title_desc"
      | "status" = "newest",
  ): AnalysisHistoryPage {
    const filters = ["analyses.user_id = ?"];
    const filterValues: (string | number)[] = [userId];
    if (search) {
      filters.push("instr(lower(analyses.input_text), lower(?)) > 0");
      filterValues.push(search);
    }
    if (status === "needs_review") {
      filters.push(
        `EXISTS (
           SELECT 1 FROM analysis_review_items AS pending_items
           WHERE pending_items.analysis_id = analyses.id
             AND pending_items.status = 'pending'
         )`,
      );
    } else if (status === "reviewed") {
      filters.push(
        `NOT EXISTS (
           SELECT 1 FROM analysis_review_items AS pending_items
           WHERE pending_items.analysis_id = analyses.id
             AND pending_items.status = 'pending'
         )`,
      );
    }
    const whereClause = filters.join(" AND ");
    const orderBy: Record<typeof sort, string> = {
      newest: "analyses.created_at DESC, analyses.rowid DESC",
      oldest: "analyses.created_at ASC, analyses.rowid ASC",
      title_asc:
        "description COLLATE NOCASE ASC, analyses.created_at DESC, analyses.rowid DESC",
      title_desc:
        "description COLLATE NOCASE DESC, analyses.created_at DESC, analyses.rowid DESC",
      status: `CASE WHEN EXISTS (
        SELECT 1 FROM analysis_review_items AS status_pending
        WHERE status_pending.analysis_id = analyses.id
          AND status_pending.status = 'pending'
      ) THEN 0 ELSE 1 END ASC, analyses.created_at DESC, analyses.rowid DESC`,
    };
    const rows = this.database
      .prepare(
        `SELECT
           analyses.id,
           substr(trim(analyses.input_text), 1, 160) AS description,
           analyses.created_at,
           COALESCE(
             json_array_length(
               analyses.extraction_json,
               '$.analysisOutput.requirements'
             ),
             0
           ) AS requirement_count,
           (
             SELECT COUNT(*) FROM analysis_review_items AS pending_items
             WHERE pending_items.analysis_id = analyses.id
               AND pending_items.status = 'pending'
           ) AS pending_count
         FROM analyses
         WHERE ${whereClause}
         ORDER BY ${orderBy[sort]}
         LIMIT ? OFFSET ?`,
      )
      .all(...filterValues, limit, offset);
    const totalRow = this.database
      .prepare(`SELECT COUNT(*) AS total FROM analyses WHERE ${whereClause}`)
      .get(...filterValues);
    const total = Number(totalRow?.total ?? 0);

    return {
      analyses: rows.map((row) => {
        const pendingCount = Number(row.pending_count);
        return {
          id: requireText(row.id, "id"),
          description: requireText(row.description, "description"),
          createdAt: requireText(row.created_at, "creation date"),
          status: pendingCount > 0 ? "needs_review" : "reviewed",
          requirementCount: Number(row.requirement_count),
        };
      }),
      pagination: {
        limit,
        offset,
        total,
        hasMore: offset + limit < total,
      },
    };
  }

  getById(id: string): PersistedAnalysisResponse | null {
    const row = this.database
      .prepare(
        "SELECT id, input_text, extraction_json, created_at FROM analyses WHERE id = ?",
      )
      .get(id);

    return row ? this.readAnalysis(row) : null;
  }

  getByIdForUser(
    id: string,
    userId: string,
  ): PersistedAnalysisResponse | null {
    const row = this.database
      .prepare(
        "SELECT id, input_text, extraction_json, created_at FROM analyses WHERE id = ? AND user_id = ?",
      )
      .get(id, userId);

    return row ? this.readAnalysis(row) : null;
  }

  createClientInvitationForUser(
    analysisId: string,
    userId: string,
    invitedEmail: string | undefined,
    expiresInHours: number,
  ): CreatedClientInvitation | null {
    const owned = this.database
      .prepare("SELECT 1 FROM analyses WHERE id = ? AND user_id = ?")
      .get(analysisId, userId);
    if (!owned) {
      return null;
    }

    const id = randomUUID();
    const rawToken = randomBytes(32).toString("base64url");
    const tokenHash = hashInvitationToken(rawToken);
    const createdAt = new Date().toISOString();
    const expiresAt = new Date(
      Date.now() + expiresInHours * 60 * 60 * 1000,
    ).toISOString();

    this.database
      .prepare(
        `INSERT INTO analysis_client_invitations
           (id, analysis_id, created_by_user_id, token_hash, invited_email,
            expires_at, revoked_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, NULL, ?)`,
      )
      .run(
        id,
        analysisId,
        userId,
        tokenHash,
        invitedEmail ?? null,
        expiresAt,
        createdAt,
      );

    return {
      id,
      invitedEmail: invitedEmail ?? null,
      expiresAt,
      revokedAt: null,
      createdAt,
      active: true,
      rawToken,
    };
  }

  listClientInvitationsForUser(
    analysisId: string,
    userId: string,
  ): ClientInvitationSummary[] | null {
    const owned = this.database
      .prepare("SELECT 1 FROM analyses WHERE id = ? AND user_id = ?")
      .get(analysisId, userId);
    if (!owned) {
      return null;
    }

    const now = new Date().toISOString();
    const rows = this.database
      .prepare(
        `SELECT id, invited_email, expires_at, revoked_at, created_at
         FROM analysis_client_invitations
         WHERE analysis_id = ?
         ORDER BY created_at DESC, rowid DESC`,
      )
      .all(analysisId);

    return rows.map((row) => {
      const revokedAt =
        row.revoked_at === null
          ? null
          : typeof row.revoked_at === "string"
            ? row.revoked_at
            : null;
      const expiresAt = requireText(row.expires_at, "invitation expiry");
      const invitedEmail =
        row.invited_email === null
          ? null
          : typeof row.invited_email === "string"
            ? row.invited_email
            : null;
      return {
        id: requireText(row.id, "invitation id"),
        invitedEmail,
        expiresAt,
        revokedAt,
        createdAt: requireText(row.created_at, "invitation creation date"),
        active: revokedAt === null && expiresAt > now,
      };
    });
  }

  revokeClientInvitationForUser(
    analysisId: string,
    invitationId: string,
    userId: string,
  ): boolean {
    const now = new Date().toISOString();
    const result = this.database
      .prepare(
        `UPDATE analysis_client_invitations
         SET revoked_at = COALESCE(revoked_at, ?)
         WHERE id = ?
           AND analysis_id = ?
           AND created_by_user_id = ?
           AND EXISTS (
             SELECT 1 FROM analyses
             WHERE analyses.id = analysis_client_invitations.analysis_id
               AND analyses.user_id = ?
           )`,
      )
      .run(now, invitationId, analysisId, userId, userId);
    return result.changes === 1 || result.changes === 1n;
  }

  getClientPortalByToken(
    rawToken: string,
    now = new Date(),
  ): ClientPortalAnalysis | null {
    const tokenHash = hashInvitationToken(rawToken);
    const row = this.database
      .prepare(
        `SELECT
           invitations.id,
           invitations.analysis_id,
           invitations.invited_email,
           invitations.expires_at,
           invitations.revoked_at,
           invitations.created_by_user_id,
           analyses.input_text,
           analyses.extraction_json
         FROM analysis_client_invitations AS invitations
         INNER JOIN analyses ON analyses.id = invitations.analysis_id
         WHERE invitations.token_hash = ?`,
      )
      .get(tokenHash) as
      | Record<string, SQLOutputValue>
      | undefined;
    if (!row) {
      return null;
    }

    const expiresAt = requireText(row.expires_at, "invitation expiry");
    if (
      row.revoked_at !== null ||
      expiresAt <= now.toISOString()
    ) {
      return null;
    }

    const analysisId = requireText(row.analysis_id, "analysis id");
    const inputText = requireText(row.input_text, "input text");
    const extraction = parseExtraction(
      requireText(row.extraction_json, "extraction"),
      inputText,
    );
    const clarifications = extraction.analysisOutput?.clarifications ?? [];

    return {
      analysisId,
      inputText,
      clarifications: clarifications.map((item) => ({
        id: item.id,
        question: item.question,
        reason: item.reason,
        relatedRequirementIds: item.relatedRequirementIds,
      })),
      responses: this.getClarificationResponsesForInvitation(
        analysisId,
        requireText(row.id, "invitation id"),
      ),
      invitation: {
        invitedEmail:
          row.invited_email === null
            ? null
            : typeof row.invited_email === "string"
              ? row.invited_email
              : null,
        expiresAt,
      },
    };
  }

  submitClarificationAnswerByToken(
    rawToken: string,
    clarificationId: string,
    answerText: string,
  ): ClarificationResponse | null {
    const portal = this.getClientPortalByToken(rawToken);
    if (!portal) {
      return null;
    }

    const clarification = portal.clarifications.find(
      (item) => item.id === clarificationId,
    );
    if (!clarification) {
      return null;
    }

    const tokenHash = hashInvitationToken(rawToken);
    const invitation = this.database
      .prepare(
        `SELECT id, created_by_user_id
         FROM analysis_client_invitations
         WHERE token_hash = ?`,
      )
      .get(tokenHash) as Record<string, SQLOutputValue> | undefined;
    if (!invitation) {
      return null;
    }
    const invitationId = requireText(invitation.id, "invitation id");
    const ownerUserId = requireText(
      invitation.created_by_user_id,
      "invitation owner",
    );
    const existing = this.database
      .prepare(
        `SELECT id, status FROM analysis_clarification_responses
         WHERE invitation_id = ? AND clarification_id = ?`,
      )
      .get(invitationId, clarificationId) as
      | Record<string, SQLOutputValue>
      | undefined;
    if (existing) {
      const existingStatus = requireText(existing.status, "response status");
      if (!isClarificationResponseStatus(existingStatus)) {
        throw new Error("Stored clarification response status is invalid.");
      }
      if (existingStatus === "accepted") {
        return null;
      }
    }

    const timestamp = new Date().toISOString();
    const responseId = existing
      ? requireText(existing.id, "response id")
      : randomUUID();
    const beforeStatus =
      existing
        ? requireText(existing.status, "response status")
        : "submitted";
    const eventId = randomUUID();

    this.database.exec("BEGIN IMMEDIATE");
    try {
      if (existing) {
        this.database
          .prepare(
            `UPDATE analysis_clarification_responses
             SET answer_text = ?, status = 'submitted', owner_note = NULL,
                 updated_at = ?
             WHERE id = ?`,
          )
          .run(answerText, timestamp, responseId);
      } else {
        this.database
          .prepare(
            `INSERT INTO analysis_clarification_responses
               (id, analysis_id, invitation_id, clarification_id, answer_text,
                status, owner_note, submitted_at, updated_at)
             VALUES (?, ?, ?, ?, ?, 'submitted', NULL, ?, ?)`,
          )
          .run(
            responseId,
            portal.analysisId,
            invitationId,
            clarificationId,
            answerText,
            timestamp,
            timestamp,
          );
      }
      this.database
        .prepare(
          `INSERT INTO analysis_clarification_response_events
             (id, response_id, actor_user_id, event_type, before_status,
              after_status, note, occurred_at)
           VALUES (?, ?, NULL, ?, ?, 'submitted', NULL, ?)`,
        )
        .run(
          eventId,
          responseId,
          existing ? "resubmitted" : "submitted",
          existing ? beforeStatus : null,
          timestamp,
        );
      insertNotification(this.database, {
        userId: ownerUserId,
        type: "client_answer_submitted",
        title: existing ? "Client updated an answer" : "Client submitted an answer",
        message: "A client submitted a response to a clarification question.",
        analysisId: portal.analysisId,
        responseId,
        dedupeKey: `clarification-event:${eventId}`,
        createdAt: timestamp,
      });
      this.database.exec("COMMIT");
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }

    return this.getClarificationResponsesForInvitation(
      portal.analysisId,
      invitationId,
    ).find((item) => item.id === responseId) ?? null;
  }

  getClarificationResponsesForUser(
    analysisId: string,
    userId: string,
  ): ClarificationResponse[] | null {
    const owned = this.database
      .prepare("SELECT 1 FROM analyses WHERE id = ? AND user_id = ?")
      .get(analysisId, userId);
    if (!owned) {
      return null;
    }
    return this.getClarificationResponsesByAnalysis(analysisId);
  }

  reviewClarificationResponseForUser(
    analysisId: string,
    responseId: string,
    userId: string,
    status: "reviewed" | "accepted" | "requiring_clarification",
    note: string | null,
  ): ClarificationResponse | null {
    const row = this.database
      .prepare(
        `SELECT responses.id, responses.status
         FROM analysis_clarification_responses AS responses
         INNER JOIN analyses ON analyses.id = responses.analysis_id
         WHERE responses.id = ?
           AND responses.analysis_id = ?
           AND analyses.user_id = ?`,
      )
      .get(responseId, analysisId, userId) as
      | Record<string, SQLOutputValue>
      | undefined;
    if (!row) {
      return null;
    }

    const beforeStatus = requireText(row.status, "response status");
    if (!isClarificationResponseStatus(beforeStatus)) {
      throw new Error("Stored clarification response status is invalid.");
    }
    const timestamp = new Date().toISOString();
    const eventId = randomUUID();

    this.database.exec("BEGIN IMMEDIATE");
    try {
      this.database
        .prepare(
          `UPDATE analysis_clarification_responses
           SET status = ?, owner_note = ?, updated_at = ?
           WHERE id = ? AND analysis_id = ?`,
        )
        .run(status, note, timestamp, responseId, analysisId);
      this.database
        .prepare(
          `INSERT INTO analysis_clarification_response_events
             (id, response_id, actor_user_id, event_type, before_status,
              after_status, note, occurred_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          eventId,
          responseId,
          userId,
          status,
          beforeStatus,
          status,
          note,
          timestamp,
        );
      if (beforeStatus !== status) {
        insertNotification(this.database, {
          userId,
          type: "collaboration_status_changed",
          title: "Collaboration status changed",
          message: `A clarification response changed from ${beforeStatus} to ${status}.`,
          analysisId,
          responseId,
          dedupeKey: `clarification-event:${eventId}`,
          createdAt: timestamp,
        });
      }
      this.database.exec("COMMIT");
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }

    return this.getClarificationResponsesByAnalysis(analysisId).find(
      (item) => item.id === responseId,
    ) ?? null;
  }

  getReviewHistoryForUser(
    id: string,
    userId: string,
  ): ReviewHistoryResponse | null {
    const analysis = this.database
      .prepare("SELECT 1 FROM analyses WHERE id = ? AND user_id = ?")
      .get(id, userId);
    if (!analysis) {
      return null;
    }

    const rows = this.database
      .prepare(
        `SELECT
           events.id,
           events.candidate_temporary_id,
           events.actor_user_id,
           users.email AS actor_email,
           events.occurred_at,
           events.event_type,
           events.before_status,
           events.after_status,
           events.before_description,
           events.after_description,
           events.before_review_note,
           events.after_review_note
         FROM analysis_review_events AS events
         INNER JOIN users ON users.id = events.actor_user_id
         WHERE events.analysis_id = ?
         ORDER BY events.occurred_at ASC, events.rowid ASC`,
      )
      .all(id);

    return {
      analysisId: id,
      events: rows.map((row) => {
        const eventType = requireText(row.event_type, "review event type");
        const beforeStatus = requireText(row.before_status, "before status");
        const afterStatus = requireText(row.after_status, "after status");
        if (
          !isReviewEventType(eventType) ||
          !isReviewStatus(beforeStatus) ||
          !isReviewStatus(afterStatus)
        ) {
          throw new Error("Stored review history is invalid.");
        }

        const beforeDescription = row.before_description;
        const afterDescription = row.after_description;
        if (
          beforeDescription !== null &&
          typeof beforeDescription !== "string"
        ) {
          throw new Error("Stored review history has an invalid before description.");
        }
        if (
          afterDescription !== null &&
          typeof afterDescription !== "string"
        ) {
          throw new Error("Stored review history has an invalid after description.");
        }
        const beforeReviewNote = requireNullableText(
          row.before_review_note,
          "before review note",
        );
        const afterReviewNote = requireNullableText(
          row.after_review_note,
          "after review note",
        );

        return {
          id: requireText(row.id, "review event id"),
          candidateTemporaryId: requireText(
            row.candidate_temporary_id,
            "candidate id",
          ),
          actorUserId: requireText(row.actor_user_id, "actor user id"),
          actorEmail: requireText(row.actor_email, "actor email"),
          occurredAt: requireText(row.occurred_at, "event timestamp"),
          eventType,
          beforeStatus,
          afterStatus,
          beforeDescription,
          afterDescription,
          beforeReviewNote,
          afterReviewNote,
        };
      }),
    };
  }

  upsertRiskFindingDecisionForUser(
    analysisId: string,
    riskFindingId: string,
    userId: string,
    status: RiskFindingDecisionStatus,
    ownerNote?: string | null,
  ): RiskFindingDecisionResponse | null {
    return this.writeRiskFindingDecisionForUser(
      analysisId,
      riskFindingId,
      userId,
      status,
      ownerNote,
    );
  }

  updateRiskFindingReviewNoteForUser(
    analysisId: string,
    riskFindingId: string,
    userId: string,
    ownerNote: string | null,
  ): RiskFindingDecisionResponse | null {
    return this.writeRiskFindingDecisionForUser(
      analysisId,
      riskFindingId,
      userId,
      undefined,
      ownerNote,
    );
  }

  private writeRiskFindingDecisionForUser(
    analysisId: string,
    riskFindingId: string,
    userId: string,
    status: RiskFindingDecisionStatus | undefined,
    ownerNote?: string | null,
  ): RiskFindingDecisionResponse | null {
    assertRiskFindingId(riskFindingId);
    if (status !== undefined && !isRiskFindingDecisionStatus(status)) {
      throw new Error("Risk finding decision status is invalid.");
    }
    const normalizedNote = normalizeRiskFindingOwnerNote(ownerNote);

    this.database.exec("BEGIN IMMEDIATE");
    try {
      const savedFinding = this.getOwnedRiskFinding(
        analysisId,
        riskFindingId,
        userId,
      );
      if (!savedFinding) {
        this.database.exec("COMMIT");
        return null;
      }

      this.assertRiskFindingFingerprintIntegrity(
        analysisId,
        riskFindingId,
        savedFinding.fingerprint,
      );
      const currentRow = this.database
        .prepare(
          `SELECT analysis_id, risk_finding_id, finding_fingerprint, status,
                  owner_note, updated_by_user_id, updated_at
           FROM analysis_risk_finding_reviews
           WHERE analysis_id = ? AND risk_finding_id = ?`,
        )
        .get(analysisId, riskFindingId) as
        | Record<string, SQLOutputValue>
        | undefined;
      const currentDecision = currentRow
        ? this.toRiskFindingDecision(currentRow)
        : null;
      if (status === undefined && !currentDecision) {
        this.database.exec("COMMIT");
        return null;
      }
      const nextStatus = status ?? currentDecision?.status;
      if (!nextStatus || !isRiskFindingDecisionStatus(nextStatus)) {
        throw new Error("Risk finding decision status is invalid.");
      }
      const nextNote =
        normalizedNote === undefined
          ? currentDecision?.ownerNote ?? null
          : normalizedNote;

      if (
        currentDecision &&
        currentDecision.status === nextStatus &&
        currentDecision.ownerNote === nextNote
      ) {
        this.database.exec("COMMIT");
        return { decision: currentDecision, event: null };
      }

      const timestamp = new Date().toISOString();
      const eventId = randomUUID();
      if (currentDecision) {
        const result = this.database
          .prepare(
            `UPDATE analysis_risk_finding_reviews
             SET finding_fingerprint = ?, status = ?, owner_note = ?,
                 updated_by_user_id = ?, updated_at = ?
             WHERE analysis_id = ? AND risk_finding_id = ?`,
          )
          .run(
            savedFinding.fingerprint,
            nextStatus,
            nextNote,
            userId,
            timestamp,
            analysisId,
            riskFindingId,
          );
        if (result.changes !== 1 && result.changes !== 1n) {
          throw new Error("Risk finding decision could not be updated.");
        }
      } else {
        this.database
          .prepare(
            `INSERT INTO analysis_risk_finding_reviews
               (analysis_id, risk_finding_id, finding_fingerprint, status,
                owner_note, updated_by_user_id, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            analysisId,
            riskFindingId,
            savedFinding.fingerprint,
            nextStatus,
            nextNote,
            userId,
            timestamp,
          );
      }

      this.database
        .prepare(
          `INSERT INTO analysis_risk_finding_review_events
             (id, analysis_id, risk_finding_id, finding_fingerprint,
              actor_user_id, occurred_at, before_status, after_status,
              before_owner_note, after_owner_note)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          eventId,
          analysisId,
          riskFindingId,
          savedFinding.fingerprint,
          userId,
          timestamp,
          currentDecision?.status ?? null,
          nextStatus,
          currentDecision?.ownerNote ?? null,
          nextNote,
        );

      this.database.exec("COMMIT");
      return {
        decision: {
          analysisId,
          riskFindingId,
          status: nextStatus,
          ownerNote: nextNote,
          updatedByUserId: userId,
          updatedAt: timestamp,
        },
        event: {
          id: eventId,
          analysisId,
          riskFindingId,
          actorUserId: userId,
          occurredAt: timestamp,
          beforeStatus: currentDecision?.status ?? null,
          afterStatus: nextStatus,
          beforeOwnerNote: currentDecision?.ownerNote ?? null,
          afterOwnerNote: nextNote,
        },
      };
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }
  }

  getRiskFindingDecisionForUser(
    analysisId: string,
    riskFindingId: string,
    userId: string,
  ): RiskFindingDecision | null {
    assertRiskFindingId(riskFindingId);
    this.database.exec("BEGIN");
    try {
      const savedFinding = this.getOwnedRiskFinding(
        analysisId,
        riskFindingId,
        userId,
      );
      if (!savedFinding) {
        this.database.exec("COMMIT");
        return null;
      }

      this.assertRiskFindingFingerprintIntegrity(
        analysisId,
        riskFindingId,
        savedFinding.fingerprint,
      );
      const row = this.database
        .prepare(
          `SELECT analysis_id, risk_finding_id, finding_fingerprint, status,
                  owner_note, updated_by_user_id, updated_at
           FROM analysis_risk_finding_reviews
           WHERE analysis_id = ? AND risk_finding_id = ?`,
        )
        .get(analysisId, riskFindingId) as
        | Record<string, SQLOutputValue>
        | undefined;
      const decision = row
        ? this.toRiskFindingDecision(row)
        : null;
      this.database.exec("COMMIT");
      return decision;
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }
  }

  getRiskFindingDecisionHistoryForUser(
    analysisId: string,
    riskFindingId: string,
    userId: string,
    limit = 50,
    cursor?: string,
  ): RiskFindingDecisionHistoryResponse | null {
    assertRiskFindingId(riskFindingId);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new InvalidRiskFindingHistoryQueryError();
    }
    const decodedCursor =
      cursor === undefined ? undefined : decodeRiskFindingHistoryCursor(cursor);

    this.database.exec("BEGIN");
    try {
      const savedFinding = this.getOwnedRiskFinding(
        analysisId,
        riskFindingId,
        userId,
      );
      if (!savedFinding) {
        this.database.exec("COMMIT");
        return null;
      }

      this.assertRiskFindingFingerprintIntegrity(
        analysisId,
        riskFindingId,
        savedFinding.fingerprint,
      );
      const query = decodedCursor
        ? `SELECT id, analysis_id, risk_finding_id, finding_fingerprint,
                actor_user_id, occurred_at, before_status, after_status,
                before_owner_note, after_owner_note
         FROM analysis_risk_finding_review_events
         WHERE analysis_id = ? AND risk_finding_id = ?
           AND (
             occurred_at < ?
             OR (occurred_at = ? AND id < ?)
           )
         ORDER BY occurred_at DESC, id DESC
         LIMIT ?`
        : `SELECT id, analysis_id, risk_finding_id, finding_fingerprint,
                actor_user_id, occurred_at, before_status, after_status,
                before_owner_note, after_owner_note
         FROM analysis_risk_finding_review_events
         WHERE analysis_id = ? AND risk_finding_id = ?
         ORDER BY occurred_at DESC, id DESC
         LIMIT ?`;
      const values = decodedCursor
        ? this.database
            .prepare(query)
            .all(
              analysisId,
              riskFindingId,
              decodedCursor.occurredAt,
              decodedCursor.occurredAt,
              decodedCursor.id,
              limit + 1,
            )
        : this.database
            .prepare(query)
            .all(analysisId, riskFindingId, limit + 1);
      const rows = values as Array<Record<string, SQLOutputValue>>;
      const hasMore = rows.length > limit;
      const pageRows = rows.slice(0, limit);
      const events = pageRows.map((row) =>
        this.toRiskFindingDecisionEvent(row, savedFinding.fingerprint),
      );
      const lastEvent = events.at(-1);
      const response: RiskFindingDecisionHistoryResponse = {
        analysisId,
        riskFindingId,
        events,
        pagination: {
          limit,
          hasMore,
          nextCursor:
            hasMore && lastEvent
              ? encodeRiskFindingHistoryCursor({
                  occurredAt: lastEvent.occurredAt,
                  id: lastEvent.id,
                })
              : null,
        },
      };
      this.database.exec("COMMIT");
      return response;
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }
  }

  listNotificationsForUser(
    userId: string,
    limit: number,
    offset: number,
  ): NotificationPage {
    const rows = this.database
      .prepare(
        `SELECT id, type, title, message, analysis_id, response_id, read_at,
                created_at
         FROM notifications
         WHERE user_id = ?
         ORDER BY created_at DESC, rowid DESC
         LIMIT ? OFFSET ?`,
      )
      .all(userId, limit, offset) as Array<Record<string, SQLOutputValue>>;
    const total = Number(
      (
        this.database
          .prepare(
            "SELECT COUNT(*) AS total FROM notifications WHERE user_id = ?",
          )
          .get(userId) as Record<string, SQLOutputValue> | undefined
      )?.total ?? 0,
    );
    const unreadCount = this.getUnreadNotificationCountForUser(userId);

    return {
      notifications: rows.map(toUserNotification),
      unreadCount,
      pagination: {
        limit,
        offset,
        total,
        hasMore: offset + limit < total,
      },
    };
  }

  getUnreadNotificationCountForUser(userId: string): number {
    const result = this.database
      .prepare(
        `SELECT COUNT(*) AS count
         FROM notifications
         WHERE user_id = ? AND read_at IS NULL`,
      )
      .get(userId) as Record<string, SQLOutputValue> | undefined;
    return Number(result?.count ?? 0);
  }

  markNotificationReadForUser(
    notificationId: string,
    userId: string,
  ): UserNotification | null {
    const readAt = new Date().toISOString();
    this.database
      .prepare(
        `UPDATE notifications
         SET read_at = COALESCE(read_at, ?)
         WHERE id = ? AND user_id = ?`,
      )
      .run(readAt, notificationId, userId);

    const row = this.database
      .prepare(
        `SELECT id, type, title, message, analysis_id, response_id, read_at,
                created_at
         FROM notifications
         WHERE id = ? AND user_id = ?`,
      )
      .get(notificationId, userId) as
      | Record<string, SQLOutputValue>
      | undefined;
    return row ? toUserNotification(row) : null;
  }

  markAllNotificationsReadForUser(userId: string): number {
    const readAt = new Date().toISOString();
    const result = this.database
      .prepare(
        `UPDATE notifications
         SET read_at = ?
         WHERE user_id = ? AND read_at IS NULL`,
      )
      .run(readAt, userId);
    return Number(result.changes);
  }

  deleteNotificationForUser(
    notificationId: string,
    userId: string,
  ): number {
    const result = this.database
      .prepare(
        `DELETE FROM notifications
         WHERE id = ? AND user_id = ?`,
      )
      .run(notificationId, userId);
    return Number(result.changes);
  }

  deleteAllNotificationsForUser(userId: string): number {
    const result = this.database
      .prepare("DELETE FROM notifications WHERE user_id = ?")
      .run(userId);
    return Number(result.changes);
  }

  updateReviewItems(
    id: string,
    reviewItems: PersistedReviewItem[],
    expectedRevision: string,
  ): PersistedAnalysisResponse | null {
    return this.updateReviewItemsScoped(id, reviewItems, expectedRevision);
  }

  updateReviewItemsForUser(
    id: string,
    userId: string,
    reviewItems: PersistedReviewItem[],
    expectedRevision: string,
  ): PersistedAnalysisResponse | null {
    return this.updateReviewItemsScoped(
      id,
      reviewItems,
      expectedRevision,
      userId,
    );
  }

  updateDeliverableChecklistForUser(
    id: string,
    userId: string,
    deliverableId: string,
    checklistState: DeliverableChecklistState,
  ): PersistedAnalysisResponse | null {
    const analysisQuery = this.database.prepare(
      "SELECT input_text, extraction_json FROM analyses WHERE id = ? AND user_id = ?",
    );
    const insertChecklistItem = this.database.prepare(
      `INSERT INTO analysis_deliverable_checklist_items
         (analysis_id, deliverable_id, checklist_state)
       VALUES (?, ?, ?)
       ON CONFLICT (analysis_id, deliverable_id)
       DO UPDATE SET checklist_state = excluded.checklist_state`,
    );

    this.database.exec("BEGIN IMMEDIATE");
    try {
      const row = analysisQuery.get(id, userId);
      if (!row) {
        this.database.exec("COMMIT");
        return null;
      }

      const inputText = requireText(row.input_text, "input text");
      const extraction = parseExtraction(
        requireText(row.extraction_json, "extraction"),
        inputText,
      );
      if (
        !extraction.analysisOutput?.deliverables.some(
          (deliverable) => deliverable.id === deliverableId,
        )
      ) {
        this.database.exec("COMMIT");
        return null;
      }

      insertChecklistItem.run(id, deliverableId, checklistState);
      this.database.exec("COMMIT");
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }

    return this.getByIdForUser(id, userId);
  }

  close(): void {
    this.database.close();
  }

  private getOwnedRiskFinding(
    analysisId: string,
    riskFindingId: string,
    userId: string,
  ): SavedRiskFinding | null {
    const row = this.database
      .prepare(
        `SELECT input_text, extraction_json
         FROM analyses
         WHERE id = ? AND user_id = ?`,
      )
      .get(analysisId, userId) as
      | Record<string, SQLOutputValue>
      | undefined;
    if (!row) {
      return null;
    }

    const extraction = parseExtraction(
      requireText(row.extraction_json, "extraction"),
      requireText(row.input_text, "input text"),
    );
    const finding = extraction.qualityReview?.risks?.find(
      (risk) => risk.id === riskFindingId,
    );
    return finding
      ? { finding, fingerprint: fingerprintRiskFinding(finding) }
      : null;
  }

  private assertRiskFindingFingerprintIntegrity(
    analysisId: string,
    riskFindingId: string,
    expectedFingerprint: string,
  ): void {
    const decisionRow = this.database
      .prepare(
        `SELECT finding_fingerprint
         FROM analysis_risk_finding_reviews
         WHERE analysis_id = ? AND risk_finding_id = ?`,
      )
      .get(analysisId, riskFindingId) as
      | Record<string, SQLOutputValue>
      | undefined;
    if (
      decisionRow &&
      requireText(decisionRow.finding_fingerprint, "finding fingerprint") !==
        expectedFingerprint
    ) {
      throw new StaleRiskFindingReviewError();
    }

    const mismatchedEvent = this.database
      .prepare(
        `SELECT 1
         FROM analysis_risk_finding_review_events
         WHERE analysis_id = ? AND risk_finding_id = ?
           AND finding_fingerprint <> ?
         LIMIT 1`,
      )
      .get(analysisId, riskFindingId, expectedFingerprint);
    if (mismatchedEvent) {
      throw new StaleRiskFindingReviewError();
    }
  }

  private toRiskFindingDecision(
    row: Record<string, SQLOutputValue>,
  ): RiskFindingDecision {
    const status = requireText(row.status, "decision status");
    if (!isRiskFindingDecisionStatus(status)) {
      throw new Error("Stored risk-finding decision status is invalid.");
    }
    const ownerNote = requireNullableText(row.owner_note, "owner note");
    if (
      ownerNote !== null &&
      (ownerNote.trim().length === 0 || ownerNote.length > 2000)
    ) {
      throw new Error("Stored risk-finding owner note is invalid.");
    }

    return {
      analysisId: requireText(row.analysis_id, "analysis id"),
      riskFindingId: requireText(row.risk_finding_id, "risk finding id"),
      status,
      ownerNote,
      updatedByUserId: requireText(row.updated_by_user_id, "updating user id"),
      updatedAt: requireText(row.updated_at, "decision update timestamp"),
    };
  }

  private toRiskFindingDecisionEvent(
    row: Record<string, SQLOutputValue>,
    expectedFingerprint: string,
  ): RiskFindingDecisionEvent {
    if (
      requireText(row.finding_fingerprint, "event finding fingerprint") !==
      expectedFingerprint
    ) {
      throw new StaleRiskFindingReviewError();
    }

    const beforeStatusValue = requireNullableText(
      row.before_status,
      "before status",
    );
    if (
      beforeStatusValue !== null &&
      !isRiskFindingDecisionStatus(beforeStatusValue)
    ) {
      throw new Error("Stored risk-finding history has an invalid before status.");
    }
    const afterStatus = requireText(row.after_status, "after status");
    if (!isRiskFindingDecisionStatus(afterStatus)) {
      throw new Error("Stored risk-finding history has an invalid after status.");
    }
    const beforeOwnerNote = requireNullableText(
      row.before_owner_note,
      "before owner note",
    );
    const afterOwnerNote = requireNullableText(
      row.after_owner_note,
      "after owner note",
    );
    for (const note of [beforeOwnerNote, afterOwnerNote]) {
      if (note !== null && (note.trim().length === 0 || note.length > 2000)) {
        throw new Error("Stored risk-finding history has an invalid owner note.");
      }
    }

    return {
      id: requireText(row.id, "risk-finding event id"),
      analysisId: requireText(row.analysis_id, "analysis id"),
      riskFindingId: requireText(row.risk_finding_id, "risk finding id"),
      actorUserId: requireText(row.actor_user_id, "risk-finding actor id"),
      occurredAt: requireText(row.occurred_at, "risk-finding event timestamp"),
      beforeStatus: beforeStatusValue,
      afterStatus,
      beforeOwnerNote,
      afterOwnerNote,
    };
  }

  private getClarificationResponsesForInvitation(
    analysisId: string,
    invitationId: string,
  ): ClarificationResponse[] {
    const rows = this.database
      .prepare(
        `SELECT id, analysis_id, invitation_id, clarification_id, answer_text,
                status, owner_note, submitted_at, updated_at
         FROM analysis_clarification_responses
         WHERE analysis_id = ? AND invitation_id = ?
         ORDER BY submitted_at ASC, rowid ASC`,
      )
      .all(analysisId, invitationId);
    return rows.map((row) => this.toClarificationResponse(row));
  }

  private getClarificationResponsesByAnalysis(
    analysisId: string,
  ): ClarificationResponse[] {
    const rows = this.database
      .prepare(
        `SELECT id, analysis_id, invitation_id, clarification_id, answer_text,
                status, owner_note, submitted_at, updated_at
         FROM analysis_clarification_responses
         WHERE analysis_id = ?
         ORDER BY submitted_at ASC, rowid ASC`,
      )
      .all(analysisId);
    return rows.map((row) => this.toClarificationResponse(row));
  }

  private toClarificationResponse(
    row: Record<string, SQLOutputValue>,
  ): ClarificationResponse {
    const status = requireText(row.status, "response status");
    if (!isClarificationResponseStatus(status)) {
      throw new Error("Stored clarification response status is invalid.");
    }
    const ownerNote =
      row.owner_note === null
        ? null
        : typeof row.owner_note === "string"
          ? row.owner_note
          : null;
    return {
      id: requireText(row.id, "response id"),
      analysisId: requireText(row.analysis_id, "analysis id"),
      invitationId: requireText(row.invitation_id, "invitation id"),
      clarificationId: requireText(row.clarification_id, "clarification id"),
      answerText: requireText(row.answer_text, "answer text"),
      status,
      ownerNote,
      submittedAt: requireText(row.submitted_at, "submission date"),
      updatedAt: requireText(row.updated_at, "response update date"),
    };
  }

  private updateReviewItemsScoped(
    id: string,
    reviewItems: PersistedReviewItem[],
    expectedRevision: string,
    userId?: string,
  ): PersistedAnalysisResponse | null {
    const analysisQuery =
      userId === undefined
        ? this.database.prepare(
            "SELECT input_text, extraction_json FROM analyses WHERE id = ?",
          )
        : this.database.prepare(
            "SELECT input_text, extraction_json FROM analyses WHERE id = ? AND user_id = ?",
          );
    const getReviewItem = this.database.prepare(
      "SELECT status, edited_description, review_note FROM analysis_review_items WHERE analysis_id = ? AND temporary_id = ?",
    );
    const insertReviewEvent = this.database.prepare(
      `INSERT INTO analysis_review_events
         (id, analysis_id, candidate_temporary_id, actor_user_id, occurred_at,
          event_type, before_status, after_status, before_description,
          after_description, before_review_note, after_review_note)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const updateReviewItem =
      userId === undefined
        ? this.database.prepare(
            "UPDATE analysis_review_items SET status = ?, edited_description = ?, review_note = ? WHERE analysis_id = ? AND temporary_id = ?",
          )
        : this.database.prepare(
            "UPDATE analysis_review_items SET status = ?, edited_description = ?, review_note = ? WHERE analysis_id = ? AND temporary_id = ? AND EXISTS (SELECT 1 FROM analyses WHERE analyses.id = analysis_review_items.analysis_id AND analyses.user_id = ?)",
          );

    this.database.exec("BEGIN IMMEDIATE");
    try {
      const analysisRow =
        userId === undefined
          ? analysisQuery.get(id)
          : analysisQuery.get(id, userId);
      if (!analysisRow) {
        this.database.exec("COMMIT");
        return null;
      }

      if (this.getReviewRevision(id) !== expectedRevision) {
        throw new ReviewRevisionConflictError();
      }

      const originalCandidates =
        userId === undefined
          ? undefined
          : parseExtraction(
              requireText(analysisRow.extraction_json, "extraction"),
              requireText(analysisRow.input_text, "input text"),
            ).candidates;
      const originalDescriptions =
        originalCandidates === undefined
          ? undefined
          : new Map(
              originalCandidates.map((candidate) => [
                candidate.temporaryId,
                candidate.description,
              ]),
            );

      for (const reviewItem of reviewItems) {
        if (!isReviewStatus(reviewItem.status)) {
          throw new Error("Review status is invalid.");
        }

        const currentRow = getReviewItem.get(
          id,
          reviewItem.temporaryId,
        ) as Record<string, SQLOutputValue> | undefined;
        if (!currentRow) {
          throw new Error("Review item could not be read.");
        }
        const beforeStatus = requireText(currentRow.status, "before review status");
        if (!isReviewStatus(beforeStatus)) {
          throw new Error("Stored review status is invalid.");
        }
        const storedBeforeDescription = currentRow.edited_description;
        if (
          storedBeforeDescription !== null &&
          typeof storedBeforeDescription !== "string"
        ) {
          throw new Error("Stored edited description is invalid.");
        }
        const storedBeforeReviewNote = requireNullableText(
          currentRow.review_note,
          "before review note",
        );
        const reviewNote = reviewItem.reviewNote ?? null;

        const result =
          userId === undefined
            ? updateReviewItem.run(
                reviewItem.status,
                reviewItem.editedDescription,
                reviewNote,
                id,
                reviewItem.temporaryId,
              )
            : updateReviewItem.run(
                reviewItem.status,
                reviewItem.editedDescription,
                reviewNote,
                id,
                reviewItem.temporaryId,
                userId,
              );
        if (result.changes !== 1 && result.changes !== 1n) {
          throw new Error("Review item could not be updated.");
        }

        if (userId !== undefined && originalDescriptions) {
          const originalDescription =
            originalDescriptions.get(reviewItem.temporaryId) ?? null;
          if (!originalDescription) {
            throw new Error("Original candidate description could not be found.");
          }
          const beforeDescription =
            storedBeforeDescription ?? originalDescription;
          const afterDescription =
            reviewItem.editedDescription ?? originalDescription;
          const beforeReviewNote = storedBeforeReviewNote;
          const afterReviewNote = reviewNote;
          const statusChanged = beforeStatus !== reviewItem.status;
          const descriptionChanged =
            beforeDescription !== afterDescription;
          const reviewNoteChanged =
            beforeReviewNote !== afterReviewNote;

          if (statusChanged || descriptionChanged || reviewNoteChanged) {
            const eventType = getReviewEventType(
              statusChanged,
              descriptionChanged,
              reviewNoteChanged,
            );
            insertReviewEvent.run(
              randomUUID(),
              id,
              reviewItem.temporaryId,
              userId,
              new Date().toISOString(),
              eventType,
              beforeStatus,
              reviewItem.status,
              beforeDescription,
              afterDescription,
              beforeReviewNote,
              afterReviewNote,
            );
          }
        }
      }
      this.database.exec("COMMIT");
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }

    return userId === undefined
      ? this.getById(id)
      : this.getByIdForUser(id, userId);
  }

  private readAnalysis(
    row: Record<string, SQLOutputValue>,
  ): PersistedAnalysisResponse {
    const id = requireText(row.id, "id");
    const inputText = requireText(row.input_text, "input text");
    const extraction = parseExtraction(
      requireText(row.extraction_json, "extraction"),
      inputText,
    );
    const checklistRows = this.database
      .prepare(
        "SELECT deliverable_id, checklist_state FROM analysis_deliverable_checklist_items WHERE analysis_id = ?",
      )
      .all(id);
    const checklistByDeliverableId = new Map<string, DeliverableChecklistState>();
    for (const checklistRow of checklistRows) {
      const checklistState = requireText(
        checklistRow.checklist_state,
        "deliverable checklist state",
      );
      if (!isDeliverableChecklistState(checklistState)) {
        throw new Error("Stored analysis has an invalid checklist state.");
      }
      checklistByDeliverableId.set(
        requireText(checklistRow.deliverable_id, "deliverable id"),
        checklistState,
      );
    }
    const savedExtraction = extraction.analysisOutput
      ? {
          ...extraction,
          analysisOutput: {
            ...extraction.analysisOutput,
            deliverables: extraction.analysisOutput.deliverables.map(
              (deliverable) => ({
                ...deliverable,
                checklistState:
                  checklistByDeliverableId.get(deliverable.id) ??
                  deliverable.checklistState,
              }),
            ),
          },
        }
      : extraction;
    const createdAt = requireText(row.created_at, "creation date");
    const reviewRows = this.database
      .prepare(
        "SELECT temporary_id, status, edited_description, review_note FROM analysis_review_items WHERE analysis_id = ? ORDER BY rowid",
      )
      .all(id);

    const reviewItems = reviewRows.map((reviewRow) => {
      const status = requireText(reviewRow.status, "review status");
      if (!isReviewStatus(status)) {
        throw new Error("Stored analysis has an invalid review status.");
      }

      const editedDescription = reviewRow.edited_description;
      if (
        editedDescription !== null &&
        typeof editedDescription !== "string"
      ) {
        throw new Error("Stored analysis has an invalid edited description.");
      }

      return {
        temporaryId: requireText(reviewRow.temporary_id, "candidate id"),
        status,
        editedDescription,
        reviewNote: requireNullableText(
          reviewRow.review_note,
          "review note",
        ),
      };
    });

    return {
      id,
      inputText,
      extraction: savedExtraction,
      createdAt,
      reviewRevision: calculateReviewRevision(reviewItems),
      reviewItems,
    };
  }

  private getReviewRevision(analysisId: string): string {
    const rows = this.database
      .prepare(
        `SELECT temporary_id, status, edited_description, review_note
         FROM analysis_review_items
         WHERE analysis_id = ?
         ORDER BY temporary_id`,
      )
      .all(analysisId);
    const reviewItems = rows.map((row) => {
      const status = requireText(row.status, "review status");
      if (!isReviewStatus(status)) {
        throw new Error("Stored analysis has an invalid review status.");
      }

      const editedDescription = row.edited_description;
      if (
        editedDescription !== null &&
        typeof editedDescription !== "string"
      ) {
        throw new Error("Stored edited description is invalid.");
      }

      return {
        temporaryId: requireText(row.temporary_id, "candidate id"),
        status,
        editedDescription,
        reviewNote: requireNullableText(row.review_note, "review note"),
      };
    });

    return calculateReviewRevision(reviewItems);
  }
}
