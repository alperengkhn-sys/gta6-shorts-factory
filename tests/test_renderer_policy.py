import os
import sys
import tempfile
import unittest
import wave
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "renderer"))
import render


class RendererPolicyTests(unittest.TestCase):
    def setUp(self):
        os.environ.pop("RENDER_TEST_MODE", None)
        os.environ["OFFLINE_MIN_SCORE"] = "68"

    def test_neural_voiceover_generator_is_connected(self):
        self.assertTrue(callable(render.generate_voiceover))
        self.assertTrue(callable(render.generate_original_soundtrack))

    def test_renderer_supports_burned_caption_filter(self):
        self.assertIn("subtitle_path", render.video_filter.__code__.co_varnames)
        graph, _ = render.video_filter(45, [], subtitle_path="captions.srt")
        self.assertIn("subtitles=", graph)

    def test_opening_hook_font_size_fits_long_text(self):
        short = render.fit_hook_font_size("Police chase")
        long = render.fit_hook_font_size("A police chase through Vice City ends in a spectacular crash")
        self.assertGreater(short, long)
        self.assertGreaterEqual(long, 30)
        self.assertLessEqual(long, 58)

    def test_cover_title_wraps_instead_of_extending_past_the_frame(self):
        title = "Police Chase Ends in a Huge Crash on Vice City Streets | GTA 6"
        lines = render.wrap_cover_lines(title, max_chars=24, max_lines=3)
        self.assertLessEqual(len(lines), 3)
        self.assertTrue(all(len(line) <= 24 for line in lines))
        self.assertIn("Police", " ".join(lines))
        self.assertIn("GTA", " ".join(lines))

    def test_low_visual_activity_is_rejected(self):
        metrics = {
            "scene_change_count": 2, "silence_ratio": 0.1, "mean_volume_db": -20,
            "frame_motion_mean": 0.2, "active_motion_ratio": 0.05, "max_static_seconds": 12.0
        }
        with tempfile.TemporaryDirectory() as work:
            with self.assertRaisesRegex(RuntimeError, "actual gameplay movement"):
                render.vision_review("unused.mp4", Path(work), metrics, "GTA VI")

    def test_low_editorial_score_is_rejected_instead_of_published(self):
        metrics = {
            "scene_change_count": 0, "silence_ratio": 0.2, "mean_volume_db": -30,
            "frame_motion_mean": 2.0, "active_motion_ratio": 0.13, "max_static_seconds": 7.0
        }
        with self.assertRaisesRegex(RuntimeError, "Offline quality rules rejected"):
            render.vision_review("unused.mp4", Path(tempfile.gettempdir()), metrics, "GTA 6 walking slowly")

    def test_long_silence_is_softened_when_gameplay_motion_is_usable(self):
        metrics = {
            "scene_change_count": 8, "silence_ratio": 0.7, "mean_volume_db": -20,
            "frame_motion_mean": 3.4, "active_motion_ratio": 0.55, "max_static_seconds": 2.0
        }
        with tempfile.TemporaryDirectory() as work:
            review = render.vision_review("unused.mp4", Path(work), metrics, "GTA 6 explosive police chase")
        self.assertTrue(review["status"] == "passed")
        self.assertTrue(any("quiet portions detected" in reason for reason in review["reasons"]))

    def test_static_loading_screen_is_rejected(self):
        metrics = {
            "scene_change_count": 8, "silence_ratio": 0.1, "mean_volume_db": -20,
            "frame_motion_mean": 0.0, "active_motion_ratio": 0.0, "max_static_seconds": 30.0
        }
        with tempfile.TemporaryDirectory() as work:
            with self.assertRaisesRegex(RuntimeError, "actual gameplay movement"):
                render.vision_review("unused.mp4", Path(work), metrics, "GTA VI")

    def test_long_static_broadcast_segment_is_softened_when_overall_motion_is_good(self):
        metrics = {
            "scene_change_count": 8, "silence_ratio": 0.1, "mean_volume_db": -20,
            "frame_motion_mean": 3.2, "active_motion_ratio": 0.55, "max_static_seconds": 9.0
        }
        with tempfile.TemporaryDirectory() as work:
            review = render.vision_review("unused.mp4", Path(work), metrics, "GTA 6 gameplay police chase")
        self.assertEqual(review["status"], "passed")
        self.assertTrue(any("retained because overall gameplay movement" in reason for reason in review["reasons"]))

    def test_frame_motion_summary_distinguishes_active_gameplay(self):
        summary = render.summarize_frame_motion([0.0, 0.0, 4.0, 5.0, 3.5, 4.2, 0.0, 3.0], 4.0)
        self.assertGreaterEqual(summary["active_motion_ratio"], 0.5)
        self.assertEqual(summary["max_static_seconds"], 1.0)

    def test_highlight_selector_prefers_the_visually_active_window(self):
        samples = []
        for index in range(1, 161):
            timestamp = index / 2.0
            value = 0.4 if timestamp <= 80 else 5.0
            samples.append((timestamp, value))
        start, duration, score = render.select_highlight_window(
            160, [(0, 80)], [5, 15, 25, 35, 45, 55, 65, 75],
            window=80, stride=10, motion_samples=samples,
        )
        self.assertEqual(start, 80.0)
        self.assertEqual(duration, 80.0)
        self.assertGreaterEqual(score, 70.0)

    def test_highlight_selector_has_safe_fallback_without_motion_samples(self):
        start, duration, score = render.select_highlight_window(
            160, [(0, 40)], [90, 100, 110, 120], window=80, stride=10,
        )
        self.assertEqual(start, 50.0)
        self.assertEqual(duration, 80.0)
        self.assertGreater(score, 0.0)

    def test_source_shorter_than_25_seconds_is_rejected(self):
        with self.assertRaisesRegex(RuntimeError, "25 seconds"):
            render.validate_source_quality(24.9, {"width": 1920, "height": 1080, "fps": 60})

    def test_source_below_720p_is_rejected(self):
        with self.assertRaisesRegex(RuntimeError, "720p"):
            render.validate_source_quality(50, {"width": 1280, "height": 540, "fps": 60})

    def test_source_below_30fps_is_rejected(self):
        with self.assertRaisesRegex(RuntimeError, "30 fps"):
            render.validate_source_quality(50, {"width": 1920, "height": 1080, "fps": 25})

    def test_hd_80_second_source_passes(self):
        result = render.validate_source_quality(80, {"width": 1920, "height": 1080, "fps": 60})
        self.assertTrue(result["source_quality_passed"])

    def test_original_brand_sting_is_exactly_four_seconds(self):
        with tempfile.TemporaryDirectory() as work:
            audio_path = render.create_brand_sting(Path(work), duration=4.0)
            with wave.open(str(audio_path), "rb") as audio:
                self.assertEqual(audio.getnframes() / audio.getframerate(), 4.0)
                self.assertEqual(audio.getnchannels(), 2)


if __name__ == "__main__":
    unittest.main()
