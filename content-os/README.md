# VI RUSH Content OS

Self-hosted content automation for short-form video teams and agencies.

The commercial product is a separate application in this repository's content-os/ directory. It does not replace or modify the owner's live GTA 6 Shorts Factory Worker, Twitch connection, YouTube channel or D1 database.

## Commercial plans

| Plan | One-time price | Active installations | Sources | Brands | Pipelines | Destinations | Jobs/month |
|---|---:|---:|---:|---:|---:|---:|---:|
| Professional | $799 | 1 | 5 | 1 | 5 | 3 | 1,500 |
| Studio | $1,299 | 1 | 20 | 5 | 25 | 10 | 10,000 |
| Agency | $2,499 | 1 | 999,999 | 999,999 | 999,999 | 999,999 | 999,999 |

The license is perpetual for the purchased release. The suggested commercial offer includes 12 months of product updates and standard support. The customer pays for its own VPS, media storage, AI provider and external platform services. Additional annual support/update renewals may be offered separately.

## Implemented in this build

### Source discovery and ingestion

- Twitch clips through the official Helix API, using a broadcaster ID and customer-owned app credentials.
- Public YouTube playlist items through YouTube Data API.
- RSS / podcast feeds.
- Customer-configured REST JSON APIs, including configurable response paths and Bearer/API-key authentication.
- Direct video file import for MP4, MOV, WebM and MKV up to 500 MB.

Kick, Google Drive and Dropbox are registered as extension points but their OAuth adapters are not included in this build. Do not advertise them as working integrations until a later release adds and verifies their adapters. The same applies to Facebook and LinkedIn publishing.

### Editing and render

- Background jobs use BullMQ and Redis, with PostgreSQL as the system of record. Enabled pipelines can schedule source discovery every 15, 30, 60, 360 or 1440 minutes; disabled or zero-interval pipelines run only when manually triggered.
- FFmpeg produces 1080×1920 H.264/AAC MP4 at 30 fps.
- Long media is scanned for silence and the default render selects a short, higher-activity window (typically up to 55–60 seconds).
- An optional start/duration override is available.
- Original source audio is retained by default.\n- Optional Whisper-compatible speech transcription can burn word-timed karaoke captions into the video; the customer supplies the transcription API key and pays the usage cost.
- Customer brand watermarks can be applied at render time.
- A real render still requires valid source ownership or reuse permission evidence.

The current segment selector is an audio-activity heuristic, not a human-level semantic understanding of the video. Word-level captions depend on a compatible speech-to-text provider and add API cost; captions are disabled by default. Optional AI review evaluates supplied metadata (title/description/creator/duration); it does not claim to watch the video or verify events.

### Publishing

- YouTube Shorts publisher with OAuth refresh and resumable video upload.
- Instagram Reels publisher using a professional account's authorized Instagram API credentials.
- TikTok Content Posting API Direct Post using the TikTok account's creator-info options and a verified media URL prefix.
- TikTok publishing requires explicit per-video confirmation. With an unaudited TikTok application, the product blocks public visibility and permits only the private/self-only option returned by the creator-info endpoint.
- Facebook and LinkedIn are catalog extension points, not active publishers in this release.

Publishing is not enabled automatically when a destination is connected. You select destinations and explicitly confirm each publish action. New connections default to private/self-only visibility where the platform supports it.

### License and secrets

- The product activates against the seller's VI RUSH license authority.
- One license is bound to a persistent installation UUID plus the host Linux machine ID, hashed and checked by the seller license authority. Copying the Docker data volume to another server produces a different activation fingerprint and is rejected when the license allows only one active installation.
- The license key is encrypted with AES-256-GCM at rest in the customer database.
- Provider credentials are encrypted with AES-256-GCM; the 32-byte encryption key is held in the customer's environment, not in the ZIP.
- API keys are not included in the package or source repository.
- Seller-side license creation and revocation remain in the existing VI RUSH Worker.
- This is online licensing, not unbreakable DRM. A buyer with full control over the deployed source code may modify local checks; contract terms and vendor-controlled updates/services provide the additional protection.

## Seller license issuance

The seller issues one key per paid customer from the existing VI RUSH GTA6 Factory dashboard, in the **VI RUSH COMMERCIAL LICENSE SERVER** panel. Choose the plan ID matching the order:

- Standard = Professional ($799)
- Studio = Studio ($1,299)
- Agency = Agency ($2,499)

Enter the customer/company label and set **allowed installations = 1**. Copy the one-time displayed key and deliver it through a secure channel. The seller license server must have `LICENSE_SERVER_ENABLED=true` and use the same product code `VI-RUSH-FACTORY`. The product does not currently include an online checkout or automatic payment-to-license webhook; the seller verifies payment and issues the key manually. Revoke a key from the same panel if a sale is refunded or the license is abused.

## Architecture

- Node.js 22 API
- Node.js 22 background worker
- PostgreSQL 16
- Redis 7 / BullMQ
- FFmpeg + yt-dlp
- S3-compatible object storage (Cloudflare R2, AWS S3 or MinIO)
- Optional OpenAI-compatible chat completions endpoint for metadata review and optional Whisper-compatible speech-to-text endpoint for word-timed subtitles
- Seller-hosted Cloudflare Worker for commercial license verification

The customer application is deployed separately from the seller license authority. Each buyer runs a separate Docker Compose installation and uses their own provider API credentials.

## Quick installation

### 1. Requirements

- Linux VPS or dedicated server with Docker Engine and Docker Compose plugin.
- A domain name and HTTPS reverse proxy (Caddy, Nginx or a managed proxy).
- S3-compatible storage with a public HTTPS media URL for Instagram and TikTok URL-based publishing.
- API credentials for the exact source and publishing services the customer wants to use.

