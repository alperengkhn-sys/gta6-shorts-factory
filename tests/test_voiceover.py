import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

import soundfile as sf

from renderer.voiceover import (
    generate_original_soundtrack,
    split_sentences,
    srt_timestamp,
    wrap_caption,
    write_srt,
)


class VoiceoverUtilityTests(unittest.TestCase):
    def test_split_sentences_keeps_short_sentences(self):
        self.assertEqual(
            split_sentences("Watch the chase. Notice the turn! What happens next?"),
            ["Watch the chase.", "Notice the turn!", "What happens next?"],
        )

    def test_caption_wrap_limits_lines_and_preserves_words(self):
        caption = wrap_caption("This is a longer GTA six commentary caption for the viewer")
        self.assertLessEqual(len(caption.splitlines()), 2)
        self.assertIn("commentary", caption)

    def test_srt_uses_millisecond_timestamps(self):
        with TemporaryDirectory() as directory:
            path = Path(directory) / "captions.srt"
            write_srt([(0.125, 2.5, "A synchronized caption.")], path)
            text = path.read_text(encoding="utf-8")
        self.assertIn("00:00:00,125 --> 00:00:02,500", text)
        self.assertIn("A synchronized caption.", text)
        self.assertEqual(srt_timestamp(61.007), "00:01:01,007")

    def test_original_soundtrack_is_generated_without_external_assets(self):
        with TemporaryDirectory() as directory:
            path = Path(directory) / "original-bed.wav"
            report = generate_original_soundtrack(path, 2.0, "unique test seed")
            audio, sample_rate = sf.read(path)
            self.assertTrue(path.is_file())
            self.assertEqual(sample_rate, 22050)
            self.assertEqual(audio.shape[1], 2)
            self.assertGreater(len(audio), 40000)
            self.assertGreater(float(abs(audio).max()), 0.001)
            self.assertIn("no third-party samples", report["license"].lower())


if __name__ == "__main__":
    unittest.main()
