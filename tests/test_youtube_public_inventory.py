import json
import tempfile
import unittest
from pathlib import Path

from renderer.youtube_public_inventory import (
    build_report,
    load_factory_markers,
    merge_public_entries,
    video_id_from_url,
)


class PublicYouTubeInventoryTests(unittest.TestCase):
    def test_video_id_parser_supports_watch_shorts_and_short_urls(self):
        self.assertEqual(video_id_from_url("https://www.youtube.com/watch?v=abc123"), "abc123")
        self.assertEqual(video_id_from_url("https://www.youtube.com/shorts/def456"), "def456")
        self.assertEqual(video_id_from_url("https://youtu.be/ghi789"), "ghi789")
        self.assertEqual(video_id_from_url("https://example.com/video/ghi789"), "")

    def test_merge_deduplicates_video_listed_in_shorts_and_videos_tabs(self):
        merged = merge_public_entries(
            [{"id": "abc123", "title": "One short"}],
            [
                {"id": "abc123", "title": "One short"},
                {"id": "def456", "title": "One long video"},
            ],
        )
        self.assertEqual(set(merged), {"abc123", "def456"})
        self.assertEqual(merged["abc123"]["tabs"], ["Shorts", "Videos"])

    def test_factory_marker_loader_counts_files_and_unique_video_ids_separately(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "one.json").write_text(json.dumps({
                "video_url": "https://www.youtube.com/watch?v=abc123",
                "title": "Short A",
            }), encoding="utf-8")
            (root / "two.json").write_text(json.dumps({
                "video_url": "https://www.youtube.com/shorts/def456",
                "title": "Short B",
            }), encoding="utf-8")
            count, markers = load_factory_markers(root)
        self.assertEqual(count, 2)
        self.assertEqual(set(markers), {"abc123", "def456"})

    def test_report_never_calls_marker_files_the_channel_video_count(self):
        report = build_report(
            {"Shorts": [{"id": "abc123", "title": "Visible Short"}], "Videos": []},
            {},
            108,
            {"def456": "Marker only"},
        )
        self.assertIn("Unique public video IDs across both tabs: **1**", report)
        self.assertIn("GitHub factory marker files: **108**", report)
        self.assertIn("Marker IDs not visible in public channel tabs: **1**", report)
        self.assertIn("not treated as channel videos", report)
        self.assertIn("No separate Videos tab is exposed", report)


    def test_report_distinguishes_public_zero_views_from_unavailable_counts(self):
        entries = {
            "Shorts": [
                {"id": "abc123", "title": "Has views"},
                {"id": "def456", "title": "No views"},
                {"id": "ghi789", "title": "Unknown"},
            ],
            "Videos": [],
        }
        metrics = {
            "abc123": {"view_count": 12, "title": "Has views", "error": ""},
            "def456": {"view_count": 0, "title": "No views", "error": ""},
            "ghi789": {"view_count": None, "title": "Unknown", "error": "unavailable"},
        }
        report = build_report(entries, {}, 3, {}, metrics)
        self.assertIn("Videos with readable public view counts: **2 / 3**", report)
        self.assertIn("Total public views across readable videos: **12**", report)
        self.assertIn("Videos showing 0 public views: **1**", report)
        self.assertIn("Videos with unavailable public view counts: **1**", report)
        self.assertIn("| No views | def456 |  | Shorts | 0 |", report)
        self.assertIn("| Unknown | ghi789 |  | Shorts | Not available |", report)

if __name__ == "__main__":
    unittest.main()
