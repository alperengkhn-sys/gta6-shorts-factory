#!/usr/bin/env python3
"""Optional Instagram Reels publisher for one rendered short.

TikTok API publishing is intentionally not included: this pipeline republishes
third-party Twitch clips and adds channel branding, which is incompatible with
TikTok's Content Sharing API guidelines for this workflow.
"""
from __future__ import annotations

import json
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


def main() -> int:
    video_url = os.environ.get("PUBLIC_VIDEO_URL", "").strip()
    video = Path(os.environ.get("VIDEO_PATH", "short.mp4"))
    title = os.environ.get("SHORT_TITLE", "GTA 6 Short").strip()
    description = os.environ.get("SHORT_DESCRIPTION", "").strip()
    results = {}
    errors = []
    for name, action in (
        ("instagram", lambda: publish_instagram(video_url, title, description)),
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
    # Keep the legacy callback field inactive; no TikTok API request is made.
    out("tiktok_status", "not_configured")
    out("tiktok_url", "")
    out("social_results_json", json.dumps(results, separators=(",", ":"))))
    # An optional destination must not undo a successful YouTube upload.
    if errors:
        print("OPTIONAL_SOCIAL_DESTINATION_ERRORS: " + " | ".join(errors), flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
