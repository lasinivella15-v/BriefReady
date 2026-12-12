import assert from "node:assert/strict";
import { test } from "node:test";
import {
  riskFindingDecisionHistoryQuerySchema,
  riskFindingDecisionRequestSchema,
  riskFindingDecisionStatusSchema,
  riskFindingFingerprintSchema,
  riskFindingIdentitySchema,
  riskFindingIdSchema,
  riskFindingRouteParamsSchema,
  riskFindingReviewNoteRequestSchema,
} from "../dist/schemas/risk-finding-review.schema.js";

const validIdentity = {
  analysisId: "123e4567-e89b-42d3-a456-426614174000",
  riskFindingId: "risk-1",
  findingFingerprint: "a".repeat(64),
};

test("risk decision schema accepts all supported statuses and optional notes", () => {
  for (const status of ["accepted", "rejected", "needs_clarification"]) {
    assert.equal(
      riskFindingDecisionStatusSchema.safeParse(status).success,
      true,
    );
    assert.equal(
      riskFindingDecisionRequestSchema.safeParse({ status }).success,
      true,
    );
  }

  const withNote = riskFindingDecisionRequestSchema.safeParse({
    status: "accepted",
    ownerNote: "  Confirmed with the project owner.  ",
  });
  assert.equal(withNote.success, true);
  assert.equal(withNote.data.ownerNote, "Confirmed with the project owner.");
});

test("decision requests reject invalid statuses, notes, and client-controlled metadata", () => {
  const invalidRequests = [
    { status: "pending" },
    { status: "Needs clarification" },
    { status: "accepted", ownerNote: "" },
    { status: "accepted", ownerNote: " \t " },
    { status: "accepted", ownerNote: "x".repeat(2001) },
    { status: "accepted", actorUserId: "user-1" },
    { status: "accepted", updatedByUserId: "user-1" },
    { status: "accepted", occurredAt: "2026-01-01T00:00:00.000Z" },
    { status: "accepted", updatedAt: "2026-01-01T00:00:00.000Z" },
    { status: "accepted", analysisId: validIdentity.analysisId },
    { status: "accepted", riskFindingId: "risk-1" },
    { status: "accepted", findingFingerprint: validIdentity.findingFingerprint },
  ];

  for (const request of invalidRequests) {
    assert.equal(riskFindingDecisionRequestSchema.safeParse(request).success, false);
  }
});

test("note updates accept a note or null to clear it and reject other fields", () => {
  assert.equal(
    riskFindingReviewNoteRequestSchema.safeParse({
      ownerNote: "Follow up with the client.",
    }).success,
    true,
  );
  assert.equal(
    riskFindingReviewNoteRequestSchema.safeParse({ ownerNote: null }).success,
    true,
  );
  assert.equal(
    riskFindingReviewNoteRequestSchema.safeParse({ ownerNote: " " }).success,
    false,
  );
  assert.equal(
    riskFindingReviewNoteRequestSchema.safeParse({
      ownerNote: null,
      actorUserId: "user-1",
    }).success,
    false,
  );
});

test("identity validation requires an analysis UUID, nonblank finding ID, and SHA-256 fingerprint", () => {
  assert.equal(riskFindingIdentitySchema.safeParse(validIdentity).success, true);
  assert.equal(
    riskFindingRouteParamsSchema.safeParse({
      analysisId: validIdentity.analysisId,
      riskFindingId: validIdentity.riskFindingId,
    }).success,
    true,
  );
  assert.equal(riskFindingIdSchema.safeParse(" \t ").success, false);
  assert.equal(riskFindingIdSchema.safeParse("r".repeat(65)).success, false);
  assert.equal(
    riskFindingFingerprintSchema.safeParse("g".repeat(64)).success,
    false,
  );
  assert.equal(
    riskFindingIdentitySchema.safeParse({
      ...validIdentity,
      analysisId: "not-a-uuid",
    }).success,
    false,
  );
  assert.equal(
    riskFindingIdentitySchema.safeParse({
      ...validIdentity,
      unexpected: true,
    }).success,
    false,
  );
});

test("history query applies a bounded default limit and validates cursor", () => {
  assert.deepEqual(riskFindingDecisionHistoryQuerySchema.parse({}), {
    limit: 50,
  });
  assert.deepEqual(
    riskFindingDecisionHistoryQuerySchema.parse({
      limit: "100",
      cursor: "opaque-cursor",
    }),
    { limit: 100, cursor: "opaque-cursor" },
  );
  assert.equal(
    riskFindingDecisionHistoryQuerySchema.safeParse({ limit: "101" }).success,
    false,
  );
  assert.equal(
    riskFindingDecisionHistoryQuerySchema.safeParse({ cursor: "" }).success,
    false,
  );
});
