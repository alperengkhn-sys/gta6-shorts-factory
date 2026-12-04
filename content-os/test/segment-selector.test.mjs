import test from "node:test";
import assert from "node:assert/strict";
import { parseSilenceIntervals, chooseActiveSegment } from "../src/media/segment-selector.mjs";

test("silence log becomes intervals", () => {
  assert.deepEqual(parseSilenceIntervals("[silencedetect] silence_start: 2.5\n[silencedetect] silence_end: 5.0"), [[2.5,5]]);
});

test("selector avoids long silent portions and caps long sources to Shorts length", () => {
  const result = chooseActiveSegment(600, [[0,30],[80,110],[500,600]], {targetDuration:45,maxDuration:60,minDuration:20});
  assert.ok(result.durationSeconds <= 60);
  assert.ok(result.startSeconds >= 30 && result.startSeconds < 80);
});

test("short sources are not unnecessarily trimmed", () => {
  const result = chooseActiveSegment(32, [], {targetDuration:45,maxDuration:60,minDuration:20});
  assert.equal(result.startSeconds,0);
  assert.equal(result.durationSeconds,32);
});
