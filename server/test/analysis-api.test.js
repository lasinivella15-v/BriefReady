import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import express from "express";
import { test } from "node:test";
import healthRouter from "../dist/routes/health.routes.js";
import { createAnalysisRouter } from "../dist/routes/analysis.routes.js";
import { AnalysisRepository } from "../dist/repositories/analysis.repository.js";
import { AuthRepository } from "../dist/repositories/auth.repository.js";
import { AuthService } from "../dist/services/auth.service.js";
import { ApiError } from "../dist/utils/api-error.js";
import { createAuthRouter } from "../dist/routes/auth.routes.js";
import {
  errorHandler,
  notFoundHandler,
} from "../dist/middleware/error-handler.js";
import { createAnalysisService } from "../dist/services/analysis.service.js";
import { createClientPortalRouter } from "../dist/routes/client-portal.routes.js";
import { createNotificationRouter } from "../dist/routes/notification.routes.js";

const testPasswordHasher = {
  async hash() {
    return "$argon2id$v=19$m=65536,t=3,p=1$analysis-test-salt$analysis-test-hash";
  },
  async verify() {
    return true;
  },
};
const testOrigin = "https://briefready.test";

function createCandidate(inputText, sourceQuotation, temporaryId) {
  const startPosition = inputText.indexOf(sourceQuotation);

  return {
    temporaryId,
    description:
      sourceQuotation === "customers can view products"
        ? "Customers can view bakery products."
        : "Customers can place orders.",
    category: "Functional Requirement",
    statementNature: "Explicit Statement",
    sourceQuotation,
    startPosition,
    endPosition: startPosition + sourceQuotation.length,
    explanation: "The request explicitly says customers can view products.",
    unresolvedDetails: [],
    ambiguityForReview: null,
    requiresHumanReview: false,
  };
}

function createEvidence(inputText, quotation) {
  const startPosition = inputText.indexOf(quotation);
  return {
    quotation,
    startPosition,
    endPosition: startPosition + quotation.length,
  };
}

function createRiskExtraction(
  inputText,
  riskId = "risk-confidential-export",
  explanation = "Exporting confidential customer records could expose sensitive information.",
) {
  const sourceReference = createEvidence(inputText, inputText);
  const candidate = {
    ...createCandidate(inputText, inputText, "candidate-export"),
    description: inputText,
    explanation: "The request explicitly describes report export.",
    sourceReferenceCheck: {
      quotation: "exact_match",
      positions: "matches_quote",
    },
  };

  return {
    candidates: [candidate],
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
          candidateTemporaryId: candidate.temporaryId,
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
          explanation,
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

async function startTestServer(
  analysisService,
  rateLimitConfig = {
    maxRequests: 10_000,
    windowMs: 15 * 60 * 1000,
  },
) {
  const directory = mkdtempSync(join(tmpdir(), "briefready-analysis-api-"));
  const databasePath = join(directory, "briefready.sqlite");
  const analysisRepository = new AnalysisRepository(databasePath);
  const app = express();
  const authRepository = new AuthRepository(databasePath);
  const authService = new AuthService(authRepository, {
    passwordHasher: testPasswordHasher,
    compromisedPasswordChecker: {
      isCompromised: async () => false,
    },
  });
  app.use(express.json({ limit: "100kb" }));
  app.use("/api", healthRouter);
  app.use(
    "/api/v1/auth",
    createAuthRouter(authService, false, testOrigin),
  );
  app.use(
    "/api/v1/analyses",
    createAnalysisRouter(
      analysisService,
      analysisRepository,
      authService,
      false,
      rateLimitConfig,
    ),
  );
  app.use(
    "/api/v1/notifications",
    createNotificationRouter(analysisRepository, authService, false),
  );
  app.use(
    "/api/v1/client-portals",
    createClientPortalRouter(analysisRepository),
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
    baseUrl: `http://127.0.0.1:${address.port}`,
    databasePath,
    close: async () => {
      try {
        await new Promise((resolve, reject) => {
          server.close((error) => (error ? reject(error) : resolve()));
        });
      } finally {
        analysisRepository.close();
        authRepository.close();
        rmSync(directory, { recursive: true, force: true });
      }
    },
    analysisRepository,
  };
}

async function createUserSession(server, email = "owner@example.test") {
  const response = await fetch(`${server.baseUrl}/api/v1/auth/signup`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: testOrigin,
    },
    body: JSON.stringify({
      email,
      password: "correct horse battery staple",
    }),
  });
  assert.equal(response.status, 201);
  const body = await response.json();
  const setCookie = response.headers.get("set-cookie");
  assert.ok(setCookie);
  const cookie = setCookie.split(";")[0];
  return { cookie, user: body.user };
}

function postIdempotentAnalysis(server, cookie, inputText, idempotencyKey) {
  return fetch(`${server.baseUrl}/api/v1/analyses`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      cookie,
      ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
    },
    body: JSON.stringify({ inputText }),
  });
}

function getRateLimitCount(server, userId) {
  const database = new DatabaseSync(server.databasePath, { readOnly: true });
  try {
    const row = database
      .prepare(
        "SELECT request_count FROM analysis_rate_limit_counters WHERE user_id = ?",
      )
      .get(userId);
    return row?.request_count ?? 0;
  } finally {
    database.close();
  }
}

test("POST returns original input and a mocked extraction", async (context) => {
  const inputText =
    "  I need a bakery website where customers can view products and place orders. \n";
  let generateCallCount = 0;
  const analyze = createAnalysisService({
    apiKey: "test-key",
    model: "test-model",
    generateText: async (request) => {
      generateCallCount += 1;
      assert.equal(request.originalInputText, inputText);
      assert.equal(request.model, "test-model");
      const candidates = [
        createCandidate(
          inputText,
          "customers can view products",
          "candidate-1",
        ),
        createCandidate(inputText, "place orders", "candidate-2"),
      ];
      return JSON.stringify({
        candidates,
        analysisOutput: {
          version: 1,
          projectBrief: {
            objective: {
              text: "Build a bakery website.",
              statementNature: "fact",
              sourceReferences: [
                createEvidence(inputText, "bakery website"),
              ],
              requiresHumanReview: false,
            },
            scope: null,
            targetUsers: [
              {
                text: "Customers",
                statementNature: "fact",
                sourceReferences: [createEvidence(inputText, "customers")],
                requiresHumanReview: false,
              },
            ],
            keyCapabilities: [],
            constraints: [],
          },
          requirements: candidates.map((candidate, index) => ({
            id: `requirement-${index + 1}`,
            candidateTemporaryId: candidate.temporaryId,
            description: candidate.description,
            category: "Functional",
            statementNature: "fact",
            sourceReferences: [
              createEvidence(inputText, candidate.sourceQuotation),
            ],
            requiresHumanReview: false,
          })),
          deliverables: [],
          clarifications: [
            {
              id: "clarification-payment",
              question: "Which payment methods should be supported?",
              relatedRequirementIds: ["requirement-2"],
              sourceReferences: [createEvidence(inputText, "place orders")],
              reason: "The request does not specify payment methods.",
            },
          ],
        },
        qualityReview: { version: 1, findings: [], risks: [] },
      });
    },
  });

  const server = await startTestServer(analyze);
  context.after(() => server.close());
  const { cookie, user } = await createUserSession(server);

  const healthResponse = await fetch(`${server.baseUrl}/api/health`);
  assert.equal(healthResponse.status, 200);
  assert.equal((await healthResponse.json()).status, "ok");

  const response = await fetch(`${server.baseUrl}/api/v1/analyses`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ inputText }),
  });
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.inputText, inputText);
  assert.equal(generateCallCount, 1);
  assert.equal(
    body.extraction.candidates[0].sourceReferenceCheck.quotation,
    "exact_match",
  );
  assert.equal(
    body.extraction.candidates[0].sourceReferenceCheck.positions,
    "matches_quote",
  );
  assert.equal(body.extraction.candidates.length, 2);
  assert.equal(body.extraction.analysisOutput.version, 1);
  assert.deepEqual(body.extraction.qualityReview, {
    version: 1,
    findings: [],
    risks: [],
  });
  assert.equal(
    body.extraction.analysisOutput.requirements[0].candidateTemporaryId,
    body.extraction.candidates[0].temporaryId,
  );
  assert.equal(typeof body.id, "string");
  assert.equal(body.reviewItems.length, 2);
  assert.equal(body.reviewItems[0].status, "pending");
  assert.equal(
    server.analysisRepository.getByIdForUser(body.id, user.id)?.id,
    body.id,
  );
  assert.equal(
    body.extraction.candidates.some((candidate) =>
      /online payment|delivery|registration|admin dashboard/i.test(
        candidate.description,
      ),
    ),
    false,
  );
  assert.equal("priority" in body.extraction.candidates[0], false);
  assert.equal("evidenceSupport" in body.extraction.candidates[0], false);
});

test("idempotent sequential retries return the saved result without duplicate records", async (context) => {
  const inputText =
    "Staff can export reports containing confidential customer records.";
  let analyzeCallCount = 0;
  const server = await startTestServer(async (requestText) => {
    analyzeCallCount += 1;
    return createRiskExtraction(requestText);
  });
  context.after(() => server.close());
  const { cookie, user } = await createUserSession(server);
  const idempotencyKey = "00000000-0000-4000-8000-000000000101";

  const firstResponse = await postIdempotentAnalysis(
    server,
    cookie,
    inputText,
    idempotencyKey,
  );
  const first = await firstResponse.json();
  const retryResponse = await postIdempotentAnalysis(
    server,
    cookie,
    inputText,
    idempotencyKey,
  );
  const retry = await retryResponse.json();

  assert.equal(firstResponse.status, 200);
  assert.equal(retryResponse.status, 200);
  assert.equal(retry.id, first.id);
  assert.equal(analyzeCallCount, 1);

  const database = new DatabaseSync(server.databasePath);
  const storedIdempotency = database
    .prepare(
      `SELECT request_fingerprint, analysis_id
       FROM analysis_idempotency_records
       WHERE user_id = ? AND key_hash = ?`,
    )
    .get(
      user.id,
      createHash("sha256").update(idempotencyKey).digest("hex"),
    );
  assert.equal(
    storedIdempotency.request_fingerprint,
    createHash("sha256").update(inputText).digest("hex"),
  );
  assert.equal(storedIdempotency.analysis_id, first.id);
  assert.equal(
    database
      .prepare("SELECT COUNT(*) AS count FROM analyses WHERE user_id = ?")
      .get(user.id).count,
    1,
  );
  assert.equal(
    database
      .prepare(
        "SELECT COUNT(*) AS count FROM analysis_review_items WHERE analysis_id = ?",
      )
      .get(first.id).count,
    first.reviewItems.length,
  );
  assert.equal(
    database
      .prepare(
        "SELECT COUNT(*) AS count FROM notifications WHERE user_id = ? AND analysis_id = ?",
      )
      .get(user.id, first.id).count,
    1,
  );
  database.close();
  assert.equal(getRateLimitCount(server, user.id), 1);
});

test("analysis rate limit returns a consistent 429 and Retry-After header", async (context) => {
  let analyzeCallCount = 0;
  const server = await startTestServer(
    async (requestText) => {
      analyzeCallCount += 1;
      return createRiskExtraction(requestText);
    },
    { maxRequests: 1, windowMs: 60_000 },
  );
  context.after(() => server.close());
  const { cookie, user } = await createUserSession(server);
  const inputText = "Staff can export confidential customer records securely.";

  const acceptedResponse = await postIdempotentAnalysis(
    server,
    cookie,
    inputText,
    "00000000-0000-4000-8000-000000000121",
  );
  const limitedResponse = await postIdempotentAnalysis(
    server,
    cookie,
    inputText,
    "00000000-0000-4000-8000-000000000122",
  );
  const limitedBody = await limitedResponse.json();
  const retryAfter = limitedResponse.headers.get("retry-after");

  assert.equal(acceptedResponse.status, 200);
  assert.equal(limitedResponse.status, 429);
  assert.deepEqual(limitedBody, {
    error: {
      code: "ANALYSIS_RATE_LIMITED",
      message:
        "You have reached the analysis limit. Please wait before trying again.",
    },
  });
  assert.match(retryAfter, /^\d+$/);
  assert.ok(Number(retryAfter) >= 1 && Number(retryAfter) <= 60);
  assert.equal(analyzeCallCount, 1);
  assert.equal(getRateLimitCount(server, user.id), 1);
});

