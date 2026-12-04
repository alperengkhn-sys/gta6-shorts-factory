# VI RUSH GTA 6 Shorts Factory — Delivery package

This archive is a source-and-branding snapshot of the current VI RUSH deployment. It includes Worker source, cloud renderer, workflows, branding assets, documentation and published-source deduplication markers. It does not contain API secrets, OAuth tokens, cookies, temporary MP4 URLs, the live D1 database or private GitHub credentials.

## Current scope

- Discovery: public Twitch GTA VI category clips.
- Editing: cloud-rendered vertical MP4, 1080×1920, H.264/AAC, source audio preserved, VI RUSH watermark and artwork, cover JPG.
- Metadata: English clip-specific YouTube title, description, tags and hashtags.
- Publishing: YouTube public upload through the channel's OAuth credentials; optional Instagram Reels publishing adapter. No TikTok API adapter is shipped for this branded third-party-clip workflow.
- Commercial distribution: online license issuance, installation-count enforcement and central revocation for buyer installations.
- Automation: one daily production cycle at 07:00 Türkiye time; no per-video dashboard approval for the existing YouTube path.
- Protection: small-creator selection, GTA VI category verification, source integrity, media-quality gates, visual fingerprinting, duplicate prevention and excluded-channel rules.

This delivery is the **VI RUSH / GTA VI owner configuration** with a vendor-hosted online software-license service. It is not a turnkey universal multi-platform reseller SaaS product. Instagram needs its own Meta app, professional account, OAuth token and publishing permission. TikTok API publishing is intentionally excluded because its Content Sharing Guidelines prohibit arbitrary cross-platform copy workflows and promotional watermarks in API-shared content. The factory no longer blocks its production queue on per-creator approval forms. Automated filtering does not guarantee that third-party copyright claims or takedowns cannot occur.

## Deploying this exact VI RUSH copy

1. Use the existing Cloudflare Worker and D1 configuration in `wrangler.toml` only for the owner’s current deployment. Do not reuse its account/database IDs for another account.
2. Keep the required Cloudflare Worker secrets and GitHub Actions secrets listed in the root README.
3. Preserve `.github/published-clips/` when restoring this channel; it prevents re-uploading sources already recorded as published.
4. Do not copy one owner’s OAuth credentials or API keys into another installation.
5. The production batch targets 5–10 successful public Shorts per day (minimum target 5, maximum 10, up to 100 attempts). Actual volume depends on the number of fresh clips that pass the configured channel, GTA VI, quality, duplicate and YouTube checks.
6. For a buyer installation, use `CUSTOMER-WRANGLER-EXAMPLE.toml`, create a new D1 database, keep `LICENSE_ENFORCEMENT=true`, use the vendor `LICENSE_API_URL`, and store the issued `LICENSE_KEY` as a Cloudflare secret.
7. Issue/revoke customer activations from the owner dashboard. Never reuse the owner D1 database or copy vendor license credentials into buyer deployments.

## Files

- `src/`: Cloudflare Worker and dashboard.
- `renderer/`: Python media processing, branding, YouTube upload and analytics helpers.
- `.github/workflows/`: deployment, cloud rendering, validation and recovery workflows.
- `branding/`: supplied VI RUSH channel graphics.
- `docs/`: implementation, platform prerequisites, licensing limits and channel operating instructions.
- `tests/`: unit and policy tests.
- `.github/published-clips/`: published-source markers for this channel.