### 2. Prepare configuration

~~~bash
cp .env.example .env
openssl rand -hex 32
openssl rand -base64 32
~~~

Set unique values for:

- POSTGRES_PASSWORD
- REDIS_PASSWORD
- ADMIN_PASSWORD
- ENCRYPTION_KEY (base64 of exactly 32 random bytes)
- LICENSE_KEY (the customer's individually issued key)
- LICENSE_SERVER_URL (seller license authority)
- S3_ENDPOINT, S3_BUCKET, S3 credentials and S3_PUBLIC_BASE_URL

The application will fail to start if required security/database values are missing. Never commit the real .env file or provider credentials.

### 3. Start

~~~bash
docker compose up -d --build
docker compose logs -f api worker
~~~

The API binds to 127.0.0.1:8787. Put it behind HTTPS. Do not expose PostgreSQL, Redis or the internal API port directly to the public internet.

### 4. Activate

Open the HTTPS URL, sign in using ADMIN_PASSWORD, and enter the individual license key. The installation UUID is stored in the persistent contentos_data volume and bound to the host /etc/machine-id. Preserve the volume and the same server identity when restarting. Copying the data volume to another server changes the fingerprint; contact the seller for authorized deactivation/reactivation when replacing the server.

### 5. Connect a source and destination

Use Source connectors to test and add Twitch, public YouTube playlist, RSS or custom REST API connections. Use Publishing accounts to add platform credentials. Use Brands to create a brand and upload its watermark. Use Automation pipelines to define source-to-destination discovery workflows.

For production, test with private/unlisted visibility first. Only enable public posting after platform permission, creator consent and all relevant source/audio/game rights are confirmed.

## Custom REST API source

The connector supports:

- HTTPS GET endpoint.
- Bearer token, API-key header or customer-supplied OAuth2 client-credentials flow (client ID/secret, token URL, scope and audience).
- A JSON array path such as items or data.results.
- Configurable paths for ID, title, description, source URL, direct media URL, creator, publication date and duration. If only a media URL is supplied it is also used as the source reference. Direct media URLs on the same origin as the API can use the configured Bearer/API-key/OAuth2 credentials; media on a separate CDN must be public or pre-signed. Authorization is never forwarded to a different origin.
- Maximum 500 records and 5 MB response size per sync.
- Duplicate protection by provider + external ID.

Example configuration:

~~~json
{
  "url": "https://api.example.com/videos",
  "auth_type": "oauth2_client_credentials",\n  "token_url": "https://auth.example.com/oauth/token",\n  "scope": "videos.read",
  "items_path": "data.items",
  "id_path": "id",
  "title_path": "title",
  "description_path": "description",
  "url_path": "watch_url",
  "media_url_path": "download_url",
  "creator_path": "creator.name",
  "published_at_path": "published_at",
  "max_items": 100
}
~~~

The custom adapter is intentionally read-only in this release. OAuth2 authorization-code / interactive end-user consent flows are not included; use client credentials for service-to-service APIs or add a future provider OAuth adapter. It does not execute arbitrary user code, arbitrary SQL or custom JavaScript. Private/metadata IP ranges, non-HTTPS endpoints and redirects are blocked to reduce SSRF risk.

## Source rights and platform compliance

Discovery does not grant reuse rights. Before rendering, the customer must confirm ownership or permission and record a rights-evidence reference for the exact source. The application blocks rendering and publishing while rights are pending. Customer consent to upload is separate from the platform's app-review and API permissions.

- Game footage, creator performance, music, stock images and other third-party materials may require separate licences.
- TikTok Direct Post requires the creator's explicit consent, allowed privacy options, a verified media domain/prefix and the permissions required by the TikTok developer app.
- A TikTok application that has not passed audit is restricted by this product to self-only visibility.
- Instagram publishing requires the relevant professional-account and content-publishing permissions.
- YouTube uploads are subject to OAuth scopes, API quota and YouTube's policies.

This software does not promise legal clearance, guaranteed views, monetization approval, platform acceptance or a guaranteed number of daily posts.

## Tests and delivery package

~~~bash
npm install --no-audit --no-fund
npm test
npm run check
python3 scripts/build_zip.py
~~~

The ZIP builder excludes .env, local databases, customer media, node_modules, runtime files and secrets. It includes a manifest with file hashes. GitHub Actions runs tests, validates source syntax, builds the Docker image and creates a versioned ZIP artifact.

## Important release limitations

This initial product foundation is not yet the full final commercial feature set described in the roadmap. The following are intentionally not represented as shipped:

- Kick, Google Drive and Dropbox OAuth connectors.
- Facebook Reels and LinkedIn publishers.
- Automatic OAuth consent screens for every provider (some integrations require credentials to be entered manually).
- Multi-user/team roles and client portals.
- Full frame-by-frame AI video understanding, automatic multi-clip batches and automatic social-platform performance API polling. Performance feedback can be imported through the API; word-timed karaoke subtitles are optional and require a customer transcription API key.
- TikTok status checks are polled for up to approximately 10 minutes; there is no webhook-based completion listener in this build.
- Tamper-proof DRM. Host-machine binding raises the bar against copying an installation volume, but a customer with root access and the supplied source code can still modify local checks.

Do not market an unimplemented integration as available. A version should only be sold with the feature matrix that actually passed release testing.

## Commercial/legal documents

See LICENSE-COMMERCIAL.txt for the customer license notice. It is not a complete signed agreement. Have a qualified lawyer adapt the terms, seller details, consumer/business obligations, governing law, refund process, data protection terms and third-party notices before accepting payments.