test("analysis rate limiting uses the timestamp after acquiring the write lock", async (context) => {
  let analyzeCallCount = 0;
  const server = await startTestServer(
    async (requestText) => {
      analyzeCallCount += 1;
      return createRiskExtraction(requestText);
    },
    { maxRequests: 1, windowMs: 60_000 },
  );
  context.after(() => server.close());
  const { cookie, user } = await createUserSession(server);
  const database = server.analysisRepository.database;
  const originalExec = database.exec.bind(database);
  const originalNow = Date.now;
  const originalAdmission =
    server.analysisRepository.admitAnalysisRequest.bind(
      server.analysisRepository,
    );
  const previousWindowTimestamp = 119_999;
  const acquiredLockTimestamp = 120_500;
  const acquiredWindowStart = 120_000;

  database
    .prepare(
      `INSERT INTO analysis_rate_limit_counters
         (user_id, window_start, request_count)
       VALUES (?, ?, 1)`,
    )
    .run(user.id, acquiredWindowStart);

  let simulatedNow = previousWindowTimestamp;
  database.exec = (statement) => {
    const result = originalExec(statement);
    if (statement === "BEGIN IMMEDIATE") {
      simulatedNow = acquiredLockTimestamp;
    }
    return result;
  };
  server.analysisRepository.admitAnalysisRequest = (...args) => {
    simulatedNow = previousWindowTimestamp;
    Date.now = () => simulatedNow;
    try {
      return originalAdmission(...args);
    } finally {
      Date.now = originalNow;
    }
  };

  try {
    const response = await postIdempotentAnalysis(
      server,
      cookie,
      "Staff can export confidential customer records securely.",
    );

    assert.equal(response.status, 429);
    assert.equal(response.headers.get("retry-after"), "60");
    assert.equal(analyzeCallCount, 0);
    assert.equal(getRateLimitCount(server, user.id), 1);
  } finally {
    Date.now = originalNow;
    database.exec = originalExec;
    server.analysisRepository.admitAnalysisRequest = originalAdmission;
  }
});

test("analysis rate limits are independent for authenticated users", async (context) => {
  const server = await startTestServer(
    async (requestText) => createRiskExtraction(requestText),
    { maxRequests: 1, windowMs: 60_000 },
  );
  context.after(() => server.close());
  const firstUser = await createUserSession(server, "limit-one@example.test");
  const secondUser = await createUserSession(server, "limit-two@example.test");
  const inputText = "Staff can export confidential customer records securely.";

  const firstAccepted = await postIdempotentAnalysis(
    server,
    firstUser.cookie,
    inputText,
    "00000000-0000-4000-8000-000000000123",
  );
  const firstLimited = await postIdempotentAnalysis(
    server,
    firstUser.cookie,
    inputText,
    "00000000-0000-4000-8000-000000000124",
  );
  const secondAccepted = await postIdempotentAnalysis(
    server,
    secondUser.cookie,
    inputText,
    "00000000-0000-4000-8000-000000000123",
  );

  assert.equal(firstAccepted.status, 200);
  assert.equal(firstLimited.status, 429);
  assert.equal(secondAccepted.status, 200);
  assert.equal(getRateLimitCount(server, firstUser.user.id), 1);
  assert.equal(getRateLimitCount(server, secondUser.user.id), 1);
});

test("completed idempotent replay bypasses the limit and changed input does not consume allowance", async (context) => {
  const server = await startTestServer(
    async (requestText) => createRiskExtraction(requestText),
    { maxRequests: 2, windowMs: 60_000 },
  );
  context.after(() => server.close());
  const { cookie, user } = await createUserSession(server);
  const key = "00000000-0000-4000-8000-000000000125";
  const inputText = "Staff can export confidential customer records securely.";

  const first = await postIdempotentAnalysis(server, cookie, inputText, key);
  const firstBody = await first.json();
  const replay = await postIdempotentAnalysis(server, cookie, inputText, key);
  const replayBody = await replay.json();
  const changed = await postIdempotentAnalysis(
    server,
    cookie,
    "Staff can archive confidential customer records securely.",
    key,
  );
  const changedBody = await changed.json();
  const secondNewRequest = await postIdempotentAnalysis(
    server,
    cookie,
    inputText,
    "00000000-0000-4000-8000-000000000126",
  );
  const finalNewRequest = await postIdempotentAnalysis(
    server,
    cookie,
    inputText,
    "00000000-0000-4000-8000-000000000127",
  );

  assert.equal(first.status, 200);
  assert.equal(replay.status, 200);
  assert.equal(replayBody.id, firstBody.id);
  assert.equal(changed.status, 409);
  assert.equal(changedBody.error.code, "IDEMPOTENCY_KEY_REUSED");
  assert.equal(secondNewRequest.status, 200);
  assert.equal(finalNewRequest.status, 429);
  assert.equal(getRateLimitCount(server, user.id), 2);
});

test("keyless analysis requests each consume an allowance", async (context) => {
  let analyzeCallCount = 0;
  const server = await startTestServer(
    async (requestText) => {
      analyzeCallCount += 1;
      return createRiskExtraction(requestText);
    },
    { maxRequests: 1, windowMs: 60_000 },
  );
  context.after(() => server.close());
  const { cookie, user } = await createUserSession(server);
  const inputText = "Staff can export confidential customer records securely.";

  const first = await postIdempotentAnalysis(server, cookie, inputText);
  const second = await postIdempotentAnalysis(server, cookie, inputText);

  assert.equal(first.status, 200);
  assert.equal(second.status, 429);
  assert.equal(analyzeCallCount, 1);
  assert.equal(getRateLimitCount(server, user.id), 1);
});

test("concurrent new requests cannot both consume the final allowance", async (context) => {
  let analyzeCallCount = 0;
  let releaseAnalysis;
  let signalAnalysisStarted;
  const analysisGate = new Promise((resolve) => {
    releaseAnalysis = resolve;
  });
  const analysisStarted = new Promise((resolve) => {
    signalAnalysisStarted = resolve;
  });
  const server = await startTestServer(async (requestText) => {
    analyzeCallCount += 1;
    signalAnalysisStarted();
    await analysisGate;
    return createRiskExtraction(requestText);
  }, { maxRequests: 1, windowMs: 60_000 });
  context.after(async () => {
    releaseAnalysis();
    await server.close();
  });
  const { cookie, user } = await createUserSession(server);
  const inputText = "Staff can export confidential customer records securely.";
  const firstResponsePromise = postIdempotentAnalysis(
    server,
    cookie,
    inputText,
    "00000000-0000-4000-8000-000000000128",
  );

  await analysisStarted;
  const competingResponse = await postIdempotentAnalysis(
    server,
    cookie,
    inputText,
    "00000000-0000-4000-8000-000000000129",
  );
  releaseAnalysis();
  const firstResponse = await firstResponsePromise;

  assert.equal(firstResponse.status, 200);
  assert.equal(competingResponse.status, 429);
  assert.equal(analyzeCallCount, 1);
  assert.equal(getRateLimitCount(server, user.id), 1);
});

test("failed analysis consumes an allowance and can be retried with the same key", async (context) => {
  let analyzeCallCount = 0;
  const server = await startTestServer(
    async (requestText) => {
      analyzeCallCount += 1;
      if (analyzeCallCount === 1) {
        throw new ApiError(
          502,
          "GEMINI_REQUEST_FAILED",
          "The requirement extraction service could not complete the request.",
        );
      }
      return createRiskExtraction(requestText);
    },
    { maxRequests: 2, windowMs: 60_000 },
  );
  context.after(() => server.close());
  const { cookie, user } = await createUserSession(server);
  const inputText = "Staff can export confidential customer records securely.";
  const idempotencyKey = "00000000-0000-4000-8000-000000000130";

  const failedResponse = await postIdempotentAnalysis(
    server,
    cookie,
    inputText,
    idempotencyKey,
  );
  const retryResponse = await postIdempotentAnalysis(
    server,
    cookie,
    inputText,
    idempotencyKey,
  );

  assert.equal(failedResponse.status, 502);
  assert.equal(retryResponse.status, 200);
  assert.equal(analyzeCallCount, 2);
  assert.equal(getRateLimitCount(server, user.id), 2);
});

test("persistence rollback and claim cleanup do not refund an allowance", async (context) => {
  const server = await startTestServer(
    async (requestText) => createRiskExtraction(requestText),
    { maxRequests: 2, windowMs: 60_000 },
  );
  context.after(() => server.close());
  const { cookie, user } = await createUserSession(server);
  const inputText = "Staff can export confidential customer records securely.";
  const idempotencyKey = "00000000-0000-4000-8000-000000000132";
  const database = new DatabaseSync(server.databasePath);
  database.exec(`
    CREATE TRIGGER fail_analysis_review_item_insert
    BEFORE INSERT ON analysis_review_items
    BEGIN
      SELECT RAISE(ABORT, 'forced analysis persistence failure');
    END;
  `);

  try {
    const failedResponse = await postIdempotentAnalysis(
      server,
      cookie,
      inputText,
      idempotencyKey,
    );

    assert.equal(failedResponse.status, 500);
    assert.equal(getRateLimitCount(server, user.id), 1);
    assert.equal(
      database
        .prepare("SELECT COUNT(*) AS count FROM analyses WHERE user_id = ?")
        .get(user.id).count,
      0,
    );
    assert.equal(
      database
        .prepare("SELECT COUNT(*) AS count FROM analysis_idempotency_claims")
        .get().count,
      0,
    );
  } finally {
    database.exec("DROP TRIGGER IF EXISTS fail_analysis_review_item_insert");
    database.close();
  }

  const retryResponse = await postIdempotentAnalysis(
    server,
    cookie,
    inputText,
    idempotencyKey,
  );

  assert.equal(retryResponse.status, 200);
  assert.equal(getRateLimitCount(server, user.id), 2);
});

test("idempotency keys reject changed input without exposing a different result", async (context) => {
  let analyzeCallCount = 0;
  const server = await startTestServer(async (requestText) => {
    analyzeCallCount += 1;
    return createRiskExtraction(requestText);
  });
  context.after(() => server.close());
  const { cookie, user } = await createUserSession(server);
  const idempotencyKey = "00000000-0000-4000-8000-000000000102";

  const firstResponse = await postIdempotentAnalysis(
    server,
    cookie,
    "Staff can export confidential customer records securely.",
    idempotencyKey,
  );
  const first = await firstResponse.json();
  const changedResponse = await postIdempotentAnalysis(
    server,
    cookie,
    "Staff can archive confidential customer records securely.",
    idempotencyKey,
  );
  const changed = await changedResponse.json();

  assert.equal(firstResponse.status, 200);
  assert.equal(changedResponse.status, 409);
  assert.equal(changed.error.code, "IDEMPOTENCY_KEY_REUSED");
  assert.equal(analyzeCallCount, 1);
  assert.equal(
    server.analysisRepository.getLatestForUser(user.id).id,
    first.id,
  );
});

test("malformed idempotency keys are rejected before analysis", async (context) => {
  let analyzeCallCount = 0;
  const server = await startTestServer(async (requestText) => {
    analyzeCallCount += 1;
    return createRiskExtraction(requestText);
  });
  context.after(() => server.close());
  const { cookie } = await createUserSession(server);

  const response = await postIdempotentAnalysis(
    server,
    cookie,
    "Staff can export confidential customer records securely.",
    "not-a-uuid",
  );
  const body = await response.json();

  assert.equal(response.status, 400);
  assert.equal(body.error.code, "INVALID_IDEMPOTENCY_KEY");
  assert.equal(analyzeCallCount, 0);
});

test("idempotency keys are scoped to the authenticated user", async (context) => {
  const inputText =
    "Staff can export reports containing confidential customer records.";
  const server = await startTestServer(async (requestText) =>
    createRiskExtraction(requestText),
  );
  context.after(() => server.close());
  const firstUser = await createUserSession(server, "first-owner@example.test");
  const secondUser = await createUserSession(server, "second-owner@example.test");
  const idempotencyKey = "00000000-0000-4000-8000-000000000103";

  const firstResponse = await postIdempotentAnalysis(
    server,
    firstUser.cookie,
    inputText,
    idempotencyKey,
  );
  const secondResponse = await postIdempotentAnalysis(
    server,
    secondUser.cookie,
    inputText,
    idempotencyKey,
  );
  const first = await firstResponse.json();
  const second = await secondResponse.json();

  assert.equal(firstResponse.status, 200);
  assert.equal(secondResponse.status, 200);
  assert.notEqual(first.id, second.id);
  assert.equal(
    server.analysisRepository.getByIdForUser(first.id, secondUser.user.id),
    null,
  );
  assert.equal(
    server.analysisRepository.getByIdForUser(second.id, firstUser.user.id),
    null,
  );
});

