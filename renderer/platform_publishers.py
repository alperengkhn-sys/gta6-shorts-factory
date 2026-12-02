#!/usr/bin/env python3
"""Optional social destinations for one rendered short.

Instagram Reels can be published through the Instagram API when an authorized
professional account and a public video URL are configured. TikTok is uploaded
to the creator's inbox as a draft: TikTok requires creator-facing consent and
an audited Direct Post app before public direct posting can be enabled.
"""
from __future__ import annotations

import json
import math
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path


def out(key: str, value: object) -> None:
    path = os.environ.get("GITHUB_OUTPUT")
    if path:
        with open(path, "a", encoding="utf-8") as handle:
            handle.write(f"{key}={str(value).replace(chr(10), ' ')}\n")


def http_json(url: str, *, method: str = "GET", token: str = "",
              payload: dict | None = None, form: dict | None = None) -> dict:
    headers = {"Accept": "application/json", "User-Agent": "VI-RUSH-Social-Publisher/1.0"}
    body = None
    if token:
        headers["Authorization"] = "Bearer " + token
    if payload is not None:
        headers["Content-Type"] = "application/json"
        body = json.dumps(payload).encode("utf-8")
    elif form is not None:
        headers["Content-Type"] = "application/x-www-form-urlencoded"
        body = urllib.parse.urlencode(form).encode("utf-8")
    request = urllib.request.Request(url, data=body, headers=headers, method=method)
    try:
        with urllib.request.urlopen(request, timeout=90) as response:
            raw = response.read()
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", "replace")[:2000]
        raise RuntimeError(f"HTTP {exc.code}: {detail}") from exc
    except urllib.error.URLError as exc:
        raise RuntimeError("Network request failed: " + str(exc.reason)) from exc
    try:
        data = json.loads(raw or b"{}")
    except json.JSONDecodeError as exc:
        raise RuntimeError("Platform returned invalid JSON.") from exc
    if not isinstance(data, dict):
        raise RuntimeError("Platform returned an unexpected response.")
    error = data.get("error")
    if error:
        # TikTok returns {"code":"ok","message":""} on successful API calls.
        if not (isinstance(error, dict) and str(error.get("code", "")).lower() == "ok"):
            raise RuntimeError(str(error)[:1200])
    return data


def publish_instagram(video_url: str, title: str, description: str) -> tuple[str, str]:
    token = os.environ.get("INSTAGRAM_ACCESS_TOKEN", "").strip()
    user_id = os.environ.get("INSTAGRAM_USER_ID", "").strip()
    version = os.environ.get("META_GRAPH_VERSION", "").strip()
    if not token and not user_id and not version:
        return "not_configured", ""
    if not (token and user_id and version and video_url.startswith("https://")):
        raise RuntimeError("Instagram needs INSTAGRAM_ACCESS_TOKEN, INSTAGRAM_USER_ID, META_GRAPH_VERSION and a public HTTPS video URL.")
    if not version.startswith("v"):
        raise RuntimeError("META_GRAPH_VERSION must be an explicit Graph API version such as vXX.0.")
    base = "https://graph.instagram.com/" + version
    caption = (title + "\n\n" + description).strip()[:2200]
    created = http_json(
        base + "/" + urllib.parse.quote(user_id) + "/media",
        method="POST",
        token=token,
        form={"media_type": "REELS", "video_url": video_url,
              "caption": caption, "share_to_feed": "true"},
    )
    container_id = str(created.get("id") or "")
    if not container_id:
        raise RuntimeError("Instagram did not return a Reel container ID.")
    ready = False
    for attempt in range(40):
        query = urllib.parse.urlencode({"fields": "status_code,status", "access_token": token})
        state = http_json(base + "/" + urllib.parse.quote(container_id) + "?" + query)
        status = str(state.get("status_code") or "").upper()
        if status == "FINISHED":
            ready = True
            break
        if status in {"ERROR", "EXPIRED"}:
            raise RuntimeError("Instagram Reel processing failed: " + str(state.get("status") or status))
        print(f"INSTAGRAM_PROCESSING_WAIT: {status or 'IN_PROGRESS'} {attempt + 1}/40", flush=True)
        time.sleep(15)
    if not ready:
        raise RuntimeError("Instagram Reel processing timed out; container was not published.")
    published = http_json(
        base + "/" + urllib.parse.quote(user_id) + "/media_publish",
        method="POST",
        token=token,
        form={"creation_id": container_id},
    )
    media_id = str(published.get("id") or "")
    if not media_id:
        raise RuntimeError("Instagram did not confirm the published Reel ID.")
    return "published", "https://www.instagram.com/reel/" + media_id + "/"


def _upload_tiktok_file(upload_url: str, video_path: Path) -> None:
    size = video_path.stat().st_size
    chunk_size = 10 * 1024 * 1024
    chunks = max(1, math.ceil(size / chunk_size))
    with video_path.open("rb") as handle:
        for index in range(chunks):
            start = index * chunk_size
            length = min(chunk_size, size - start)
            handle.seek(start)
            block = handle.read(length)
            end = start + len(block) - 1
            headers = {
                "Content-Type": "video/mp4",
                "Content-Length": str(len(block)),
                "Content-Range": f"bytes {start}-{end}/{size}",
            }
            request = urllib.request.Request(upload_url, data=block, headers=headers, method="PUT")
            try:
                with urllib.request.urlopen(request, timeout=180) as response:
                    if response.status not in (200, 201, 206):
                        raise RuntimeError("TikTok chunk upload returned HTTP " + str(response.status))
            except urllib.error.HTTPError as exc:
                detail = exc.read().decode("utf-8", "replace")[:1200]
                raise RuntimeError(f"TikTok chunk upload failed (HTTP {exc.code}): {detail}") from exc


