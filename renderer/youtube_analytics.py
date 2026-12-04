#!/usr/bin/env python3
"""Fetch channel-owned Shorts analytics and publish a readable GitHub Actions report."""
from __future__ import annotations

import datetime as dt
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

TOKEN_URL = "https://oauth2.googleapis.com/token"
TOKEN_INFO_URL = "https://oauth2.googleapis.com/tokeninfo"
REPORT_URL = "https://youtubeanalytics.googleapis.com/v2/reports"
CHANNEL_URL = "https://www.googleapis.com/youtube/v3/channels"
PLAYLIST_ITEMS_URL = "https://www.googleapis.com/youtube/v3/playlistItems"
REQUIRED_SCOPES = {
    "https://www.googleapis.com/auth/youtube.readonly",
    "https://www.googleapis.com/auth/yt-analytics.readonly",
}
EXPECTED_CHANNEL_HANDLE = "VIRUSHGTA6"
PER_VIDEO_START_DATE = "2005-01-01"
METRICS = (
    "engagedViews,views,estimatedMinutesWatched,averageViewDuration,"
    "averageViewPercentage,likes,comments,shares,subscribersGained,subscribersLost"
)
VIDEO_HEADERS = [
    "Short title", "Video ID", "Views", "Engaged views", "Likes", "Comments",
    "Shares", "Subs +", "Subs -", "Watch minutes", "Average seconds",
    "Average viewed", "Report status",
]


def request_json(url: str, *, data: bytes | None = None, headers: dict | None = None) -> dict:
    req = urllib.request.Request(
        url, data=data, headers=headers or {}, method="POST" if data else "GET"
    )
    try:
        with urllib.request.urlopen(req, timeout=45) as response:
            return json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", "replace")[:1200]
        raise RuntimeError(f"YouTube/Google API HTTP {exc.code}: {detail}") from None
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as exc:
        raise RuntimeError("YouTube/Google API request failed: " + str(exc)[:500]) from None


def refresh_access_token() -> tuple[str, set[str]]:
    names = ("YOUTUBE_CLIENT_ID", "YOUTUBE_CLIENT_SECRET", "YOUTUBE_REFRESH_TOKEN")
    values = {name: os.environ.get(name, "").strip() for name in names}
    missing = [name for name, value in values.items() if not value]
    if missing:
        raise RuntimeError("Missing GitHub Actions secret(s): " + ", ".join(missing))

    body = urllib.parse.urlencode({
        "client_id": values["YOUTUBE_CLIENT_ID"],
        "client_secret": values["YOUTUBE_CLIENT_SECRET"],
        "refresh_token": values["YOUTUBE_REFRESH_TOKEN"],
        "grant_type": "refresh_token",
    }).encode("utf-8")
    payload = request_json(
        TOKEN_URL, data=body,
        headers={"Content-Type": "application/x-www-form-urlencoded"},
    )
    token = str(payload.get("access_token") or "")
    if not token:
        raise RuntimeError("Google OAuth returned no access token.")

    scopes = set(str(payload.get("scope") or "").split())
    if not scopes:
        info_url = TOKEN_INFO_URL + "?" + urllib.parse.urlencode({"access_token": token})
        info = request_json(info_url)
        scopes = set(str(info.get("scope") or "").split())
    if not scopes:
        raise RuntimeError(
            "Google returned an access token but its granted scopes could not be verified."
        )
    return token, scopes


def query_report(access_token: str, params: dict[str, str]) -> dict:
    query = urllib.parse.urlencode(params)
    return request_json(
        REPORT_URL + "?" + query,
        headers={"Authorization": "Bearer " + access_token},
    )


def fetch_authorized_channels(access_token: str) -> list[dict]:
    """Read all channels available to this OAuth account for a target-channel check."""
    query = urllib.parse.urlencode({"part": "id,snippet,contentDetails,statistics", "mine": "true", "maxResults": "50"})
    payload = request_json(
        CHANNEL_URL + "?" + query,
        headers={"Authorization": "Bearer " + access_token},
    )
    channels = []
    for item in payload.get("items") or []:
        snippet = item.get("snippet") or {}
        statistics = item.get("statistics") or {}
        channels.append({
            "id": str(item.get("id") or ""),
            "title": str(snippet.get("title") or ""),
            "custom_url": str(snippet.get("customUrl") or ""),
            "uploads_playlist": str(
                (item.get("contentDetails") or {}).get("relatedPlaylists", {}).get("uploads") or ""
            ),
            "subscriber_count": statistics.get("subscriberCount"),
            "subscriber_count_hidden": statistics.get("hiddenSubscriberCount") is True,
            "channel_view_count": statistics.get("viewCount"),
            "channel_video_count": statistics.get("videoCount"),
        })
    return channels


