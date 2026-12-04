# GTA6 Shorts Factory — VI RUSH

Automated Twitch GTA VI clip discovery, rights-aware vertical editing, source-audio-preserving Shorts rendering, synchronized captions, visual duplicate screening and **automatic public YouTube Shorts publishing** for **@VIRUSHGTA6**. The channel owner has authorized unattended public publishing; no per-video manual approval is required.

## Current publishing safeguards

Automatic public YouTube publishing is enabled by the channel owner. There is no per-video approval step. The Worker is configured to publish publicly only after the creator/game/audio rights records, source-duration limit, clip quality gate, title-quality gate and duplicate checks pass. The broadcaster tied to the 28 November 2026 copyright takedown is excluded from future automatic batches. Rejected candidates are marked and skipped so they cannot consume the whole batch. The dashboard shows live source and rights-eligibility counts; the current database snapshot has 233 GTA VI-verified sources but no rights-cleared creators or eligible candidates, so the automatic publisher currently has nothing it can safely dispatch.


1. Discover Twitch clips and verify the GTA VI category.
2. Require a per-broadcaster YouTube reuse permission record, a maximum permitted source-footage duration, a separate audio/music-rights record and a game-footage rights basis.
3. Enforce the permitted source-footage limit when selecting the highlight; only the permitted amount of creator footage can enter the final Short.
4. Render a 1080×1920 H.264/AAC Short with the original creator audio preserved. By default, transcribe and translate audible speech into readable English captions; this does not replace or remix the creator's audio. Do not add AI narration or background music unless a separately approved editorial package explicitly supplies original commentary.
5. Reject persistent streamer face-cam overlays, heavily blurred footage and strong visual-content matches to earlier published Shorts.
6. Save visual frame fingerprints with published markers. A serialized render batch prevents a second candidate from racing ahead before the previous upload marker is saved.
7. Generate a clip-specific English title, description, creator credit, relevant tags and 3–5 topic hashtags. Non-English or non-Latin source titles are rejected rather than copied into VI RUSH metadata.
8. Upload publicly to YouTube automatically after the verified source-rights and quality gates pass; no per-video approval is requested.

The visual face/blur checks are deterministic OpenCV heuristics, not a perfect AI classifier. The visual duplicate fingerprint compares ordered perceptual hashes of gameplay frames and is designed to catch re-uploads from different Twitch accounts; it is a strong similarity check, not a legal originality determination. No automated system can guarantee that an arbitrary Twitch clip contains no embedded third-party material or that Content ID will never issue a claim. A streamer reuse permission does not authorize material shown inside their stream.

## Rights and copyright — important

A Twitch download URL is not the same as permission to republish the clip on YouTube. A streamer's permission also does not, by itself, grant rights to Rockstar/Take-Two game footage or third-party music/audio inside the recording.

The dashboard has a **Yayıncı ve oyun görüntüsü kullanım izinleri** panel. Record each broadcaster separately, including:
The renderer prefers a focused 50–80 second Short when the source and creator's separately approved limit allow it. For longer clips, it chooses an 80-second window using measured frame motion, non-silent audio and scene-change density; it never exceeds the approved source-use limit.

- the written creator permission evidence;
- the maximum source-footage seconds allowed;
- expiry date, if any;
- separate audio/music rights evidence;
- the basis for using GTA VI game footage.

Rockstar's public fan-use policy is generally limited to non-commercial use. A monetized or promotional channel should not rely on that general fan-use policy as a commercial licence; obtain written publisher permission or another valid rights basis. When rights are unclear, the source must not be published. See the [Rockstar policy](https://support.rockstargames.com/articles/7bNaeoMFTV0iUDGhStTXvz/policy-on-posting-copyrighted-rockstar-games-material).

## Twitch discovery and creator prioritization

The discovery worker paginates the actual GTA VI category clip feed (up to 1,000 clip records per cycle), removes duplicate clip IDs, and checks the corresponding public Twitch channel profiles in batches. Channels are only prioritized as women-led when the channel bio contains an explicit self-description such as "I'm a woman" or "female streamer/creator". The system does not infer gender from usernames, avatars, pronouns, or game category. Other verified GTA VI creators remain eligible in the general pool.

This profile signal affects discovery order only. It is not evidence of permission to reuse a stream, creator voice, music, or game footage; the existing publishing rights checks remain in force.
The deployment workflow checks the live `/api/system/status` version using the existing render webhook secret (the status endpoint is not opened publicly) and verifies that the production discovery response contains pagination/profile-lookup metrics (unless Twitch itself returns a discovery error). This prevents a stale Worker response from being silently reported as a successful deployment.

