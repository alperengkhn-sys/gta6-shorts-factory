from __future__ import annotations

import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "renderer"))
import platform_publishers as publishers


class PlatformPublisherTests(unittest.TestCase):
    def test_missing_credentials_skip_optional_destinations(self):
        with patch.dict(os.environ, {
            "INSTAGRAM_ACCESS_TOKEN": "",
            "INSTAGRAM_USER_ID": "",
            "META_GRAPH_VERSION": "",
            "TIKTOK_ACCESS_TOKEN": "",
        }, clear=False):
            self.assertEqual(publishers.publish_instagram("https://example.com/v.mp4", "Title", ""), ("not_configured", ""))
            self.assertEqual(publishers.upload_tiktok_draft(Path("missing.mp4")), ("not_configured", ""))

    def test_instagram_reel_container_is_published_after_processing(self):
        responses = [
            {"id": "container-1"},
            {"status_code": "FINISHED", "status": "Finished"},
            {"id": "reel-1"},
        ]
        calls = []

        def fake_http(url, **kwargs):
            calls.append((url, kwargs))
            return responses.pop(0)

        env = {
            "INSTAGRAM_ACCESS_TOKEN": "token",
            "INSTAGRAM_USER_ID": "123",
            "META_GRAPH_VERSION": "v99.0",
        }
        with patch.dict(os.environ, env, clear=False), patch.object(publishers, "http_json", side_effect=fake_http), patch.object(publishers.time, "sleep"):
            status, link = publishers.publish_instagram("https://example.com/video.mp4", "Title", "Caption")

        self.assertEqual(status, "published")
        self.assertEqual(link, "https://www.instagram.com/reel/reel-1/")
        self.assertEqual(len(calls), 3)
        self.assertIn("/media_publish", calls[-1][0])

    def test_tiktok_direct_post_uses_creator_privacy_and_uploads_file(self):
        class FakeResponse:
            status = 201
            def __enter__(self):
                return self
            def __exit__(self, *args):
                return False

        requests = []

        def fake_urlopen(req, timeout=0):
            requests.append(req)
            return FakeResponse()

        responses = [
            {"data": {"privacy_level_options": ["PUBLIC_TO_EVERYONE", "SELF_ONLY"]}},
            {"data": {"upload_url": "https://upload.example/direct", "publish_id": "pub-1"}},
        ]

        def fake_http(*args, **kwargs):
            return responses.pop(0)

        with tempfile.TemporaryDirectory() as temp:
            video = Path(temp) / "short.mp4"
            video.write_bytes(b"0123456789abcdef")
            with patch.dict(os.environ, {
                "TIKTOK_ACCESS_TOKEN": "token",
                "TIKTOK_PRIVACY_LEVEL": "PUBLIC_TO_EVERYONE",
            }, clear=False), \
                 patch.object(publishers, "http_json", side_effect=fake_http), \
                 patch.object(publishers.urllib.request, "urlopen", side_effect=fake_urlopen):
                status, publish_id = publishers.upload_tiktok_direct(video, "Title")

        self.assertEqual(status, "published")
        self.assertEqual(publish_id, "pub-1")
        self.assertEqual(len(requests), 1)
        self.assertEqual(requests[0].get_method(), "PUT")

    def test_tiktok_upload_sends_chunks_to_inbox_draft(self):
        class FakeResponse:
            status = 201
            def __enter__(self):
                return self
            def __exit__(self, *args):
                return False

        requests = []

        def fake_urlopen(req, timeout=0):
            requests.append(req)
            return FakeResponse()

        with tempfile.TemporaryDirectory() as temp:
            video = Path(temp) / "short.mp4"
            video.write_bytes(b"0123456789abcdef")
            with patch.dict(os.environ, {"TIKTOK_ACCESS_TOKEN": "token"}, clear=False), \
                 patch.object(publishers, "http_json", return_value={"data": {"upload_url": "https://upload.example/t", "publish_id": "draft-1"}}), \
                 patch.object(publishers.urllib.request, "urlopen", side_effect=fake_urlopen):
                status, publish_id = publishers.upload_tiktok_draft(video)

        self.assertEqual(status, "draft_uploaded")
        self.assertEqual(publish_id, "draft-1")
        self.assertEqual(len(requests), 1)
        self.assertEqual(requests[0].get_method(), "PUT")
        self.assertEqual(requests[0].get_header("Content-range"), "bytes 0-15/16")


if __name__ == "__main__":
    unittest.main()
