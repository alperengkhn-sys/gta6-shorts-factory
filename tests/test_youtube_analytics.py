import json
import tempfile
import unittest
from unittest.mock import patch
from pathlib import Path

from renderer.youtube_analytics import (
    build_video_report_params,
    make_video_rows,
    published_shorts,
    fetch_channel_uploads,
    published_marker_file_count,
)


class YouTubeAnalyticsTests(unittest.TestCase):
    def test_video_report_requires_known_short_ids(self):
        common = {
            "ids": "channel==MINE",
            "startDate": "2026-11-01",
            "endDate": "2026-11-27",
            "metrics": "views,likes",
        }
        self.assertIsNone(build_video_report_params(common, []))
        params = build_video_report_params(common, ["abc123", "def456"])
        self.assertEqual(params["dimensions"], "video")
        self.assertEqual(params["filters"], "video==abc123,def456")
        self.assertEqual(params["maxResults"], "200")

    def test_single_video_query_uses_filter_without_extra_dimension(self):
        common = {"ids": "channel==MINE", "metrics": "views"}
        params = build_video_report_params(common, ["oneVideo"])
        self.assertNotIn("dimensions", params)
        self.assertEqual(params["filters"], "video==oneVideo")

    def test_missing_report_rows_are_not_reported_as_zero_views(self):
        shorts = {"videoOne": "Test Short"}
        rows, missing = make_video_rows(shorts, {"columnHeaders": [], "rows": []})
        self.assertEqual(missing, 1)
        self.assertEqual(rows[0][2], "—")
        self.assertEqual(rows[0][-1], "No data row returned")

    def test_channel_upload_playlist_paginates_and_counts_actual_channel_uploads(self):
        from renderer import youtube_analytics

        page_one = {
            "items": [{
                "snippet": {
                    "title": "First Short",
                    "publishedAt": "2026-11-01T10:00:00Z",
                    "resourceId": {"videoId": "videoOne"},
                }
            }],
            "nextPageToken": "page-two",
        }
        page_two = {
            "items": [{
                "snippet": {
                    "title": "Second Short",
                    "publishedAt": "2026-11-02T10:00:00Z",
                    "resourceId": {"videoId": "videoTwo"},
                }
            }]
        }
        with patch.object(youtube_analytics, "request_json", side_effect=[page_one, page_two]) as request:
            uploads = fetch_channel_uploads("access-token", "uploads-playlist-id")
        self.assertEqual(set(uploads), {"videoOne", "videoTwo"})
        self.assertEqual(uploads["videoOne"]["title"], "First Short")
        self.assertEqual(request.call_count, 2)
        self.assertIn("pageToken=page-two", request.call_args_list[1].args[0])

    def test_marker_file_count_is_not_the_same_as_unique_video_ids(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "one.json").write_text("{}", encoding="utf-8")
            (root / "two.json").write_text("{}", encoding="utf-8")
            self.assertEqual(published_marker_file_count(root), 2)

    def test_marker_loader_extracts_watch_and_shorts_urls(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "one.json").write_text(json.dumps({
                "video_url": "https://www.youtube.com/watch?v=videoOne",
                "title": "Police chase",
            }), encoding="utf-8")
            (root / "two.json").write_text(json.dumps({
                "video_url": "https://www.youtube.com/shorts/videoTwo",
                "title": "Wild escape",
            }), encoding="utf-8")
            result = published_shorts(root)
        self.assertEqual(result, {"videoOne": "Police chase", "videoTwo": "Wild escape"})


if __name__ == "__main__":
    unittest.main()
