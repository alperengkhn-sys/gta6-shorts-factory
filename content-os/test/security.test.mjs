import test from "node:test";
import assert from "node:assert/strict";
import { encryptSecret, decryptSecret, safeEqual } from "../src/security.mjs";

test("credentials encrypt and decrypt with authenticated encryption", () => {
  process.env.ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
  const encrypted = encryptSecret("token-value");
  assert.equal(decryptSecret(encrypted), "token-value");
  assert.throws(() => decryptSecret(encrypted.slice(0, -3) + "abc"));
});

test("secret comparison is exact", () => {
  assert.equal(safeEqual("abc", "abc"), true);
  assert.equal(safeEqual("abc", "abd"), false);
  assert.equal(safeEqual("abc", "abcd"), false);
});
