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
        }, clear=False):
            self.assertEqual(publishers.publish_instagram("https://example.com/v.mp4", "Title", ""), ("not_configured", ""))
            self.assertFalse(hasattr(publishers, "upload_tiktok_draft"))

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





if __name__ == "__main__":
    unittest.main()
