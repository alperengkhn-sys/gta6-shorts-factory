import test from "node:test";
import assert from "node:assert/strict";
import { LICENSE_PRODUCT_CODE, licenseState, canAllocateActivation } from "../src/license-policy.mjs";

test("commercial license product code is stable", () => {
  assert.equal(LICENSE_PRODUCT_CODE, "VI-RUSH-FACTORY");
});

test("active perpetual license is valid", () => {
  assert.equal(licenseState({ status: "active", expires_at: null }, Date.now()), "active");
});

test("active license with future datetime or date-only expiry is valid", () => {
  assert.equal(licenseState({ status: "active", expires_at: "2099-12-31T23:59:59Z" }, Date.now()), "active");
  assert.equal(licenseState({ status: "active", expires_at: "2099-12-31" }, Date.now()), "active");
});

test("revoked license is rejected", () => {
  assert.equal(licenseState({ status: "revoked", expires_at: null }, Date.now()), "revoked");
});

test("expired or malformed expiry is rejected", () => {
  assert.equal(licenseState({ status: "active", expires_at: "2000-01-01T00:00:00Z" }, Date.now()), "expired");
  assert.equal(licenseState({ status: "active", expires_at: "not-a-date" }, Date.now()), "expired");
});

test("activation slots are allocated only below the configured cap", () => {
  assert.equal(canAllocateActivation(0, 1), true);
  assert.equal(canAllocateActivation(2, 3), true);
  assert.equal(canAllocateActivation(3, 3), false);
  assert.equal(canAllocateActivation(10, 1), false);
});
