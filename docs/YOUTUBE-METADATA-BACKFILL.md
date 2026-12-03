# VI RUSH — Existing YouTube Shorts Metadata Repair

This workflow repairs titles, descriptions and tags on previously published Shorts when the source metadata is still available.

## Required OAuth grant

The repository keeps one GitHub Actions secret named `YOUTUBE_REFRESH_TOKEN`. Its Google OAuth grant must include all of these scopes:

- `https://www.googleapis.com/auth/youtube.upload` — retain new video publishing.
- `https://www.googleapis.com/auth/youtube.readonly` — identify the authorized channel and verify existing uploads.
- `https://www.googleapis.com/auth/youtube.force-ssl` — update existing video metadata through YouTube Data API `videos.update`.
- `https://www.googleapis.com/auth/yt-analytics.readonly` — read channel and video performance reports.

Google's `videos.update` method requires `youtube`, `youtubepartner`, or `youtube.force-ssl`; `youtube.upload` alone is not accepted for metadata updates. The Analytics API separately requires `yt-analytics.readonly` for ordinary view/engagement reports.

References:
- https://developers.google.com/youtube/data/reference/rest/v3/videos/update
- https://developers.google.com/youtube/analytics/reference
- https://developers.google.com/youtube/reporting/guides/authorization

## Repair workflow

1. In Google Auth Platform > Data Access, add the four scopes above to the OAuth consent configuration.
2. Re-authorize the same Google account that owns the VI RUSH channel, requesting all four scopes and offline access.
3. Replace only the GitHub Actions secret `YOUTUBE_REFRESH_TOKEN` with the newly issued refresh token. Do not change `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET`, the Cloudflare Twitch connection, or the D1 database.
4. Run **VI RUSH Existing Shorts Metadata Backfill** from GitHub Actions with `apply_changes=false` to generate a preview. The workflow checks that the OAuth account is exactly `@VIRUSHGTA6`, matches public-upload marker IDs against the actual channel uploads playlist, and reads the original Twitch clip title/creator for each source.
5. After inspecting the report, run it with `apply_changes=true` to update eligible title, description and tag metadata.

The backfill skips videos that are not part of the verified channel, sources that no longer return metadata, vague titles, non-English titles, and other topics rejected by the shared SEO quality gate. Skipped videos are never given invented scene descriptions.

The workflow does not replace video files, re-upload videos, alter visibility/privacy, change thumbnails, edit comments, or remove copyright claims/strikes. It does not promise that YouTube will recommend the Shorts or generate views.

## What happens with the current upload-only token

A token that only grants `youtube.upload` can continue to upload new Shorts and set custom thumbnails, but it cannot run this old-video metadata repair or the private Analytics reports. The backfill workflow fails closed with the exact missing scopes and does not modify any existing video.
