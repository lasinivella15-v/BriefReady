import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import argon2 from "argon2";
import express from "express";
import { test } from "node:test";
import { AuthRepository } from "../dist/repositories/auth.repository.js";
import { AuthService } from "../dist/services/auth.service.js";
import {
  errorHandler,
  notFoundHandler,
} from "../dist/middleware/error-handler.js";
import { createLoginRateLimit } from "../dist/middleware/login-rate-limit.js";
import { createAuthRouter } from "../dist/routes/auth.routes.js";
import { ResendPasswordResetEmailService } from "../dist/services/password-reset-email.service.js";

const testOrigin = "https://briefready.test";

class TestPasswordHasher {
  async hash(password) {
    const digest = createHash("sha256").update(password).digest("hex");
    return `$argon2id$v=19$m=65536,t=3,p=1$test-salt$${digest}`;
  }

  async verify(passwordHash, password) {
    return passwordHash === (await this.hash(password));
  }
}

async function startAuthServer(
  options = {},
  databasePath = ":memory:",
) {
  const sentResetEmails = [];
  const passwordResetEmailService =
    options.passwordResetEmailService ?? {
      enabled: true,
      async sendPasswordResetEmail(email, resetUrl) {
        sentResetEmails.push({ email, resetUrl });
      },
    };
  const repository = new AuthRepository(databasePath);
  const service = new AuthService(repository, {
    passwordHasher: options.useRealPasswordHasher
      ? undefined
      : options.passwordHasher ?? new TestPasswordHasher(),
    compromisedPasswordChecker:
      options.compromisedPasswordChecker ?? {
        isCompromised: async () => false,
      },
    passwordResetEmailService,
    clientOrigin: options.clientOrigin ?? testOrigin,
    createPasswordResetToken: options.createPasswordResetToken,
    now: options.now,
  });
  const app = express();
  app.set("trust proxy", 1);
  app.use(express.json({ limit: "100kb" }));
  app.use(
    "/api/v1/auth",
    createAuthRouter(
      service,
      options.secureCookies ?? false,
      options.allowedOrigin ?? testOrigin,
      repository,
    ),
  );
  app.use(notFoundHandler);
  app.use(errorHandler);

  const server = createServer(app);
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  assert.ok(address && typeof address !== "string");

  return {
    repository,
    service,
    sentResetEmails,
    baseUrl: `http://127.0.0.1:${address.port}`,
    close: async () => {
      try {
        await new Promise((resolve, reject) => {
          server.close((error) => (error ? reject(error) : resolve()));
        });
      } finally {
        repository.close();
      }
    },
  };
}

function credentials(email = "person@example.test", password = "correct horse battery staple") {
  return { email, password };
}

function getCookie(response) {
  const setCookie = response.headers.get("set-cookie");
  assert.ok(setCookie);
  const match = setCookie.match(/^briefready_session=([a-f0-9]{64});/);
  assert.ok(match);
  return { token: match[1], cookie: `briefready_session=${match[1]}`, setCookie };
}