def fetch_channel_uploads(access_token: str, playlist_id: str) -> dict[str, dict[str, str]]:
    """Enumerate the authorized channel's own uploads playlist, following every page."""
    if not playlist_id:
        raise RuntimeError("The target channel did not return its uploads playlist ID.")
    found: dict[str, dict[str, str]] = {}
    page_token = ""
    page_count = 0
    while True:
        params = {"part": "snippet", "playlistId": playlist_id, "maxResults": "50"}
        if page_token:
            params["pageToken"] = page_token
        payload = request_json(
            PLAYLIST_ITEMS_URL + "?" + urllib.parse.urlencode(params),
            headers={"Authorization": "Bearer " + access_token},
        )
        for item in payload.get("items") or []:
            snippet = item.get("snippet") or {}
            resource = snippet.get("resourceId") or {}
            video_id = str(resource.get("videoId") or "")
            if video_id:
                found[video_id] = {
                    "title": str(snippet.get("title") or video_id),
                    "published_at": str(snippet.get("publishedAt") or ""),
                }
        page_token = str(payload.get("nextPageToken") or "")
        page_count += 1
        if not page_token:
            break
        if page_count >= 200:
            raise RuntimeError(
                "The target channel uploads playlist exceeded 10,000 items; pagination stopped safely."
            )
    return found


def fetch_video_statistics(access_token: str, video_ids: list[str]) -> dict[str, dict]:
    """Read current YouTube Data API counters for owned videos, in batches of 50."""
    found: dict[str, dict] = {}
    ids = list(dict.fromkeys(value for value in video_ids if value))
    for offset in range(0, len(ids), 50):
        batch = ids[offset:offset + 50]
        params = urllib.parse.urlencode({
            "part": "snippet,statistics",
            "id": ",".join(batch),
            "maxResults": "50",
        })
        payload = request_json(
            "https://www.googleapis.com/youtube/v3/videos?" + params,
            headers={"Authorization": "Bearer " + access_token},
        )
        for item in payload.get("items", []) or []:
            video_id = str(item.get("id") or "")
            snippet = item.get("snippet") or {}
            stats = item.get("statistics") or {}
            found[video_id] = {
                "title": str(snippet.get("title") or video_id),
                "published_at": str(snippet.get("publishedAt") or ""),
                "views": int(stats["viewCount"]) if stats.get("viewCount") is not None else None,
                "likes": int(stats["likeCount"]) if stats.get("likeCount") is not None else None,
                "comments": int(stats["commentCount"]) if stats.get("commentCount") is not None else None,
            }
    return found


