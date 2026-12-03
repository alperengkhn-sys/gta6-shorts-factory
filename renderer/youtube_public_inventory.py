#!/usr/bin/env python3
"""Count public videos and Shorts visible on the VI RUSH YouTube channel without OAuth."""
from __future__ import annotations

import json
import os
import sys
import time
from pathlib import Path
from urllib.parse import parse_qs, urlparse


CHANNEL_HANDLE = "VIRUSHGTA6"
TAB_URLS = {
    "Shorts": f"https://www.youtube.com/@{CHANNEL_HANDLE}/shorts",
    "Videos": f"https://www.youtube.com/@{CHANNEL_HANDLE}/videos",
}


def video_id_from_url(value: str) -> str:
    text = str(value or "").strip()
    if not text:
        return ""
    parsed = urlparse(text)
    host = (parsed.hostname or "").lower()
    if host in {"youtu.be", "www.youtu.be"}:
        return parsed.path.strip("/").split("/")[0]
    if host.endswith("youtube.com"):
        video_id = (parse_qs(parsed.query).get("v") or [""])[0]
        if video_id:
            return video_id
        parts = [part for part in parsed.path.split("/") if part]
        if len(parts) >= 2 and parts[0] in {"shorts", "embed", "live"}:
            return parts[1]
    return ""


def load_factory_markers(marker_dir: Path | None = None) -> tuple[int, dict[str, str]]:
    root = marker_dir or Path(".github/published-clips")
    files = list(root.glob("*.json")) if root.exists() else []
    found: dict[str, str] = {}
    for path in files:
        try:
            item = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            continue
        video_id = video_id_from_url(
            str(item.get("video_url") or item.get("youtube_url") or "")
        )
        if video_id:
            found[video_id] = str(item.get("title") or video_id)
    return len(files), found


def merge_public_entries(shorts: list[dict], videos: list[dict]) -> dict[str, dict]:
    """Merge channel tabs by actual YouTube video ID; one video is counted once."""
    merged: dict[str, dict] = {}
    for tab, entries in (("Shorts", shorts), ("Videos", videos)):
        for entry in entries or []:
            video_id = str(entry.get("id") or "").strip()
            if not video_id:
                video_id = video_id_from_url(str(entry.get("url") or ""))
            if not video_id:
                continue
            previous = merged.get(video_id, {})
            merged[video_id] = {
                "id": video_id,
                "title": str(entry.get("title") or previous.get("title") or video_id),
                "url": f"https://www.youtube.com/watch?v={video_id}",
                "published": str(entry.get("upload_date") or entry.get("release_date") or previous.get("published") or ""),
                "tabs": sorted(set(previous.get("tabs", [])) | {tab}),
            }
    return merged


def fetch_public_view_counts(public: dict[str, dict]) -> dict[str, dict]:
    """Read public view counts from each public watch page without channel OAuth."""
    try:
        from yt_dlp import YoutubeDL
        from concurrent.futures import ThreadPoolExecutor, as_completed
    except ImportError:
        raise RuntimeError("yt-dlp is not installed in this workflow.")

    base_options = {
        "skip_download": True,
        "noplaylist": True,
        "quiet": True,
        "no_warnings": True,
        "ignoreerrors": False,
        "socket_timeout": 10,
        "retries": 0,
        "extractor_retries": 0,
        "cachedir": False,
    }
    player_clients = ("ios", "android", "web")

    def read_one(video_id: str, item: dict) -> tuple[str, dict]:
        errors = []
        for client in player_clients:
            options = {
                **base_options,
                "extractor_args": {"youtube": {"player_client": [client]}},
            }
            try:
                with YoutubeDL(options) as ydl:
                    details = ydl.extract_info(item["url"], download=False)
                if not isinstance(details, dict):
                    raise RuntimeError("YouTube returned no video details.")
                raw_count = details.get("view_count")
                count = int(raw_count) if raw_count is not None else None
                if count is not None:
                    return video_id, {
                        "view_count": count,
                        "title": str(details.get("title") or item.get("title") or video_id),
                        "upload_date": str(details.get("upload_date") or details.get("release_date") or ""),
                        "error": "",
                        "player_client": client,
                    }
                errors.append(f"{client}: view count was not returned")
            except Exception as exc:
                errors.append(f"{client}: {str(exc)[:220]}")
        return video_id, {
            "view_count": None,
            "title": item.get("title") or video_id,
            "upload_date": "",
            "error": " | ".join(errors)[:1000],
        }

    results: dict[str, dict] = {}
    total = len(public)
    with ThreadPoolExecutor(max_workers=4) as executor:
        futures = [
            executor.submit(read_one, video_id, item)
            for video_id, item in public.items()
        ]
        for index, future in enumerate(as_completed(futures), start=1):
            video_id, result = future.result()
            results[video_id] = result
            if index % 10 == 0 or index == total:
                known = sum(
                    1 for value in results.values()
                    if value.get("view_count") is not None
                )
                print(
                    f"PUBLIC_VIEW_COUNT_PROGRESS: {index}/{total} checked; "
                    f"{known} counts available.",
                    flush=True,
                )
    return results