test("concurrent same-key requests persist one analysis and return the same result", async (context) => {
  const inputText =
    "Staff can export reports containing confidential customer records.";
  let analyzeCallCount = 0;
  let releaseAnalysis;
  let signalAnalysisStarted;
  const analysisGate = new Promise((resolve) => {
    releaseAnalysis = resolve;
  });
  const analysisStarted = new Promise((resolve) => {
    signalAnalysisStarted = resolve;
  });
  const server = await startTestServer(async (requestText) => {
    analyzeCallCount += 1;
    if (analyzeCallCount === 1) {
      signalAnalysisStarted();
    }
    await analysisGate;
    return createRiskExtraction(requestText);
  }, { maxRequests: 1, windowMs: 60_000 });
  context.after(async () => {
    releaseAnalysis();
    await server.close();
  });
  const { cookie, user } = await createUserSession(server);
  const idempotencyKey = "00000000-0000-4000-8000-000000000104";
  const responsesPromise = Promise.all([
    postIdempotentAnalysis(server, cookie, inputText, idempotencyKey),
    postIdempotentAnalysis(server, cookie, inputText, idempotencyKey),
  ]);
  await analysisStarted;
  await new Promise((resolve) => setTimeout(resolve, 50));
  releaseAnalysis();
  const responses = await responsesPromise;
  const bodies = await Promise.all(responses.map((response) => response.json()));

  assert.deepEqual(
    responses.map((response) => response.status),
    [200, 200],
  );
  assert.equal(bodies[0].id, bodies[1].id);
  assert.equal(analyzeCallCount, 1);
  assert.equal(getRateLimitCount(server, user.id), 1);

  const database = new DatabaseSync(server.databasePath);
  assert.equal(
    database
      .prepare("SELECT COUNT(*) AS count FROM analyses WHERE user_id = ?")
      .get(user.id).count,
    1,
  );
  assert.equal(
    database
      .prepare("SELECT COUNT(*) AS count FROM analysis_idempotency_records WHERE user_id = ?")
      .get(user.id).count,
    1,
  );
  assert.equal(
    database
      .prepare(
        "SELECT COUNT(*) AS count FROM notifications WHERE user_id = ?",
      )
      .get(user.id).count,
    1,
  );
  database.close();
});

test("failed analysis can retry with the same key and committed results recover after a read failure", async (context) => {
  const inputText =
    "Staff can export reports containing confidential customer records.";
  let shouldFail = true;
  const server = await startTestServer(async (requestText) => {
    if (shouldFail) {
      shouldFail = false;
      throw new Error("private analysis failure");
    }
    return createRiskExtraction(requestText);
  });
  context.after(() => server.close());
  const { cookie, user } = await createUserSession(server);
  const idempotencyKey = "00000000-0000-4000-8000-000000000105";

  const failedResponse = await postIdempotentAnalysis(
    server,
    cookie,
    inputText,
    idempotencyKey,
  );
  assert.equal(failedResponse.status, 500);
  assert.equal(
    server.analysisRepository.getLatestForUser(user.id),
    null,
  );
  const failureDatabase = new DatabaseSync(server.databasePath);
  assert.equal(
    failureDatabase
      .prepare("SELECT COUNT(*) AS count FROM analysis_idempotency_records")
      .get().count,
    0,
  );
  failureDatabase.close();

  const retryResponse = await postIdempotentAnalysis(
    server,
    cookie,
    inputText,
    idempotencyKey,
  );
  assert.equal(retryResponse.status, 200);
  const committed = await retryResponse.json();

  const originalGetById = server.analysisRepository.getById.bind(
    server.analysisRepository,
  );
  let failNextRead = true;
  server.analysisRepository.getById = (analysisId) => {
    if (failNextRead) {
      failNextRead = false;
      throw new Error("private post-commit read failure");
    }
    return originalGetById(analysisId);
  };
  const secondKey = "00000000-0000-4000-8000-000000000106";
  const lostResponse = await postIdempotentAnalysis(
    server,
    cookie,
    inputText,
    secondKey,
  );
  assert.equal(lostResponse.status, 500);
  assert.equal(
    (await lostResponse.json()).error.code,
    "INTERNAL_SERVER_ERROR",
  );

  const recoveredResponse = await postIdempotentAnalysis(
    server,
    cookie,
    inputText,
    secondKey,
  );
  assert.equal(recoveredResponse.status, 200);
  const recovered = await recoveredResponse.json();

  const database = new DatabaseSync(server.databasePath);
  const savedRetry = database
    .prepare(
      `SELECT analysis_id
       FROM analysis_idempotency_records
       WHERE user_id = ? AND key_hash = ?`,
    )
    .get(
      user.id,
      createHash("sha256").update(secondKey).digest("hex"),
    );
  assert.equal(recovered.id, savedRetry.analysis_id);
  assert.notEqual(recovered.id, committed.id);
  assert.equal(
    database
      .prepare("SELECT COUNT(*) AS count FROM analyses WHERE user_id = ?")
      .get(user.id).count,
    2,
  );
  database.close();
});

test("latest analysis restores saved review decisions without calling Gemini", async (context) => {
  const inputText =
    "I need a bakery website where customers can view products and place orders.";
  let generateCallCount = 0;
  const analyze = async () => {
    generateCallCount += 1;
    return {
      candidates: [
        {
          ...createCandidate(inputText, "customers can view products", "candidate-1"),
          sourceReferenceCheck: {
            quotation: "exact_match",
            positions: "matches_quote",
          },
        },
        {
          ...createCandidate(inputText, "place orders", "candidate-2"),
          sourceReferenceCheck: {
            quotation: "exact_match",
            positions: "matches_quote",
          },
        },
      ],
    };
  };
  const server = await startTestServer(analyze);
  context.after(() => server.close());
  const { cookie, user } = await createUserSession(server);

  const postResponse = await fetch(`${server.baseUrl}/api/v1/analyses`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ inputText }),
  });
  const created = await postResponse.json();
  assert.equal(postResponse.status, 200);
  assert.match(created.reviewRevision, /^[a-f0-9]{64}$/);
  assert.equal(generateCallCount, 1);

  const reviewItems = [
    {
      temporaryId: "candidate-1",
      status: "accepted",
      editedDescription: "Customers can browse bakery products.",
      reviewNote: "Confirmed with the project owner.",
    },
    {
      temporaryId: "candidate-2",
      status: "rejected",
      editedDescription: null,
      reviewNote: null,
    },
  ];
  const updateResponse = await fetch(
    `${server.baseUrl}/api/v1/analyses/${created.id}/review`,
    {
      method: "PUT",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({
        expectedRevision: created.reviewRevision,
        reviewItems,
      }),
    },
  );
  const updated = await updateResponse.json();
  assert.equal(updateResponse.status, 200);
  assert.deepEqual(updated.reviewItems, reviewItems);
  assert.notEqual(updated.reviewRevision, created.reviewRevision);

  const historyResponse = await fetch(
    `${server.baseUrl}/api/v1/analyses/${created.id}/review/history`,
    { headers: { cookie } },
  );
  const history = await historyResponse.json();
  assert.equal(historyResponse.status, 200);
  assert.equal(history.analysisId, created.id);
  assert.equal(history.events.length, 2);
  assert.equal(history.events[0].candidateTemporaryId, "candidate-1");
  assert.equal(history.events[0].actorUserId, user.id);
  assert.equal(history.events[0].actorEmail, user.email);
  assert.equal(
    history.events[0].eventType,
    "status_description_and_review_note_changed",
  );
  assert.equal(history.events[0].beforeStatus, "pending");
  assert.equal(history.events[0].afterStatus, "accepted");
  assert.equal(
    history.events[0].beforeDescription,
    "Customers can view bakery products.",
  );
  assert.equal(
    history.events[0].afterDescription,
    "Customers can browse bakery products.",
  );
  assert.equal(history.events[1].candidateTemporaryId, "candidate-2");
  assert.equal(history.events[1].eventType, "status_changed");

  const reversedReviewItems = [
    {
      temporaryId: "candidate-1",
      status: "rejected",
      editedDescription: "Customers can browse bakery products.",
      reviewNote: "The project owner changed their decision.",
    },
    {
      temporaryId: "candidate-2",
      status: "accepted",
      editedDescription: null,
      reviewNote: null,
    },
  ];
  const reversalResponse = await fetch(
    `${server.baseUrl}/api/v1/analyses/${created.id}/review`,
    {
      method: "PUT",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({
        expectedRevision: updated.reviewRevision,
        reviewItems: reversedReviewItems,
      }),
    },
  );
  assert.equal(reversalResponse.status, 200);
  assert.deepEqual(
    (await reversalResponse.json()).reviewItems,
    reversedReviewItems,
  );

  const reversedHistoryResponse = await fetch(
    `${server.baseUrl}/api/v1/analyses/${created.id}/review/history`,
    { headers: { cookie } },
  );
  const reversedHistory = await reversedHistoryResponse.json();
  assert.equal(reversedHistoryResponse.status, 200);
  assert.equal(reversedHistory.events.length, 4);
  assert.equal(reversedHistory.events[2].beforeStatus, "accepted");
  assert.equal(reversedHistory.events[2].afterStatus, "rejected");
  assert.equal(reversedHistory.events[2].actorUserId, user.id);
  assert.equal(reversedHistory.events[2].beforeReviewNote, "Confirmed with the project owner.");
  assert.equal(
    reversedHistory.events[2].afterReviewNote,
    "The project owner changed their decision.",
  );
  assert.equal(reversedHistory.events[3].beforeStatus, "rejected");
  assert.equal(reversedHistory.events[3].afterStatus, "accepted");
  assert.equal(reversedHistory.events[3].actorUserId, user.id);

  const latestResponse = await fetch(
    `${server.baseUrl}/api/v1/analyses/latest`,
    { headers: { cookie } },
  );
  const latest = await latestResponse.json();
  assert.equal(latestResponse.status, 200);
  assert.equal(latest.analysis.id, created.id);
  assert.equal(latest.analysis.inputText, inputText);
  assert.deepEqual(latest.analysis.reviewItems, reversedReviewItems);
  assert.equal(
    latest.analysis.extraction.candidates[0].description,
    "Customers can view bakery products.",
  );
  assert.equal(generateCallCount, 1);
});

test("stale concurrent candidate decisions conflict without overwriting the winner", async (context) => {
  const inputText =
    "Customers can view bakery products with detailed descriptions online.";
  const server = await startTestServer(async () => ({
    candidates: [
      {
        ...createCandidate(
          inputText,
          "Customers can view bakery products",
          "candidate-1",
        ),
        sourceReferenceCheck: {
          quotation: "exact_match",
          positions: "matches_quote",
        },
      },
    ],
  }));
  context.after(() => server.close());
  const { cookie, user } = await createUserSession(server);

  const createResponse = await fetch(`${server.baseUrl}/api/v1/analyses`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ inputText }),
  });
  const created = await createResponse.json();
  assert.equal(createResponse.status, 200);

  const submitDecision = (status, reviewNote) =>
    fetch(`${server.baseUrl}/api/v1/analyses/${created.id}/review`, {
      method: "PUT",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({
        expectedRevision: created.reviewRevision,
        reviewItems: [
          {
            temporaryId: "candidate-1",
            status,
            editedDescription: null,
            reviewNote,
          },
        ],
      }),
    });

  const responses = await Promise.all([
    submitDecision("accepted", "Accepted concurrently."),
    submitDecision("rejected", "Rejected concurrently."),
  ]);
  assert.deepEqual(
    responses.map((response) => response.status).sort(),
    [200, 409],
  );
  const successfulResponse = responses.find(
    (response) => response.status === 200,
  );
  const conflictResponse = responses.find(
    (response) => response.status === 409,
  );
  assert.ok(successfulResponse);
  assert.ok(conflictResponse);
  const successfulUpdate = await successfulResponse.json();
  const conflictBody = await conflictResponse.json();
  assert.equal(conflictBody.error.code, "REVIEW_CONFLICT");
  assert.match(conflictBody.error.message, /changed elsewhere/i);

  const latestAnalysisResponse = await fetch(
    `${server.baseUrl}/api/v1/analyses/${created.id}`,
    { headers: { cookie } },
  );
  const latestAnalysis = await latestAnalysisResponse.json();
  assert.equal(latestAnalysisResponse.status, 200);
  assert.deepEqual(latestAnalysis.reviewItems, successfulUpdate.reviewItems);

  const historyResponse = await fetch(
    `${server.baseUrl}/api/v1/analyses/${created.id}/review/history`,
    { headers: { cookie } },
  );
  const history = await historyResponse.json();
  assert.equal(historyResponse.status, 200);
  assert.equal(history.events.length, 1);
  assert.equal(
    history.events[0].afterStatus,
    successfulUpdate.reviewItems[0].status,
  );
  assert.ok(history.events.every((event) => event.actorUserId === user.id));
  assert.equal(history.events[0].beforeStatus, "pending");
});

