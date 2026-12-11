import assert from "node:assert/strict";
import { test } from "node:test";
import {
  PasswordResetEmailDeliveryError,
  ResendPasswordResetEmailService,
} from "../dist/services/password-reset-email.service.js";

test("Resend delivery uses only configured backend credentials and sends the reset link", async () => {
  let requestUrl;
  let requestOptions;
  const service = new ResendPasswordResetEmailService(
    "test-resend-key",
    "security@example.test",
    true,
    async (url, options) => {
      requestUrl = String(url);
      requestOptions = options;
      return new Response("{}", { status: 200 });
    },
  );
  const resetUrl = "https://briefready.example/reset-password#token-fragment";

  await service.sendPasswordResetEmail("person@example.test", resetUrl);

  assert.equal(requestUrl, "https://api.resend.com/emails");
  assert.equal(requestOptions.method, "POST");
  assert.equal(
    new Headers(requestOptions.headers).get("authorization"),
    "Bearer test-resend-key",
  );
  const payload = JSON.parse(requestOptions.body);
  assert.equal(payload.from, "security@example.test");
  assert.deepEqual(payload.to, ["person@example.test"]);
  assert.equal(payload.text.includes(resetUrl), true);
  assert.equal(payload.html.includes(resetUrl), true);
  assert.equal(requestOptions.redirect, "error");
  assert.equal(requestOptions.cache, "no-store");
});

test("Resend failures return a generic error without provider response content", async () => {
  const failingCases = [
    {
      service: new ResendPasswordResetEmailService(
        "test-resend-key",
        "security@example.test",
        true,
        async () =>
          new Response("private provider response", {
            status: 503,
            headers: { "x-resend-id": "123e4567-e89b-12d3-a456-426614174000" },
          }),
      ),
      diagnostics: {
        provider: "resend",
        category: "provider_server_error",
        httpStatus: 503,
        requestId: "123e4567-e89b-12d3-a456-426614174000",
      },
    },
    {
      service: new ResendPasswordResetEmailService(
        "test-resend-key",
        "security@example.test",
        true,
        async () => {
          throw new Error("private network diagnostic");
        },
      ),
      diagnostics: {
        provider: "resend",
        category: "network_error",
      },
    },
  ];

  for (const { service, diagnostics } of failingCases) {
    await assert.rejects(
      service.sendPasswordResetEmail(
        "person@example.test",
        "https://briefready.example/reset-password#token",
      ),
      (error) => {
        assert.equal(error.message, "Password reset email delivery failed.");
        assert.equal(error.message.includes("private"), false);
        assert.equal(error instanceof PasswordResetEmailDeliveryError, true);
        assert.deepEqual(error.diagnostics, diagnostics);
        return true;
      },
    );
  }
});

test("Resend delivery is disabled unless production and both settings are present", async () => {
  let requestCount = 0;
  const disabledServices = [
    new ResendPasswordResetEmailService(
      "test-resend-key",
      "security@example.test",
      false,
      async () => {
        requestCount += 1;
        return new Response("{}", { status: 200 });
      },
    ),
    new ResendPasswordResetEmailService(
      undefined,
      "security@example.test",
      true,
    ),
    new ResendPasswordResetEmailService(
      "test-resend-key",
      undefined,
      true,
    ),
  ];

  assert.deepEqual(
    disabledServices.map((service) => service.enabled),
    [false, false, false],
  );
  await assert.rejects(
    disabledServices[0].sendPasswordResetEmail(
      "person@example.test",
      "https://briefready.example/reset-password#token",
    ),
  );
  assert.equal(requestCount, 0);
});
