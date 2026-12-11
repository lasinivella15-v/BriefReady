import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";
import { migrateDatabase } from "./database-migrations.js";
import type { AuthenticatedUser, StoredUser } from "../types/auth.types.js";

function requireText(
  value: SQLOutputValue | undefined,
  field: string,
): string {
  if (typeof value !== "string") {
    throw new Error(`Stored user has an invalid ${field} value.`);
  }

  return value;
}

function toStoredUser(
  row: Record<string, SQLOutputValue> | undefined,
): StoredUser | null {
  if (!row) {
    return null;
  }

  return {
    id: requireText(row.id, "id"),
    email: requireText(row.email, "email"),
    passwordHash: requireText(row.password_hash, "password hash"),
    createdAt: requireText(row.created_at, "creation date"),
  };
}

function toAuthenticatedUser(user: StoredUser): AuthenticatedUser {
  return {
    id: user.id,
    email: user.email,
    createdAt: user.createdAt,
  };
}

export class AuthRepository {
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
      this.cleanupInactiveSessions(new Date().toISOString());
    } catch (error) {
      this.database.close();
      throw error;
    }
  }

  createUser(
    id: string,
    email: string,
    passwordHash: string,
    createdAt: string,
  ): AuthenticatedUser | null {
    const result = this.database
      .prepare(
        `INSERT INTO users (id, email, password_hash, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(email) DO NOTHING`,
      )
      .run(id, email, passwordHash, createdAt, createdAt);

    if (result.changes === 0 || result.changes === 0n) {
      return null;
    }

    const user = this.getUserById(id);
    if (!user) {
      throw new Error("Newly created user could not be read.");
    }

    return user;
  }

  getUserByEmail(email: string): StoredUser | null {
    return toStoredUser(
      this.database
        .prepare(
          "SELECT id, email, password_hash, created_at FROM users WHERE email = ?",
        )
        .get(email),
    );
  }

  getUserById(id: string): AuthenticatedUser | null {
    const user = toStoredUser(
      this.database
        .prepare(
          "SELECT id, email, password_hash, created_at FROM users WHERE id = ?",
        )
        .get(id),
    );

    return user ? toAuthenticatedUser(user) : null;
  }

  createSession(
    sessionTokenHash: string,
    userId: string,
    createdAt: string,
    expiresAt: string,
  ): void {
    this.database
      .prepare(
        `INSERT INTO sessions
          (session_token_hash, user_id, expires_at, created_at, revoked_at)
         VALUES (?, ?, ?, ?, NULL)`,
      )
      .run(sessionTokenHash, userId, expiresAt, createdAt);
  }

  createSessionAndRevokePrevious(
    sessionTokenHash: string,
    userId: string,
    createdAt: string,
    expiresAt: string,
    previousSessionTokenHash?: string,
  ): void {
    this.database.exec("BEGIN IMMEDIATE");
    try {
      this.database
        .prepare(
          `INSERT INTO sessions
            (session_token_hash, user_id, expires_at, created_at, revoked_at)
           VALUES (?, ?, ?, ?, NULL)`,
        )
        .run(sessionTokenHash, userId, expiresAt, createdAt);

      if (previousSessionTokenHash) {
        this.database
          .prepare(
            `UPDATE sessions
             SET revoked_at = ?
             WHERE session_token_hash = ? AND revoked_at IS NULL`,
          )
          .run(createdAt, previousSessionTokenHash);
      }

      this.database.exec("COMMIT");
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }
  }

  updatePasswordHash(
    userId: string,
    expectedPasswordHash: string,
    updatedPasswordHash: string,
    updatedAt: string,
  ): void {
    this.database
      .prepare(
        `UPDATE users
         SET password_hash = ?, updated_at = ?
         WHERE id = ? AND password_hash = ?`,
      )
      .run(updatedPasswordHash, updatedAt, userId, expectedPasswordHash);
  }

  createPasswordResetToken(
    userId: string,
    tokenHash: string,
    createdAt: string,
    expiresAt: string,
  ): void {
    this.database.exec("BEGIN IMMEDIATE");
    try {
      this.database
        .prepare(
          `DELETE FROM password_reset_tokens
           WHERE expires_at <= ? OR used_at IS NOT NULL`,
        )
        .run(createdAt);
      this.database
        .prepare(
          `DELETE FROM password_reset_tokens
           WHERE user_id = ? AND used_at IS NULL`,
        )
        .run(userId);
      this.database
        .prepare(
          `INSERT INTO password_reset_tokens
            (token_hash, user_id, expires_at, created_at, used_at)
           VALUES (?, ?, ?, ?, NULL)`,
        )
        .run(tokenHash, userId, expiresAt, createdAt);
      this.database.exec("COMMIT");
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }
  }

  hasUsablePasswordResetToken(tokenHash: string, now: string): boolean {
    return Boolean(
      this.database
        .prepare(
          `SELECT 1 FROM password_reset_tokens
           WHERE token_hash = ? AND used_at IS NULL
             AND julianday(expires_at) > julianday(?)`,
        )
        .get(tokenHash, now),
    );
  }

  deleteUnusedPasswordResetToken(tokenHash: string): void {
    this.database
      .prepare(
        `DELETE FROM password_reset_tokens
         WHERE token_hash = ? AND used_at IS NULL`,
      )
      .run(tokenHash);
  }

  consumePasswordResetRateLimit(
    keyHashes: string[],
    now: string,
    windowMs: number,
    maximumRequests: number,
  ): number | null {
    const nowTime = Date.parse(now);
    if (
      !Number.isFinite(nowTime) ||
      keyHashes.length === 0 ||
      keyHashes.some((key) => !/^[a-f0-9]{64}$/.test(key))
    ) {
      throw new Error("Password reset rate-limit input is invalid.");
    }

    const resetAt = new Date(nowTime + windowMs).toISOString();
    this.database.exec("BEGIN IMMEDIATE");
    try {
      this.database
        .prepare(
          "DELETE FROM password_reset_rate_limits WHERE julianday(reset_at) <= julianday(?)",
        )
        .run(now);

      const currentCount = this.database.prepare(
        "SELECT request_count, reset_at FROM password_reset_rate_limits WHERE key_hash = ?",
      );
      let blockedUntil = 0;
      for (const keyHash of keyHashes) {
        const row = currentCount.get(keyHash) as
          | Record<string, SQLOutputValue>
          | undefined;
        if (
          row &&
          typeof row.request_count === "number" &&
          row.request_count >= maximumRequests &&
          typeof row.reset_at === "string"
        ) {
          blockedUntil = Math.max(
            blockedUntil,
            Date.parse(row.reset_at),
          );
        }
      }

      const totalBuckets = this.database
        .prepare("SELECT COUNT(*) AS count FROM password_reset_rate_limits")
        .get() as Record<string, SQLOutputValue> | undefined;
      if (
        blockedUntil <= nowTime &&
        typeof totalBuckets?.count === "number" &&
        totalBuckets.count >= 20_000 &&
        keyHashes.some(
          (keyHash) => !currentCount.get(keyHash),
        )
      ) {
        blockedUntil = nowTime + 60_000;
      }

      if (blockedUntil > nowTime) {
        this.database.exec("COMMIT");
        return blockedUntil;
      }

      const insertOrIncrement = this.database.prepare(
        `INSERT INTO password_reset_rate_limits (key_hash, request_count, reset_at)
         VALUES (?, 1, ?)
         ON CONFLICT (key_hash) DO UPDATE
         SET request_count = password_reset_rate_limits.request_count + 1`,
      );
      for (const keyHash of keyHashes) {
        insertOrIncrement.run(keyHash, resetAt);
      }
      this.database.exec("COMMIT");
      return null;
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }
  }

  resetPasswordAndRevokeSessions(
    tokenHash: string,
    passwordHash: string,
    now: string,
  ): boolean {
    this.database.exec("BEGIN IMMEDIATE");
    try {
      const tokenRow = this.database
        .prepare(
          `SELECT user_id FROM password_reset_tokens
           WHERE token_hash = ? AND used_at IS NULL
             AND julianday(expires_at) > julianday(?)`,
        )
        .get(tokenHash, now) as
        | Record<string, SQLOutputValue>
        | undefined;
      if (!tokenRow || typeof tokenRow.user_id !== "string") {
        this.database.exec("ROLLBACK");
        return false;
      }

      const userId = tokenRow.user_id;
      const consumed = this.database
        .prepare(
          `UPDATE password_reset_tokens SET used_at = ?
           WHERE token_hash = ? AND used_at IS NULL
             AND julianday(expires_at) > julianday(?)`,
        )
        .run(now, tokenHash, now);
      if (Number(consumed.changes) !== 1) {
        this.database.exec("ROLLBACK");
        return false;
      }

      const updatedUser = this.database
        .prepare(
          "UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?",
        )
        .run(passwordHash, now, userId);
      if (Number(updatedUser.changes) !== 1) {
        throw new Error("Password reset account could not be updated.");
      }

      this.database
        .prepare(
          `UPDATE sessions SET revoked_at = ?
           WHERE user_id = ? AND revoked_at IS NULL`,
        )
        .run(now, userId);
      this.database.exec("COMMIT");
      return true;
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }
  }

  getActiveSessionUser(
    sessionTokenHash: string,
    now: string,
  ): AuthenticatedUser | null {
    const row = this.database
      .prepare(
        `SELECT users.id, users.email, users.created_at
         FROM sessions
         INNER JOIN users ON users.id = sessions.user_id
         WHERE sessions.session_token_hash = ?
           AND sessions.revoked_at IS NULL
           AND sessions.expires_at > ?`,
      )
      .get(sessionTokenHash, now) as
      | Record<string, SQLOutputValue>
      | undefined;

    if (!row) {
      return null;
    }

    return {
      id: requireText(row.id, "id"),
      email: requireText(row.email, "email"),
      createdAt: requireText(row.created_at, "creation date"),
    };
  }

  revokeSession(sessionTokenHash: string, revokedAt: string): void {
    this.database
      .prepare(
        `UPDATE sessions
         SET revoked_at = ?
         WHERE session_token_hash = ? AND revoked_at IS NULL`,
      )
      .run(revokedAt, sessionTokenHash);
  }

  cleanupInactiveSessions(now: string): number {
    const result = this.database
      .prepare(
        `DELETE FROM sessions
         WHERE revoked_at IS NOT NULL
            OR julianday(expires_at) <= julianday(?)`,
      )
      .run(now);
    return Number(result.changes);
  }

  close(): void {
    this.database.close();
  }
}
