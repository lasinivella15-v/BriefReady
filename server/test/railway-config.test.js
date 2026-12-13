import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

test("Railway config uses the server build and one-replica start process", () => {
  const config = readFileSync(
    new URL("../railway.toml", import.meta.url),
    "utf8",
  );

  assert.match(config, /buildCommand = "npm ci --include=dev && npm run build"/);
  assert.match(config, /numReplicas = 1/);
  assert.match(config, /startCommand = "npm start"/);
  assert.match(config, /healthcheckPath = "\/api\/health"/);
});
