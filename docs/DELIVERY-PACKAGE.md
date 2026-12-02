# VI RUSH GTA 6 Shorts Factory — Delivery package

This archive is a source-and-branding snapshot of the current VI RUSH deployment. It includes Worker source, cloud renderer, workflows, branding assets, documentation and published-source deduplication markers. It does not contain API secrets, OAuth tokens, cookies, temporary MP4 URLs, the live D1 database or private GitHub credentials.

## Current scope

- Discovery: public Twitch GTA VI category clips.
- Editing: cloud-rendered vertical MP4, 1080×1920, H.264/AAC, source audio preserved, VI RUSH watermark and artwork, cover JPG.
- Metadata: English clip-specific YouTube title, description, tags and hashtags.
- Publishing: YouTube public upload through the channel's OAuth credentials; optional Instagram Reels publishing adapter. No TikTok API adapter is shipped for this branded third-party-clip workflow.
- Automation: one daily production cycle at 07:00 Türkiye time; no per-video dashboard approval for the existing YouTube path.
- Protection: source de-duplication, visual fingerprinting, render-quality filters, and source/creator/game/audio rights checks.

This delivery is still the **VI RUSH / GTA VI owner configuration**, not a finished universal multi-platform reseller product. Instagram needs its own Meta app, professional account, OAuth token and publishing permission. TikTok API publishing is intentionally excluded because its Content Sharing Guidelines prohibit arbitrary cross-platform copy workflows and promotional watermarks in API-shared content. The commercial rights gate also remains active: a creator's permission does not replace a commercial game-footage licence.

## Deploying this exact VI RUSH copy

1. Use the existing Cloudflare Worker and D1 configuration in `wrangler.toml` only for the owner’s current deployment. Do not reuse its account/database IDs for another account.
2. Keep the required Cloudflare Worker secrets and GitHub Actions secrets listed in the root README.
3. Preserve `.github/published-clips/` when restoring this channel; it prevents re-uploading sources already recorded as published.
4. Do not copy one owner’s OAuth credentials or API keys into another installation.
5. The current database snapshot has no rights-cleared creator records. The publisher remains idle until eligible sources are recorded; do not bypass source, game-footage or audio-rights gates.

## Files

- `src/`: Cloudflare Worker and dashboard.
- `renderer/`: Python media processing, branding, YouTube upload and analytics helpers.
- `.github/workflows/`: deployment, cloud rendering, validation and recovery workflows.
- `branding/`: supplied VI RUSH channel graphics.
- `docs/`: implementation, platform prerequisites, licensing limits and channel operating instructions.
- `tests/`: unit and policy tests.
- `.github/published-clips/`: published-source markers for this channel.
