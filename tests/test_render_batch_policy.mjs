import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_IN_FLIGHT_BATCH_RENDERS, MIN_BATCH_PUBLISHES, MAX_BATCH_PUBLISHES,
  MAX_BATCH_ATTEMPTS, shouldFillBatch, batchCompletionStatus,
} from "../src/render-batch-policy.mjs";

test("keeps trying after a failed render while the daily cap is not filled", () => {
  assert.equal(shouldFillBatch({ status: "active", published: 4, pending: 1, target_max: 10, attempts: 8, max_attempts: 100 }), true);
});

test("continues toward ten successful uploads after reaching the five-Short target", () => {
  assert.equal(shouldFillBatch({ status: "active", published: 5, pending: 1, target_max: 10, attempts: 6, max_attempts: 100 }), true);
});

test("stops when ten successful uploads have been reached", () => {
  assert.equal(shouldFillBatch({ status: "active", published: 10, pending: 0, target_max: 10, attempts: 12, max_attempts: 100 }), false);
});

test("attempt ceiling stops endless replacement when the source pool is poor", () => {
  assert.equal(shouldFillBatch({ status: "active", published: 3, pending: 0, target_max: 10, attempts: 100, max_attempts: 100 }), false);
});

test("five or more successes complete; fewer are underfilled; zero is empty", () => {
  assert.equal(batchCompletionStatus({ published: 5, target_min: 5 }), "completed");
  assert.equal(batchCompletionStatus({ published: 10, target_min: 5 }), "completed");
  assert.equal(batchCompletionStatus({ published: 3, target_min: 5 }), "underfilled");
  assert.equal(batchCompletionStatus({ published: 0, target_min: 5 }), "empty");
});

test("daily batch targets five to ten Shorts", () => {
  assert.equal(MIN_BATCH_PUBLISHES, 5);
  assert.equal(MAX_BATCH_PUBLISHES, 10);
  assert.equal(MAX_BATCH_ATTEMPTS, 100);
});

test("visual duplicate checks remain serialized one render at a time", () => {
  assert.equal(MAX_IN_FLIGHT_BATCH_RENDERS, 1);
});