async function postJson(baseUrl, route, body, headers = {}) {
  return fetch(`${baseUrl}/api/v1/auth/${route}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: testOrigin,
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

test("signup validates input, stores a hash, and creates a secure session cookie", async (context) => {
  const server = await startAuthServer({ secureCookies: true });
  context.after(() => server.close());

  const response = await postJson(
    server.baseUrl,
    "signup",
    credentials("  Person@Example.Test  "),
  );
  const body = await response.json();
  const { token, setCookie } = getCookie(response);
  const storedUser = server.repository.getUserByEmail("person@example.test");
  const serializedResponse = JSON.stringify(body);

  assert.equal(response.status, 201);
  assert.equal(body.user.email, "person@example.test");
  assert.equal(typeof body.user.id, "string");
  assert.equal(setCookie.includes("HttpOnly"), true);
  assert.equal(setCookie.includes("Secure"), true);
  assert.equal(setCookie.includes("SameSite=Lax"), true);
  assert.equal(setCookie.includes("Path=/"), true);
  assert.equal(setCookie.includes("Max-Age=604800"), true);
  assert.equal(storedUser.passwordHash.startsWith("$argon2id$"), true);
  assert.notEqual(storedUser.passwordHash, credentials().password);
  assert.equal(serializedResponse.includes(token), false);
  assert.equal(serializedResponse.includes(storedUser.passwordHash), false);
  assert.equal(response.headers.get("cache-control"), "no-store");
});

test("signup rejects malformed email and passwords outside allowed length", async (context) => {
  const server = await startAuthServer();
  context.after(() => server.close());

  for (const body of [
    { email: "not-an-email", password: credentials().password },
    { email: "person@example.test", password: "short" },
    { email: "person@example.test", password: "x".repeat(129) },
  ]) {
    const response = await postJson(server.baseUrl, "signup", body);
    const result = await response.json();
    assert.equal(response.status, 400);
    assert.equal(result.error.code, "VALIDATION_ERROR");
    assert.equal(JSON.stringify(result).includes(body.password), false);
  }

  assert.equal(server.repository.getUserByEmail("person@example.test"), null);
});

test("signup accepts a 12-character password without composition requirements", async (context) => {
  const server = await startAuthServer();
  context.after(() => server.close());

  const response = await postJson(server.baseUrl, "signup", {
    email: "person@example.test",
    password: "twelvechars!",
  });

  assert.equal(response.status, 201);
  assert.ok(server.repository.getUserByEmail("person@example.test"));
});

test("signup accepts long password-manager passwords up to the supported limit", async (context) => {
  const server = await startAuthServer();
  context.after(() => server.close());

  const response = await postJson(server.baseUrl, "signup", {
    email: "person@example.test",
    password: randomBytes(64).toString("hex"),
  });

  assert.equal(response.status, 201);
  assert.ok(server.repository.getUserByEmail("person@example.test"));
});

test("signup rejects common passwords without querying the breach service", async (context) => {
  let checkCount = 0;
  const server = await startAuthServer({
    compromisedPasswordChecker: {
      isCompromised: async () => {
        checkCount += 1;
        return false;
      },
    },
  });
  context.after(() => server.close());

  const password = "Password123456";
  const response = await postJson(
    server.baseUrl,
    "signup",
    credentials("person@example.test", password),
  );
  const body = await response.json();

  assert.equal(response.status, 400);
  assert.equal(body.error.code, "WEAK_PASSWORD");
  assert.equal(checkCount, 0);
  assert.equal(server.repository.getUserByEmail("person@example.test"), null);
  assert.equal(JSON.stringify(body).includes(password), false);
});

test("signup rejects a compromised password without creating an account", async (context) => {
  const server = await startAuthServer({
    compromisedPasswordChecker: {
      isCompromised: async () => true,
    },
  });
  context.after(() => server.close());

  const response = await postJson(server.baseUrl, "signup", credentials());
  const body = await response.json();

  assert.equal(response.status, 400);
  assert.equal(body.error.code, "COMPROMISED_PASSWORD");
  assert.equal(server.repository.getUserByEmail("person@example.test"), null);
  assert.equal(JSON.stringify(body).includes(credentials().password), false);
});

test("signup fails closed when the compromised-password check is unavailable", async (context) => {
  const server = await startAuthServer({
    compromisedPasswordChecker: {
      isCompromised: async () => {
        throw new Error("sensitive lookup details");
      },
    },
  });
  context.after(() => server.close());

  const response = await postJson(server.baseUrl, "signup", credentials());
  const body = await response.json();

  assert.equal(response.status, 503);
  assert.equal(body.error.code, "PASSWORD_CHECK_UNAVAILABLE");
  assert.match(body.error.message, /try again later/i);
  assert.equal(JSON.stringify(body).includes(credentials().password), false);
  assert.equal(JSON.stringify(body).includes("sensitive lookup details"), false);
  assert.equal(server.repository.getUserByEmail("person@example.test"), null);
});

test("existing accounts with common passwords can still log in", async (context) => {
  const server = await startAuthServer();
  context.after(() => server.close());
  const password = "Password123456";
  const passwordHash = await new TestPasswordHasher().hash(password);
  server.repository.createUser(
    "existing-user",
    "person@example.test",
    passwordHash,
    new Date().toISOString(),
  );

  const response = await postJson(
    server.baseUrl,
    "login",
    credentials("person@example.test", password),
  );

  assert.equal(response.status, 200);
  assert.equal(server.repository.getUserByEmail("person@example.test").id, "existing-user");
});

test("signup prevents duplicate email registrations case-insensitively", async (context) => {
  const server = await startAuthServer();
  context.after(() => server.close());

  assert.equal((await postJson(server.baseUrl, "signup", credentials())).status, 201);
  const duplicateResponse = await postJson(
    server.baseUrl,
    "signup",
    credentials("PERSON@example.test"),
  );
  const duplicate = await duplicateResponse.json();

  assert.equal(duplicateResponse.status, 409);
  assert.equal(duplicate.error.code, "EMAIL_ALREADY_REGISTERED");
});

test("login verifies credentials and returns the same safe cookie shape", async (context) => {
  const server = await startAuthServer();
  context.after(() => server.close());

  await postJson(server.baseUrl, "signup", credentials());
  const response = await postJson(server.baseUrl, "login", credentials());
  const body = await response.json();
  const { token, setCookie } = getCookie(response);

  assert.equal(response.status, 200);
  assert.equal(body.user.email, "person@example.test");
  assert.equal(setCookie.includes("HttpOnly"), true);
  assert.equal(setCookie.includes("SameSite=Lax"), true);
  assert.equal(setCookie.includes("Secure"), false);
  assert.equal(JSON.stringify(body).includes(token), false);
  assert.equal(JSON.stringify(body).includes("passwordHash"), false);
});

test("unknown email and incorrect password return the same generic login failure", async (context) => {
  const server = await startAuthServer();
  context.after(() => server.close());
  await postJson(server.baseUrl, "signup", credentials());

  const wrongPassword = await postJson(
    server.baseUrl,
    "login",
    credentials("person@example.test", "a different password"),
  );
  const unknownEmail = await postJson(
    server.baseUrl,
    "login",
    credentials("unknown@example.test", "a different password"),
  );
  const wrongPasswordBody = await wrongPassword.json();
  const unknownEmailBody = await unknownEmail.json();

  assert.equal(wrongPassword.status, 401);
  assert.equal(unknownEmail.status, 401);
  assert.deepEqual(unknownEmailBody, wrongPasswordBody);
  assert.equal(wrongPassword.headers.get("set-cookie"), null);
});

test("login rate limiting blocks repeated failed attempts", async (context) => {
  const server = await startAuthServer();
  context.after(() => server.close());
  await postJson(server.baseUrl, "signup", credentials());

  let blockedResponse;
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const response = await postJson(
      server.baseUrl,
      "login",
      credentials("person@example.test", "wrong password for this account"),
      { "x-forwarded-for": `198.51.100.${attempt + 1}` },
    );
    if (response.status === 429) {
      blockedResponse = response;
      break;
    }
    assert.equal(response.status, 401);
  }

  assert.ok(blockedResponse, "repeated login failures should be rate limited");
  assert.ok(blockedResponse.headers.get("retry-after"));
});

test("login rate-limit cooldown expires and allows a later attempt", async (context) => {
  let now = 1_000_000;
  const app = express();
  app.use(express.json());
  app.post(
    "/login",
    createLoginRateLimit(() => now),
    (_request, response) => response.status(401).json({ error: "invalid" }),
  );
  app.use(errorHandler);
  const server = createServer(app);
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  context.after(
    () =>
      new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  );
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const url = `http://127.0.0.1:${address.port}/login`;
  const submit = () =>
    fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "person@example.test" }),
    });

  for (let attempt = 0; attempt < 5; attempt += 1) {
    assert.equal((await submit()).status, 401);
  }
  const blocked = await submit();
  assert.equal(blocked.status, 429);
  assert.ok(Number(blocked.headers.get("retry-after")) > 0);

  now += 15 * 60 * 1_000 + 1;
  assert.equal((await submit()).status, 401);
});

