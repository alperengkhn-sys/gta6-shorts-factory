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



    def test_tiktok_public_direct_post_is_not_part_of_this_workflow(self):
        self.assertFalse(hasattr(publishers, "upload_tiktok_direct"))

    def test_tiktok_upload_confirms_inbox_delivery_after_chunk_transfer(self):
        class FakeResponse:
            status = 201
            def __enter__(self):
                return self
            def __exit__(self, *args):
                return False

        requests = []
        calls = []

        def fake_urlopen(req, timeout=0):
            requests.append(req)
            return FakeResponse()

        responses = [
            {"data": {"upload_url": "https://upload.example/t", "publish_id": "draft-1"}},
            {"data": {"status": "SEND_TO_USER_INBOX"}},
        ]

        def fake_http(url, **kwargs):
            calls.append((url, kwargs))
            return responses.pop(0)

        with tempfile.TemporaryDirectory() as temp:
            video = Path(temp) / "short.mp4"
            video.write_bytes(b"0123456789abcdef")
            with (
                patch.dict(os.environ, {"TIKTOK_ACCESS_TOKEN": "token"}, clear=False),
                patch.object(publishers, "http_json", side_effect=fake_http),
                patch.object(publishers.urllib.request, "urlopen", side_effect=fake_urlopen),
            ):
                status, publish_id = publishers.upload_tiktok_draft(video)

        self.assertEqual(status, "draft_uploaded")
        self.assertEqual(publish_id, "draft-1")
        self.assertEqual(len(requests), 1)
        self.assertEqual(requests[0].get_method(), "PUT")
        self.assertEqual(requests[0].get_header("Content-range"), "bytes 0-15/16")
        self.assertEqual(len(calls), 2)
        self.assertIn("/status/fetch/", calls[-1][0])

    def test_tiktok_processing_timeout_is_not_reported_as_delivered(self):
        class FakeResponse:
            status = 201
            def __enter__(self):
                return self
            def __exit__(self, *args):
                return False

        def fake_urlopen(req, timeout=0):
            return FakeResponse()

        def fake_http(url, **kwargs):
            if url.endswith("/inbox/video/init/"):
                return {"data": {"upload_url": "https://upload.example/t", "publish_id": "draft-pending"}}
            return {"data": {"status": "PROCESSING_UPLOAD"}}

        with tempfile.TemporaryDirectory() as temp:
            video = Path(temp) / "short.mp4"
            video.write_bytes(b"0123456789abcdef")
            with (
                patch.dict(os.environ, {"TIKTOK_ACCESS_TOKEN": "token"}, clear=False),
                patch.object(publishers, "http_json", side_effect=fake_http),
                patch.object(publishers.urllib.request, "urlopen", side_effect=fake_urlopen),
                patch.object(publishers.time, "sleep"),
            ):
                status, publish_id = publishers.upload_tiktok_draft(video)

        self.assertEqual(status, "processing")
        self.assertEqual(publish_id, "draft-pending")


if __name__ == "__main__":
    unittest.main()
