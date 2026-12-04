import test from "node:test";
import assert from "node:assert/strict";
import { transitionJob, validateRightsEvidence, stableContentKey, scoreContent, validateScheduleInterval } from "../src/pipeline/engine.mjs";

test("rights evidence is mandatory before rendering or publishing", () => {
  assert.equal(validateRightsEvidence({ rightsStatus: "pending" }).ok, false);
  const job = { status: "rights_review", rightsStatus: "pending" };
  assert.throws(() => transitionJob(job, "analyzing"), /Rights must be cleared/);
  assert.equal(validateRightsEvidence({ rightsStatus: "cleared", rightsEvidence: "contract-123" }).ok, true);
});

test("state machine permits only supported transitions", () => {
  const job = { status: "discovered", rightsStatus: "cleared" };
  assert.equal(transitionJob(job, "rights_review").status, "rights_review");
  assert.throws(() => transitionJob(job, "published"), /Invalid workflow transition/);
});

test("stable source identity and scoring reject duplicates", () => {
  assert.equal(stableContentKey({ provider: "rss", externalId: "abc" }), "rss:abc");
  assert.equal(scoreContent({ title: "A good source title", durationSeconds: 45, hasSpeech: true, hasClearEvent: true, isDuplicate: true }), 0);
});

test("pipeline schedule accepts supported minute intervals only", () => {
  for (const minutes of [0,15,30,60,360,1440]) {
    assert.deepEqual(validateScheduleInterval(minutes),{ok:true,intervalMinutes:minutes});
  }
  assert.equal(validateScheduleInterval(5).ok,false);
  assert.equal(validateScheduleInterval(90).ok,false);
});