test("review updates reject unknown candidate sets and analysis identifiers", async (context) => {
  const inputText =
    "Customers can view products and see detailed descriptions online.";
  const server = await startTestServer(async () => ({
    candidates: [
      {
        ...createCandidate(
          inputText,
          "Customers can view products",
          "candidate-1",
        ),
        sourceReferenceCheck: {
          quotation: "exact_match",
          positions: "matches_quote",
        },
      },
    ],
  }));
  context.after(() => server.close());
  const { cookie } = await createUserSession(server);

  const postResponse = await fetch(`${server.baseUrl}/api/v1/analyses`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({
      inputText,
    }),
  });
  const created = await postResponse.json();
  const invalidReviewResponse = await fetch(
    `${server.baseUrl}/api/v1/analyses/${created.id}/review`,
    {
      method: "PUT",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({
        expectedRevision: created.reviewRevision,
        reviewItems: [
          {
            temporaryId: "unexpected-candidate",
            status: "accepted",
            editedDescription: null,
          },
        ],
      }),
    },
  );
  const invalidReview = await invalidReviewResponse.json();
  assert.equal(invalidReviewResponse.status, 400);
  assert.equal(invalidReview.error.code, "INVALID_REVIEW_UPDATE");

  const missingRevisionResponse = await fetch(
    `${server.baseUrl}/api/v1/analyses/${created.id}/review`,
    {
      method: "PUT",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({
        reviewItems: [
          {
            temporaryId: "candidate-1",
            status: "accepted",
            editedDescription: null,
          },
        ],
      }),
    },
  );
  const missingRevision = await missingRevisionResponse.json();
  assert.equal(missingRevisionResponse.status, 400);
  assert.equal(missingRevision.error.code, "INVALID_REVIEW_UPDATE");

  const invalidNoteResponse = await fetch(
    `${server.baseUrl}/api/v1/analyses/${created.id}/review`,
    {
      method: "PUT",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({
        expectedRevision: created.reviewRevision,
        reviewItems: [
          {
            temporaryId: "candidate-1",
            status: "accepted",
            editedDescription: null,
            reviewNote: "x".repeat(2001),
          },
        ],
      }),
    },
  );
  assert.equal(invalidNoteResponse.status, 400);

  const invalidIdResponse = await fetch(
    `${server.baseUrl}/api/v1/analyses/not-a-uuid/review`,
    {
      method: "PUT",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ reviewItems: [] }),
    },
  );
  assert.equal(invalidIdResponse.status, 400);
});

test("requests outside the trimmed character limits fail before extraction", async (context) => {
  let analyzeCallCount = 0;
  const server = await startTestServer(async () => {
    analyzeCallCount += 1;
    return { candidates: [] };
  });
  context.after(() => server.close());
  const { cookie } = await createUserSession(server);

  for (const requestBody of [
    {},
    { inputText: 42 },
    { inputText: "" },
    { inputText: " \t\r\n " },
    { inputText: "x".repeat(49) },
    { inputText: "x".repeat(501) },
  ]) {
    const response = await fetch(`${server.baseUrl}/api/v1/analyses`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify(requestBody),
    });
    const body = await response.json();

    assert.equal(response.status, 400);
    assert.equal(body.error.code, "VALIDATION_ERROR");
  }

  assert.equal(analyzeCallCount, 0);
});

test("50 and 500 trimmed characters are accepted and original text is preserved", async (context) => {
  const analyzedRequests = [];
  const server = await startTestServer(async (inputText) => {
    analyzedRequests.push(inputText);
    return createRiskExtraction(inputText);
  });
  context.after(() => server.close());
  const { cookie } = await createUserSession(server);
  const validRequests = [
    "x".repeat(50),
    "x".repeat(500),
    `  ${"x".repeat(50)}  `,
  ];

  for (const inputText of validRequests) {
    const response = await fetch(`${server.baseUrl}/api/v1/analyses`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ inputText }),
    });
    const body = await response.json();

    assert.equal(response.status, 200, `${inputText.length}: ${JSON.stringify(body)}`);
    assert.equal(body.inputText, inputText);
  }

  assert.deepEqual(analyzedRequests, validRequests);
});

test("malformed JSON receives a structured error", async (context) => {
  const server = await startTestServer(async () => ({ candidates: [] }));
  context.after(() => server.close());
  const { cookie } = await createUserSession(server);

  const response = await fetch(`${server.baseUrl}/api/v1/analyses`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: '{"inputText":',
  });
  const body = await response.json();

  assert.equal(response.status, 400);
  assert.equal(body.error.code, "INVALID_JSON");
});

test("oversized JSON requests receive a structured 413 response", async (context) => {
  const server = await startTestServer(async () => ({ candidates: [] }));
  context.after(() => server.close());

  const response = await fetch(`${server.baseUrl}/api/v1/analyses`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ inputText: "x".repeat(100 * 1024) }),
  });
  const body = await response.json();

  assert.equal(response.status, 413);
  assert.deepEqual(body, {
    error: {
      code: "PAYLOAD_TOO_LARGE",
      message: "Request body exceeds the allowed size.",
    },
  });
});

test("analysis routes require an authenticated session", async (context) => {
  const server = await startTestServer(async () => ({ candidates: [] }));
  context.after(() => server.close());

  const analysisId = "00000000-0000-4000-8000-000000000001";
  const requests = [
    fetch(`${server.baseUrl}/api/v1/analyses`),
    fetch(`${server.baseUrl}/api/v1/analyses`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ inputText: "Allow customers to browse." }),
    }),
    fetch(`${server.baseUrl}/api/v1/analyses/latest`),
    fetch(`${server.baseUrl}/api/v1/analyses/${analysisId}`),
    fetch(`${server.baseUrl}/api/v1/analyses/${analysisId}/review`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ reviewItems: [] }),
    }),
    fetch(
      `${server.baseUrl}/api/v1/analyses/${analysisId}/deliverables/deliverable-1`,
      {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ checklistState: "complete" }),
      },
    ),
  ];

  for (const response of await Promise.all(requests)) {
    const body = await response.json();
    assert.equal(response.status, 401);
    assert.equal(body.error.code, "UNAUTHENTICATED");
  }
});

test("notification APIs paginate, count, update, and isolate notifications by owner", async (context) => {
  const server = await startTestServer(async () => ({ candidates: [] }));
  context.after(() => server.close());
  const owner = await createUserSession(server, "notifications-owner@example.test");
  const other = await createUserSession(server, "notifications-other@example.test");

  const notificationDatabase = new DatabaseSync(server.databasePath);
  const insertNotification = notificationDatabase.prepare(
    `INSERT INTO notifications
       (id, user_id, type, title, message, analysis_id, response_id,
        dedupe_key, read_at, created_at)
     VALUES (?, ?, 'analysis_completed', 'Analysis complete', ?, NULL, NULL,
             ?, NULL, ?)`,
  );
  for (let index = 1; index <= 3; index += 1) {
    insertNotification.run(
      `00000000-0000-4000-8000-00000000000${index}`,
      owner.user.id,
      `Request ${index} is ready to review.`,
      `test-analysis-${index}`,
      `2026-12-10T12:00:0${index}.000Z`,
    );
  }
  notificationDatabase.close();

  for (const [path, init] of [
    ["/api/v1/notifications?limit=1&offset=0", {}],
    ["/api/v1/notifications/unread-count", {}],
    ["/api/v1/notifications/read-all", { method: "POST" }],
    [
      "/api/v1/notifications/00000000-0000-4000-8000-000000000001/read",
      { method: "PATCH" },
    ],
    [
      "/api/v1/notifications/00000000-0000-4000-8000-000000000001",
      { method: "DELETE" },
    ],
    ["/api/v1/notifications/clear-all", { method: "DELETE" }],
  ]) {
    const response = await fetch(`${server.baseUrl}${path}`, init);
    assert.equal(response.status, 401);
  }

  const invalidPaginationResponse = await fetch(
    `${server.baseUrl}/api/v1/notifications?limit=0`,
    { headers: { cookie: owner.cookie } },
  );
  assert.equal(invalidPaginationResponse.status, 400);

  const firstPageResponse = await fetch(
    `${server.baseUrl}/api/v1/notifications?limit=1&offset=0`,
    { headers: { cookie: owner.cookie } },
  );
  assert.equal(firstPageResponse.status, 200);
  const firstPage = await firstPageResponse.json();
  assert.equal(firstPage.notifications.length, 1);
  assert.equal(firstPage.unreadCount, 3);
  assert.equal(firstPage.pagination.total, 3);
  assert.equal(firstPage.pagination.hasMore, true);
  assert.equal("userId" in firstPage.notifications[0], false);
  assert.equal("dedupeKey" in firstPage.notifications[0], false);
  const notificationId = firstPage.notifications[0].id;

  const otherPageResponse = await fetch(
    `${server.baseUrl}/api/v1/notifications?limit=10&offset=0`,
    { headers: { cookie: other.cookie } },
  );
  assert.equal(otherPageResponse.status, 200);
  const otherPage = await otherPageResponse.json();
  assert.deepEqual(otherPage.notifications, []);
  assert.equal(otherPage.unreadCount, 0);

  const ownerCountResponse = await fetch(
    `${server.baseUrl}/api/v1/notifications/unread-count`,
    { headers: { cookie: owner.cookie } },
  );
  assert.equal(ownerCountResponse.status, 200);
  assert.deepEqual(await ownerCountResponse.json(), { unreadCount: 3 });

  const otherReadAllResponse = await fetch(
    `${server.baseUrl}/api/v1/notifications/read-all`,
    { method: "POST", headers: { cookie: other.cookie } },
  );
  assert.equal(otherReadAllResponse.status, 200);
  assert.deepEqual(await otherReadAllResponse.json(), {
    updatedCount: 0,
    unreadCount: 0,
  });

  const otherMarkResponse = await fetch(
    `${server.baseUrl}/api/v1/notifications/${notificationId}/read`,
    { method: "PATCH", headers: { cookie: other.cookie } },
  );
  assert.equal(otherMarkResponse.status, 404);

  const invalidIdResponse = await fetch(
    `${server.baseUrl}/api/v1/notifications/not-a-uuid/read`,
    { method: "PATCH", headers: { cookie: owner.cookie } },
  );
  assert.equal(invalidIdResponse.status, 400);

  const invalidDeleteIdResponse = await fetch(
    `${server.baseUrl}/api/v1/notifications/not-a-uuid`,
    { method: "DELETE", headers: { cookie: owner.cookie } },
  );
  assert.equal(invalidDeleteIdResponse.status, 400);

  const markReadResponse = await fetch(
    `${server.baseUrl}/api/v1/notifications/${notificationId}/read`,
    { method: "PATCH", headers: { cookie: owner.cookie } },
  );
  assert.equal(markReadResponse.status, 200);
  const markedRead = await markReadResponse.json();
  assert.equal(markedRead.notification.id, notificationId);
  assert.ok(markedRead.notification.readAt);
  assert.equal(markedRead.unreadCount, 2);

  const otherDeleteResponse = await fetch(
    `${server.baseUrl}/api/v1/notifications/${notificationId}`,
    { method: "DELETE", headers: { cookie: other.cookie } },
  );
  assert.equal(otherDeleteResponse.status, 404);

  const deleteResponse = await fetch(
    `${server.baseUrl}/api/v1/notifications/${notificationId}`,
    { method: "DELETE", headers: { cookie: owner.cookie } },
  );
  assert.equal(deleteResponse.status, 200);
  assert.deepEqual(await deleteResponse.json(), {
    deletedCount: 1,
    unreadCount: 2,
  });

  const markAllResponse = await fetch(
    `${server.baseUrl}/api/v1/notifications/read-all`,
    { method: "POST", headers: { cookie: owner.cookie } },
  );
  assert.equal(markAllResponse.status, 200);
  assert.deepEqual(await markAllResponse.json(), {
    updatedCount: 2,
    unreadCount: 0,
  });

  const otherClearResponse = await fetch(
    `${server.baseUrl}/api/v1/notifications/clear-all`,
    { method: "DELETE", headers: { cookie: other.cookie } },
  );
  assert.equal(otherClearResponse.status, 200);
  assert.deepEqual(await otherClearResponse.json(), {
    deletedCount: 0,
    unreadCount: 0,
  });

  const clearAllResponse = await fetch(
    `${server.baseUrl}/api/v1/notifications/clear-all`,
    { method: "DELETE", headers: { cookie: owner.cookie } },
  );
  assert.equal(clearAllResponse.status, 200);
  assert.deepEqual(await clearAllResponse.json(), {
    deletedCount: 2,
    unreadCount: 0,
  });

  const refreshedResponse = await fetch(
    `${server.baseUrl}/api/v1/notifications?limit=10&offset=0`,
    { headers: { cookie: owner.cookie } },
  );
  const refreshed = await refreshedResponse.json();
  assert.equal(refreshed.unreadCount, 0);
  assert.deepEqual(refreshed.notifications, []);
  assert.equal(refreshed.pagination.total, 0);
});

