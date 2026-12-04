import test from "node:test";
import assert from "node:assert/strict";
import { assertPublicHttpsUrl } from "../src/security.mjs";

test("private, metadata and non-HTTPS API URLs are rejected", async () => {
  await assert.rejects(() => assertPublicHttpsUrl("http://example.com"), /HTTPS/);
  await assert.rejects(() => assertPublicHttpsUrl("https://127.0.0.1/private"), /Private/);
  await assert.rejects(() => assertPublicHttpsUrl("https://169.254.169.254/latest/meta-data"), /Private/);
  await assert.rejects(() => assertPublicHttpsUrl("https://metadata.google.internal/"), /Private/);
});

test("embedded URL credentials are rejected", async () => {
  await assert.rejects(() => assertPublicHttpsUrl("https://user:pass@example.com/"), /credentials/);
});