def build_data_api_fallback_report(
    channel: dict,
    channel_uploads: dict[str, dict[str, str]],
    matched_shorts: dict[str, str],
    statistics: dict[str, dict],
    marker_file_count: int,
    marker_ids_missing_from_channel: list[str],
    analytics_error: Exception,
) -> str:
    """Report current video counters when the separate Analytics API is disabled."""
    rows = []
    available_views = []
    available_likes = []
    available_comments = []
    for video_id, marker_title in matched_shorts.items():
        item = statistics.get(video_id, {})
        views = item.get("views")
        likes = item.get("likes")
        comments = item.get("comments")
        if views is not None:
            available_views.append(views)
        if likes is not None:
            available_likes.append(likes)
        if comments is not None:
            available_comments.append(comments)
        rows.append([
            item.get("title") or channel_uploads.get(video_id, {}).get("title") or marker_title,
            video_id,
            item.get("published_at") or channel_uploads.get(video_id, {}).get("published_at") or "—",
            f"{views:,}" if views is not None else "Not available",
            f"{likes:,}" if likes is not None else "Not available",
            f"{comments:,}" if comments is not None else "Not available",
            "Data API statistics" if views is not None else "Statistics unavailable",
        ])
    rows.sort(
        key=lambda row: int(row[3].replace(",", "")) if row[3] not in {"—", "Not available"} else -1,
        reverse=True,
    )
    error_text = str(analytics_error)[:1800]
    lines = [
        "# VI RUSH — YouTube Public Video Statistics",
        "",
        f"**Verified channel:** {channel.get('title') or 'VI RUSH'} (@{EXPECTED_CHANNEL_HANDLE} — ID: {channel.get('id') or 'unavailable'})",
        "**Data source:** YouTube Data API videos.list statistics (current counters, not historical Analytics totals)",
        f"**Factory marker files:** {marker_file_count}",
        f"**Owned channel uploads:** {len(channel_uploads)}",
        f"**Current channel subscribers:** {format_channel_count(channel.get('subscriber_count'), channel.get('subscriber_count_hidden'))}",
        f"**Current channel views:** {format_channel_count(channel.get('channel_view_count'))}",
        f"**Factory Shorts confirmed in this channel:** {len(matched_shorts)}",
        f"**Videos with available view counters:** {len(available_views)} / {len(matched_shorts)}",
        f"**Current total views across available videos:** {sum(available_views):,}" if available_views else "**Current total views:** Not available",
        f"**Videos with available like counters:** {len(available_likes)} / {len(matched_shorts)}",
        f"**Current total likes across available videos:** {sum(available_likes):,}" if available_likes else "**Current total likes:** Not available",
        f"**Videos with available comment counters:** {len(available_comments)} / {len(matched_shorts)}",
        f"**Current total comments across available videos:** {sum(available_comments):,}" if available_comments else "**Current total comments:** Not available",
        "",
        "## Why detailed Analytics is missing",
        "",
        "The YouTube Analytics API request was rejected, so detailed historical Analytics could not be retrieved in this run. OAuth channel ownership and read-scope checks passed; inspect the exact API error below before changing Google Cloud settings. This fallback uses the YouTube Data API to read current public counters. Retention, engaged views, watch time, shares, subscriber changes, and daily historical activity require a successful Analytics query.",
        "",
        "Google Cloud API activation: https://console.developers.google.com/apis/api/youtubeanalytics.googleapis.com/overview",
        "",
        "Exact Analytics API error:",
        "",
        "    " + error_text.replace("\n", "\n    "),
        "",
        "## Shorts statistics",
        "",
        markdown_table(["Short title", "Video ID", "Published", "Current views", "Likes", "Comments", "Source"], rows),
        "",
        "## Markers missing from the authorized channel uploads playlist",
        "",
        markdown_table(["Video ID", "Marker title"], [[video_id, published_shorts().get(video_id, video_id)] for video_id in marker_ids_missing_from_channel]),
        "",
        "A displayed counter of zero is a measured zero from the Data API. Not available is not interpreted as zero. These counters are current totals; they do not provide a view-by-view history or retention metrics.",
        "",
    ]
    return "\n".join(lines)


def published_marker_file_count(marker_dir: Path | None = None) -> int:
    root = marker_dir or Path(".github/published-clips")
    return len(list(root.glob("*.json"))) if root.exists() else 0


def as_number(value) -> float:
    try:
        return float(value)
    except (TypeError, ValueError):
        return 0.0


def fmt(value, digits=1) -> str:
    number = as_number(value)
    if number.is_integer():
        return f"{int(number):,}"
    return f"{number:,.{digits}f}"


def format_channel_count(value, hidden=False) -> str:
    if hidden:
        return "Hidden by channel owner"
    if value is None or value == "":
        return "Not returned by YouTube"
    try:
        return f"{int(value):,}"
    except (TypeError, ValueError):
        return "Not available"


def markdown_table(headers: list[str], rows: list[list[str]]) -> str:
    if not rows:
        return "_No rows were returned by YouTube for this query._"
    esc = lambda value: str(value).replace("|", "\\|").replace("\n", " ")
    top = "| " + " | ".join(esc(x) for x in headers) + " |"
    sep = "| " + " | ".join("---" for _ in headers) + " |"
    body = ["| " + " | ".join(esc(x) for x in row) + " |" for row in rows]
    return "\n".join([top, sep, *body])


