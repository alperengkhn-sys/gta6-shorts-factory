import test from "node:test";
import assert from "node:assert/strict";
import { MAX_IN_FLIGHT_BATCH_RENDERS,
  MIN_BATCH_PUBLISHES,
  MAX_BATCH_PUBLISHES,
  MAX_BATCH_ATTEMPTS,
  shouldFillBatch,
  batchCompletionStatus,
} from "../src/render-batch-policy.mjs";

test("a failed render creates room for a replacement until the available-source ceiling is filled", () => {
  assert.equal(shouldFillBatch({
    status: "active", published: 4, pending: 5, target_max: 50,
    attempts: 9, max_attempts: MAX_BATCH_ATTEMPTS
  }), true);
});

test("the batch can continue beyond ten videos when more eligible clips exist", () => {
  assert.equal(shouldFillBatch({
    status: "active", published: 10, pending: 1, target_max: 50,
    attempts: 11, max_attempts: MAX_BATCH_ATTEMPTS
  }), true);
});

test("fifty successful uploads stop at the configured daily safety ceiling", () => {
  assert.equal(shouldFillBatch({
    status: "active", published: 50, pending: 0, target_max: 50,
    attempts: 60, max_attempts: MAX_BATCH_ATTEMPTS
  }), false);
});

test("attempt ceiling stops endless replacement when the source pool is poor", () => {
  assert.equal(shouldFillBatch({
    status: "active", published: 3, pending: 0, target_max: 50,
    attempts: 100, max_attempts: 100
  }), false);
});

test("any positive number of successful uploads completes the run; zero stays empty", () => {
  assert.equal(batchCompletionStatus({ published: 1, target_min: 1 }), "completed");
  assert.equal(batchCompletionStatus({ published: 4, target_min: 1 }), "completed");
  assert.equal(batchCompletionStatus({ published: 0, target_min: 1 }), "underfilled");
});

test("production publishes as many eligible clips as possible, up to the 50-video safety ceiling", () => {
  assert.equal(MIN_BATCH_PUBLISHES, 1);
  assert.equal(MAX_BATCH_PUBLISHES, 50);
  assert.equal(MAX_BATCH_ATTEMPTS, 100);
});

test("cross-source fingerprint checks run one publication at a time", () => {
  assert.equal(MAX_IN_FLIGHT_BATCH_RENDERS, 1);
});