test("cross-origin signup is rejected without creating an account", async (context) => {
  const server = await startAuthServer();
  context.after(() => server.close());

  const response = await postJson(
    server.baseUrl,
    "signup",
    credentials("cross-origin@example.test"),
    { origin: "https://attacker.example" },
  );

  assert.equal(response.status, 403);
  assert.equal(server.repository.getUserByEmail("cross-origin@example.test"), null);
});

test("missing and opaque origins are rejected for signup", async (context) => {
  const server = await startAuthServer();
  context.after(() => server.close());

  const missingOrigin = await fetch(
    `${server.baseUrl}/api/v1/auth/signup`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(credentials("missing-origin@example.test")),
    },
  );
  const opaqueOrigin = await postJson(
    server.baseUrl,
    "signup",
    credentials("opaque-origin@example.test"),
    { origin: "null" },
  );

  assert.equal(missingOrigin.status, 403);
  assert.equal(opaqueOrigin.status, 403);
  assert.equal(
    server.repository.getUserByEmail("missing-origin@example.test"),
    null,
  );
  assert.equal(
    server.repository.getUserByEmail("opaque-origin@example.test"),
    null,
  );
});

test("cross-origin login is rejected without creating a session", async (context) => {
  const server = await startAuthServer();
  context.after(() => server.close());
  await postJson(server.baseUrl, "signup", credentials());

  const response = await postJson(
    server.baseUrl,
    "login",
    credentials(),
    { origin: "https://attacker.example" },
  );

  assert.equal(response.status, 403);
  assert.equal(response.headers.get("set-cookie"), null);
});

test("cross-origin logout is rejected and leaves the session active", async (context) => {
  const server = await startAuthServer();
  context.after(() => server.close());
  const signupResponse = await postJson(server.baseUrl, "signup", credentials());
  const { cookie, token } = getCookie(signupResponse);

  const response = await postJson(
    server.baseUrl,
    "logout",
    {},
    { cookie, origin: "https://attacker.example" },
  );

  assert.equal(response.status, 403);
  assert.ok(server.service.authenticate(token));
});

test("me requires a valid session and returns only the authenticated user", async (context) => {
  const server = await startAuthServer();
  context.after(() => server.close());
  const signupResponse = await postJson(
    server.baseUrl,
    "signup",
    credentials(),
  );
  const { cookie } = getCookie(signupResponse);

  const missingCookie = await fetch(`${server.baseUrl}/api/v1/auth/me`);
  assert.equal(missingCookie.status, 401);
  assert.equal(
    missingCookie.headers.get("set-cookie").includes("Max-Age=0"),
    true,
  );

  const response = await fetch(`${server.baseUrl}/api/v1/auth/me`, {
    headers: { cookie },
  });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.user.email, "person@example.test");
  assert.equal("passwordHash" in body.user, false);
  assert.equal("password_hash" in body.user, false);
});

test("logout revokes the session and clears the cookie", async (context) => {
  const server = await startAuthServer();
  context.after(() => server.close());
  const signupResponse = await postJson(
    server.baseUrl,
    "signup",
    credentials(),
  );
  const { cookie, token } = getCookie(signupResponse);

  const logoutResponse = await postJson(
    server.baseUrl,
    "logout",
    {},
    { cookie },
  );
  assert.equal(logoutResponse.status, 204);
  const clearCookie = logoutResponse.headers.get("set-cookie");
  assert.ok(clearCookie);
  assert.equal(clearCookie.includes("Max-Age=0"), true);
  assert.equal(clearCookie.includes("HttpOnly"), true);
  assert.equal(clearCookie.includes("SameSite=Lax"), true);
  assert.equal(clearCookie.includes(token), false);

  const meResponse = await fetch(`${server.baseUrl}/api/v1/auth/me`, {
    headers: { cookie },
  });
  assert.equal(meResponse.status, 401);

  const idempotentLogout = await postJson(server.baseUrl, "logout", {});
  assert.equal(idempotentLogout.status, 204);
});

test("expired, revoked, malformed, and duplicate cookies are rejected", async (context) => {
  let now = new Date("2026-12-10T12:00:00.000Z");
  const server = await startAuthServer({ now: () => now });
  context.after(() => server.close());

  const signupResponse = await postJson(
    server.baseUrl,
    "signup",
    credentials(),
  );
  const { cookie, token } = getCookie(signupResponse);

  const duplicateCookieResponse = await fetch(
    `${server.baseUrl}/api/v1/auth/me`,
    {
      headers: { cookie: `${cookie}; ${cookie}` },
    },
  );
  assert.equal(duplicateCookieResponse.status, 401);

  server.service.revokeSession(token);
  const revokedResponse = await fetch(`${server.baseUrl}/api/v1/auth/me`, {
    headers: { cookie },
  });
  assert.equal(revokedResponse.status, 401);

  const loginResponse = await postJson(
    server.baseUrl,
    "login",
    credentials(),
  );
  const expiredCookie = getCookie(loginResponse).cookie;
  now = new Date("2026-12-18T12:00:00.000Z");
  const expiredResponse = await fetch(`${server.baseUrl}/api/v1/auth/me`, {
    headers: { cookie: expiredCookie },
  });
  assert.equal(expiredResponse.status, 401);

  const malformedResponse = await fetch(
    `${server.baseUrl}/api/v1/auth/me`,
    { headers: { cookie: "briefready_session=not-a-session-token" } },
  );
  assert.equal(malformedResponse.status, 401);
  assert.equal(
    malformedResponse.headers.get("set-cookie").includes("Max-Age=0"),
    true,
  );
});

