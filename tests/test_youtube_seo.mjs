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


test("does not misclassify English GTA place names or common prepositions as foreign", () => {
  for (const originalTitle of [
    "Police Chase in Los Santos Ends in a Crash",
    "Cop or Civilian in Vice City",
    "The Police Chase Through Los Santos",
  ]) {
    const metadata = buildYouTubeMetadata({ originalTitle, creatorName: "ExampleStreamer" });
    assert.equal(metadata.qualityPass, true, originalTitle);
  }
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
  assert.equal(metadata.title, "GTA 6 Locking Players into a Relationship");
  assert.ok(metadata.description.includes("Clip creator: xQc."));
  assert.doesNotMatch(metadata.title, /^xQc\\b/i);
  assert.equal((metadata.title.match(/GTA 6/g) || []).length, 1);
  assert.ok(metadata.hashtags.includes("#GTA6Story"));
  assert.ok(metadata.tags.includes("GTA 6 relationships"));
});

test("normalizes all-caps Twitch titles into readable title case", () => {
  const metadata = buildYouTubeMetadata({
    originalTitle: "I STOLE THEIR LAMBO AND TOLD THEM TO BUY ANOTHER ONE",
    creatorName: "Streamer",
  });
  assert.equal(metadata.qualityPass, true);
  assert.equal(
    metadata.title,
    "I Stole Their Lambo and Told Them to Buy Another One | GTA 6",
  );
});

test("preserves GTA, VI and creator capitalization in generated titles", () => {
  const gta = buildYouTubeMetadata({
    originalTitle: "kai plays gta 6 first",
    creatorName: "KaiCenat",
  });
  assert.equal(gta.qualityPass, true);
  assert.equal(gta.title, "Kai Plays GTA 6 First");

  const radio = buildYouTubeMetadata({
    originalTitle: "xqc listening to gta vi radio",
    creatorName: "xQc",
  });
  assert.equal(radio.qualityPass, true);
  assert.equal(radio.title, "xQc Listening to GTA VI Radio");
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
  for (const originalTitle of [
    "", "w", "fight", "shootout", "pd shootout", "best mission",
    "GTA 6 gameplay clip", "YOU HAVE TO SEE THIS GTA 6 MOMENT! 👀",
    "UNREAL GTA 6 DRIVING MOMENT! 🚗"
  ]) {
    const metadata = buildYouTubeMetadata({ originalTitle, creatorName: "Yugi2x" });
    assert.equal(metadata.qualityPass, false, originalTitle);
    assert.equal(metadata.title, "");
    assert.equal(metadata.tags.length, 0);
    assert.ok(metadata.qualityReason.length > 0);
  }
});

test("blocks the German, Portuguese and French source titles found in the old channel library", () => {
  for (const originalTitle of [
    "Monte Verprügelt Schradin",
    "Monte Hat Kein Aim",
    "IN MAXIMALER QUALITÄT",
    "Que Isso Mandy?",
    "Que Loucura Foi Essa Aqui",
    "Leo est deja accro a GTA 6",
  ]) {
    const metadata = buildYouTubeMetadata({ originalTitle, creatorName: "ExampleCreator" });
    assert.equal(metadata.qualityPass, false, originalTitle);
    assert.match(metadata.qualityReason, /not English/i);
  }
});

test("blocks vague English titles that do not describe a recognizable event", () => {
  for (const originalTitle of [
    "His Reaction",
    "Slight Scratch",
    "Dont Snitch",
    "They Did It",
    "Learning Things",
    "The Internet",
    "xQc Camera Roll",
    "Review So Far",
    "Got Caught",
    "Marlon Gets Cracked",
    "Matching Tattoes",
    "First Robbery Speed",
    "Bro Omega Sus",
    "Cooked Them",
    "Mikkaa Attenborough",
    "Dinah - Highlight dc59b9 Part 09",
    "Superblazing_ - Highlight 77a7b4 Part 05",
  ]) {
    const metadata = buildYouTubeMetadata({ originalTitle, creatorName: "ExampleCreator" });
    assert.equal(metadata.qualityPass, false, originalTitle);
    assert.equal(metadata.title, "");
  }
});

test("blocks NSFW and sexualized source-title signals", () => {
  for (const originalTitle of [
    "Omg Haha (NSFW) LUL",
    "Gone Wild #Ripdudescolon LMAO",
    "Anita Resists Looking at Man Ass in the Eye Tracker Challenge",
    "Mandy's Sink, Jason Stepbro",
  ]) {
    const metadata = buildYouTubeMetadata({ originalTitle, creatorName: "ExampleCreator" });
    assert.equal(metadata.qualityPass, false, originalTitle);
  }
});

test("keeps descriptive English source titles eligible for the backfill", () => {
  for (const originalTitle of [
    "I Tried to Help an Old Lady and She Kidnapped Me",
    "The Dumbest Way to Die in GTA 6",
    "xQc Commits Grand Theft Auto for the First Time",
    "Kai Cenat Argues with His New Girlfriend",
    "xQc Refuses to Leave the Club",
    "xQc Listening to GTA VI Radio",
    "The Story Is Getting Crazy: More Missions and Vice City Chaos",
  ]) {
    const metadata = buildYouTubeMetadata({ originalTitle, creatorName: "ExampleCreator" });
    assert.equal(metadata.qualityPass, true, originalTitle);
    assert.ok(metadata.title.length > 0);
    assert.ok(metadata.description.length > 0);
    assert.ok(metadata.tags.length > 0);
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
