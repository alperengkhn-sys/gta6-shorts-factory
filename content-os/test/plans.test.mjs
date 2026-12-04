import test from "node:test";
import assert from "node:assert/strict";
import { PLANS, assertLimit, hasFeature, normalizePlan } from "../src/plans.mjs";

test("all commercial tiers exceed the agreed one-time price floor", () => {
  assert.equal(PLANS.professional.oneTimePriceUsd, 799);
  assert.equal(PLANS.studio.oneTimePriceUsd, 1299);
  assert.equal(PLANS.agency.oneTimePriceUsd, 2499);
});

test("plan feature and capacity checks are enforced", () => {
  assert.equal(hasFeature("professional", "custom_api"), true);
  assert.equal(hasFeature("professional", "white_label"), false);
  assert.equal(assertLimit("professional", "connectors", 4, 1).ok, true);
  assert.equal(assertLimit("professional", "connectors", 5, 1).reason, "plan_limit_reached");
  assert.equal(normalizePlan("unknown"), null);
});
