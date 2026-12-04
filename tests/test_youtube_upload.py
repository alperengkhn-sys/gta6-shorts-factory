import contextlib
import json
import io
import os
import unittest
from unittest.mock import patch

from renderer import youtube_upload


class YouTubeUploadTests(unittest.TestCase):
    def test_missing_oauth_credentials_fail_instead_of_silently_skipping(self):
        env = {
            "YOUTUBE_CLIENT_ID": "",
            "YOUTUBE_CLIENT_SECRET": "",
            "YOUTUBE_REFRESH_TOKEN": "",
        }
        with patch.dict(os.environ, env, clear=False), patch.object(youtube_upload, "output") as output, contextlib.redirect_stderr(io.StringIO()):
            result = youtube_upload.main()
        self.assertEqual(result, 1)
        output.assert_any_call("upload_status", "failed")
        output.assert_any_call("thumbnail_status", "failed")

    def test_public_visibility_is_the_upload_default(self):
        source = open(youtube_upload.__file__, encoding="utf-8").read()
        self.assertIn('os.environ.get("SHORT_PRIVACY_STATUS", "public")', source)
        self.assertIn('"privacyStatus": privacy', source)

    def test_private_visibility_can_be_selected_for_age_review(self):
        source = open(youtube_upload.__file__, encoding="utf-8").read()
        self.assertIn('privacy = os.environ.get("SHORT_PRIVACY_STATUS", "public")', source)
        self.assertIn('if privacy not in ("public", "private", "unlisted")', source)


    def test_upload_only_token_defers_read_check_without_blocking_upload_path(self):
        with patch.object(youtube_upload, "request") as request, contextlib.redirect_stdout(io.StringIO()):
            result = youtube_upload.verify_target_channel(
                "access-token",
                {"https://www.googleapis.com/auth/youtube.upload"},
            )
        self.assertFalse(result["verified"])
        request.assert_not_called()

    def test_current_source_preflight_accepts_a_verified_small_creator(self):
        payload = {
            "ok": True,
            "source_revalidated": True,
            "broadcaster_id": "12345",
            "max_source_seconds": 80,
        }
        values = {
            "RENDER_WEBHOOK_SECRET": "secret",
            "RENDER_JOB_ID": "job-1",
            "RENDER_ATTEMPT": "2",
            "RENDER_SOURCE_URL": "https://clips.twitch.tv/ClipId",
            "RENDER_BROADCASTER_ID": "12345",
            "RENDER_MAX_SOURCE_SECONDS": "80",
        }
        with patch.dict(os.environ, values), patch.object(
            youtube_upload, "request",
            return_value=(200, {}, json.dumps(payload).encode("utf-8")),
        ) as request_call, contextlib.redirect_stdout(io.StringIO()):
            result = youtube_upload.verify_render_source_identity()
        self.assertTrue(result["source_revalidated"])
        request_call.assert_called_once()
        self.assertIn("/api/render/source-check", request_call.call_args.args[0])

    def test_current_source_preflight_fails_closed_for_unverified_source(self):
        payload = {"ok": False, "error": "Source is not a verified GTA VI small creator."}
        values = {
            "RENDER_WEBHOOK_SECRET": "secret",
            "RENDER_JOB_ID": "job-1",
            "RENDER_ATTEMPT": "2",
            "RENDER_SOURCE_URL": "https://clips.twitch.tv/ClipId",
            "RENDER_BROADCASTER_ID": "12345",
            "RENDER_MAX_SOURCE_SECONDS": "80",
        }
        with patch.dict(os.environ, values), patch.object(
            youtube_upload, "request",
            return_value=(403, {}, json.dumps(payload).encode("utf-8")),
        ):
            with self.assertRaisesRegex(RuntimeError, "RIGHTS_REVALIDATION_FAILED"):
                youtube_upload.verify_render_source_identity()

    def test_target_channel_check_accepts_only_vi_rush_channel(self):
        payload = {
            "items": [{
                "id": "UC_VIRUSH_CHANNEL_ID",
                "snippet": {"title": "VI RUSH", "customUrl": "@VIRUSHGTA6"},
            }]
        }
        with patch.object(
            youtube_upload,
            "request",
            return_value=(200, {}, json.dumps(payload).encode("utf-8")),
        ):
            channel = youtube_upload.verify_target_channel(
                "access-token",
                {
                    "https://www.googleapis.com/auth/youtube.upload",
                    "https://www.googleapis.com/auth/youtube.readonly",
                },
            )
        self.assertEqual(channel["id"], "UC_VIRUSH_CHANNEL_ID")
        self.assertEqual(channel["custom_url"], "VIRUSHGTA6")

    def test_target_channel_check_rejects_other_youtube_account(self):
        payload = {
            "items": [{
                "id": "UC_OTHER_CHANNEL",
                "snippet": {"title": "Other Channel", "customUrl": "@OtherChannel"},
            }]
        }
        with patch.object(
            youtube_upload,
            "request",
            return_value=(200, {}, json.dumps(payload).encode("utf-8")),
        ):
            with self.assertRaisesRegex(RuntimeError, "TARGET_CHANNEL_MISMATCH"):
                youtube_upload.verify_target_channel(
                    "access-token",
                    {
                        "https://www.googleapis.com/auth/youtube.upload",
                        "https://www.googleapis.com/auth/youtube.readonly",
                    },
                )


if __name__ == "__main__":
    unittest.main()