test("deliverable checklist updates are independent and restricted to the analysis owner", async (context) => {
  const server = await startTestServer(async () => {
    throw new Error("Checklist tests must not invoke analysis generation.");
  });
  context.after(() => server.close());
  const owner = await createUserSession(server, "checklist-owner@example.test");
  const other = await createUserSession(server, "checklist-other@example.test");
  const inputText = "Customers can view products and place orders.";
  const viewQuotation = "view products";
  const orderQuotation = "place orders";
  const candidate = {
    ...createCandidate(inputText, viewQuotation, "stable-candidate-1"),
    sourceReferenceCheck: {
      quotation: "exact_match",
      positions: "matches_quote",
    },
  };
  const extraction = {
    candidates: [candidate],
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
          id: "requirement-products",
          candidateTemporaryId: candidate.temporaryId,
          description: "Customers can view products.",
          category: "Functional",
          statementNature: "fact",
          sourceReferences: [createEvidence(inputText, viewQuotation)],
          requiresHumanReview: false,
        },
      ],
      deliverables: [
        {
          id: "deliverable-products",
          candidateTemporaryId: candidate.temporaryId,
          description: "Product browsing.",
          sourceReferences: [createEvidence(inputText, viewQuotation)],
          checklistState: "pending",
        },
        {
          id: "deliverable-orders",
          candidateTemporaryId: candidate.temporaryId,
          description: "Online ordering.",
          sourceReferences: [createEvidence(inputText, orderQuotation)],
          checklistState: "pending",
        },
      ],
      clarifications: [],
    },
  };
  const created = server.analysisRepository.saveAnalysis(
    inputText,
    extraction,
    owner.user.id,
  );
  const legacy = server.analysisRepository.saveAnalysis(
    inputText,
    { candidates: [candidate] },
    owner.user.id,
  );

  const unauthenticatedResponse = await fetch(
    `${server.baseUrl}/api/v1/analyses/${created.id}/deliverables/deliverable-products`,
    {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ checklistState: "complete" }),
    },
  );
  assert.equal(unauthenticatedResponse.status, 401);

  const firstUpdateResponse = await fetch(
    `${server.baseUrl}/api/v1/analyses/${created.id}/deliverables/deliverable-products`,
    {
      method: "PATCH",
      headers: {
        "content-type": "application/json",
        cookie: owner.cookie,
      },
      body: JSON.stringify({ checklistState: "complete" }),
    },
  );
  const firstUpdate = await firstUpdateResponse.json();
  assert.equal(firstUpdateResponse.status, 200);
  assert.deepEqual(
    firstUpdate.extraction.analysisOutput.deliverables.map(
      ({ id, checklistState }) => ({ id, checklistState }),
    ),
    [
      { id: "deliverable-products", checklistState: "complete" },
      { id: "deliverable-orders", checklistState: "pending" },
    ],
  );
  assert.equal(firstUpdate.extraction.candidates[0].temporaryId, "stable-candidate-1");
  assert.equal(firstUpdate.reviewItems[0].status, "pending");

  const otherUpdateResponse = await fetch(
    `${server.baseUrl}/api/v1/analyses/${created.id}/deliverables/deliverable-orders`,
    {
      method: "PATCH",
      headers: {
        "content-type": "application/json",
        cookie: other.cookie,
      },
      body: JSON.stringify({ checklistState: "complete" }),
    },
  );
  assert.equal(otherUpdateResponse.status, 404);

  const ownerAfterOtherAttempt = await server.analysisRepository.getByIdForUser(
    created.id,
    owner.user.id,
  );
  assert.equal(
    ownerAfterOtherAttempt.extraction.analysisOutput.deliverables[1]
      .checklistState,
    "pending",
  );

  const secondUpdateResponse = await fetch(
    `${server.baseUrl}/api/v1/analyses/${created.id}/deliverables/deliverable-orders`,
    {
      method: "PATCH",
      headers: {
        "content-type": "application/json",
        cookie: owner.cookie,
      },
      body: JSON.stringify({ checklistState: "complete" }),
    },
  );
  const secondUpdate = await secondUpdateResponse.json();
  assert.equal(secondUpdateResponse.status, 200);
  assert.deepEqual(
    secondUpdate.extraction.analysisOutput.deliverables.map(
      ({ checklistState }) => checklistState,
    ),
    ["complete", "complete"],
  );

  const invalidStateResponse = await fetch(
    `${server.baseUrl}/api/v1/analyses/${created.id}/deliverables/deliverable-orders`,
    {
      method: "PATCH",
      headers: {
        "content-type": "application/json",
        cookie: owner.cookie,
      },
      body: JSON.stringify({ checklistState: "finished" }),
    },
  );
  assert.equal(invalidStateResponse.status, 400);

  const legacyResponse = await fetch(
    `${server.baseUrl}/api/v1/analyses/${legacy.id}/deliverables/deliverable-products`,
    {
      method: "PATCH",
      headers: {
        "content-type": "application/json",
        cookie: owner.cookie,
      },
      body: JSON.stringify({ checklistState: "complete" }),
    },
  );
  const legacyBody = await legacyResponse.json();
  assert.equal(legacyResponse.status, 404);
  assert.equal(legacyBody.error.code, "DELIVERABLE_NOT_FOUND");
  assert.equal(
    server.analysisRepository.getByIdForUser(legacy.id, owner.user.id)
      .extraction.analysisOutput,
    undefined,
  );
});

test("analysis history returns an empty user-scoped page", async (context) => {
  const server = await startTestServer(async () => ({ candidates: [] }));
  context.after(() => server.close());
  const { cookie } = await createUserSession(server);

  const response = await fetch(`${server.baseUrl}/api/v1/analyses`, {
    headers: { cookie },
  });
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.deepEqual(body, {
    analyses: [],
    pagination: {
      limit: 20,
      offset: 0,
      total: 0,
      hasMore: false,
    },
  });
});

test("analysis history requirement counts reflect classified requirement records", async (context) => {
  const inputText =
    "Customers can view bakery products with detailed descriptions online.";
  const sourceReference = createEvidence(inputText, inputText);
  const candidate = {
    ...createCandidate(inputText, inputText, "candidate-1"),
    description: inputText,
    sourceReferenceCheck: {
      quotation: "exact_match",
      positions: "matches_quote",
    },
  };
  const additionalCandidate = {
    ...createCandidate(inputText, inputText, "candidate-2"),
    description: inputText,
    category: "Project Objective",
    sourceReferenceCheck: {
      quotation: "exact_match",
      positions: "matches_quote",
    },
  };
  const server = await startTestServer(async () => ({
    candidates: [candidate, additionalCandidate],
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
          candidateTemporaryId: "candidate-1",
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
  }));
  context.after(() => server.close());
  const { cookie } = await createUserSession(server);

  const createResponse = await fetch(`${server.baseUrl}/api/v1/analyses`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ inputText }),
  });
  assert.equal(createResponse.status, 200);

  const historyResponse = await fetch(
    `${server.baseUrl}/api/v1/analyses?limit=3&offset=0`,
    { headers: { cookie } },
  );
  const history = await historyResponse.json();

  assert.equal(historyResponse.status, 200);
  assert.equal(history.analyses.length, 1);
  assert.equal(history.analyses[0].requirementCount, 1);
});

test("analysis history is isolated, newest-first, stable, and paginated", async (context) => {
  const server = await startTestServer(async (inputText) => ({
    candidates: [
      {
        ...createCandidate(inputText, inputText, "candidate-1"),
        sourceReferenceCheck: {
          quotation: "exact_match",
          positions: "matches_quote",
        },
      },
    ],
  }));
  context.after(() => server.close());
  const owner = await createUserSession(server, "history-owner@example.test");
  const other = await createUserSession(server, "history-other@example.test");

  async function createAnalysis(cookie, inputText) {
    const response = await fetch(`${server.baseUrl}/api/v1/analyses`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ inputText }),
    });
    assert.equal(response.status, 200);
    return response.json();
  }

  const first = await createAnalysis(
    owner.cookie,
    "First project needs clear requirements for every user workflow.",
  );
  const second = await createAnalysis(
    owner.cookie,
    "Second project needs a concise project description for implementation.",
  );
  const third = await createAnalysis(
    owner.cookie,
    "Third project needs one final review before development can begin.",
  );
  await createAnalysis(
    other.cookie,
    "Another user's project must remain private throughout development.",
  );

  const updateResponse = await fetch(
    `${server.baseUrl}/api/v1/analyses/${third.id}/review`,
    {
      method: "PUT",
      headers: {
        "content-type": "application/json",
        cookie: owner.cookie,
      },
      body: JSON.stringify({
        expectedRevision: third.reviewRevision,
        reviewItems: [
          {
            temporaryId: "candidate-1",
            status: "accepted",
            editedDescription: null,
          },
        ],
      }),
    },
  );
  assert.equal(updateResponse.status, 200);

  const database = new DatabaseSync(server.databasePath);
  database
    .prepare("UPDATE analyses SET created_at = ? WHERE user_id = ?")
    .run("2026-12-01T00:00:00.000Z", owner.user.id);
  database.close();

  const firstPageResponse = await fetch(
    `${server.baseUrl}/api/v1/analyses?limit=2&offset=0`,
    { headers: { cookie: owner.cookie } },
  );
  const firstPage = await firstPageResponse.json();
  assert.equal(firstPageResponse.status, 200);
  assert.deepEqual(
    firstPage.analyses.map((analysis) => analysis.id),
    [third.id, second.id],
  );
  assert.deepEqual(firstPage.pagination, {
    limit: 2,
    offset: 0,
    total: 3,
    hasMore: true,
  });
  assert.deepEqual(firstPage.analyses[0], {
    id: third.id,
    description:
      "Third project needs one final review before development can begin.",
    createdAt: "2026-12-01T00:00:00.000Z",
    status: "reviewed",
    requirementCount: 0,
  });
  assert.equal(firstPage.analyses[1].status, "needs_review");

  const secondPageResponse = await fetch(
    `${server.baseUrl}/api/v1/analyses?limit=2&offset=2`,
    { headers: { cookie: owner.cookie } },
  );
  const secondPage = await secondPageResponse.json();
  assert.equal(secondPageResponse.status, 200);
  assert.deepEqual(
    secondPage.analyses.map((analysis) => analysis.id),
    [first.id],
  );
  assert.equal(secondPage.pagination.total, 3);
  assert.equal(secondPage.pagination.hasMore, false);

  const oldestFirstResponse = await fetch(
    `${server.baseUrl}/api/v1/analyses?sort=oldest&limit=2&offset=0`,
    { headers: { cookie: owner.cookie } },
  );
  const oldestFirstPage = await oldestFirstResponse.json();
  assert.equal(oldestFirstResponse.status, 200);
  assert.deepEqual(
    oldestFirstPage.analyses.map((analysis) => analysis.id),
    [first.id, second.id],
  );

  const titleAscendingResponse = await fetch(
    `${server.baseUrl}/api/v1/analyses?sort=title_asc&limit=2&offset=0`,
    { headers: { cookie: owner.cookie } },
  );
  const titleAscendingPage = await titleAscendingResponse.json();
  assert.equal(titleAscendingResponse.status, 200);
  assert.deepEqual(
    titleAscendingPage.analyses.map((analysis) => analysis.id),
    [first.id, second.id],
  );

  const titleDescendingResponse = await fetch(
    `${server.baseUrl}/api/v1/analyses?sort=title_desc&limit=2&offset=0`,
    { headers: { cookie: owner.cookie } },
  );
  const titleDescendingPage = await titleDescendingResponse.json();
  assert.equal(titleDescendingResponse.status, 200);
  assert.deepEqual(
    titleDescendingPage.analyses.map((analysis) => analysis.id),
    [third.id, second.id],
  );

  const titleDescendingSecondResponse = await fetch(
    `${server.baseUrl}/api/v1/analyses?sort=title_desc&limit=2&offset=2`,
    { headers: { cookie: owner.cookie } },
  );
  const titleDescendingSecondPage = await titleDescendingSecondResponse.json();
  assert.deepEqual(
    titleDescendingSecondPage.analyses.map((analysis) => analysis.id),
    [first.id],
  );

  const statusSortedResponse = await fetch(
    `${server.baseUrl}/api/v1/analyses?sort=status&limit=3&offset=0`,
    { headers: { cookie: owner.cookie } },
  );
  const statusSortedPage = await statusSortedResponse.json();
  assert.equal(statusSortedResponse.status, 200);
  assert.deepEqual(
    statusSortedPage.analyses.map((analysis) => analysis.status),
    ["needs_review", "needs_review", "reviewed"],
  );
  assert.deepEqual(
    statusSortedPage.analyses.map((analysis) => analysis.id),
    [second.id, first.id, third.id],
  );

  const searchResponse = await fetch(
    `${server.baseUrl}/api/v1/analyses?search=concise`,
    { headers: { cookie: owner.cookie } },
  );
  const searchPage = await searchResponse.json();
  assert.equal(searchResponse.status, 200);
  assert.equal(searchPage.pagination.total, 1);
  assert.equal(searchPage.analyses[0].id, second.id);

  const statusResponse = await fetch(
    `${server.baseUrl}/api/v1/analyses?status=needs_review`,
    { headers: { cookie: owner.cookie } },
  );
  const statusPage = await statusResponse.json();
  assert.equal(statusResponse.status, 200);
  assert.equal(statusPage.pagination.total, 2);
  assert.deepEqual(
    statusPage.analyses.map((analysis) => analysis.id),
    [second.id, first.id],
  );

  const combinedFilterResponse = await fetch(
    `${server.baseUrl}/api/v1/analyses?search=final&status=reviewed`,
    { headers: { cookie: owner.cookie } },
  );
  const combinedFilterPage = await combinedFilterResponse.json();
  assert.equal(combinedFilterResponse.status, 200);
  assert.equal(combinedFilterPage.pagination.total, 1);
  assert.equal(combinedFilterPage.analyses[0].id, third.id);

  const privateSearchResponse = await fetch(
    `${server.baseUrl}/api/v1/analyses?search=Another%20user`,
    { headers: { cookie: owner.cookie } },
  );
  const privateSearchPage = await privateSearchResponse.json();
  assert.equal(privateSearchResponse.status, 200);
  assert.equal(privateSearchPage.pagination.total, 0);

  const otherHistoryResponse = await fetch(
    `${server.baseUrl}/api/v1/analyses`,
    { headers: { cookie: other.cookie } },
  );
  const otherHistory = await otherHistoryResponse.json();
  assert.equal(otherHistoryResponse.status, 200);
  assert.equal(otherHistory.pagination.total, 1);
  assert.equal(otherHistory.analyses.length, 1);
  assert.notEqual(otherHistory.analyses[0].id, first.id);
  assert.equal(
    JSON.stringify(otherHistory).includes("First project"),
    false,
  );
});

