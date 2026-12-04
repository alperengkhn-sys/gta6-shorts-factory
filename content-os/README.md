# VI RUSH Content OS

**Self-hosted content automation for creators, publishers and agencies.**

The commercial customer ZIP is a separate Docker Compose application. It does not replace or modify the seller's live GTA 6 Shorts Factory Worker, Twitch connection, YouTube channel or D1 database.

## Commercial plans

| Plan | One-time price | Active installations | Client workspaces | Sources | Brands | Pipelines | Destinations | Jobs/month | Admin seats |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Professional | $799 | 1 | 1 | 5 | 1 | 5 | 3 | 1,500 | 1 |
| Studio | $1,299 | 1 | 1 | 20 | 5 | 25 | 10 | 10,000 | 1 |
| Agency | $2,499 | 1 | 25 | 100 | 50 | 100 | 50 | 50,000 | 1 |

The license is perpetual for the purchased release. The proposed sales offer includes 12 months of product updates and standard support. Customers pay their own VPS, storage, AI-provider and external platform costs. Optional update/support renewals may be offered separately.

## Included in this release

### Source discovery and ingestion

- Twitch clips through the official Helix API, using the customer's app credentials and broadcaster ID.
- Public YouTube playlist items through YouTube Data API.
- RSS and podcast feeds.
- Customer-configured HTTPS REST JSON APIs, with Bearer, API-key or OAuth2 client-credentials authentication, custom response-field mapping and duplicate prevention.
- Direct MP4, MOV, WebM and MKV uploads up to 500 MB.

Kick, Google Drive and Dropbox are extension points only; their native OAuth adapters are not included in this release. Use a supported customer REST endpoint where the provider permits it. Facebook and LinkedIn publishing are also not included.

### Editing, rendering and quality control

- Node.js API and background worker, PostgreSQL job/data store, Redis/BullMQ queue.
- FFmpeg exports vertical 1080×1920 H.264/AAC MP4 at 30 fps.
- Silence scanning and audio-activity segment selection for long source files.
- Optional manual start/duration override.
- Original source audio is kept by default; no background music is added.
- Optional Whisper-compatible word-timed captions; the customer supplies the speech-to-text API key and pays its usage costs.
- Brand watermark support.
- FFprobe validation checks the final video's dimensions, video codec, frame rate, audio codec, sample rate and duration before the file is accepted.

The segment selector is an audio-activity heuristic; it is not a human-level understanding of the video's events. The optional AI reviewer evaluates title, description, creator and duration metadata. It does not claim to have watched the video or verified what happened in it.

### Publishing

- YouTube Shorts through OAuth refresh and chunked resumable video upload.
- Instagram Reels through Instagram Login or Facebook Login API credentials for an eligible professional account.
- TikTok Content Posting API Direct Post, with creator-info lookup, verified media URL prefix, per-video consent and a separate creator-original/rights confirmation.
- New destinations default to private/self-only settings where the platform supports them. TikTok applications that have not passed audit are restricted to the self-only option returned by the creator-info endpoint.
- Facebook Reels and LinkedIn are not active publishers in this release.

Connecting a destination does not turn on automatic publication. For manual publishing, the customer selects the destination and explicitly confirms the item. For unattended publishing, the customer must separately enable an automation pipeline, attest ownership or reuse rights for every selected source, authorize automatic publication, and select the destination accounts. TikTok additionally requires a separate creator-original/rights confirmation. TikTok is not a general-purpose reposting facility: only original or properly licensed content that complies with TikTok's developer requirements may be submitted.

### Automation, performance and analytics

- Reusable pipelines connect selected source connectors to selected publishing destinations.
- Discovery can run manually or on configured 15, 30, 60, 360 or 1,440-minute intervals.
- When a customer explicitly attests ownership/reuse rights for every source connector, the pipeline can automatically clear discovered items under that source-level declaration.
- With automatic rendering enabled, rights-cleared items are scored and rendered when they meet the configured quality threshold.
- With automatic publishing separately enabled and confirmed, completed renders are sent to the selected destinations; TikTok requires an additional creator-original/rights confirmation.
- Source items are deduplicated by provider and stable external ID.
- Job, render, publication and error states are visible in the dashboard.
- Each content item and destination pair has a durable publication record. Blind automatic retries are disabled for publish jobs; an uncertain API outcome is flagged and requires the operator to check the social account before using the explicit retry action.
- Performance feedback can be recorded and aggregated by platform for eligible plans.