def markdown_table(headers: list[str], rows: list[list[str]]) -> str:
    if not rows:
        return "_No public entries were returned for this tab._"
    clean = lambda value: str(value).replace("|", "\\|").replace("\n", " ")
    lines = [
        "| " + " | ".join(clean(value) for value in headers) + " |",
        "| " + " | ".join("---" for _ in headers) + " |",
    ]
    lines.extend("| " + " | ".join(clean(value) for value in row) + " |" for row in rows)
    return "\n".join(lines)


def build_report(
    tab_entries: dict[str, list[dict]],
    tab_errors: dict[str, str],
    marker_files: int,
    markers: dict[str, str],
    view_counts: dict[str, dict] | None = None,
) -> str:
    shorts = tab_entries.get("Shorts", [])
    videos = tab_entries.get("Videos", [])
    public = merge_public_entries(shorts, videos)
    public_ids = set(public)
    marker_ids = set(markers)
    matched = public_ids & marker_ids
    marker_not_public = marker_ids - public_ids
    public_without_marker = public_ids - marker_ids
    view_counts = view_counts or {}
    known_view_values = [
        int(value["view_count"])
        for value in view_counts.values()
        if value.get("view_count") is not None
    ]
    zero_view_count = sum(1 for value in known_view_values if value == 0)
    unknown_view_count = max(0, len(public) - len(known_view_values))

    status = "Public channel listing completed."
    if tab_errors:
        status = "PARTIAL PUBLIC LISTING — at least one YouTube tab could not be read."
    if not public and not tab_errors:
        status = "YouTube returned no public video entries for either channel tab."

    lines = [
        f"# VI RUSH — Public YouTube Channel Inventory",
        "",
        f"**Channel checked:** [@{CHANNEL_HANDLE}](https://www.youtube.com/@{CHANNEL_HANDLE})",
        f"**Status:** {status}",
        "",
        "## Counts",
        "",
        f"- Public Shorts tab entries: **{len(shorts)}**",
        f"- Public Videos tab entries: **{len(videos)}**",
        f"- Unique public video IDs across both tabs: **{len(public)}**",
        f"- GitHub factory marker files: **{marker_files}**",
        f"- Unique YouTube IDs in factory markers: **{len(marker_ids)}**",
        f"- Marker IDs also visible in public channel tabs: **{len(matched)}**",
        f"- Marker IDs not visible in public channel tabs: **{len(marker_not_public)}**",
        f"- Public channel videos without factory markers: **{len(public_without_marker)}**",
        f"- Videos with readable public view counts: **{len(known_view_values)} / {len(public)}**",
        f"- Total public views across readable videos: **{sum(known_view_values):,}**" if known_view_values else "- Total public views: **not available**",
        f"- Videos showing 0 public views: **{zero_view_count}**" if known_view_values else "- Videos showing 0 public views: **not measured**",
        f"- Videos with unavailable public view counts: **{unknown_view_count}**",
        "",
        ("**Channel layout:** No separate Videos tab is exposed; the public Shorts tab is the channel's visible upload listing. " if not videos else ""),
        "**Important:** The public count comes from the channel's visible Shorts and Videos tabs, deduplicated by YouTube video ID. GitHub marker files are only factory upload records and are not treated as channel videos. An item missing from the public tabs may be private, unlisted, deleted, or otherwise not publicly listed; this report does not infer which.",
        "",
    ]
    if unknown_view_count:
        lines.extend([
            "## View-count availability",
            "",
            f"Public view counts were available for {len(known_view_values)} of {len(public)} public videos. "
            "Unavailable values are shown as “Not available”, never assumed to be zero.",
            "",
        ])
    if tab_errors:
        lines.extend(["## Tab errors", ""])
        for tab, error in tab_errors.items():
            lines.append(f"- **{tab}:** {error}")
        lines.append("")

    rows = []
    for item in sorted(
        public.values(),
        key=lambda item: item.get("published") or "",
        reverse=True,
    ):
        metric = view_counts.get(item["id"], {})
        value = metric.get("view_count")
        rows.append([
            metric.get("title") or item["title"],
            item["id"],
            metric.get("upload_date") or item["published"],
            ", ".join(item["tabs"]),
            f"{int(value):,}" if value is not None else "Not available",
            item["url"],
        ])
    lines.extend([
        "## Public videos and Shorts",
        "",
        markdown_table(["Title", "Video ID", "Upload date", "Tab", "Views", "URL"], rows),
        "",
    ])

    marker_rows = [
        [markers[video_id], video_id]
        for video_id in sorted(marker_not_public)
    ]
    lines.extend([
        "## Factory markers not found in public channel tabs",
        "",
        markdown_table(["Marker title", "Video ID"], marker_rows),
        "",
    ])
    return "\n".join(lines)


