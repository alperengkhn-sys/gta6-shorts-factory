import test from "node:test";
import assert from "node:assert/strict";
import { buildYouTubeMetadata } from "../src/youtube-seo.mjs";

test("blocks German source titles instead of publishing untranslated metadata", () => {
  const metadata = buildYouTubeMetadata({
    originalTitle: "Leute fallen auf Wutköder Video rein",
    creatorName: "MontanaBlack88",
    sourceUrl: "https://www.twitch.tv/example/clip/ExampleSlug",
  });
  assert.equal(metadata.qualityPass, false);
  assert.match(metadata.qualityReason, /not English/i);
  assert.equal(metadata.title, "");
});

test("blocks non-Latin source titles", () => {
  const metadata = buildYouTubeMetadata({
    originalTitle: "Gta6 странная встреча в Vice City",
    creatorName: "стример evelone2004",
  });
  assert.equal(metadata.qualityPass, false);
  assert.equal(metadata.title, "");
});

test("blocks likely Spanish source titles instead of copying them into English metadata", () => {
  const metadata = buildYouTubeMetadata({
    originalTitle: "GTA 6: La persecución policial en Vice City",
    creatorName: "ExampleStreamer",
  });
  assert.equal(metadata.qualityPass, false);
  assert.match(metadata.qualityReason, /not English/i);
});

test("creates a concise clip-specific police chase title and relevant tags", () => {
  const metadata = buildYouTubeMetadata({
    originalTitle: "Police chase goes wrong in GTA 6",
    creatorName: "ExampleStreamer",
    sourceUrl: "https://www.twitch.tv/example/clip/ExampleSlug",
  });
  assert.equal(metadata.title, "Police Chase Goes Wrong | GTA 6");
  assert.ok(metadata.tags.includes("GTA 6 police chase"));
  assert.ok(metadata.hashtags.includes("#GTA6Police"));
  assert.ok(metadata.description.includes("Police chase goes wrong in GTA 6."));
  assert.ok(metadata.description.includes("Clip creator: ExampleStreamer."));
  assert.ok(metadata.description.includes("Original Twitch clip:"));
  assert.doesNotMatch(metadata.description, /Original clip title:/i);
  assert.doesNotMatch(metadata.title, /VI RUSH|#Shorts|Police Action:/i);
});

test("uses a source title with GTA 6 only once and preserves creator spelling", () => {
  const metadata = buildYouTubeMetadata({
    originalTitle: "GTA 6: xQc on GTA 6 locking players into a relationship 👀",
    creatorName: "xQc",
  });
  assert.equal(metadata.qualityPass, true);
  assert.equal(metadata.title, "xQc on GTA 6 Locking Players into a Relationship");
  assert.ok(metadata.description.includes("Clip creator: xQc."));
  assert.ok(metadata.hashtags.includes("#GTA6Story"));
  assert.ok(metadata.tags.includes("GTA 6 relationships"));
});

test("respects YouTube title, tag, and description limits", () => {
  const metadata = buildYouTubeMetadata({
    originalTitle: "An unexpectedly complicated police chase through several districts in GTA 6",
    creatorName: "Creator",
  });
  assert.ok(metadata.qualityPass);
  assert.ok(metadata.title.length <= 100);
  assert.ok(metadata.tags.length <= 15);
  assert.ok(metadata.tags.reduce((sum, tag) => sum + tag.length + 1, 0) <= 480);
  assert.ok(metadata.description.length <= 5000);
});

test("does not manufacture generic titles when the source title is too vague", () => {
  for (const originalTitle of ["", "w", "fight", "shootout", "pd shootout", "best mission", "GTA 6 gameplay clip"]) {
    const metadata = buildYouTubeMetadata({ originalTitle, creatorName: "Yugi2x" });
    assert.equal(metadata.qualityPass, false, originalTitle);
    assert.equal(metadata.title, "");
    assert.equal(metadata.tags.length, 0);
    assert.ok(metadata.qualityReason.length > 0);
  }
});

test("keeps a short hook out of title and avoids adding it as filler", () => {
  const metadata = buildYouTubeMetadata({
    originalTitle: "Police chase in GTA 6 takes a sharp turn",
    creatorName: "ExampleStreamer",
    hook: "Watch what happens next",
  });
  assert.equal(metadata.qualityPass, true);
  assert.doesNotMatch(metadata.title, /Watch what happens next/i);
  assert.doesNotMatch(metadata.description, /Watch what happens next/i);
});

test("blocks spoiler, leak and republished film/TV title signals", () => {
  for (const originalTitle of [
    "GTA 6 Final Different Ending",
    "GTA 6 Story Spoiler",
    "GTA 6 Leaked Cutscene",
    "GTA 6 Full Movie Scene",
    "GTA 6 Silent Movie",
  ]) {
    const metadata = buildYouTubeMetadata({ originalTitle, creatorName: "ExampleCreator" });
    assert.equal(metadata.qualityPass, false, originalTitle);
    assert.match(metadata.qualityReason, /spoiler|leak|film\/TV/i);
  }
});
