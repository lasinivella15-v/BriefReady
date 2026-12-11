import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import express from "express";
import { test } from "node:test";
import { AuthRepository } from "../dist/repositories/auth.repository.js";
import { AuthService } from "../dist/services/auth.service.js";
import {
  errorHandler,
  notFoundHandler,
} from "../dist/middleware/error-handler.js";
import { createAuthRouter } from "../dist/routes/auth.routes.js";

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
  const repository = new AuthRepository(databasePath);
  const service = new AuthService(repository, {
    passwordHasher: options.useRealPasswordHasher
      ? undefined
      : options.passwordHasher ?? new TestPasswordHasher(),
    now: options.now,
  });
  const app = express();
  app.use(express.json({ limit: "100kb" }));
  app.use("/api/v1/auth", createAuthRouter(service, options.secureCookies ?? false));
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
  assert.equal(storedUser.passwordHash.startsWith("$argon2id$"), true);

  const loginResponse = await postJson(
    server.baseUrl,
    "login",
    credentials(),
  );
  assert.equal(loginResponse.status, 200);
});