def published_shorts(marker_dir: Path | None = None) -> dict[str, str]:
    """Return YouTube video IDs/titles found in the factory's published markers."""
    root = marker_dir or Path(".github/published-clips")
    found: dict[str, str] = {}
    if not root.exists():
        return found
    for path in sorted(root.glob("*.json")):
        try:
            item = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            continue
        url = str(item.get("video_url") or item.get("youtube_url") or "").strip()
        parsed = urllib.parse.urlparse(url)
        video_id = ""
        if parsed.hostname in {"youtu.be", "www.youtu.be"}:
            video_id = parsed.path.strip("/").split("/")[0]
        elif parsed.hostname and parsed.hostname.endswith("youtube.com"):
            video_id = (urllib.parse.parse_qs(parsed.query).get("v") or [""])[0]
            if not video_id:
                parts = [part for part in parsed.path.split("/") if part]
                if len(parts) >= 2 and parts[0] in {"shorts", "embed"}:
                    video_id = parts[1]
        if video_id:
            found[video_id] = str(item.get("title") or video_id)
    return found


def build_video_report_params(common: dict[str, str], video_ids: list[str]) -> dict[str, str] | None:
    """Build a per-video report; multi-ID filters may be added as the video dimension."""
    ids = list(dict.fromkeys(value for value in video_ids if value))
    if not ids:
        return None
    params = {
        **common,
        "filters": "video==" + ",".join(ids[:500]),
        "maxResults": "200",
    }
    if len(ids) > 1:
        params["dimensions"] = "video"
    return params


def append_summary(markdown: str) -> None:
    report_path = Path(os.environ.get(
        "VI_RUSH_ANALYTICS_REPORT", "vi-rush-youtube-analytics.md"
    ))
    report_path.write_text(markdown.rstrip() + "\n", encoding="utf-8")
    summary_path = os.environ.get("GITHUB_STEP_SUMMARY", "").strip()
    if summary_path:
        with open(summary_path, "a", encoding="utf-8") as stream:
            stream.write(markdown.rstrip() + "\n")
    print(markdown)


def make_video_rows(shorts: dict[str, str], report: dict) -> tuple[list[list[str]], int]:
    headers = [item.get("name", "") for item in report.get("columnHeaders", [])]
    indexed: dict[str, dict] = {}
    for values in report.get("rows", []) or []:
        row = dict(zip(headers, values))
        video_id = str(row.get("video") or "")
        if not video_id and len(shorts) == 1:
            video_id = next(iter(shorts))
        if video_id:
            indexed[video_id] = row

    output = []
    missing_rows = 0
    for video_id, title in shorts.items():
        row = indexed.get(video_id)
        if row is None:
            missing_rows += 1
            output.append([
                title, video_id, "—", "—", "—", "—", "—", "—", "—", "—",
                "—", "—", "No data row returned",
            ])
            continue
        output.append([
            title,
            video_id,
            fmt(row.get("views")),
            fmt(row.get("engagedViews")),
            fmt(row.get("likes")),
            fmt(row.get("comments")),
            fmt(row.get("shares")),
            fmt(row.get("subscribersGained")),
            fmt(row.get("subscribersLost")),
            fmt(row.get("estimatedMinutesWatched")),
            fmt(row.get("averageViewDuration"), 2),
            fmt(row.get("averageViewPercentage"), 1) + "%",
            "Data returned",
        ])
    output.sort(
        key=lambda item: as_number(item[2].replace(",", "")) if item[2] != "—" else -1,
        reverse=True,
    )
    return output, missing_rows


def build_error_report(error: Exception, *, start_date=None, end_date=None) -> str:
    period = ""
    if start_date and end_date:
        period = f"\n\n**Requested period:** {start_date} to {end_date} (UTC)"
    return (
        "# VI RUSH — YouTube Analytics: ERROR\n\n"
        "**The report did not complete. This is not a zero-views result.**"
        + period
        + "\n\n## Exact error\n\n"
        + "    " + str(error)[:3000].replace("\n", "\n    ") + "\n\n"
        "## Check\n\n"
        "- Verify that the refreshed token includes both required read scopes.\n"
        "- Verify that YouTube Analytics API is enabled in the same Google Cloud project.\n"
        "- Confirm the OAuth account owns the VI RUSH channel.\n"
    )


