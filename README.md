# GTA6 Shorts Factory — VI RUSH

Automated Twitch GTA VI clip discovery focused on small creators, vertical editing, source-audio-preserving Shorts rendering, synchronized captions, visual duplicate screening and **automatic public YouTube Shorts publishing** for **@VIRUSHGTA6**. The channel owner has authorized unattended public publishing; no per-video manual approval is required.

## Current publishing workflow

Twitch GTA VI clips from small creators are discovered automatically, prepared into clip-specific English editorial packages, rendered as vertical Shorts, screened for media quality and visual duplicates, and uploaded publicly to YouTube. There is no per-creator approval form, no requirement to obtain Twitch editor access from every streamer, and no per-video approval click in the production path.

Selection rules: non-Partner or Affiliate creators, verified follower count at or below 100,000, live audience at or below 750, clips from the last seven days, no more than 15,000 clip views, and at most two clips per creator per discovery cycle. Eligible women creators are prioritized when they satisfy the same objective channel limits. The prior high-profile exclusion list and the broadcaster associated with the 28 November 2026 takedown remain excluded.

The once-daily batch targets **5–10 successful public Shorts** (minimum target 5, safety cap 10; up to 100 attempts). This is a target, not a fabricated guarantee: actual output depends on fresh qualifying clips, media quality, duplicate checks and YouTube acceptance. The batch reports underfilled or empty runs accurately.


## Source and publication risk

The production queue is not blocked by per-streamer permission forms. A public Twitch clip can still contain third-party game, music, voice or broadcast material, and automated processing cannot guarantee that no rights-holder claim or takedown will occur. The small-creator filters, event/quality checks, prior-publication fingerprints and exclusion list reduce operational risk; they do not promise zero claims.


## Twitch discovery and creator prioritization

The discovery worker queries Twitch's actual GTA VI category clip feed by game ID across the latest seven days (up to eight 100-clip pages per cycle), removes duplicate clip IDs, and checks the corresponding public Twitch channel profiles in one batch. It does not require the broadcaster to be live at the daily discovery time. Channels are only prioritized as women-led when the channel bio contains an explicit self-description such as "I'm a woman" or "female streamer/creator". The system does not infer gender from usernames, avatars, pronouns, or game category. Other verified GTA VI creators remain eligible in the general pool.

This profile signal affects discovery order only. The production queue does not require per-creator forms; the same GTA VI, small-creator and media-quality checks apply to all eligible channels.
The deployment workflow checks the live `/api/system/status` version using the existing render webhook secret (the status endpoint is not opened publicly) and verifies that the production discovery response contains pagination/profile-lookup metrics (unless Twitch itself returns a discovery error). This prevents a stale Worker response from being silently reported as a successful deployment.

The women-creator lane checks six source-backed GTA VI Twitch candidates by their actual Twitch login on every cycle. Only accounts returned by Twitch and clips carrying the exact GTA VI game ID are prioritised; deleted, renamed, unavailable, or non-GTA-VI channels/clips are skipped. The general GTA VI category feed remains open to all creators. Source list: Her Campus, “6 Female Twitch Streamers Playing ‘GTA 6’ To Watch” (https://www.hercampus.com/culture/female-twitch-streamers-gta-6/).

## Publishing batch

The Worker runs **once daily at 04:00 UTC (07:00 Europe/Istanbul)**. The batch targets 5–10 successful public Shorts, retries with replacement candidates after failures, and stops at the 10-upload daily cap or when the candidate pool is exhausted. Quality, visual-duplicate, source and upload failures are skipped and the next eligible source is tried. If no eligible source remains, the batch ends without fabricating an upload. Deployments do not start extra production batches; the daily schedule is the only automatic trigger.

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

The production queue no longer waits for per-creator forms or manual approvals. Public clips can still receive third-party claims or takedowns; no automated filter can guarantee otherwise.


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

The GTA VI discovery pipeline only considers clips created in the last 7 days from Twitch channels whose broadcaster type is blank or Affiliate (Partner channels are excluded). Each channel's aggregate follower count is checked through Twitch Helix; channels above 100,000 followers, or whose follower count cannot be verified, are rejected. Candidate clips are capped at 15,000 views, and no more than two clips per channel are admitted per discovery cycle. Each source must pass GTA VI verification, the small-creator thresholds, clip/media quality, title quality, visual duplicate and YouTube upload checks. These reach filters reduce large-channel exposure but do not grant copyright permission or guarantee immunity from claims.


### Global GTA VI clip discovery (8.1)

Discovery uses Twitch Helix `Get Clips` with the exact Grand Theft Auto VI game ID and a seven-day time window. It scans up to eight pages of 100 clips each across broadcasters, so a creator does not have to be live when the Worker runs at 07:00 Istanbul time. Profiles are resolved in one batched request; Partner accounts and the high-profile exclusion list are skipped. Up to twelve candidate creators are checked against their follower totals (maximum 100,000), and any currently live channel above 750 viewers is skipped. Only clips with 25–175 seconds, at most 15,000 views, and a specific English title accepted by the same YouTube metadata quality gate enter the queue. Up to two clips per creator are considered. No per-creator approval form is required; this does not grant reuse rights or prevent a third-party claim or takedown.