test("login rotates a previous session instead of reusing its identifier", async (context) => {
  const server = await startAuthServer();
  context.after(() => server.close());
  const signupResponse = await postJson(
    server.baseUrl,
    "signup",
    credentials(),
  );
  const previous = getCookie(signupResponse);

  const loginResponse = await postJson(
    server.baseUrl,
    "login",
    credentials(),
    { cookie: previous.cookie },
  );
  const current = getCookie(loginResponse);
  assert.notEqual(current.token, previous.token);

  const previousSession = await fetch(
    `${server.baseUrl}/api/v1/auth/me`,
    { headers: { cookie: previous.cookie } },
  );
  const currentSession = await fetch(
    `${server.baseUrl}/api/v1/auth/me`,
    { headers: { cookie: current.cookie } },
  );
  assert.equal(previousSession.status, 401);
  assert.equal(currentSession.status, 200);
});

test("session rotation rolls back the new session when revocation fails", async (context) => {
  const directory = mkdtempSync(join(tmpdir(), "briefready-auth-rotation-"));
  const databasePath = join(directory, "briefready.sqlite");
  const server = await startAuthServer({}, databasePath);
  context.after(async () => {
    await server.close();
    rmSync(directory, { recursive: true, force: true });
  });

  const signupResponse = await postJson(server.baseUrl, "signup", credentials());
  const previous = getCookie(signupResponse);
  const database = new DatabaseSync(databasePath);
  database.exec(`
    CREATE TRIGGER reject_session_revocation
    BEFORE UPDATE OF revoked_at ON sessions
    WHEN NEW.revoked_at IS NOT NULL
    BEGIN
      SELECT RAISE(ABORT, 'forced session revocation failure');
    END;
  `);
  database.close();

  const failedRotation = await postJson(
    server.baseUrl,
    "login",
    credentials(),
    { cookie: previous.cookie },
  );
  assert.equal(failedRotation.status, 500);
  assert.ok(server.service.authenticate(previous.token));

  const readDatabase = new DatabaseSync(databasePath, { readOnly: true });
  const sessionCount = readDatabase
    .prepare("SELECT COUNT(*) AS count FROM sessions")
    .get().count;
  readDatabase.close();
  assert.equal(sessionCount, 1, "failed rotation must not leave an orphan session");
});

test("production cookies include Secure and logout clears with matching flags", async (context) => {
  const server = await startAuthServer({ secureCookies: true });
  context.after(() => server.close());
  const signupResponse = await postJson(
    server.baseUrl,
    "signup",
    credentials(),
  );
  const { cookie } = getCookie(signupResponse);

  const response = await postJson(
    server.baseUrl,
    "logout",
    {},
    { cookie },
  );
  const clearCookie = response.headers.get("set-cookie");
  assert.equal(clearCookie.includes("Secure"), true);
  assert.equal(clearCookie.includes("HttpOnly"), true);
  assert.equal(clearCookie.includes("SameSite=Lax"), true);
  assert.equal(clearCookie.includes("Path=/"), true);
});

test("database stores only a hash of the opaque session token", async (context) => {
  const directory = mkdtempSync(join(tmpdir(), "briefready-auth-session-"));
  const databasePath = join(directory, "briefready.sqlite");
  const server = await startAuthServer({}, databasePath);
  context.after(async () => {
    await server.close();
    rmSync(directory, { recursive: true, force: true });
  });

  const response = await postJson(
    server.baseUrl,
    "signup",
    credentials(),
  );
  const { token } = getCookie(response);
  const database = new DatabaseSync(databasePath, { readOnly: true });
  const sessionRows = database
    .prepare("SELECT session_token_hash FROM sessions")
    .all();
  database.close();

  assert.equal(sessionRows.length, 1);
  assert.equal(
    sessionRows[0].session_token_hash,
    createHash("sha256").update(token).digest("hex"),
  );
  assert.notEqual(sessionRows[0].session_token_hash, token);
});

test("default password hasher creates and verifies an Argon2id hash", async (context) => {
  const server = await startAuthServer({
    useRealPasswordHasher: true,
  });
  context.after(() => server.close());

  const password = credentials().password;
  const signupResponse = await postJson(
    server.baseUrl,
    "signup",
    credentials(),
  );
  assert.equal(signupResponse.status, 201);
  const storedUser = server.repository.getUserByEmail("person@example.test");
  assert.ok(storedUser);
  assert.notEqual(storedUser.passwordHash, password);
  assert.match(
    storedUser.passwordHash,
    /^\$argon2id\$v=19\$m=65536,t=3,p=1\$/,
  );

  const loginResponse = await postJson(
    server.baseUrl,
    "login",
    credentials(),
  );
  assert.equal(loginResponse.status, 200);

  const incorrectPassword = await postJson(
    server.baseUrl,
    "login",
    credentials("person@example.test", "not the account password"),
  );
  assert.equal(incorrectPassword.status, 401);
});

