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
    fetch_video_statistics,
    build_data_api_fallback_report,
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

    def test_channel_lookup_includes_current_subscriber_count(self):
        from renderer import youtube_analytics

        payload = {
            "items": [{
                "id": "UCtest",
                "snippet": {"title": "VI RUSH", "customUrl": "@VIRUSHGTA6"},
                "contentDetails": {"relatedPlaylists": {"uploads": "uploads123"}},
                "statistics": {
                    "subscriberCount": "7", "hiddenSubscriberCount": False,
                    "viewCount": "237", "videoCount": "103"
                },
            }]
        }
        with patch.object(youtube_analytics, "request_json", return_value=payload):
            channels = youtube_analytics.fetch_authorized_channels("access-token")
        self.assertEqual(channels[0]["subscriber_count"], "7")
        self.assertEqual(channels[0]["channel_view_count"], "237")
        self.assertEqual(youtube_analytics.format_channel_count("7"), "7")
        self.assertEqual(
            youtube_analytics.format_channel_count(None, hidden=True),
            "Hidden by channel owner"
        )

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

    def test_data_api_statistics_fallback_reads_current_video_counters(self):
        from renderer import youtube_analytics

        payload = {
            "items": [{
                "id": "videoOne",
                "snippet": {"title": "A Short", "publishedAt": "2026-12-01T12:00:00Z"},
                "statistics": {"viewCount": "1234", "likeCount": "45", "commentCount": "6"},
            }]
        }
        with patch.object(youtube_analytics, "request_json", return_value=payload) as request:
            result = fetch_video_statistics("access-token", ["videoOne"])
        self.assertEqual(result["videoOne"]["views"], 1234)
        self.assertEqual(result["videoOne"]["likes"], 45)
        self.assertEqual(result["videoOne"]["comments"], 6)
        self.assertIn("part=snippet%2Cstatistics", request.call_args.args[0])

    def test_fallback_report_does_not_treat_missing_statistics_as_zero(self):
        report = build_data_api_fallback_report(
            channel={"id": "channelOne", "title": "VI RUSH"},
            channel_uploads={"videoOne": {"title": "Short One", "published_at": ""}},
            matched_shorts={"videoOne": "Short One", "videoTwo": "Short Two"},
            statistics={
                "videoOne": {"title": "Short One", "views": 1234, "likes": 45, "comments": 6}
            },
            marker_file_count=2,
            marker_ids_missing_from_channel=["videoThree"],
            analytics_error=RuntimeError("SERVICE_DISABLED"),
        )
        self.assertIn("Current total views across available videos:** 1,234", report)
        self.assertIn("Not available", report)
        self.assertIn("SERVICE_DISABLED", report)
        self.assertIn("Retention, engaged views, watch time", report)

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
