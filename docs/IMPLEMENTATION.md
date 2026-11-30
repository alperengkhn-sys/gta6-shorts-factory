# Implementation — VI RUSH GTA 6 Shorts Factory

## Production path

Twitch public GTA VI clip discovery → source deduplication → editorial package → cloud rendering → visual-quality and duplicate screening → English YouTube metadata → public YouTube upload → callback and published-source marker.

- Twitch Helix app credentials are used for public category discovery and clip metadata. The renderer retrieves eligible public Twitch clip pages with yt-dlp; editor-only clip-download OAuth is not a production dependency.
- The renderer preserves source audio, analyzes silence and scene changes, produces 1080×1920 H.264/AAC, applies the supplied VI RUSH watermark and artwork, and creates a footage-derived cover.
- Every package includes the MP4, cover, media analysis, and English editorial/SEO text in a combined ZIP.
- The YouTube uploader publishes with `privacyStatus=public` when the configured OAuth credentials are valid.
- Public upload is unattended after a source enters the eligible queue; there is no per-video dashboard approval. The source must still pass the creator/game/audio rights record, duration, editorial, quality and duplicate gates.
- The Worker runs one production cycle daily at **04:00 UTC / 07:00 Europe/Istanbul**. Manual discovery is throttled to 12 hours; manual prepare and render callbacks do not repeat category discovery.
- GitHub Actions performs rendering in the cloud. The local PC does not have to stay on.
- Existing D1 source, job, permission and publication history is retained. Database schema changes are additive.

## Current live eligibility state

The last live read-only snapshot (30 November 2026) reported 474 Twitch sources, 233 GTA VI-verified sources, 108 confirmed public uploads, zero rights-cleared creator records, and zero currently eligible candidates. Automatic public publishing is configured on, but the rights gate correctly keeps the queue empty until the database contains eligible source records. The dashboard displays the current counts.

This is a VI RUSH / GTA VI deployment, not yet a generic multi-platform product: Twitch is the configured discovery source and YouTube is the configured publishing destination. Other source platforms and destination adapters require separate implementation.