def main() -> int:
    today = dt.datetime.now(dt.timezone.utc).date()
    end_date = today - dt.timedelta(days=1)
    start_date = end_date - dt.timedelta(days=27)

    try:
        token, scopes = refresh_access_token()
    except Exception as exc:
        append_summary(build_error_report(exc, start_date=start_date, end_date=end_date))
        return 1

    missing = REQUIRED_SCOPES - scopes
    if missing:
        missing_text = "\n".join("- " + scope for scope in sorted(missing))
        append_summary(
            "# VI RUSH — YouTube Analytics: AUTHORIZATION REQUIRED\n\n"
            "**No view counts were queried. This is not a zero-views result.**\n\n"
            "The refreshed access token is missing these required read scopes:\n\n"
            + missing_text
            + "\n\nThe new OAuth grant must preserve the upload scope and include both read scopes. "
              "The token checker verified the granted scopes without exposing the token."
        )
        return 1

    shorts = published_shorts()
    try:
        channels = fetch_authorized_channels(token)
    except Exception as exc:
        channels = []
        channel_lookup_error = str(exc)[:1200]
    else:
        channel_lookup_error = ""

    target_channel = next(
        (
            item for item in channels
            if item.get("custom_url", "").lstrip("@").lower() == EXPECTED_CHANNEL_HANDLE.lower()
        ),
        None,
    )
    if channels and target_channel is None:
        channel_list = ", ".join(
            "@" + item.get("custom_url", "").lstrip("@") + " (" + item.get("id", "") + ")"
            for item in channels
        )
        append_summary(
            "# VI RUSH — YouTube Analytics: CHANNEL MISMATCH\n\n"
            "**No Shorts views were queried. The refresh token belongs to a different channel/account.**\n\n"
            f"Expected channel: **@{EXPECTED_CHANNEL_HANDLE}**\n\n"
            f"Channels returned for the authorized Google account: {channel_list or 'none'}\n\n"
            f"Published markers in the repository: **{len(shorts)}**. These markers are not a verified count of videos on the target channel."
        )
        return 1

    channel = target_channel
    try:
        channel_uploads = fetch_channel_uploads(token, channel.get("uploads_playlist", ""))
    except Exception as exc:
        append_summary(build_error_report(exc, start_date=start_date, end_date=end_date))
        return 1

    channel_video_ids = set(channel_uploads)
    matched_ids = [video_id for video_id in shorts if video_id in channel_video_ids]
    marker_ids_missing_from_channel = [video_id for video_id in shorts if video_id not in channel_video_ids]
    channel_uploads_without_marker = {
        video_id: details for video_id, details in channel_uploads.items()
        if video_id not in shorts
    }
    matched_shorts = {video_id: shorts[video_id] for video_id in matched_ids}
    marker_file_count = published_marker_file_count()

    lifetime_common = {
        "ids": "channel==MINE",
        "startDate": PER_VIDEO_START_DATE,
        "endDate": end_date.isoformat(),
        "metrics": METRICS,
    }
    daily_common = {
        "ids": "channel==MINE",
        "startDate": start_date.isoformat(),
        "endDate": end_date.isoformat(),
        "metrics": METRICS,
    }

    try:
        video_params = build_video_report_params(lifetime_common, matched_ids)
        video_report = query_report(token, video_params) if video_params else {
            "columnHeaders": [], "rows": []
        }
    except Exception as analytics_exc:
        # The Data API statistics endpoint is separate and can still supply
        # current views/likes/comments when YouTube Analytics API is disabled.
        try:
            statistics = fetch_video_statistics(token, matched_ids)
            fallback = build_data_api_fallback_report(
                channel=channel,
                channel_uploads=channel_uploads,
                matched_shorts=matched_shorts,
                statistics=statistics,
                marker_file_count=marker_file_count,
                marker_ids_missing_from_channel=marker_ids_missing_from_channel,
                analytics_error=analytics_exc,
            )
            append_summary(fallback)
            return 0 if statistics else 1
        except Exception as data_api_exc:
            combined = RuntimeError(
                "YouTube Analytics API error: " + str(analytics_exc)[:1200]
                + "\nYouTube Data API statistics fallback error: " + str(data_api_exc)[:1200]
            )
            append_summary(build_error_report(combined, start_date=PER_VIDEO_START_DATE, end_date=end_date))
            return 1

    video_rows, no_data_rows = make_video_rows(matched_shorts, video_report)
    for video_id in marker_ids_missing_from_channel:
        video_rows.append([
            shorts[video_id], video_id, "—", "—", "—", "—", "—", "—", "—",
            "—", "—", "—", "Marker not found in target channel uploads",
        ])
    top_report_count = len(video_report.get("rows", []) or [])

    daily_error = ""
    daily_rows: list[list[str]] = []
    try:
        daily_report = query_report(token, {
            **daily_common,
            "dimensions": "day,creatorContentType",
            "sort": "day",
            "maxResults": "200",
        })
        daily_headers = [item.get("name", "") for item in daily_report.get("columnHeaders", [])]
        for values in daily_report.get("rows", []) or []:
            row = dict(zip(daily_headers, values))
            if str(row.get("creatorContentType", "")).upper() != "SHORTS":
                continue
            daily_rows.append([
                str(row.get("day", "")),
                fmt(row.get("views")),
                fmt(row.get("engagedViews")),
                fmt(row.get("likes")),
                fmt(row.get("comments")),
                fmt(row.get("shares")),
                fmt(row.get("subscribersGained")),
                fmt(row.get("subscribersLost")),
                fmt(row.get("estimatedMinutesWatched")),
            ])
    except Exception as exc:
        daily_error = str(exc)[:1800]

    channel_text = (
        "**Authorized channel could not be confirmed:** "
        + (channel_lookup_error or "YouTube Data API returned no channels for this account.")
    )
    if channel:
        channel_text = (
            f"**Verified target channel:** {channel['title']} "
            f"(@{channel['custom_url'].lstrip('@')} — ID: {channel['id']})\n"
            f"**Current channel subscribers:** {format_channel_count(channel.get('subscriber_count'), channel.get('subscriber_count_hidden'))}\n"
            f"**Current channel views:** {format_channel_count(channel.get('channel_view_count'))}"
        )

    status_note = (
        f"**Target channel uploads playlist items:** {len(channel_uploads)}. "
        f"**Factory marker files:** {marker_file_count}. "
        f"**Unique marker video IDs:** {len(shorts)}. "
        f"**Marker IDs found in target channel:** {len(matched_ids)}. "
        f"**Marker IDs absent from target channel:** {len(marker_ids_missing_from_channel)}. "
        f"**Analytics video rows returned:** {top_report_count}. "
        f"**Matched videos without an Analytics row:** {no_data_rows}."
    )
    if no_data_rows:
        status_note += (
            " A missing Analytics row is shown as an em dash, not as zero views; "
            "it can indicate no reportable activity or a video not yet included in the report."
        )

    report = (
        "# VI RUSH — YouTube Shorts Analytics\n\n"
        f"**Daily activity window:** {start_date.isoformat()} to {end_date.isoformat()} "
        "(UTC; latest 28 complete days)\n"
        f"**Per-video performance:** lifetime totals through {end_date.isoformat()} UTC\n\n"
        + channel_text + "\n\n"
        + status_note + "\n\n"
        "## Published Shorts performance\n\n"
        + markdown_table(VIDEO_HEADERS, video_rows)
        + "\n\n## Daily Shorts activity\n\n"
        + markdown_table(
            ["Date", "Views", "Engaged views", "Likes", "Comments", "Shares",
             "Subs +", "Subs -", "Watch minutes"],
            daily_rows,
        )
        + "\n\n"
        + (
            "**Daily report error:**\n\n    " + daily_error.replace("\n", "\n    ") + "\n\n"
            if daily_error else ""
        )
        + "\n\n## Channel uploads without a factory marker\n\n"
        + markdown_table(
            ["Channel upload title", "Video ID", "Published at"],
            [
                [details["title"], video_id, details["published_at"]]
                for video_id, details in sorted(
                    channel_uploads_without_marker.items(),
                    key=lambda item: item[1].get("published_at", ""),
                    reverse=True,
                )
            ],
        )
        + "\n\n**Important:** The uploads-playlist count is read directly from the authorized YouTube channel; it is not inferred from GitHub files. Per-video metrics are lifetime totals through the latest complete UTC day; daily activity covers the latest 28 days. A zero in a returned row is a measured zero for that metric. "
          "A missing row is not treated as zero. This Analytics API report does not expose "
          "Shorts Feed impressions or viewed-versus-swiped-away; those are shown separately "
          "in YouTube Studio."
    )
    append_summary(report)
    return 1 if daily_error else 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as exc:
        append_summary(build_error_report(exc))
        sys.exit(1)
