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
  MAX_SMALL_CREATOR_FOLLOWERS,
  MAX_SMALL_CREATOR_LIVE_VIEWERS,
  MAX_SMALL_CREATOR_PROFILE_CHECKS,
  MAX_SMALL_CREATOR_CLIP_FETCHES,
  MAX_DISCOVERY_EXTERNAL_REQUEST_BUDGET,
  DISCOVERY_FIXED_EXTERNAL_REQUEST_RESERVE,
  MAX_DISCOVERY_GAME_CLIP_PAGES,
  MAX_DISCOVERY_BROADCASTER_LOOKUPS,
  MAX_CLIPS_PER_SMALL_CREATOR_PER_CYCLE,
  isEligibleRecentGameClip,
  isSmallCreatorLiveChannel,
  isSmallCreatorProfile,
  isExcludedHighProfileGta6Channel,
  isWithinDiscoveryReachLimit
} from "../src/streamer-priority.mjs";

test("user-provided Dinah channel and clip are included as GTA VI discovery seeds", () => {
  assert.ok(GTA6_DISCOVERY_CHANNEL_LOGINS.includes("dinah"));
  assert.ok(GTA6_DISCOVERY_CLIP_IDS.includes("AbstemiousDeafJuiceTheRinger-qBv9zaNh_YxP90Ku"));
});


test("source-backed women creator candidates are wired into GTA VI discovery", () => {
  for (const login of ["thebonnetsimmer", "missmikkaa", "jazzyguns", "vanillamace"]) {
    assert.ok(GTA6_DISCOVERY_CHANNEL_LOGINS.includes(login), login);
  }
});

test("high-profile GTA VI channels are excluded without blocking the Dinah seed", () => {
  assert.ok(EXCLUDED_HIGH_PROFILE_GTA6_LOGINS.includes("xqc"));
  assert.equal(isExcludedHighProfileGta6Channel("KaiCenat"), true);
  assert.equal(isExcludedHighProfileGta6Channel("LoserFruit"), true);
  assert.equal(isExcludedHighProfileGta6Channel("extraemily"), true);
  assert.equal(isExcludedHighProfileGta6Channel("dinah"), false);
});

test("small-creator policy rejects partners and channels above 100k followers", () => {
  assert.equal(MAX_SMALL_CREATOR_FOLLOWERS, 100000);
  assert.equal(MAX_CLIPS_PER_SMALL_CREATOR_PER_CYCLE, 2);
  assert.equal(isSmallCreatorProfile({id:"1",login:"small",broadcaster_type:""}, 42000), true);
  assert.equal(isSmallCreatorProfile({id:"2",login:"affiliate",broadcaster_type:"affiliate"}, 100000), true);
  assert.equal(isSmallCreatorProfile({id:"3",login:"partner",broadcaster_type:"partner"}, 1000), false);
  assert.equal(isSmallCreatorProfile({id:"6",login:"dinah",broadcaster_type:"partner"}, 169641), false);
  assert.equal(isSmallCreatorProfile({id:"4",login:"large",broadcaster_type:"affiliate"}, 100001), false);
  assert.equal(isSmallCreatorProfile({id:"5",login:"unknown",broadcaster_type:""}, null), false);
  assert.equal(isSmallCreatorProfile(null, 10), false);
});

test("only clips with an explicit nonnegative view count at or below 15k pass", () => {
  assert.equal(MAX_DISCOVERY_CLIP_VIEWS, 15000);
  assert.equal(isWithinDiscoveryReachLimit({id:"ok",view_count:14999}), true);
  assert.equal(isWithinDiscoveryReachLimit({id:"edge",view_count:15000}), true);
  assert.equal(isWithinDiscoveryReachLimit({id:"too-big",view_count:15001}), false);
  assert.equal(isWithinDiscoveryReachLimit({id:GTA6_DISCOVERY_CLIP_IDS[0],view_count:999999}), false);
  assert.equal(isWithinDiscoveryReachLimit({id:"missing"}), false);
  assert.equal(isWithinDiscoveryReachLimit({id:"bad",view_count:-1}), false);
});


test("global recent-game clip discovery is bounded and keeps the small-channel limits", () => {
  assert.equal(MAX_SMALL_CREATOR_LIVE_VIEWERS, 750);
  assert.equal(MAX_SMALL_CREATOR_PROFILE_CHECKS, 12);
  assert.equal(MAX_SMALL_CREATOR_CLIP_FETCHES, 12);
  assert.equal(MAX_DISCOVERY_GAME_CLIP_PAGES, 8);
  assert.equal(MAX_DISCOVERY_BROADCASTER_LOOKUPS, 100);
  assert.ok(
    DISCOVERY_FIXED_EXTERNAL_REQUEST_RESERVE
      + MAX_DISCOVERY_GAME_CLIP_PAGES
      + 2 // one broadcaster-profile batch and one live-stream batch
      + MAX_SMALL_CREATOR_PROFILE_CHECKS // at most one follower-total request per candidate
      <= MAX_DISCOVERY_EXTERNAL_REQUEST_BUDGET
  );
  assert.equal(MAX_DISCOVERY_EXTERNAL_REQUEST_BUDGET, 40);
  assert.equal(isSmallCreatorLiveChannel({game_id:"gta6-id",viewer_count:0,is_live:true}, "gta6-id"), true);
  assert.equal(isSmallCreatorLiveChannel({game_id:"gta6-id",viewer_count:750,is_live:true}, "gta6-id"), true);
  assert.equal(isSmallCreatorLiveChannel({game_id:"gta6-id",viewer_count:751,is_live:true}, "gta6-id"), false);
  assert.equal(isSmallCreatorLiveChannel({game_id:"other",viewer_count:10,is_live:true}, "gta6-id"), false);
  assert.equal(isSmallCreatorLiveChannel({game_id:"gta6-id",viewer_count:20,is_live:false}, "gta6-id"), false);
  assert.equal(isSmallCreatorLiveChannel({game_id:"gta6-id",viewer_count:null,is_live:true}, "gta6-id"), false);
});

test("recent GTA VI clip feed accepts offline creators but enforces game, date, views and duration", () => {
  const start = Date.parse("2026-12-01T00:00:00Z");
  const end = Date.parse("2026-12-08T00:00:00Z");
  const clip = {
    id: "recent-clip",
    broadcaster_id: "123",
    game_id: "gta6-id",
    created_at: "2026-12-07T12:00:00Z",
    view_count: 1200,
    duration: 58.4,
  };
  assert.equal(isEligibleRecentGameClip(clip, "gta6-id", start, end), true);
  assert.equal(isEligibleRecentGameClip({...clip, game_id:"other"}, "gta6-id", start, end), false);
  assert.equal(isEligibleRecentGameClip({...clip, view_count:15001}, "gta6-id", start, end), false);
  assert.equal(isEligibleRecentGameClip({...clip, duration:24.9}, "gta6-id", start, end), false);
  assert.equal(isEligibleRecentGameClip({...clip, created_at:"2026-11-30T23:59:59Z"}, "gta6-id", start, end), false);
  assert.equal(isEligibleRecentGameClip({...clip, created_at:"bad-date"}, "gta6-id", start, end), false);
  assert.equal(isEligibleRecentGameClip({...clip, broadcaster_id:""}, "gta6-id", start, end), false);
});