test("analysis history rejects unsafe pagination values", async (context) => {
  const server = await startTestServer(async () => ({ candidates: [] }));
  context.after(() => server.close());
  const { cookie } = await createUserSession(server);

  for (const query of [
    "?limit=0",
    "?limit=101",
    "?offset=-1",
    "?offset=1000001",
    "?limit=1.5",
    "?status=unknown",
    "?sort=unsupported",
    `?search=${"x".repeat(201)}`,
  ]) {
    const response = await fetch(
      `${server.baseUrl}/api/v1/analyses${query}`,
      { headers: { cookie } },
    );
    const body = await response.json();
    assert.equal(response.status, 400, query);
    assert.equal(body.error.code, "INVALID_HISTORY_PAGINATION", query);
  }
});

test("analysis creation, retrieval, and review updates are isolated per user", async (context) => {
  const inputText =
    "Customers can view bakery products with detailed descriptions online.";
  const server = await startTestServer(async () => {
    const candidate = {
      ...createCandidate(
        inputText,
        "Customers can view bakery products",
        "candidate-1",
      ),
      sourceReferenceCheck: {
        quotation: "exact_match",
        positions: "matches_quote",
      },
    };
    const evidence = createEvidence(
      inputText,
      "Customers can view bakery products",
    );
    return {
      candidates: [candidate],
      analysisOutput: {
        version: 1,
        projectBrief: {
          objective: {
            text: "Customers can view bakery products.",
            statementNature: "fact",
            sourceReferences: [evidence],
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
            candidateTemporaryId: candidate.temporaryId,
            description: candidate.description,
            category: "Functional",
            statementNature: "fact",
            sourceReferences: [evidence],
            requiresHumanReview: false,
          },
        ],
        deliverables: [],
        clarifications: [],
      },
      qualityReview: { version: 1, findings: [], risks: [] },
    };
  });
  context.after(() => server.close());
  const owner = await createUserSession(server, "owner@example.test");
  const other = await createUserSession(server, "other@example.test");

  const ownerCreateResponse = await fetch(
    `${server.baseUrl}/api/v1/analyses`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: owner.cookie,
      },
      body: JSON.stringify({ inputText }),
    },
  );
  const ownerAnalysis = await ownerCreateResponse.json();
  assert.equal(ownerCreateResponse.status, 200);
  assert.equal(
    server.analysisRepository.getByIdForUser(ownerAnalysis.id, owner.user.id)
      ?.id,
    ownerAnalysis.id,
  );
  assert.deepEqual(ownerAnalysis.extraction.qualityReview.findings, []);

  const [
    ownerReadResponse,
    otherReadResponse,
    ownerLatestResponse,
    otherLatestResponse,
  ] =
    await Promise.all([
      fetch(`${server.baseUrl}/api/v1/analyses/${ownerAnalysis.id}`, {
        headers: { cookie: owner.cookie },
      }),
      fetch(`${server.baseUrl}/api/v1/analyses/${ownerAnalysis.id}`, {
        headers: { cookie: other.cookie },
      }),
      fetch(`${server.baseUrl}/api/v1/analyses/latest`, {
        headers: { cookie: owner.cookie },
      }),
      fetch(`${server.baseUrl}/api/v1/analyses/latest`, {
        headers: { cookie: other.cookie },
      }),
    ]);
  assert.equal(ownerReadResponse.status, 200);
  assert.equal(otherReadResponse.status, 404);
  const ownerRead = await ownerReadResponse.json();
  assert.deepEqual(ownerRead.extraction.qualityReview.findings, []);
  assert.equal(
    (await ownerLatestResponse.json()).analysis.id,
    ownerAnalysis.id,
  );
  assert.equal(otherLatestResponse.status, 200);
  assert.equal((await otherLatestResponse.json()).analysis, null);

  const crossUserReviewAttempts = [
    { status: "accepted", editedDescription: null },
    { status: "rejected", editedDescription: null },
    { status: "pending", editedDescription: "Edited by another user." },
  ];
  for (const reviewItem of crossUserReviewAttempts) {
    const response = await fetch(
      `${server.baseUrl}/api/v1/analyses/${ownerAnalysis.id}/review`,
      {
        method: "PUT",
        headers: {
          "content-type": "application/json",
          cookie: other.cookie,
        },
        body: JSON.stringify({
          expectedRevision: ownerAnalysis.reviewRevision,
          reviewItems: [{ temporaryId: "candidate-1", ...reviewItem }],
        }),
      },
    );
    assert.equal(response.status, 404);
  }

  const ownerAfterAttempt = await fetch(
    `${server.baseUrl}/api/v1/analyses/${ownerAnalysis.id}`,
    { headers: { cookie: owner.cookie } },
  );
  const ownerAnalysisAfterAttempt = await ownerAfterAttempt.json();
  assert.equal(ownerAfterAttempt.status, 200);
  assert.equal(ownerAnalysisAfterAttempt.reviewItems[0].status, "pending");
  assert.equal(
    ownerAnalysisAfterAttempt.reviewItems[0].editedDescription,
    null,
  );

  const otherHistoryResponse = await fetch(
    `${server.baseUrl}/api/v1/analyses/${ownerAnalysis.id}/review/history`,
    { headers: { cookie: other.cookie } },
  );
  assert.equal(otherHistoryResponse.status, 404);
  const ownerHistoryResponse = await fetch(
    `${server.baseUrl}/api/v1/analyses/${ownerAnalysis.id}/review/history`,
    { headers: { cookie: owner.cookie } },
  );
  assert.equal(ownerHistoryResponse.status, 200);
  const ownerHistory = await ownerHistoryResponse.json();
  assert.equal(ownerHistory.events.length, 0);
});

test("authenticated users cannot access legacy analyses without an owner", async (context) => {
  const inputText = "Customers can view bakery products.";
  const server = await startTestServer(async () => ({ candidates: [] }));
  context.after(() => server.close());
  const user = await createUserSession(server);
  const legacy = server.analysisRepository.saveAnalysis(inputText, {
    candidates: [
      {
        ...createCandidate(
          inputText,
          "Customers can view bakery products",
          "candidate-1",
        ),
        sourceReferenceCheck: {
          quotation: "exact_match",
          positions: "matches_quote",
        },
      },
    ],
  });

  const [latestResponse, legacyResponse, legacyReviewResponse] =
    await Promise.all([
      fetch(`${server.baseUrl}/api/v1/analyses/latest`, {
        headers: { cookie: user.cookie },
      }),
      fetch(`${server.baseUrl}/api/v1/analyses/${legacy.id}`, {
        headers: { cookie: user.cookie },
      }),
      fetch(`${server.baseUrl}/api/v1/analyses/${legacy.id}/review`, {
        method: "PUT",
        headers: {
          "content-type": "application/json",
          cookie: user.cookie,
        },
        body: JSON.stringify({
          expectedRevision: legacy.reviewRevision,
          reviewItems: [
            {
              temporaryId: "candidate-1",
              status: "accepted",
              editedDescription: null,
            },
          ],
        }),
      }),
    ]);
  assert.equal(latestResponse.status, 200);
  assert.equal((await latestResponse.json()).analysis, null);
  assert.equal(legacyResponse.status, 404);
  assert.equal(legacyReviewResponse.status, 404);
});

function createProviderFailure(status, providerStatus, providerMessage) {
  const providerError = Object.assign(
    new Error("Provider request failed"),
    {
      status,
      error: {
        status: providerStatus,
        message: providerMessage,
      },
    },
  );

  return createAnalysisService({
    apiKey: "test-key",
    model: "test-model",
    generateText: async () => {
      throw providerError;
    },
  });
}

function createGeminiRateLimitFailure(retryAfter) {
  let callCount = 0;
  const headers = new Headers();
  if (retryAfter !== undefined) {
    headers.set("retry-after", retryAfter);
  }
  const providerError = Object.assign(
    new Error("Sensitive Gemini quota response details"),
    { status: 429, headers },
  );
  const analysisService = createAnalysisService({
    apiKey: "test-key",
    model: "test-model",
    generateText: async () => {
      callCount += 1;
      throw providerError;
    },
    wait: async () => {},
    random: () => 0,
  });

  return {
    analysisService,
    getCallCount: () => callCount,
  };
}

async function postAnalysis(server, cookie) {
  return fetch(`${server.baseUrl}/api/v1/analyses`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({
      inputText: "Allow users to reset passwords using secure email links.",
    }),
  });
}

test("exhausted Gemini 429 returns a sanitized 503 with a validated Retry-After", async (context) => {
  const provider = createGeminiRateLimitFailure("12");
  const server = await startTestServer(provider.analysisService);
  context.after(() => server.close());
  const { cookie } = await createUserSession(server);

  const response = await postAnalysis(server, cookie);
  const body = await response.json();

  assert.equal(response.status, 503);
  assert.deepEqual(body, {
    error: {
      code: "AI_PROVIDER_RATE_LIMITED",
      message:
        "The analysis service is temporarily rate-limited. Please try again later.",
    },
  });
  assert.equal(response.headers.get("retry-after"), "12");
  assert.equal(provider.getCallCount(), 3);
  assert.equal(
    JSON.stringify(body).includes("Sensitive Gemini quota response details"),
    false,
  );
});

for (const retryAfter of [undefined, "not-a-delay", "1.5"]) {
  test(`exhausted Gemini 429 omits Retry-After when ${retryAfter === undefined ? "missing" : `invalid (${retryAfter})`}`, async (context) => {
    const provider = createGeminiRateLimitFailure(retryAfter);
    const server = await startTestServer(provider.analysisService);
    context.after(() => server.close());
    const { cookie } = await createUserSession(server);

    const response = await postAnalysis(server, cookie);
    const body = await response.json();

    assert.equal(response.status, 503);
    assert.equal(body.error.code, "AI_PROVIDER_RATE_LIMITED");
    assert.equal(response.headers.get("retry-after"), null);
    assert.equal(provider.getCallCount(), 3);
  });
}

test("development provider errors include only safe diagnostic code and status", async () => {
  const previousNodeEnv = process.env.NODE_ENV;
  const originalConsoleError = console.error;
  process.env.NODE_ENV = "development";
  console.error = () => {};

  try {
    const server = await startTestServer(
      createProviderFailure(
        503,
        "UNAVAILABLE",
        "Sensitive provider response marker",
      ),
    );

    try {
      const { cookie } = await createUserSession(server);
      const response = await postAnalysis(server, cookie);
      const body = await response.json();
      const serializedBody = JSON.stringify(body);

      assert.equal(response.status, 502);
      assert.deepEqual(body.error.diagnostic, {
        providerCode: "UNAVAILABLE",
        providerStatus: 503,
      });
      assert.equal(
        body.error.message,
        "The requirement extraction service could not complete the request.",
      );
      assert.equal(
        serializedBody.includes("Sensitive provider response marker"),
        false,
      );
    } finally {
      await server.close();
    }
  } finally {
    console.error = originalConsoleError;
    if (previousNodeEnv === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = previousNodeEnv;
    }
  }
});