def fetch_public_tabs() -> tuple[dict[str, list[dict]], dict[str, str]]:
    try:
        from yt_dlp import YoutubeDL
    except ImportError:
        raise RuntimeError("yt-dlp is not installed in this workflow.")

    options = {
        "extract_flat": "in_playlist",
        "skip_download": True,
        "quiet": True,
        "no_warnings": True,
        "ignoreerrors": False,
        "playlistend": 5000,
        "extractor_args": {"youtube": {"player_client": ["web"]}},
    }
    entries: dict[str, list[dict]] = {}
    errors: dict[str, str] = {}
    with YoutubeDL(options) as ydl:
        for tab, url in TAB_URLS.items():
            try:
                info = ydl.extract_info(url, download=False)
                if not isinstance(info, dict):
                    raise RuntimeError("YouTube returned no playlist metadata.")
                entries[tab] = [
                    entry for entry in (info.get("entries") or [])
                    if isinstance(entry, dict) and (entry.get("id") or entry.get("url"))
                ]
            except Exception as exc:
                entries[tab] = []
                message = str(exc)[:1200]
                if tab == "Videos" and "does not have a videos tab" in message.lower():
                    # Shorts-only channels may not expose a separate Videos tab.
                    continue
                errors[tab] = message
    return entries, errors


def main() -> int:
    output_path = Path(os.environ.get(
        "VI_RUSH_PUBLIC_INVENTORY_REPORT",
        "vi-rush-public-channel-inventory.md",
    ))
    marker_files, markers = load_factory_markers()
    try:
        entries, errors = fetch_public_tabs()
        # Count public channel entries only. View and engagement metrics are fetched
        # separately from the authenticated YouTube Analytics API, avoiding a slow
        # per-video web-player scrape that can be blocked by YouTube anti-bot checks.
        report = build_report(entries, errors, marker_files, markers, view_counts={})
        output_path.write_text(report.rstrip() + "\n", encoding="utf-8")
        print(report)
        return 1 if len(errors) == len(TAB_URLS) else 0
    except Exception as exc:
        report = (
            "# VI RUSH — Public YouTube Channel Inventory: ERROR\n\n"
            "**No public channel count was verified.**\n\n"
            + "Error: " + str(exc)[:1500] + "\n"
            + f"\nGitHub factory marker files found: **{marker_files}**. "
              "This is not the YouTube channel video count.\n"
        )
        output_path.write_text(report, encoding="utf-8")
        print(report, file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
