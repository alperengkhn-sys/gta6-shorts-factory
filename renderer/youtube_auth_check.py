#!/usr/bin/env python3
"""Verify YouTube OAuth refresh credentials without uploading or changing videos."""
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request


def request_json(url, *, data=None, headers=None):
    request = urllib.request.Request(
        url, data=data, headers=headers or {}, method="POST" if data else "GET"
    )
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            return json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        raise RuntimeError(f"Google API HTTP {exc.code}: {exc.read().decode('utf-8', 'replace')[:800]}") from None
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError):
        raise RuntimeError("Could not verify Google OAuth token permissions.") from None


def main():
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
        "https://oauth2.googleapis.com/token",
        data=body,
        headers={"Content-Type": "application/x-www-form-urlencoded"},
    )
    access_token = str(payload.get("access_token") or "")
    if not access_token:
        raise RuntimeError("Google returned no access token.")

    scopes = set(str(payload.get("scope") or "").split())
    if not scopes:
        info_url = "https://oauth2.googleapis.com/tokeninfo?" + urllib.parse.urlencode({
            "access_token": access_token
        })
        info = request_json(info_url)
        scopes = set(str(info.get("scope") or "").split())
    if not scopes:
        raise RuntimeError("Google accepted the refresh token, but granted scopes could not be verified.")

    upload_scope = "https://www.googleapis.com/auth/youtube.upload"
    read_scopes = {
        "https://www.googleapis.com/auth/youtube.readonly",
        "https://www.googleapis.com/auth/youtube.force-ssl",
        "https://www.googleapis.com/auth/youtube",
    }
    thumbnail_scopes = {
        upload_scope,
        "https://www.googleapis.com/auth/youtube.force-ssl",
        "https://www.googleapis.com/auth/youtube",
        "https://www.googleapis.com/auth/youtubepartner",
    }
    write_scopes = {
        "https://www.googleapis.com/auth/youtube.force-ssl",
        "https://www.googleapis.com/auth/youtube",
    }
    analytics_required = {
        "https://www.googleapis.com/auth/youtube.readonly",
        "https://www.googleapis.com/auth/yt-analytics.readonly",
    }

    if upload_scope not in scopes:
        raise RuntimeError("The refreshed token does not include the YouTube upload scope.")

    print("PASS: Google accepted the refresh token; YouTube upload scope is present.")
    print("SHORTS_THUMBNAIL_UPLOAD: " +
          ("available" if scopes & thumbnail_scopes else "missing_thumbnail_upload_scope"))
    print("SHORTS_PROCESSING_STATUS: " +
          ("available" if scopes & read_scopes else "fallback_120s_retry_until_accepted"))
    print("EXISTING_VIDEO_METADATA_UPDATE: " +
          ("available" if scopes & write_scopes else "not_requested_for_new_uploads"))
    missing_analytics = analytics_required - scopes
    print("CHANNEL_ANALYTICS: " +
          ("available" if not missing_analytics else
           "reauthorization_required:" + ",".join(sorted(missing_analytics))))
    print("No video was uploaded or modified. Token values are never printed.")


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print("YOUTUBE_OAUTH_CHECK_FAILED: " + str(exc), file=sys.stderr)
        sys.exit(1)