The women-creator lane checks six source-backed GTA VI Twitch candidates by their actual Twitch login on every cycle. Only accounts returned by Twitch and clips carrying the exact GTA VI game ID are prioritised; deleted, renamed, unavailable, or non-GTA-VI channels/clips are skipped. The general GTA VI category feed remains open to all creators. Source list: Her Campus, “6 Female Twitch Streamers Playing ‘GTA 6’ To Watch” (https://www.hercampus.com/culture/female-twitch-streamers-gta-6/).

## Publishing batch

The Worker runs **once daily at 04:00 UTC (07:00 Europe/Istanbul)**, after the Cloudflare D1 Free daily read quota reset. One daily batch publishes **as many eligible sources as pass every gate**, with no five-upload minimum and a 50-success safety ceiling. Quality, visual-duplicate, permission, source and upload failures are skipped and the next eligible source is tried. If no eligible source remains, the batch ends without fabricating an upload. Deployments do not start extra production batches; the daily schedule is the only automatic trigger.

## YouTube metadata and cover

- Titles lead with the specific English clip topic (not a broadcaster reaction preface), stay within 100 characters and do not append repeated VI RUSH/#Shorts template text. Generic or vague source titles are rejected instead of being disguised with filler.
- Descriptions use a short clip-specific summary, creator credit, the original Twitch source link and one concise channel prompt. The original title is not repeated as a separate filler line.
- Tags are limited to the main GTA VI terms plus topic phrases detected from the source title; unrelated angle tags and broad keyword stuffing are excluded. Hashtags are limited to the GTA VI identifiers, at most one relevant topic hashtag and #Shorts.
- The cover is selected from a sharp early gameplay frame. The edit uses only the small VI RUSH watermark, a factual event hook for 1.1 seconds, and keeps gameplay visible through the final frame. When speech is present, source audio is preserved and translated English captions are burned in. The final cut can retain 25–80 seconds, preferring 50–80 seconds where the source supports it and trimming long silence at the beginning, middle and end. YouTube's `thumbnails.set` accepts the existing `youtube.upload` scope; when read scope is unavailable, the uploader keeps the 120-second processing buffer and then calls the thumbnail API instead of skipping the cover.
- Shorts custom thumbnail availability also depends on channel verification/eligibility and YouTube's current account workflow.

## Required configuration

**Cloudflare Worker secrets**
- `APP_PASSWORD`
- `TWITCH_CLIENT_ID`
- `TWITCH_CLIENT_SECRET`
- `GITHUB_TOKEN`
- `RENDER_WEBHOOK_SECRET`

**GitHub Actions secrets**
- `YOUTUBE_CLIENT_ID`
- `YOUTUBE_CLIENT_SECRET`
- `YOUTUBE_REFRESH_TOKEN`
- `RENDER_WEBHOOK_SECRET`
- `OPENAI_API_KEY` (used only where the configured editorial/visual review actually calls it)
- Optional Instagram Reels: `INSTAGRAM_ACCESS_TOKEN`, `INSTAGRAM_USER_ID`, and repository variable `META_GRAPH_VERSION`

The YouTube publisher requires `youtube.upload` for new video uploads. One shared `YOUTUBE_REFRESH_TOKEN` can retain this scope and add the scopes below without changing the uploader's secret name:
- `youtube.readonly` and `yt-analytics.readonly` enable channel verification and YouTube Analytics reports.
- `youtube.force-ssl` enables the optional existing-video title, description and tag backfill. It is not required for new-video publishing.

The Analytics workflow runs daily, checks the actual granted scopes and confirms that the authorized account is `@VIRUSHGTA6` before attributing statistics. The manual `VI RUSH Existing Shorts Metadata Backfill` workflow checks the channel's actual uploads playlist, reads each original Twitch clip title, applies the same quality-filtered SEO builder used for new uploads, and only updates eligible YouTube snippet metadata. It never changes video files, privacy status, thumbnail, deletes or re-uploads existing videos. Use dry-run mode first; enable `apply_changes` only after reviewing the generated report. The refresh token must include all four scopes listed above.

## Optional social destinations

The render workflow can publish an Instagram Reel when the Instagram Login API credentials and publishing permission are configured. No TikTok Content Posting API adapter is included: this pipeline republishes third-party Twitch clips and applies VI RUSH branding, while TikTok's API guidelines prohibit arbitrary cross-platform copying and promotional watermarks. Do not add a TikTok API token to this workflow. Full platform limits are documented in [Multi-platform and licensing](docs/MULTI-PLATFORM-AND-LICENSING.md).

The current source queue remains rights-gated. A public Twitch clip is not a commercial redistribution licence, and Rockstar/Take-Two's general fan-use policy is non-commercial. Publishing is attempted only for genuinely cleared candidates; the batch has no five-video minimum and ends when no eligible candidate remains.


## Commercial software licensing

The owner deployment hosts a vendor-controlled online license service at `https://gta6-shorts-engine.alperen-gkhn.workers.dev`. In the dashboard, use **VI RUSH COMMERCIAL LICENSE SERVER** to create a customer license, set its activation limit and optional expiry, and revoke it later. The full key is shown only once; the central D1 database stores a SHA-256 hash.

For each customer installation, use `CUSTOMER-WRANGLER-EXAMPLE.toml` as the starting configuration, create a new Worker and D1 database, and set the Cloudflare secret `LICENSE_KEY` to the key issued in the vendor dashboard. Keep these vars:
- `LICENSE_ENFORCEMENT = "true"`
- `LICENSE_SERVER_ENABLED = "false"`
- `LICENSE_API_URL = "https://gta6-shorts-engine.alperen-gkhn.workers.dev"`

The buyer build checks the central service on first use and rechecks every ten minutes; the central service counts installations and supports revocation. Never ship a live customer key in a ZIP.

This is online activation and revocation, not unbreakable DRM. A buyer who controls and rewrites their own copy can patch client-side checks; contract terms, vendor-hosted services and revocation are additional enforcement controls. See [Commercial license terms](docs/COMMERCIAL-LICENSE-TERMS.md).

## Existing channel audit

The repository's `.github/published-clips/` folder is an automation audit log, not a verified count of public videos on `@VIRUSHGTA6`. At the current code audit it contains 108 JSON marker files. Those files record uploader callbacks marked successful; they do not prove that all listed videos are visible on the intended channel today. The OAuth account may target a different YouTube channel, and a video can later be deleted, made private or otherwise become unavailable. Do not present the marker-file count as the channel's video count. The Analytics workflow now checks the OAuth account against the expected `@VIRUSHGTA6` handle and reports a mismatch before attributing view counts.

Do not automatically delete, dispute, unlist or re-upload previously published videos. The new safeguards prevent future risky sources; they do not remove an existing Content ID claim or copyright strike.

Audit existing Shorts in YouTube Studio > Content > Restrictions. Separate Content ID claims from copyright takedowns/strikes, verify each source and audio licence, and compare source duration to the creator's permission. The metadata backfill workflow changes only title, description and tags for a source whose original Twitch metadata passes the quality checks. It does not alter video media, privacy, thumbnail, visibility, restrictions, claims or strikes; it does not delete, unlist, dispute or re-upload videos.

Existing metadata repair prerequisites and the one-time expanded OAuth grant are documented in [VI RUSH YouTube Metadata Backfill](docs/YOUTUBE-METADATA-BACKFILL.md).

The detailed 53-video audit sequence, 10-point pre-publish checklist, 20 title examples, description structure and five Shorts analytics metrics are in [VI RUSH Channel Operations](docs/VI-RUSH-CHANNEL-OPERATIONS.md).

## Cloud resources

- Cloudflare Worker: `gta6-shorts-engine`
- D1 database: `gta6-shorts-db`
- Renderer: `.github/workflows/render-short.yml`
- Historical visual fingerprint audit: `.github/workflows/backfill-published-fingerprints.yml`

Preserve all existing D1 records, including imported Twitch sources. Schema changes must be additive. Never commit API keys, tokens, cookies or temporary media URLs.


## Small-creator Twitch discovery

The GTA VI discovery pipeline only considers clips created in the last 7 days from Twitch channels whose broadcaster type is blank or Affiliate (Partner channels are excluded). Each channel's aggregate follower count is checked through Twitch Helix; channels above 100,000 followers, or whose follower count cannot be verified, are rejected. Candidate clips are capped at 15,000 views, and no more than two clips per channel are admitted per discovery cycle. Each source must still pass the separate creator reuse, game-footage, audio/music, quality, and YouTube policy checks before rendering or public upload. These reach filters reduce large-channel exposure but do not grant copyright permission or guarantee immunity from claims.


### Live small-creator discovery (7.5)

Discovery searches Twitch channels with `live_only=true` for the Grand Theft Auto VI category. It accepts only channels with at most 750 concurrent viewers, a non-Partner broadcaster type, and a verified follower total of at most 100,000. It then checks clips created in the latest 7-day window, accepting no more than 15,000 views and two clips per broadcaster per discovery cycle. Up to twenty verified small creators are checked for clips per cycle. This is an audience-size filter, not a reuse license: creator permission, game-footage rights, audio/music rights, and YouTube reused-content requirements remain separate gates.
