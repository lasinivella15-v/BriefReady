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

  close(): void {
    this.database.close();
  }
}