Scheduled pipelines can automate discovery, quality-gated rendering and publication after the operator explicitly attests that all content from the selected sources is owned or licensed, enables auto-render, and separately authorizes auto-publishing. Manual imports and sources without a source-level rights attestation remain blocked until rights evidence is recorded for each item. Platform app review, account permissions and destination privacy settings still apply.

### License and secret protection

- Every customer receives an individually issued VI RUSH license key.
- The license is bound to a persistent installation UUID plus the host Linux machine ID and allows one active installation by default.
- The API and background worker both periodically verify the same installation fingerprint with the seller license server; revoked or unavailable licenses block new background processing.
- The license key and provider credentials are encrypted at rest using AES-256-GCM. The 32-byte encryption key remains in the customer's environment and is not included in the ZIP.
- The customer ZIP contains protected/minified runtime bundles rather than the development source tree, tests or build scripts.
- This is online license enforcement and code hardening, not unbreakable DRM. A buyer with root access and enough technical skill may still attempt to modify a self-hosted application.

## Seller license issuance

The seller issues one key per paid customer from the existing VI RUSH GTA6 Factory dashboard, in the **VI RUSH COMMERCIAL LICENSE SERVER** panel. Choose the plan ID matching the order:

- Standard = Professional ($799)
- Studio = Studio ($1,299)
- Agency = Agency ($2,499)

Enter the customer/company label and set **allowed installations = 1**. Copy the one-time displayed key and deliver it through a secure channel. The seller license server must have `LICENSE_SERVER_ENABLED=true` and use the product code `VI-RUSH-FACTORY`.

This release does not include online checkout or an automatic payment-to-license webhook. The seller verifies payment and issues the key manually. Revoke a key from the same panel if a sale is refunded or the license is abused.

## Installation

### Requirements

- Linux VPS or dedicated server with Docker Engine and the Docker Compose plugin.
- A domain name and HTTPS reverse proxy (Caddy, Nginx or a managed proxy).
- S3-compatible storage (Cloudflare R2, AWS S3 or MinIO) with a public HTTPS media URL for Instagram and TikTok URL-based publishing.
- API credentials for the exact sources and publishing services the customer chooses to use.

### 1. Configure

Extract the ZIP, open the `VI-RUSH-Content-OS` directory, and create the environment file:

```bash
cp .env.example .env
openssl rand -hex 32
openssl rand -base64 32
```

Set unique values for:

