#!/usr/bin/env python3
"""Offline Kokoro neural narration, timed sentence captions, and original VI RUSH music bed."""
from __future__ import annotations

import hashlib
import re
import urllib.request
from pathlib import Path
from textwrap import wrap

MODEL_URL = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.1/kokoro-v1.0.int8.onnx"
VOICE_URL = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.1/voices-v1.0.bin"
MODEL_SHA256 = "ae315a79b623f244700e4afb9246c46a26066782e049ba174bf3ba433970ee9c"
VOICE_SHA256 = "bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d"


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _download_checked(url: str, destination: Path, expected_sha256: str) -> None:
    destination.parent.mkdir(parents=True, exist_ok=True)
    if destination.is_file() and sha256_file(destination) == expected_sha256:
        return
    temporary = destination.with_suffix(destination.suffix + ".part")
    request = urllib.request.Request(url, headers={"User-Agent": "VI-RUSH-Factory/8.0"})
    try:
        with urllib.request.urlopen(request, timeout=180) as response, temporary.open("wb") as handle:
            while True:
                block = response.read(1024 * 1024)
                if not block:
                    break
                handle.write(block)
        actual = sha256_file(temporary)
        if actual != expected_sha256:
            raise RuntimeError(f"Kokoro asset checksum mismatch for {destination.name}: {actual}")
        temporary.replace(destination)
    finally:
        temporary.unlink(missing_ok=True)


def ensure_kokoro_assets(model_dir: str | Path) -> tuple[Path, Path]:
    root = Path(model_dir)
    model = root / "kokoro-v1.0.int8.onnx"
    voices = root / "voices-v1.0.bin"
    _download_checked(MODEL_URL, model, MODEL_SHA256)
    _download_checked(VOICE_URL, voices, VOICE_SHA256)
    return model, voices


def split_sentences(text: str) -> list[str]:
    clean_text = re.sub(r"\s+", " ", str(text or "")).strip()
    if not clean_text:
        return []
    chunks = re.split(r"(?<=[.!?])\s+", clean_text)
    result: list[str] = []
    for chunk in chunks:
        chunk = chunk.strip()
        if not chunk:
            continue
        # Keep each TTS request comfortably inside the model's context window.
        words = chunk.split()
        while len(words) > 24:
            result.append(" ".join(words[:20]).rstrip(",;:") + ",")
            words = words[20:]
        if words:
            result.append(" ".join(words))
    return result


def wrap_caption(text: str, width: int = 38, max_lines: int = 2) -> str:
    lines = wrap(str(text).strip(), width=width, break_long_words=False, break_on_hyphens=False)
    if not lines:
        return ""
    if len(lines) > max_lines:
        lines = lines[:max_lines]
        if len(lines[-1]) > width - 1:
            lines[-1] = lines[-1][: width - 1].rstrip()
        lines[-1] = lines[-1].rstrip(" ,.;:") + "…"
    return "\\N".join(lines)


def srt_timestamp(seconds: float) -> str:
    millis = max(0, int(round(float(seconds) * 1000)))
    hours, remainder = divmod(millis, 3_600_000)
    minutes, remainder = divmod(remainder, 60_000)
    secs, milliseconds = divmod(remainder, 1000)
    return f"{hours:02d}:{minutes:02d}:{secs:02d},{milliseconds:03d}"


def write_srt(cues: list[tuple[float, float, str]], path: str | Path) -> Path:
    destination = Path(path)
    blocks = []
    for index, (start, end, text) in enumerate(cues, start=1):
        if end <= start or not text.strip():
            continue
        blocks.append(
            f"{index}\n{srt_timestamp(start)} --> {srt_timestamp(end)}\n{wrap_caption(text)}"
        )
    if not blocks:
        raise RuntimeError("Timed captions were not created; refusing to render without subtitles.")
    destination.write_text("\n\n".join(blocks) + "\n", encoding="utf-8")
    return destination


def generate_voiceover(
    narration_text: str,
    audio_path: str | Path,
    subtitle_path: str | Path,
    model_dir: str | Path,
    voice: str = "am_adam",
    speed: float = 1.04,
) -> dict:
    text = re.sub(r"\s+", " ", str(narration_text or "")).strip()
    if len(text.split()) < 12:
        raise RuntimeError("AI narration text is missing or too short (minimum 12 words).")
    sentences = split_sentences(text)
    if not sentences:
        raise RuntimeError("AI narration text is empty.")

    import numpy as np
    import soundfile as sf
    from kokoro_onnx import Kokoro

    model_path, voices_path = ensure_kokoro_assets(model_dir)
    tts = Kokoro(str(model_path), str(voices_path))
    if not getattr(tts, "has_timings", False):
        raise RuntimeError("Installed Kokoro model does not expose speech timings; captions cannot be synchronized.")

    parts = []
    cues: list[tuple[float, float, str]] = []
    sample_rate: int | None = None
    cursor = 0
    gap_seconds = 0.14
    for sentence in sentences:
        audio, rate, _timings = tts.create_timed(
            sentence,
            voice=voice,
            speed=speed,
            lang="en-us",
            sentence_pause=0.0,
            clause_pause=0.05,
        )
        audio = np.asarray(audio, dtype=np.float32).reshape(-1)
        if audio.size == 0 or not np.isfinite(audio).all():
            raise RuntimeError("Kokoro returned an empty or invalid narration segment.")
        if sample_rate is not None and rate != sample_rate:
            raise RuntimeError("Kokoro returned inconsistent narration sample rates.")
        sample_rate = int(rate)
        start = cursor / sample_rate
        parts.append(audio)
        cursor += audio.size
        end = cursor / sample_rate
        cues.append((start, max(start + 0.15, end), sentence))
        silence_samples = int(gap_seconds * sample_rate)
        if silence_samples:
            parts.append(np.zeros(silence_samples, dtype=np.float32))
            cursor += silence_samples

    combined = np.concatenate(parts)
    audio_destination = Path(audio_path)
    audio_destination.parent.mkdir(parents=True, exist_ok=True)
    sf.write(str(audio_destination), combined, sample_rate, subtype="PCM_16")
    write_srt(cues, subtitle_path)
    return {
        "audio_path": str(audio_destination),
        "subtitle_path": str(subtitle_path),
        "voice": voice,
        "model": "Kokoro-82M INT8 (local ONNX)",
        "sample_rate": sample_rate,
        "duration_seconds": round(len(combined) / sample_rate, 3),
        "caption_count": len(cues),
        "word_count": len(text.split()),
    }