test("client invitations isolate portal access and persist owner-reviewed answers", async (context) => {
  const inputText =
    "I need a bakery website where customers can place orders.";
  const server = await startTestServer(async () => ({
    candidates: [
      {
        ...createCandidate(inputText, "customers can place orders", "candidate-1"),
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
      requirements: [],
      deliverables: [],
      clarifications: [
        {
          id: "clarification-payment",
          question: "Which payment methods should be supported?",
          reason: "Payment methods were not specified.",
          relatedRequirementIds: [],
          sourceReferences: [createEvidence(inputText, "place orders")],
        },
      ],
    },
    qualityReview: { version: 1, findings: [], risks: [] },
  }));
  context.after(() => server.close());
  const owner = await createUserSession(server, "portal-owner@example.test");
  const other = await createUserSession(server, "portal-other@example.test");

  const createdResponse = await fetch(`${server.baseUrl}/api/v1/analyses`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: owner.cookie },
    body: JSON.stringify({ inputText }),
  });
  assert.equal(createdResponse.status, 200);
  const created = await createdResponse.json();

  const createInvitationResponse = await fetch(
    `${server.baseUrl}/api/v1/analyses/${created.id}/client-invitations`,
    {
      method: "POST",
      headers: { "content-type": "application/json", cookie: owner.cookie },
      body: JSON.stringify({
        invitedEmail: "client@example.test",
        expiresInHours: 24,
      }),
    },
  );
  assert.equal(createInvitationResponse.status, 201);
  const invitation = await createInvitationResponse.json();
  assert.ok(invitation.rawToken);
  assert.notEqual(
    invitation.rawToken,
    invitation.rawToken.includes("token_hash") ? invitation.rawToken : "",
  );

  const portalResponse = await fetch(
    `${server.baseUrl}/api/v1/client-portals/${invitation.rawToken}`,
  );
  assert.equal(portalResponse.status, 200);
  const portal = await portalResponse.json();
  assert.equal(portal.analysisId, created.id);
  assert.equal(portal.inputText, inputText);
  assert.equal(portal.clarifications[0].id, "clarification-payment");

  const submitResponse = await fetch(
    `${server.baseUrl}/api/v1/client-portals/${invitation.rawToken}/clarifications/clarification-payment`,
    {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ answerText: "Support card payments." }),
    },
  );
  assert.equal(submitResponse.status, 200);
  const submitted = await submitResponse.json();
  assert.equal(submitted.answerText, "Support card payments.");
  assert.equal(submitted.status, "submitted");

  const ownerResponsesResponse = await fetch(
    `${server.baseUrl}/api/v1/analyses/${created.id}/clarification-responses`,
    { headers: { cookie: owner.cookie } },
  );
  assert.equal(ownerResponsesResponse.status, 200);
  const ownerResponses = await ownerResponsesResponse.json();
  assert.equal(ownerResponses.responses.length, 1);
  const responseId = ownerResponses.responses[0].id;

  const otherResponsesResponse = await fetch(
    `${server.baseUrl}/api/v1/analyses/${created.id}/clarification-responses`,
    { headers: { cookie: other.cookie } },
  );
  assert.equal(otherResponsesResponse.status, 404);

  const markReviewedResponse = await fetch(
    `${server.baseUrl}/api/v1/analyses/${created.id}/clarification-responses/${responseId}/review`,
    {
      method: "PUT",
      headers: { "content-type": "application/json", cookie: owner.cookie },
      body: JSON.stringify({
        status: "reviewed",
        note: null,
      }),
    },
  );
  assert.equal(markReviewedResponse.status, 200);
  assert.equal((await markReviewedResponse.json()).status, "reviewed");

  const acceptResponse = await fetch(
    `${server.baseUrl}/api/v1/analyses/${created.id}/clarification-responses/${responseId}/review`,
    {
      method: "PUT",
      headers: { "content-type": "application/json", cookie: owner.cookie },
      body: JSON.stringify({
        status: "accepted",
        note: "Confirmed with the project owner.",
      }),
    },
  );
  assert.equal(acceptResponse.status, 200);
  const accepted = await acceptResponse.json();
  assert.equal(accepted.status, "accepted");
  assert.equal(accepted.ownerNote, "Confirmed with the project owner.");

  const repeatedAcceptResponse = await fetch(
    `${server.baseUrl}/api/v1/analyses/${created.id}/clarification-responses/${responseId}/review`,
    {
      method: "PUT",
      headers: { "content-type": "application/json", cookie: owner.cookie },
      body: JSON.stringify({
        status: "accepted",
        note: "Confirmed with the project owner.",
      }),
    },
  );
  assert.equal(repeatedAcceptResponse.status, 200);

  const refreshedResponsesResponse = await fetch(
    `${server.baseUrl}/api/v1/analyses/${created.id}/clarification-responses`,
    { headers: { cookie: owner.cookie } },
  );
  assert.equal(refreshedResponsesResponse.status, 200);
  const refreshedResponses = await refreshedResponsesResponse.json();
  assert.equal(refreshedResponses.responses[0].status, "accepted");
  assert.equal(
    refreshedResponses.responses[0].ownerNote,
    "Confirmed with the project owner.",
  );

  const lockedSubmitResponse = await fetch(
    `${server.baseUrl}/api/v1/client-portals/${invitation.rawToken}/clarifications/clarification-payment`,
    {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ answerText: "This should be rejected." }),
    },
  );
  assert.equal(lockedSubmitResponse.status, 410);

  const requestChangesResponse = await fetch(
    `${server.baseUrl}/api/v1/analyses/${created.id}/clarification-responses/${responseId}/review`,
    {
      method: "PUT",
      headers: { "content-type": "application/json", cookie: owner.cookie },
      body: JSON.stringify({
        status: "requiring_clarification",
        note: "Please include online payment options.",
      }),
    },
  );
  assert.equal(requestChangesResponse.status, 200);
  const changesRequested = await requestChangesResponse.json();
  assert.equal(changesRequested.status, "requiring_clarification");
  assert.equal(
    changesRequested.ownerNote,
    "Please include online payment options.",
  );

  const clientRefreshResponse = await fetch(
    `${server.baseUrl}/api/v1/client-portals/${invitation.rawToken}`,
  );
  assert.equal(clientRefreshResponse.status, 200);
  const refreshedPortal = await clientRefreshResponse.json();
  assert.equal(refreshedPortal.responses[0].status, "requiring_clarification");
  assert.equal(
    refreshedPortal.responses[0].ownerNote,
    "Please include online payment options.",
  );

  const updatedAnswerResponse = await fetch(
    `${server.baseUrl}/api/v1/client-portals/${invitation.rawToken}/clarifications/clarification-payment`,
    {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        answerText: "Support cash and online card payments.",
      }),
    },
  );
  assert.equal(updatedAnswerResponse.status, 200);
  const updatedAnswer = await updatedAnswerResponse.json();
  assert.equal(updatedAnswer.id, responseId);
  assert.equal(updatedAnswer.status, "submitted");
  assert.equal(
    updatedAnswer.answerText,
    "Support cash and online card payments.",
  );

  const ownerRefreshResponse = await fetch(
    `${server.baseUrl}/api/v1/analyses/${created.id}/clarification-responses`,
    { headers: { cookie: owner.cookie } },
  );
  assert.equal(ownerRefreshResponse.status, 200);
  const ownerRefresh = await ownerRefreshResponse.json();
  assert.equal(ownerRefresh.responses[0].status, "submitted");
  assert.equal(
    ownerRefresh.responses[0].answerText,
    "Support cash and online card payments.",
  );

  const notificationResponse = await fetch(
    `${server.baseUrl}/api/v1/notifications?limit=50&offset=0`,
    { headers: { cookie: owner.cookie } },
  );
  assert.equal(notificationResponse.status, 200);
  const notificationPage = await notificationResponse.json();
  assert.equal(notificationPage.unreadCount, 6);
  assert.equal(notificationPage.pagination.total, 6);
  assert.equal(
    notificationPage.notifications.filter(
      (notification) => notification.type === "analysis_completed",
    ).length,
    1,
  );
  assert.equal(
    notificationPage.notifications.filter(
      (notification) => notification.type === "client_answer_submitted",
    ).length,
    2,
  );
  assert.equal(
    notificationPage.notifications.filter(
      (notification) => notification.type === "collaboration_status_changed",
    ).length,
    3,
  );
  assert.ok(
    notificationPage.notifications.every(
      (notification) =>
        notification.analysisId === created.id &&
        notification.readAt === null,
    ),
  );

  const expiryDatabase = new DatabaseSync(server.databasePath);
  expiryDatabase
    .prepare(
      "UPDATE analysis_client_invitations SET expires_at = ? WHERE id = ?",
    )
    .run("2020-01-01T00:00:00.000Z", invitation.id);
  expiryDatabase.close();
  const expiredPortalResponse = await fetch(
    `${server.baseUrl}/api/v1/client-portals/${invitation.rawToken}`,
  );
  assert.equal(expiredPortalResponse.status, 410);
  const restoredExpiryDatabase = new DatabaseSync(server.databasePath);
  restoredExpiryDatabase
    .prepare(
      "UPDATE analysis_client_invitations SET expires_at = ? WHERE id = ?",
    )
    .run("2099-01-01T00:00:00.000Z", invitation.id);
  restoredExpiryDatabase.close();

  const revokeResponse = await fetch(
    `${server.baseUrl}/api/v1/analyses/${created.id}/client-invitations/${invitation.id}`,
    {
      method: "DELETE",
      headers: { cookie: owner.cookie },
    },
  );
  assert.equal(revokeResponse.status, 204);

  const revokedPortalResponse = await fetch(
    `${server.baseUrl}/api/v1/client-portals/${invitation.rawToken}`,
  );
  assert.equal(revokedPortalResponse.status, 410);
});

test("production provider errors keep the response generic", async () => {
  const previousNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";

  try {
    const server = await startTestServer(
      createProviderFailure(
        403,
        "PERMISSION_DENIED",
        "Sensitive provider response marker",
      ),
    );

    try {
      const { cookie } = await createUserSession(server);
      const response = await postAnalysis(server, cookie);
      const body = await response.json();
      const serializedBody = JSON.stringify(body);

      assert.equal(response.status, 502);
      assert.equal(body.error.code, "GEMINI_REQUEST_FAILED");
      assert.equal(
        body.error.message,
        "The requirement extraction service could not complete the request.",
      );
      assert.equal("diagnostic" in body.error, false);
      assert.equal(
        serializedBody.includes("Sensitive provider response marker"),
        false,
      );
    } finally {
      await server.close();
    }
  } finally {
    if (previousNodeEnv === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = previousNodeEnv;
    }
  }
});