- `POSTGRES_PASSWORD`
- `REDIS_PASSWORD`
- `ADMIN_PASSWORD`
- `ENCRYPTION_KEY` (base64 encoding of exactly 32 random bytes)
- `LICENSE_SERVER_URL` (seller's license authority)
- S3 endpoint, bucket, access key, secret key and public base URL

The issued license key can be entered in the dashboard activation panel after the first start. Never commit the real `.env` file or provider credentials.

### 2. Start

```bash
docker compose up -d --build
docker compose logs -f api worker
```

The API binds to `127.0.0.1:8787`. Put it behind HTTPS. Do not expose PostgreSQL, Redis or the internal API port directly to the public internet.

### 3. Activate

Open the HTTPS URL, sign in using `ADMIN_PASSWORD`, and enter the unique license key. The installation UUID is stored in the persistent `contentos_data` volume and bound to the host `/etc/machine-id`. Preserve the volume and the same server identity when restarting. Copying the data volume to another server changes the fingerprint; contact the seller for authorized deactivation/reactivation when replacing the server.

### 4. Connect sources and destinations

Use **Source connectors** to add Twitch, a public YouTube playlist, RSS or a custom REST API. Use **Publishing accounts** to add YouTube, Instagram or TikTok credentials. Use **Brands** to create brand identities and upload watermarks. Use **Automation pipelines** to connect selected sources to destinations and schedule discovery.

Start with private/self-only publishing settings. Only render or publish content for which the customer has the required ownership or explicit reuse rights.

## Custom REST API source

The adapter supports:

- HTTPS GET endpoints.
- Bearer token, API-key header or OAuth2 client-credentials flow (client ID/secret, token URL, optional scope and audience).
- A configurable JSON array path such as `items` or `data.results`.
- Configurable field paths for ID, title, description, source URL, media URL, creator, publication date and duration.
- If only a media URL is supplied, it is also used as the source reference.
- Direct media URLs on the same origin as the API may use the configured credentials. A different-origin CDN must be public or pre-signed; authorization is never forwarded to a different origin.
- Up to 500 records and 5 MB response size per sync.
- Duplicate protection by provider and external ID.

Example:

```json
{
  "url": "https://api.example.com/videos",
  "auth_type": "oauth2_client_credentials",
  "token_url": "https://auth.example.com/oauth/token",
  "scope": "videos.read",
  "items_path": "data.items",
  "id_path": "id",
  "title_path": "title",
  "description_path": "description",
  "url_path": "watch_url",
  "media_url_path": "download_url",
  "creator_path": "creator.name",
  "published_at_path": "published_at",
  "duration_path": "duration_seconds",
  "max_items": 100
}
```

The custom adapter is read-only. OAuth2 authorization-code / interactive end-user consent flows and arbitrary user-written code are not included. Use a provider-issued client credential, access token or API key. Private/metadata IP ranges, non-HTTPS URLs and redirects are blocked to reduce SSRF risk.

## Rights and platform compliance

Discovery does not grant reuse rights. A customer may record a source-level ownership/license attestation and evidence reference when connecting a source; every discovered item then inherits that recorded declaration. Without a source-level attestation, the customer must record rights evidence for each item before rendering or publishing. Customer permission is separate from a platform's application review and API permissions.

- Game footage, creator performances, music, stock images and other third-party materials may require separate licences.
- TikTok Direct Post requires creator consent, creator-info and privacy-option handling, a verified media URL prefix and the required developer-app permissions. Unreviewed TikTok applications are restricted to self-only visibility. TikTok's developer guidelines also restrict reposting arbitrary third-party content.
- Instagram publishing requires an eligible professional account and the relevant Instagram/Facebook API permissions.
- YouTube uploads require OAuth scopes and are subject to API quota and YouTube policies.

The software does not promise copyright clearance, views, monetization approval, platform acceptance, uninterrupted API access or a fixed number of daily posts.

## Release contents

The customer ZIP includes:

- Protected runtime bundles for the API and worker.
- Dockerfile and Docker Compose stack.
- Public dashboard assets.
- Environment template, customer license notice, install guide and a package manifest with SHA-256 hashes.

It excludes development source files, tests, build scripts, customer media, local databases, `.env`, API credentials and vendor license keys. The vendor maintains the development source and produces signed-off customer packages from CI.

The full internal development/test suite is not included in the customer ZIP. The vendor must run the release CI, Docker build and ZIP leak checks before publishing each customer package.

## Release limitations

Do not advertise functionality that is not included in the shipped release:

- Kick, Google Drive and Dropbox native OAuth connectors.
- Facebook Reels and LinkedIn publishing.
- OAuth authorization-code consent screens for arbitrary third-party source APIs.
- Multi-user/team roles and client portals.
- Continuous frame-by-frame semantic video understanding and automatic multi-clip batch generation. Optional vision review uses sparse sampled frames rather than watching the entire video continuously.
- Automatic social performance API polling. Performance feedback is currently entered through the application API.
- TikTok webhook-based completion notifications; the worker polls the post status for a limited period.
- Tamper-proof DRM.

The product must only be sold with the feature matrix that has passed release testing and the applicable platform permission reviews.

## Commercial and legal documents

`LICENSE-COMMERCIAL.txt` is the customer license notice, not a complete signed agreement. Have a qualified lawyer adapt the seller details, order terms, refund process, governing law, privacy/data protection terms and third-party notices before accepting payments.