test("legacy Argon2id hashes are upgraded on login without invalidating existing sessions", async (context) => {
  const directory = mkdtempSync(join(tmpdir(), "briefready-legacy-password-"));
  const databasePath = join(directory, "briefready.sqlite");
  const legacyPassword = "correct horse battery staple";
  const legacyHash = await argon2.hash(legacyPassword, {
    type: argon2.argon2id,
    memoryCost: 8_192,
    timeCost: 1,
    parallelism: 1,
  });
  const existingSessionToken = randomBytes(32).toString("hex");
  const existingSessionHash = createHash("sha256")
    .update(existingSessionToken)
    .digest("hex");
  const seedRepository = new AuthRepository(databasePath);
  const user = seedRepository.createUser(
    "legacy-user",
    "legacy@example.test",
    legacyHash,
    "2026-01-01T00:00:00.000Z",
  );
  assert.ok(user);
  seedRepository.createSession(
    existingSessionHash,
    user.id,
    "2026-01-01T00:00:00.000Z",
    "2099-01-01T00:00:00.000Z",
  );
  seedRepository.close();

  const server = await startAuthServer(
    { useRealPasswordHasher: true },
    databasePath,
  );
  context.after(async () => {
    await server.close();
    rmSync(directory, { recursive: true, force: true });
  });

  const response = await postJson(
    server.baseUrl,
    "login",
    credentials("legacy@example.test", legacyPassword),
  );
  assert.equal(response.status, 200);
  const updatedUser = server.repository.getUserByEmail("legacy@example.test");
  assert.ok(updatedUser);
  assert.equal(updatedUser.id, "legacy-user");
  assert.notEqual(updatedUser.passwordHash, legacyHash);
  assert.match(updatedUser.passwordHash, /^\$argon2id\$v=19\$m=65536,t=3,p=1\$/);
  assert.equal(await argon2.verify(updatedUser.passwordHash, legacyPassword), true);
  assert.ok(server.service.authenticate(existingSessionToken));
});

test("login preserves the existing account and its active session", async (context) => {
  const server = await startAuthServer();
  context.after(() => server.close());

  const signupResponse = await postJson(server.baseUrl, "signup", credentials());
  const existingSession = getCookie(signupResponse);
  const accountBefore = server.repository.getUserByEmail("person@example.test");
  assert.ok(accountBefore);

  const loginResponse = await postJson(server.baseUrl, "login", credentials());
  assert.equal(loginResponse.status, 200);

  const accountAfter = server.repository.getUserByEmail("person@example.test");
  assert.ok(accountAfter);
  assert.equal(accountAfter.id, accountBefore.id);
  assert.equal(accountAfter.email, accountBefore.email);
  assert.ok(server.service.authenticate(existingSession.token));
});

test("authentication response bodies never expose password hashes or session tokens", async (context) => {
  const server = await startAuthServer();
  context.after(() => server.close());

  const signupResponse = await postJson(server.baseUrl, "signup", credentials());
  const signupBody = await signupResponse.text();
  const signupSession = getCookie(signupResponse);
  const storedUser = server.repository.getUserByEmail("person@example.test");
  assert.ok(storedUser);

  const loginResponse = await postJson(server.baseUrl, "login", credentials());
  const loginBody = await loginResponse.text();
  const loginSession = getCookie(loginResponse);

  const meResponse = await fetch(`${server.baseUrl}/api/v1/auth/me`, {
    headers: { cookie: loginSession.cookie, origin: testOrigin },
  });
  const meBody = await meResponse.text();

  for (const body of [signupBody, loginBody, meBody]) {
    assert.equal(body.includes(storedUser.passwordHash), false);
    assert.equal(body.includes(signupSession.token), false);
    assert.equal(body.includes(loginSession.token), false);
  }
  assert.equal(JSON.parse(meBody).user.email, "person@example.test");
});