def upload_tiktok_direct(video_path: Path, title: str) -> tuple[str, str]:
    token = os.environ.get("TIKTOK_ACCESS_TOKEN", "").strip()
    if not token:
        return "not_configured", ""
    if not video_path.is_file() or video_path.stat().st_size <= 0:
        raise RuntimeError("TikTok direct post requires the rendered MP4.")
    info = http_json(
        "https://open.tiktokapis.com/v2/post/publish/creator_info/query/",
        method="POST",
        token=token,
        payload={},
    )
    creator = info.get("data") or {}
    options = [str(x) for x in (creator.get("privacy_level_options") or [])]
    requested = os.environ.get("TIKTOK_PRIVACY_LEVEL", "PUBLIC_TO_EVERYONE").strip()
    privacy = requested if requested in options else ""
    if not privacy:
        raise RuntimeError(
            "TikTok Direct Post cannot use the requested privacy level; "
            f"available options: {', '.join(options) or 'none'}"
        )
    size = video_path.stat().st_size
    chunk_size = 10 * 1024 * 1024
    chunks = max(1, math.ceil(size / chunk_size))
    init = http_json(
        "https://open.tiktokapis.com/v2/post/publish/video/init/",
        method="POST",
        token=token,
        payload={
            "post_info": {
                "title": title[:2200],
                "privacy_level": privacy,
                "disable_duet": False,
                "disable_comment": False,
                "disable_stitch": False,
            },
            "source_info": {
                "source": "FILE_UPLOAD",
                "video_size": size,
                "chunk_size": min(chunk_size, size),
                "total_chunk_count": chunks,
            },
        },
    )
    data = init.get("data") or {}
    upload_url = str(data.get("upload_url") or "")
    publish_id = str(data.get("publish_id") or "")
    if not upload_url or not publish_id:
        raise RuntimeError("TikTok Direct Post did not return upload_url/publish_id.")
    _upload_tiktok_file(upload_url, video_path)
    return "published", publish_id


def upload_tiktok_draft(video_path: Path) -> tuple[str, str]:
    token = os.environ.get("TIKTOK_ACCESS_TOKEN", "").strip()
    if not token:
        return "not_configured", ""
    if not video_path.is_file() or video_path.stat().st_size <= 0:
        raise RuntimeError("TikTok draft upload requires the rendered MP4.")
    size = video_path.stat().st_size
    chunk_size = 10 * 1024 * 1024
    chunks = max(1, math.ceil(size / chunk_size))
    init = http_json(
        "https://open.tiktokapis.com/v2/post/publish/inbox/video/init/",
        method="POST",
        token=token,
        payload={"source_info": {"source": "FILE_UPLOAD",
                                 "video_size": size,
                                 "chunk_size": min(chunk_size, size),
                                 "total_chunk_count": chunks}},
    )
    data = init.get("data") or {}
    upload_url = str(data.get("upload_url") or "")
    publish_id = str(data.get("publish_id") or "")
    if not upload_url or not publish_id or not upload_url.startswith("https://"):
        raise RuntimeError("TikTok did not return a valid inbox upload URL and publish ID.")
    _upload_tiktok_file(upload_url, video_path)
    return "draft_uploaded", publish_id

def main() -> int:
    video_url = os.environ.get("PUBLIC_VIDEO_URL", "").strip()
    video = Path(os.environ.get("VIDEO_PATH", "short.mp4"))
    title = os.environ.get("SHORT_TITLE", "GTA 6 Short").strip()
    description = os.environ.get("SHORT_DESCRIPTION", "").strip()
    results = {}
    errors = []
    for name, action in (
        ("instagram", lambda: publish_instagram(video_url, title, description)),
        ("tiktok", lambda: upload_tiktok_direct(video, title) if os.environ.get("TIKTOK_PUBLISH_MODE", "draft").strip().lower() == "direct" else upload_tiktok_draft(video)),
    ):
        try:
            status, link = action()
            results[name] = {"status": status, "url": link}
            out(name + "_status", status)
            out(name + "_url", link)
            print(name.upper() + "_STATUS=" + status, flush=True)
        except Exception as exc:
            detail = str(exc)[:1200]
            results[name] = {"status": "failed", "url": "", "error": detail}
            out(name + "_status", "failed")
            out(name + "_url", "")
            out(name + "_error", detail)
            errors.append(name + ": " + detail)
            print(name.upper() + "_FAILED: " + detail, file=sys.stderr, flush=True)
    out("social_results_json", json.dumps(results, separators=(",", ":")))
    # An optional destination must not undo a successful YouTube upload.
    if errors:
        print("OPTIONAL_SOCIAL_DESTINATION_ERRORS: " + " | ".join(errors), flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
