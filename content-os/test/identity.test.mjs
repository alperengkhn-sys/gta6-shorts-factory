import test from "node:test";
import assert from "node:assert/strict";
import { buildInstallationFingerprint } from "../src/licensing/identity.mjs";

test("installation identity is deterministic and bound to both installation and host", () => {
  const id = "12345678-1234-4234-8234-123456789abc";
  const host = "0123456789abcdef0123456789abcdef";
  const fingerprint = buildInstallationFingerprint(id,host);
  assert.match(fingerprint,/^[a-f0-9]{64}$/);
  assert.equal(buildInstallationFingerprint(id,host),fingerprint);
  assert.notEqual(buildInstallationFingerprint(id,"fedcba9876543210fedcba9876543210"),fingerprint);
  assert.notEqual(buildInstallationFingerprint("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",host),fingerprint);
});

test("invalid installation identity values are rejected", () => {
  assert.throws(()=>buildInstallationFingerprint("bad","0123456789abcdef"),/Persistent/);
  assert.throws(()=>buildInstallationFingerprint("12345678-1234-4234-8234-123456789abc","bad"),/Host/);
});