test("risk decision endpoints require authentication", async (context) => {
  const server = await startTestServer(async () => ({ candidates: [] }));
  context.after(() => server.close());
  const basePath =
    "/api/v1/analyses/00000000-0000-4000-8000-000000000001/quality-review/risks/risk-1/review";
  const requests = [
    fetch(`${server.baseUrl}${basePath}`),
    fetch(`${server.baseUrl}${basePath}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status: "accepted" }),
    }),
    fetch(`${server.baseUrl}${basePath}/note`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ownerNote: "Note." }),
    }),
    fetch(`${server.baseUrl}${basePath}/history`),
  ];

  for (const response of await Promise.all(requests)) {
    const body = await response.json();
    assert.equal(response.status, 401);
    assert.equal(body.error.code, "UNAUTHENTICATED");
  }
});

test("owners can create, update, read, and paginate risk decision history", async (context) => {
  const server = await startTestServer(async () => {
    throw new Error("Risk-review tests must not invoke analysis generation.");
  });
  context.after(() => server.close());
  const owner = await createUserSession(server, "risk-api-owner@example.test");
  const inputText =
    "Staff can export reports containing confidential customer records.";
  const analysis = server.analysisRepository.saveAnalysis(
    inputText,
    createRiskExtraction(inputText),
    owner.user.id,
  );
  const reviewPath = `/api/v1/analyses/${analysis.id}/quality-review/risks/risk-confidential-export/review`;

  const initialRead = await fetch(`${server.baseUrl}${reviewPath}`, {
    headers: { cookie: owner.cookie },
  });
  assert.equal(initialRead.status, 200);
  assert.deepEqual(await initialRead.json(), { decision: null });

  const invalidStatus = await fetch(`${server.baseUrl}${reviewPath}`, {
    method: "PUT",
    headers: { "content-type": "application/json", cookie: owner.cookie },
    body: JSON.stringify({ status: "pending" }),
  });
  assert.equal(invalidStatus.status, 400);
  assert.equal(
    (await invalidStatus.json()).error.code,
    "INVALID_RISK_FINDING_DECISION",
  );

  const whitespaceNote = await fetch(`${server.baseUrl}${reviewPath}`, {
    method: "PUT",
    headers: { "content-type": "application/json", cookie: owner.cookie },
    body: JSON.stringify({ status: "accepted", ownerNote: "   " }),
  });
  assert.equal(whitespaceNote.status, 400);

  const clientActor = await fetch(`${server.baseUrl}${reviewPath}`, {
    method: "PUT",
    headers: { "content-type": "application/json", cookie: owner.cookie },
    body: JSON.stringify({
      status: "accepted",
      actorUserId: "forged-user",
      updatedAt: "2000-01-01T00:00:00.000Z",
    }),
  });
  assert.equal(clientActor.status, 400);

  const created = await fetch(`${server.baseUrl}${reviewPath}`, {
    method: "PUT",
    headers: { "content-type": "application/json", cookie: owner.cookie },
    body: JSON.stringify({
      status: "accepted",
      ownerNote: "Initial review note.",
    }),
  });
  assert.equal(created.status, 200);
  const createdBody = await created.json();
  assert.equal(createdBody.decision.status, "accepted");
  assert.equal(createdBody.decision.updatedByUserId, owner.user.id);
  assert.equal(createdBody.event.actorUserId, owner.user.id);
  assert.equal(createdBody.event.beforeStatus, null);
  assert.equal(createdBody.event.afterOwnerNote, "Initial review note.");
  assert.equal("findingFingerprint" in createdBody.decision, false);

  const updatedNote = await fetch(`${server.baseUrl}${reviewPath}/note`, {
    method: "PATCH",
    headers: { "content-type": "application/json", cookie: owner.cookie },
    body: JSON.stringify({ ownerNote: "Updated note." }),
  });
  assert.equal(updatedNote.status, 200);
  const updatedNoteBody = await updatedNote.json();
  assert.equal(updatedNoteBody.decision.status, "accepted");
  assert.equal(updatedNoteBody.event.beforeOwnerNote, "Initial review note.");
  assert.equal(updatedNoteBody.event.afterOwnerNote, "Updated note.");

  const clearedNote = await fetch(`${server.baseUrl}${reviewPath}/note`, {
    method: "PATCH",
    headers: { "content-type": "application/json", cookie: owner.cookie },
    body: JSON.stringify({ ownerNote: null }),
  });
  assert.equal(clearedNote.status, 200);
  const clearedNoteBody = await clearedNote.json();
  assert.equal(clearedNoteBody.decision.ownerNote, null);
  assert.equal(clearedNoteBody.event.beforeOwnerNote, "Updated note.");
  assert.equal(clearedNoteBody.event.afterOwnerNote, null);

  const changedStatus = await fetch(`${server.baseUrl}${reviewPath}`, {
    method: "PUT",
    headers: { "content-type": "application/json", cookie: owner.cookie },
    body: JSON.stringify({ status: "rejected" }),
  });
  assert.equal(changedStatus.status, 200);

  const currentResponse = await fetch(`${server.baseUrl}${reviewPath}`, {
    headers: { cookie: owner.cookie },
  });
  const current = await currentResponse.json();
  assert.equal(current.decision.status, "rejected");
  assert.equal(current.decision.ownerNote, null);

  const historyPath = `${reviewPath}/history`;
  const firstPageResponse = await fetch(
    `${server.baseUrl}${historyPath}?limit=2`,
    { headers: { cookie: owner.cookie } },
  );
  assert.equal(firstPageResponse.status, 200);
  const firstPage = await firstPageResponse.json();
  assert.equal(firstPage.events.length, 2);
  assert.equal(firstPage.pagination.hasMore, true);
  assert.deepEqual(
    firstPage.events.map((event) => event.afterStatus),
    ["rejected", "accepted"],
  );
  assert.ok(firstPage.events.every((event) => event.actorUserId === owner.user.id));
  assert.ok(
    firstPage.events.every(
      (event) => !Number.isNaN(Date.parse(event.occurredAt)),
    ),
  );

  const secondPageResponse = await fetch(
    `${server.baseUrl}${historyPath}?limit=2&cursor=${encodeURIComponent(firstPage.pagination.nextCursor)}`,
    { headers: { cookie: owner.cookie } },
  );
  assert.equal(secondPageResponse.status, 200);
  const secondPage = await secondPageResponse.json();
  assert.equal(secondPage.events.length, 2);
  assert.equal(secondPage.pagination.hasMore, false);
  assert.deepEqual(
    secondPage.events.map((event) => event.afterStatus),
    ["accepted", "accepted"],
  );

  const invalidNote = await fetch(`${server.baseUrl}${reviewPath}/note`, {
    method: "PATCH",
    headers: { "content-type": "application/json", cookie: owner.cookie },
    body: JSON.stringify({ ownerNote: "x".repeat(2001) }),
  });
  assert.equal(invalidNote.status, 400);

  const invalidPagination = await fetch(
    `${server.baseUrl}${historyPath}?limit=101`,
    { headers: { cookie: owner.cookie } },
  );
  assert.equal(invalidPagination.status, 400);
  const invalidCursor = await fetch(
    `${server.baseUrl}${historyPath}?cursor=not-a-cursor`,
    { headers: { cookie: owner.cookie } },
  );
  assert.equal(invalidCursor.status, 400);
});

test("risk decision endpoints isolate owners and return 404 for missing resources", async (context) => {
  const server = await startTestServer(async () => {
    throw new Error("Risk-review tests must not invoke analysis generation.");
  });
  context.after(() => server.close());
  const owner = await createUserSession(server, "risk-isolation-owner@example.test");
  const other = await createUserSession(server, "risk-isolation-other@example.test");
  const inputText =
    "Staff can export reports containing confidential customer records.";
  const analysis = server.analysisRepository.saveAnalysis(
    inputText,
    createRiskExtraction(inputText),
    owner.user.id,
  );
  const reviewPath = `/api/v1/analyses/${analysis.id}/quality-review/risks/risk-confidential-export/review`;
  const otherRequests = [
    fetch(`${server.baseUrl}${reviewPath}`, {
      headers: { cookie: other.cookie },
    }),
    fetch(`${server.baseUrl}${reviewPath}/history`, {
      headers: { cookie: other.cookie },
    }),
    fetch(`${server.baseUrl}${reviewPath}`, {
      method: "PUT",
      headers: { "content-type": "application/json", cookie: other.cookie },
      body: JSON.stringify({ status: "accepted" }),
    }),
    fetch(`${server.baseUrl}${reviewPath}/note`, {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie: other.cookie },
      body: JSON.stringify({ ownerNote: "Not authorized." }),
    }),
  ];
  for (const response of await Promise.all(otherRequests)) {
    const body = await response.json();
    assert.equal(response.status, 404);
    assert.equal(body.error.code, "ANALYSIS_NOT_FOUND");
  }

  const database = new DatabaseSync(server.databasePath);
  assert.equal(
    database
      .prepare("SELECT COUNT(*) AS count FROM analysis_risk_finding_reviews")
      .get().count,
    0,
  );
  assert.equal(
    database
      .prepare("SELECT COUNT(*) AS count FROM analysis_risk_finding_review_events")
      .get().count,
    0,
  );
  database.close();

  const missingAnalysis = await fetch(
    `${server.baseUrl}/api/v1/analyses/00000000-0000-4000-8000-000000000099/quality-review/risks/risk-confidential-export/review`,
    { headers: { cookie: owner.cookie } },
  );
  assert.equal(missingAnalysis.status, 404);
  assert.equal((await missingAnalysis.json()).error.code, "ANALYSIS_NOT_FOUND");

  const missingFinding = await fetch(
    `${server.baseUrl}/api/v1/analyses/${analysis.id}/quality-review/risks/missing-risk/review`,
    { headers: { cookie: owner.cookie } },
  );
  assert.equal(missingFinding.status, 404);
  assert.equal((await missingFinding.json()).error.code, "RISK_FINDING_NOT_FOUND");

  const legacy = server.analysisRepository.saveAnalysis(
    inputText,
    { candidates: createRiskExtraction(inputText).candidates },
    owner.user.id,
  );
  const legacyResponse = await fetch(
    `${server.baseUrl}/api/v1/analyses/${legacy.id}/quality-review/risks/risk-confidential-export/review/history`,
    { headers: { cookie: owner.cookie } },
  );
  assert.equal(legacyResponse.status, 404);
  assert.equal((await legacyResponse.json()).error.code, "RISK_FINDING_NOT_FOUND");

  const ownerNoDecisionHistory = await fetch(
    `${server.baseUrl}${reviewPath}/history`,
    { headers: { cookie: owner.cookie } },
  );
  assert.equal(ownerNoDecisionHistory.status, 200);
  assert.deepEqual((await ownerNoDecisionHistory.json()).events, []);
});

test("risk decision endpoints return conflicts for stale finding fingerprints", async (context) => {
  const server = await startTestServer(async () => {
    throw new Error("Risk-review tests must not invoke analysis generation.");
  });
  context.after(() => server.close());
  const owner = await createUserSession(server, "risk-stale-owner@example.test");
  const inputText =
    "Staff can export reports containing confidential customer records.";
  const extraction = createRiskExtraction(inputText);
  const analysis = server.analysisRepository.saveAnalysis(
    inputText,
    extraction,
    owner.user.id,
  );
  const reviewPath = `/api/v1/analyses/${analysis.id}/quality-review/risks/risk-confidential-export/review`;
  const created = await fetch(`${server.baseUrl}${reviewPath}`, {
    method: "PUT",
    headers: { "content-type": "application/json", cookie: owner.cookie },
    body: JSON.stringify({ status: "accepted" }),
  });
  assert.equal(created.status, 200);

  extraction.qualityReview.risks[0].explanation =
    "The same identifier now refers to a different risk.";
  const database = new DatabaseSync(server.databasePath);
  database
    .prepare("UPDATE analyses SET extraction_json = ? WHERE id = ?")
    .run(JSON.stringify(extraction), analysis.id);
  database.close();

  const responses = await Promise.all([
    fetch(`${server.baseUrl}${reviewPath}`, {
      headers: { cookie: owner.cookie },
    }),
    fetch(`${server.baseUrl}${reviewPath}/history`, {
      headers: { cookie: owner.cookie },
    }),
    fetch(`${server.baseUrl}${reviewPath}`, {
      method: "PUT",
      headers: { "content-type": "application/json", cookie: owner.cookie },
      body: JSON.stringify({ status: "rejected" }),
    }),
  ]);
  for (const response of responses) {
    const body = await response.json();
    assert.equal(response.status, 409);
    assert.equal(body.error.code, "STALE_RISK_FINDING_REVIEW");
  }
});

test("risk decision API rolls back current state when history insertion fails", async (context) => {
  const server = await startTestServer(async () => {
    throw new Error("Risk-review tests must not invoke analysis generation.");
  });
  context.after(() => server.close());
  const owner = await createUserSession(server, "risk-rollback-owner@example.test");
  const inputText =
    "Staff can export reports containing confidential customer records.";
  const analysis = server.analysisRepository.saveAnalysis(
    inputText,
    createRiskExtraction(inputText),
    owner.user.id,
  );
  const reviewPath = `/api/v1/analyses/${analysis.id}/quality-review/risks/risk-confidential-export/review`;
  const initial = await fetch(`${server.baseUrl}${reviewPath}`, {
    method: "PUT",
    headers: { "content-type": "application/json", cookie: owner.cookie },
    body: JSON.stringify({
      status: "accepted",
      ownerNote: "Preserve this state.",
    }),
  });
  assert.equal(initial.status, 200);

  const database = new DatabaseSync(server.databasePath);
  database.exec(`
    CREATE TRIGGER fail_risk_review_api_event
      BEFORE INSERT ON analysis_risk_finding_review_events
      WHEN NEW.after_status = 'rejected'
    BEGIN
      SELECT RAISE(ABORT, 'forced API history insertion failure');
    END;
  `);
  database.close();

  const failedUpdate = await fetch(`${server.baseUrl}${reviewPath}`, {
    method: "PUT",
    headers: { "content-type": "application/json", cookie: owner.cookie },
    body: JSON.stringify({
      status: "rejected",
      ownerNote: "This must not persist.",
    }),
  });
  assert.equal(failedUpdate.status, 500);
  assert.equal(
    (await failedUpdate.json()).error.code,
    "INTERNAL_SERVER_ERROR",
  );

  const currentResponse = await fetch(`${server.baseUrl}${reviewPath}`, {
    headers: { cookie: owner.cookie },
  });
  const current = await currentResponse.json();
  assert.equal(current.decision.status, "accepted");
  assert.equal(current.decision.ownerNote, "Preserve this state.");

  const historyResponse = await fetch(
    `${server.baseUrl}${reviewPath}/history`,
    { headers: { cookie: owner.cookie } },
  );
  const history = await historyResponse.json();
  assert.equal(history.events.length, 1);
  assert.equal(history.events[0].afterStatus, "accepted");
  assert.equal(history.events[0].afterOwnerNote, "Preserve this state.");
});
