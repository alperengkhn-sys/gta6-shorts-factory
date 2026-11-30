import test from "node:test";
import assert from "node:assert/strict";
import { buildYouTubeMetadata } from "../src/youtube-seo.mjs";

test("keeps the original German clip title while making a complete VI RUSH title", () => {
  const metadata = buildYouTubeMetadata({
    originalTitle: "Leute fallen auf Wutköder Video rein",
    creatorName: "MontanaBlack88",
    sourceUrl: "https://www.twitch.tv/example/clip/ExampleSlug",
    angle: "moment",
  });
  assert.ok(metadata.title.includes("Leute fallen auf Wutköder Video rein"));
  assert.ok(metadata.title.includes("VI RUSH"));
  assert.ok(metadata.description.includes('Original clip title: "Leute fallen auf Wutköder Video rein".'));
  assert.ok(metadata.description.includes("MontanaBlack88"));
  assert.ok(metadata.tags.includes("Leute fallen auf Wutköder Video rein"));
  assert.ok(!metadata.tags.includes("GTA 6 leute"));
  assert.ok(!metadata.tags.includes("GTA 6 fallen"));
});

test("keeps a non-Latin title intact and does not manufacture single-word keyword tags", () => {
  const metadata = buildYouTubeMetadata({
    originalTitle: "Gta6 странная встреча в Vice City",
    creatorName: "evelone2004",
    angle: "moment",
  });
  assert.ok(metadata.title.includes("странная встреча"));
  assert.ok(metadata.description.includes('Original clip title: "Gta6 странная встреча в Vice City".'));
  assert.ok(metadata.tags.includes("Gta6 странная встреча в Vice City"));
  assert.ok(!metadata.tags.includes("GTA 6 странная встреча в Vice City"));
  assert.ok(metadata.tags.includes("evelone2004 Twitch"));
});

test("adds supported topic tags for an English police title", () => {
  const metadata = buildYouTubeMetadata({
    originalTitle: "Police chase goes wrong in GTA 6",
    creatorName: "ExampleStreamer",
    angle: "police",
  });
  assert.match(metadata.title, /Police chase goes wrong/);
  assert.doesNotMatch(metadata.title, /wrong in GTA 6/);
  assert.ok(metadata.tags.includes("GTA 6 police chase"));
  assert.ok(metadata.hashtags.includes("#GTA6Police"));
  assert.ok(metadata.description.includes("#GTA6Police"));
});

test("respects YouTube title and tag limits and has safe fallbacks", () => {
  const metadata = buildYouTubeMetadata({
    originalTitle: "A".repeat(180),
    creatorName: "Creator",
  });
  assert.ok(metadata.title.length <= 100);
  assert.ok(metadata.tags.length <= 20);
  assert.ok(metadata.tags.reduce((sum, tag) => sum + tag.length + 1, 0) <= 480);
  assert.ok(metadata.description.length <= 5000);

  const fallback = buildYouTubeMetadata({});
  assert.ok(fallback.title.startsWith("GTA 6 Gameplay Clip"));
  assert.ok(fallback.hashtags.includes("#Shorts"));
});

test("uses an optional supplied hook in the same shared SEO package", () => {
  const metadata = buildYouTubeMetadata({
    originalTitle: "Police chase in GTA 6",
    creatorName: "ExampleStreamer",
    hook: "Unexpected turn",
    angle: "police",
  });
  assert.equal(metadata.title, "GTA 6 Police Action: Police chase — ExampleStreamer | VI RUSH #Shorts");
  assert.ok(metadata.description.includes("Unexpected turn."));
});

test("classifies PD shootout titles with police metadata and a specific title prefix", () => {
  const metadata = buildYouTubeMetadata({
    originalTitle: "pd shootout",
    creatorName: "gtavitelevision",
    angle: "police",
    hook: "A GTA 6 police moment you don't want to miss.",
  });
  assert.equal(metadata.qualityPass, false);
  assert.match(metadata.qualityReason, /generic/i);
  assert.ok(metadata.tags.includes("GTA 6 police shootout"));
  assert.ok(metadata.hashtags.includes("#GTA6Police"));
  assert.ok(metadata.description.includes("A GTA 6 police moment"));
});


test("rejects one-letter and generic source titles instead of publishing template SEO", () => {
  for (const originalTitle of ["w", "fight", "shootout", "pd shootout", "best mission"]) {
    const metadata = buildYouTubeMetadata({ originalTitle, creatorName: "Yugi2x" });
    assert.equal(metadata.qualityPass, false, originalTitle);
    assert.ok(metadata.qualityReason.length > 0);
  }
});

test("makes otherwise similar titles distinct by including the verified creator", () => {
  const first = buildYouTubeMetadata({
    originalTitle: "Police chase goes wrong in GTA 6",
    creatorName: "CreatorOne",
    angle: "police",
  });
  const second = buildYouTubeMetadata({
    originalTitle: "Police chase goes wrong in GTA 6",
    creatorName: "CreatorTwo",
    angle: "police",
  });
  assert.equal(first.qualityPass, true);
  assert.equal(second.qualityPass, true);
  assert.notEqual(first.title, second.title);
  assert.ok(first.title.includes("CreatorOne"));
  assert.ok(second.title.includes("CreatorTwo"));
});


test("keeps creator identity in long titles while respecting YouTube's limit", () => {
  const metadata = buildYouTubeMetadata({
    originalTitle: "An extremely unexpected and unusually complicated police chase through several districts in Grand Theft Auto VI",
    creatorName: "CreatorWithLongName",
    angle: "police",
  });
  assert.ok(metadata.qualityPass);
  assert.ok(metadata.title.includes("CreatorWithLongName"));
  assert.ok(metadata.title.length <= 100);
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
