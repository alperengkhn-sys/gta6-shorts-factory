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

test("IPv6 loopback, mapped-private, unique-local and documentation addresses are rejected", async () => {
  for (const url of [
    "https://[::1]/",
    "https://[::ffff:7f00:1]/",
    "https://[::ffff:192.168.1.10]/",
    "https://[fc00::1]/",
    "https://[fe80::1]/",
    "https://[2001:db8::1]/"
  ]) {
    await assert.rejects(() => assertPublicHttpsUrl(url), /Private/);
  }
});

test("public IPv6 global-unicast addresses are accepted without DNS lookup", async () => {
  const url = await assertPublicHttpsUrl("https://[2606:4700:4700::1111]/");
  assert.equal(url.hostname,"[2606:4700:4700::1111]");
});