test("authentication changes preserve existing analysis, review, invitation, and clarification data", async (context) => {
  const directory = mkdtempSync(join(tmpdir(), "briefready-auth-data-preservation-"));
  const databasePath = join(directory, "briefready.sqlite");
  const server = await startAuthServer({}, databasePath);
  context.after(async () => {
    await server.close();
    rmSync(directory, { recursive: true, force: true });
  });

  const signupResponse = await postJson(server.baseUrl, "signup", credentials());
  const { cookie } = getCookie(signupResponse);
  const owner = server.repository.getUserByEmail("person@example.test");
  assert.ok(owner);

  const database = new DatabaseSync(databasePath);
  database.exec("PRAGMA foreign_keys = ON");
  database
    .prepare(
      "INSERT INTO analyses (id, input_text, extraction_json, created_at, user_id) VALUES (?, ?, ?, ?, ?)",
    )
    .run(
      "preserved-analysis",
      "The client requests a bakery website.",
      '{"candidates":[]}',
      "2026-01-01T00:00:00.000Z",
      owner.id,
    );
  database
    .prepare(
      "INSERT INTO analysis_review_items (analysis_id, temporary_id, status, edited_description) VALUES (?, ?, ?, ?)",
    )
    .run("preserved-analysis", "candidate-1", "accepted", "Edited requirement");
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
      owner.id,
      "2026-01-02T00:00:00.000Z",
      "status_changed",
      "pending",
      "accepted",
      null,
      null,
    );
  database
    .prepare(
      `INSERT INTO analysis_client_invitations
        (id, analysis_id, created_by_user_id, token_hash, invited_email,
         expires_at, revoked_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      "preserved-invitation",
      "preserved-analysis",
      owner.id,
      "a".repeat(64),
      "client@example.test",
      "2099-01-01T00:00:00.000Z",
      null,
      "2026-01-01T00:00:00.000Z",
    );
  database
    .prepare(
      `INSERT INTO analysis_clarification_responses
        (id, analysis_id, invitation_id, clarification_id, answer_text, status,
         owner_note, submitted_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      "preserved-response",
      "preserved-analysis",
      "preserved-invitation",
      "clar-1",
      "The launch is planned for May.",
      "reviewed",
      "Thanks for clarifying.",
      "2026-01-03T00:00:00.000Z",
      "2026-01-04T00:00:00.000Z",
    );
  database
    .prepare(
      `INSERT INTO analysis_clarification_response_events
        (id, response_id, actor_user_id, event_type, before_status,
         after_status, note, occurred_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      "preserved-response-event",
      "preserved-response",
      owner.id,
      "reviewed",
      "submitted",
      "reviewed",
      "Thanks for clarifying.",
      "2026-01-04T00:00:00.000Z",
    );

  const preservedTables = [
    "analyses",
    "analysis_review_items",
    "analysis_review_events",
    "analysis_client_invitations",
    "analysis_clarification_responses",
    "analysis_clarification_response_events",
  ];
  const snapshot = () =>
    Object.fromEntries(
      preservedTables.map((table) => [
        table,
        database
          .prepare(`SELECT * FROM ${table} ORDER BY rowid`)
          .all(),
      ]),
    );
  const before = snapshot();
  database.close();

  const loginResponse = await postJson(server.baseUrl, "login", credentials());
  assert.equal(loginResponse.status, 200);
  const logoutResponse = await postJson(
    server.baseUrl,
    "logout",
    {},
    { cookie },
  );
  assert.equal(logoutResponse.status, 204);

  const verifyDatabase = new DatabaseSync(databasePath, { readOnly: true });
  const after = Object.fromEntries(
    preservedTables.map((table) => [
      table,
      verifyDatabase.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all(),
    ]),
  );
  verifyDatabase.close();
  assert.deepEqual(after, before);
  assert.equal(server.repository.getUserByEmail("person@example.test").id, owner.id);
});

test("password reset stores only a hashed random token and builds its URL from CLIENT_ORIGIN", async (context) => {
  const directory = mkdtempSync(join(tmpdir(), "briefready-password-reset-token-"));
  const databasePath = join(directory, "briefready.sqlite");
  const server = await startAuthServer(
    { clientOrigin: "https://trusted.example" },
    databasePath,
  );
  context.after(async () => {
    await server.close();
    rmSync(directory, { recursive: true, force: true });
  });

  await postJson(server.baseUrl, "signup", credentials());
  const response = await postJson(
    server.baseUrl,
    "password-reset/request",
    { email: "person@example.test" },
    { host: "attacker.example" },
  );
  const responseBody = await response.text();
  const sentEmail = server.sentResetEmails[0];
  assert.ok(sentEmail);
  const resetUrl = new URL(sentEmail.resetUrl);
  const token = resetUrl.hash.slice(1);
  assert.equal(response.status, 202);
  assert.equal(sentEmail.email, "person@example.test");
  assert.equal(resetUrl.origin, "https://trusted.example");
  assert.equal(resetUrl.pathname, "/reset-password");
  assert.match(token, /^[a-f0-9]{64}$/);
  assert.equal(responseBody.includes(token), false);

  const database = new DatabaseSync(databasePath, { readOnly: true });
  const storedToken = database
    .prepare("SELECT token_hash, expires_at, created_at, used_at FROM password_reset_tokens")
    .get();
  database.close();
  assert.ok(storedToken);
  assert.equal(
    storedToken.token_hash,
    createHash("sha256").update(token).digest("hex"),
  );
  assert.notEqual(storedToken.token_hash, token);
  assert.equal(storedToken.used_at, null);
  assert.equal(
    new Date(storedToken.expires_at).getTime() -
      new Date(storedToken.created_at).getTime(),
    20 * 60 * 1_000,
  );
});

test("password reset request responds identically for registered and unknown email addresses", async (context) => {
  const server = await startAuthServer();
  context.after(() => server.close());
  await postJson(server.baseUrl, "signup", credentials());

  const known = await postJson(server.baseUrl, "password-reset/request", {
    email: "person@example.test",
  });
  const unknown = await postJson(server.baseUrl, "password-reset/request", {
    email: "nobody@example.test",
  });

  assert.equal(known.status, 202);
  assert.equal(unknown.status, 202);
  assert.equal(await known.text(), await unknown.text());
  assert.equal(server.sentResetEmails.length, 1);
});

test("password reset request is rate limited by client address", async (context) => {
  const server = await startAuthServer();
  context.after(() => server.close());

  const responses = [];
  for (let attempt = 0; attempt < 6; attempt += 1) {
    responses.push(
      await postJson(server.baseUrl, "password-reset/request", {
        email: `unknown-${attempt}@example.test`,
      }),
    );
  }
  assert.deepEqual(
    responses.slice(0, 5).map((response) => response.status),
    [202, 202, 202, 202, 202],
  );
  assert.equal(responses[5].status, 429);
  assert.equal(responses[5].headers.get("retry-after") !== null, true);
});

test("password reset limits persist across separate application repositories", async (context) => {
  const directory = mkdtempSync(join(tmpdir(), "briefready-password-reset-shared-limit-"));
  const databasePath = join(directory, "briefready.sqlite");
  const firstServer = await startAuthServer({}, databasePath);
  const secondServer = await startAuthServer({}, databasePath);
  context.after(async () => {
    await firstServer.close();
    await secondServer.close();
    rmSync(directory, { recursive: true, force: true });
  });

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const response = await postJson(
      firstServer.baseUrl,
      "password-reset/request",
      { email: `unknown-${attempt}@example.test` },
    );
    assert.equal(response.status, 202);
  }

  const blocked = await postJson(
    secondServer.baseUrl,
    "password-reset/request",
    { email: "another-unknown@example.test" },
  );
  assert.equal(blocked.status, 429);
});

test("password reset tokens expire and cannot be reused", async (context) => {
  const directory = mkdtempSync(join(tmpdir(), "briefready-password-reset-expiry-"));
  const databasePath = join(directory, "briefready.sqlite");
  let now = new Date("2026-12-11T00:00:00.000Z");
  const server = await startAuthServer({ now: () => now }, databasePath);
  context.after(async () => {
    await server.close();
    rmSync(directory, { recursive: true, force: true });
  });
  const signup = await postJson(server.baseUrl, "signup", credentials());
  const oldSession = getCookie(signup);
  await postJson(server.baseUrl, "password-reset/request", {
    email: "person@example.test",
  });
  const token = new URL(server.sentResetEmails[0].resetUrl).hash.slice(1);

  now = new Date(now.getTime() + 20 * 60 * 1_000 + 1);
  const expired = await postJson(server.baseUrl, "password-reset/confirm", {
    token,
    password: "a different secure phrase 2026",
  });
  assert.equal(expired.status, 400);
  assert.equal((await expired.json()).error.code, "INVALID_PASSWORD_RESET_TOKEN");
  assert.ok(server.service.authenticate(oldSession.token));

  now = new Date("2026-12-11T00:00:00.000Z");
  await postJson(server.baseUrl, "password-reset/request", {
    email: "person@example.test",
  });
  const freshToken = new URL(server.sentResetEmails[1].resetUrl).hash.slice(1);
  const reset = await postJson(server.baseUrl, "password-reset/confirm", {
    token: freshToken,
    password: "a different secure phrase 2026",
  });
  assert.equal(reset.status, 200);

  const replay = await postJson(server.baseUrl, "password-reset/confirm", {
    token: freshToken,
    password: "yet another secure phrase 2026",
  });
  assert.equal(replay.status, 400);
  assert.equal((await replay.json()).error.code, "INVALID_PASSWORD_RESET_TOKEN");
  assert.equal(server.service.authenticate(oldSession.token), null);
});

test("a newer reset request supersedes the earlier outstanding token", async (context) => {
  const server = await startAuthServer();
  context.after(() => server.close());
  await postJson(server.baseUrl, "signup", credentials());

  await postJson(server.baseUrl, "password-reset/request", {
    email: "person@example.test",
  });
  const firstToken = new URL(server.sentResetEmails[0].resetUrl).hash.slice(1);
  await postJson(server.baseUrl, "password-reset/request", {
    email: "person@example.test",
  });
  const secondToken = new URL(server.sentResetEmails[1].resetUrl).hash.slice(1);

  const superseded = await postJson(
    server.baseUrl,
    "password-reset/confirm",
    {
      token: firstToken,
      password: "a fresh password-manager phrase",
    },
  );
  const latest = await postJson(
    server.baseUrl,
    "password-reset/confirm",
    {
      token: secondToken,
      password: "a fresh password-manager phrase",
    },
  );

  assert.equal(superseded.status, 400);
  assert.equal(latest.status, 200);
});

test("password reset enforces the password policy and preserves a valid token after rejection", async (context) => {
  const server = await startAuthServer({
    compromisedPasswordChecker: {
      isCompromised: async (password) =>
        password === "a known compromised phrase",
    },
  });
  context.after(() => server.close());
  await postJson(server.baseUrl, "signup", credentials());
  await postJson(server.baseUrl, "password-reset/request", {
    email: "person@example.test",
  });
  const token = new URL(server.sentResetEmails[0].resetUrl).hash.slice(1);

  const weak = await postJson(server.baseUrl, "password-reset/confirm", {
    token,
    password: "Password123456",
  });
  assert.equal(weak.status, 400);
  assert.equal((await weak.json()).error.code, "WEAK_PASSWORD");

  const compromised = await postJson(server.baseUrl, "password-reset/confirm", {
    token,
    password: "a known compromised phrase",
  });
  assert.equal(compromised.status, 400);
  assert.equal((await compromised.json()).error.code, "COMPROMISED_PASSWORD");

  const valid = await postJson(server.baseUrl, "password-reset/confirm", {
    token,
    password: "a fresh password-manager phrase",
  });
  assert.equal(valid.status, 200);
});

test("password reset atomically changes the password, consumes the token, and revokes every session", async (context) => {
  const server = await startAuthServer();
  context.after(() => server.close());
  const signup = await postJson(server.baseUrl, "signup", credentials());
  const firstSession = getCookie(signup);
  const login = await postJson(server.baseUrl, "login", credentials());
  const secondSession = getCookie(login);
  await postJson(server.baseUrl, "password-reset/request", {
    email: "person@example.test",
  });
  const token = new URL(server.sentResetEmails[0].resetUrl).hash.slice(1);

  const reset = await postJson(server.baseUrl, "password-reset/confirm", {
    token,
    password: "a fresh password-manager phrase",
  });
  assert.equal(reset.status, 200);
  assert.equal(server.service.authenticate(firstSession.token), null);
  assert.equal(server.service.authenticate(secondSession.token), null);
  assert.equal(
    (
      await postJson(
        server.baseUrl,
        "login",
        credentials("person@example.test", "a fresh password-manager phrase"),
      )
    ).status,
    200,
  );
});

test("only one of two concurrent password-reset confirmations can consume a token", async (context) => {
  const server = await startAuthServer();
  context.after(() => server.close());
  await postJson(server.baseUrl, "signup", credentials());
  await postJson(server.baseUrl, "password-reset/request", {
    email: "person@example.test",
  });
  const token = new URL(server.sentResetEmails[0].resetUrl).hash.slice(1);
  const body = {
    token,
    password: "a fresh password-manager phrase",
  };

  const responses = await Promise.all([
    postJson(server.baseUrl, "password-reset/confirm", body),
    postJson(server.baseUrl, "password-reset/confirm", body),
  ]);
  assert.deepEqual(
    responses.map((response) => response.status).sort(),
    [200, 400],
  );
});

test("password reset rolls back token consumption and password update if session revocation fails", async (context) => {
  const directory = mkdtempSync(join(tmpdir(), "briefready-password-reset-rollback-"));
  const databasePath = join(directory, "briefready.sqlite");
  const server = await startAuthServer({}, databasePath);
  context.after(async () => {
    await server.close();
    rmSync(directory, { recursive: true, force: true });
  });
  const signup = await postJson(server.baseUrl, "signup", credentials());
  const session = getCookie(signup);
  const originalPasswordHash = server.repository.getUserByEmail(
    "person@example.test",
  ).passwordHash;
  await postJson(server.baseUrl, "password-reset/request", {
    email: "person@example.test",
  });
  const token = new URL(server.sentResetEmails[0].resetUrl).hash.slice(1);
  const tokenHash = createHash("sha256").update(token).digest("hex");

  const database = new DatabaseSync(databasePath);
  database.exec(`
    CREATE TRIGGER reject_reset_session_revocation
    BEFORE UPDATE OF revoked_at ON sessions
    WHEN NEW.revoked_at IS NOT NULL
    BEGIN
      SELECT RAISE(ABORT, 'forced session revocation failure');
    END;
  `);
  database.close();

  const failed = await postJson(server.baseUrl, "password-reset/confirm", {
    token,
    password: "a fresh password-manager phrase",
  });
  assert.equal(failed.status, 500);
  assert.equal(server.service.authenticate(session.token)?.email, "person@example.test");
  assert.equal(
    server.repository.getUserByEmail("person@example.test").passwordHash,
    originalPasswordHash,
  );

  const verify = new DatabaseSync(databasePath, { readOnly: true });
  const resetToken = verify
    .prepare("SELECT used_at FROM password_reset_tokens WHERE token_hash = ?")
    .get(tokenHash);
  verify.close();
  assert.equal(resetToken.used_at, null);
});

test("provider failures log only safe diagnostics and preserve the generic reset response", async (context) => {
  const directory = mkdtempSync(join(tmpdir(), "briefready-password-reset-mail-failure-"));
  const databasePath = join(directory, "briefready.sqlite");
  const apiKey = "private-resend-api-key";
  const recipient = "person@example.test";
  const unsafeProviderBody =
    "private-resend-api-key person@example.test private-password private-token https://briefready.test/reset-password#private-token";
  const requestId = "123e4567-e89b-12d3-a456-426614174000";
  const logged = [];
  const originalConsoleError = console.error;
  const server = await startAuthServer(
    {
      passwordResetEmailService: new ResendPasswordResetEmailService(
        apiKey,
        "security@example.test",
        true,
        async () =>
          new Response(unsafeProviderBody, {
            status: 403,
            headers: { "x-resend-id": requestId },
          }),
      ),
    },
    databasePath,
  );
  context.after(async () => {
    await server.close();
    rmSync(directory, { recursive: true, force: true });
  });

  console.error = (...args) => logged.push(args);
  try {
    await postJson(server.baseUrl, "signup", credentials());
    const failedProvider = await postJson(
      server.baseUrl,
      "password-reset/request",
      { email: recipient },
    );
    const unknownAccount = await postJson(
      server.baseUrl,
      "password-reset/request",
      { email: "nobody@example.test" },
    );
    assert.equal(failedProvider.status, 202);
    assert.equal(unknownAccount.status, 202);
    const failedBody = await failedProvider.text();
    assert.equal(failedBody, await unknownAccount.text());
    await new Promise((resolve) => setImmediate(resolve));
  } finally {
    console.error = originalConsoleError;
  }

  assert.deepEqual(logged, [
    [
      "Password reset email delivery failed.",
      {
        provider: "resend",
        category: "provider_auth_or_sender_restriction",
        httpStatus: 403,
        requestId,
      },
    ],
  ]);
  const serializedLog = JSON.stringify(logged);
  for (const sensitiveValue of [
    apiKey,
    recipient,
    "private-password",
    "private-token",
    "https://briefready.test/reset-password",
    unsafeProviderBody,
  ]) {
    assert.equal(serializedLog.includes(sensitiveValue), false);
  }

  const database = new DatabaseSync(databasePath, { readOnly: true });
  const remainingTokens = database
    .prepare("SELECT COUNT(*) AS count FROM password_reset_tokens")
    .get().count;
  database.close();
  assert.equal(remainingTokens, 0);
});

test("password-reset request does not wait for email-provider latency", async (context) => {
  let releaseDelivery;
  const deliveryGate = new Promise((resolve) => {
    releaseDelivery = resolve;
  });
  let deliveryCompleted = false;
  const server = await startAuthServer({
    passwordResetEmailService: {
      enabled: true,
      async sendPasswordResetEmail() {
        await deliveryGate;
        deliveryCompleted = true;
      },
    },
  });
  context.after(() => server.close());
  await postJson(server.baseUrl, "signup", credentials());

  const response = await postJson(server.baseUrl, "password-reset/request", {
    email: "person@example.test",
  });
  assert.equal(response.status, 202);
  assert.equal(deliveryCompleted, false);

  releaseDelivery();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(deliveryCompleted, true);
});

test("disabled development email delivery does not create reset tokens or reveal account existence", async (context) => {
  const directory = mkdtempSync(join(tmpdir(), "briefready-password-reset-disabled-"));
  const databasePath = join(directory, "briefready.sqlite");
  const server = await startAuthServer(
    {
      passwordResetEmailService: {
        enabled: false,
        async sendPasswordResetEmail() {
          throw new Error("must not send during development or tests");
        },
      },
    },
    databasePath,
  );
  context.after(async () => {
    await server.close();
    rmSync(directory, { recursive: true, force: true });
  });
  await postJson(server.baseUrl, "signup", credentials());

  const response = await postJson(server.baseUrl, "password-reset/request", {
    email: "person@example.test",
  });
  assert.equal(response.status, 202);
  assert.equal(server.sentResetEmails.length, 0);

  const database = new DatabaseSync(databasePath, { readOnly: true });
  const tokenCount = database
    .prepare("SELECT COUNT(*) AS count FROM password_reset_tokens")
    .get().count;
  database.close();
  assert.equal(tokenCount, 0);
});
