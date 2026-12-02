import test from "node:test";
import assert from "node:assert/strict";
import { isSelfDeclaredWomanProfile, SOURCED_GTA6_WOMAN_CHANNELS } from "../src/streamer-priority.mjs";

test("recognizes an explicit first-person woman self-description", () => {
  assert.equal(isSelfDeclaredWomanProfile({description:"I'm a woman who streams GTA VI."}), true);
  assert.equal(isSelfDeclaredWomanProfile({description:"I am a woman and a gamer"}), true);
});

test("recognizes an explicit female streamer/creator description", () => {
  assert.equal(isSelfDeclaredWomanProfile({description:"Female Twitch streamer | GTA VI"}), true);
  assert.equal(isSelfDeclaredWomanProfile({description:"Woman gaming creator"}), true);
});

test("does not infer gender from pronouns, names, or unrelated bio text", () => {
  assert.equal(isSelfDeclaredWomanProfile({description:"she/her | GTA VI and variety"}), false);
  assert.equal(isSelfDeclaredWomanProfile({description:"Looking for women to play GTA with"}), false);
  assert.equal(isSelfDeclaredWomanProfile({description:"GTA VI streamer from Brazil"}), false);
  assert.equal(isSelfDeclaredWomanProfile({display_name:"GTA Girl",description:"Gaming and cars"}), false);
  assert.equal(isSelfDeclaredWomanProfile(null), false);
});

test("source-backed GTA VI women creator discovery hints are unique valid Twitch logins", () => {
  assert.equal(SOURCED_GTA6_WOMAN_CHANNELS.length, 6);
  assert.equal(new Set(SOURCED_GTA6_WOMAN_CHANNELS).size, 6);
  for (const login of SOURCED_GTA6_WOMAN_CHANNELS) {
    assert.match(login, /^[a-z0-9_]{1,25}$/);
  }
});


import {
  GTA6_DISCOVERY_CHANNEL_LOGINS,
  GTA6_DISCOVERY_CLIP_IDS,
  EXCLUDED_HIGH_PROFILE_GTA6_LOGINS,
  MAX_DISCOVERY_CLIP_VIEWS,
  isExcludedHighProfileGta6Channel,
  isWithinDiscoveryReachLimit
} from "../src/streamer-priority.mjs";

test("user-provided Dinah channel and clip are included as GTA VI discovery seeds", () => {
  assert.ok(GTA6_DISCOVERY_CHANNEL_LOGINS.includes("dinah"));
  assert.ok(GTA6_DISCOVERY_CLIP_IDS.includes("AbstemiousDeafJuiceTheRinger-qBv9zaNh_YxP90Ku"));
});

test("high-profile GTA VI channels are excluded without blocking the Dinah seed", () => {
  assert.ok(EXCLUDED_HIGH_PROFILE_GTA6_LOGINS.includes("xqc"));
  assert.equal(isExcludedHighProfileGta6Channel("KaiCenat"), true);
  assert.equal(isExcludedHighProfileGta6Channel("LoserFruit"), true);
  assert.equal(isExcludedHighProfileGta6Channel("extraemily"), true);
  assert.equal(isExcludedHighProfileGta6Channel("dinah"), false);
});

test("recent discovery favors lower-reach clips, while preserving the explicit user seed", () => {
  assert.equal(MAX_DISCOVERY_CLIP_VIEWS, 30000);
  assert.equal(isWithinDiscoveryReachLimit({ id: "ordinary", view_count: 29999 }), true);
  assert.equal(isWithinDiscoveryReachLimit({ id: "ordinary", view_count: 30001 }), false);
  assert.equal(isWithinDiscoveryReachLimit({ id: "ordinary", view_count: 0 }), true);
  assert.equal(isWithinDiscoveryReachLimit({ id: GTA6_DISCOVERY_CLIP_IDS[0], view_count: 999999 }), true);
});
