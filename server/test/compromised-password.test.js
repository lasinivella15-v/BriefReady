import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import {
  createCompromisedPasswordChecker,
  PasswordCheckUnavailableError,
} from "../dist/services/compromised-password.service.js";

const password = "a valid long password for testing";

function getSha1Parts(value) {
  const digest = createHash("sha1").update(value, "utf8").digest("hex").toUpperCase();
  return { prefix: digest.slice(0, 5), suffix: digest.slice(5) };
}

test("checks only the SHA-1 prefix and validates the matching suffix locally", async () => {
  const { prefix, suffix } = getSha1Parts(password);
  let requestedUrl;
  let requestedOptions;
  const checker = createCompromisedPasswordChecker(async (url, options) => {
    requestedUrl = String(url);
    requestedOptions = options;
    return new Response(`${suffix}:12\r\n${"A".repeat(35)}:5\r\n`);
  });

  assert.equal(await checker.isCompromised(password), true);
  assert.equal(requestedUrl, `https://api.pwnedpasswords.com/range/${prefix}`);
  assert.equal(requestedUrl.includes(getSha1Parts(password).suffix), false);
  assert.equal(requestedUrl.includes(password), false);
  assert.equal(requestedOptions.headers["Add-Padding"], "true");
  assert.equal(requestedOptions.redirect, "error");
  assert.equal(requestedOptions.cache, "no-store");
});

test("returns clear when no response suffix matches the complete local hash", async () => {
  const { suffix } = getSha1Parts(password);
  const differentSuffix = suffix === "A".repeat(35) ? "B".repeat(35) : "A".repeat(35);
  const checker = createCompromisedPasswordChecker(async () =>
    new Response(`${differentSuffix}:42\r\n`),
  );

  assert.equal(await checker.isCompromised(password), false);
});

test("fails closed on service errors and malformed range responses", async () => {
  const failingCheckers = [
    createCompromisedPasswordChecker(async () => {
      throw new Error("private network diagnostic");
    }),
    createCompromisedPasswordChecker(async () => new Response("unavailable", { status: 503 })),
    createCompromisedPasswordChecker(async () => new Response("not-a-valid-range-line")),
    createCompromisedPasswordChecker(async () => new Response("")),
  ];

  for (const checker of failingCheckers) {
    await assert.rejects(
      checker.isCompromised(password),
      (error) => {
        assert.ok(error instanceof PasswordCheckUnavailableError);
        assert.equal(error.message.includes(password), false);
        assert.equal(error.message.includes("private network diagnostic"), false);
        return true;
      },
    );
  }
});