def generate_original_soundtrack(
    output_path: str | Path,
    duration_seconds: float,
    seed_text: str = "",
    sample_rate: int = 22050,
) -> dict:
    """Synthesize an original, sample-free ambient electronic bed; it uses no third-party audio."""
    import numpy as np
    import soundfile as sf

    duration = max(1.0, min(180.0, float(duration_seconds)))
    seed = int(hashlib.sha256(str(seed_text).encode("utf-8")).hexdigest()[:8], 16)
    key_shift = (seed % 5) - 2
    # Original four-bar progression in A-minor-derived voicings, shifted per video.
    chords = [
        (110.00, 164.81, 220.00),
        (87.31, 130.81, 174.61),
        (98.00, 146.83, 196.00),
        (82.41, 123.47, 164.81),
    ]
    semitone = 2 ** (key_shift / 12.0)
    total = int(duration * sample_rate)
    block_size = sample_rate * 5
    chunks = []
    rng = np.random.default_rng(seed)
    for offset in range(0, total, block_size):
        count = min(block_size, total - offset)
        t = (np.arange(count, dtype=np.float32) + offset) / sample_rate
        local_bar = np.floor(t / 4.0).astype(np.int32) % len(chords)
        pad = np.zeros(count, dtype=np.float32)
        for chord_index, chord in enumerate(chords):
            mask = local_bar == chord_index
            if not np.any(mask):
                continue
            local_t = t[mask]
            envelope = 0.68 + 0.18 * np.sin(2 * np.pi * local_t / 8.0)
            for note_index, frequency in enumerate(chord):
                detune = 1.0 + (note_index - 1) * 0.0015
                pad[mask] += (
                    np.sin(2 * np.pi * frequency * semitone * detune * local_t)
                    * envelope
                    * (0.022 if note_index == 0 else 0.014)
                )
        # A gentle eighth-note pulse and short high-register plucks provide rhythm.
        beat_phase = np.mod(t, 0.5)
        pulse_env = np.exp(-beat_phase * 11.0)
        bass = 0.027 * np.sin(2 * np.pi * (55.0 * semitone) * t) * pulse_env
        pluck_env = np.exp(-beat_phase * 16.0)
        pluck_freq = np.where((np.floor(t / 0.5).astype(np.int32) % 4) == 2, 659.25, 523.25) * semitone
        pluck = 0.012 * np.sin(2 * np.pi * pluck_freq * t) * pluck_env
        # Light noise hats only on off-beats; low enough to stay behind speech and gameplay.
        beat_slot = np.floor(t / 0.5).astype(np.int32)
        hat = rng.normal(0.0, 0.0015, count).astype(np.float32)
        hat *= ((beat_slot % 2) == 1) & (beat_phase < 0.045)
        fade_in = np.minimum(1.0, t / 1.2)
        fade_out = np.minimum(1.0, (duration - t) / 1.5)
        mono = (pad + bass + pluck + hat) * fade_in * np.maximum(0.0, fade_out)
        mono = np.clip(mono, -0.12, 0.12)
        stereo = np.column_stack((mono * 0.96, mono))
        chunks.append(stereo.astype(np.float32))
    audio = np.concatenate(chunks, axis=0)
    destination = Path(output_path)
    destination.parent.mkdir(parents=True, exist_ok=True)
    sf.write(str(destination), audio, sample_rate, subtype="PCM_16")
    return {
        "path": str(destination),
        "duration_seconds": round(len(audio) / sample_rate, 3),
        "sample_rate": sample_rate,
        "license": "Original algorithmically synthesized VI RUSH soundtrack; no third-party samples.",
    }


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--text", required=True)
    parser.add_argument("--audio", default="voiceover.wav")
    parser.add_argument("--subtitles", default="voiceover.srt")
    parser.add_argument("--model-dir", default="renderer/models")
    parser.add_argument("--voice", default="am_adam")
    args = parser.parse_args()
    result = generate_voiceover(
        args.text, args.audio, args.subtitles, args.model_dir, voice=args.voice
    )
    print(result)
