#!/usr/bin/env python3
"""Vertical Shorts renderer with silence trimming, original audio, branding overlays and unique covers."""
import argparse, json, math, os, shutil, struct, subprocess, sys, tempfile, wave
from pathlib import Path
try:
    from .visual_quality import inspect_visual_quality, compute_content_fingerprint, find_published_duplicate, select_sharp_frame_time
except ImportError:
    from visual_quality import inspect_visual_quality, compute_content_fingerprint, find_published_duplicate, select_sharp_frame_time
from urllib.parse import urlsplit
from PIL import Image, ImageDraw, ImageFont
import urllib.request
try:
    from .voiceover import generate_voiceover, generate_original_soundtrack
except ImportError:
    from voiceover import generate_voiceover, generate_original_soundtrack

ACTION_TERMS = (
    "police chase", "car chase", "chase", "explosion", "shootout",
    "gunfight", "combat", "crash", "drift", "stunt", "escape",
    "robbery", "heist", "pursuit", "wanted", "cops", "mission",
    "rocket", "shooting", "ragdoll", "npc reaction", "glitch",
    "easter egg", "hidden detail", "race", "road rage"
)

def run(cmd, timeout=300):
    try:
        p=subprocess.run(cmd,text=True,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,
                         stdin=subprocess.DEVNULL,timeout=timeout)
    except subprocess.TimeoutExpired as e:
        output=e.stdout or ""
        if isinstance(output,bytes): output=output.decode("utf-8","replace")
        raise RuntimeError(f"Command timed out after {timeout} seconds: {cmd[0]}\n{output[-5000:]}") from e
    if p.returncode: raise RuntimeError(p.stdout[-5000:])
    return p.stdout


def build_twitch_download_command(source_url, destination):
    """Use FFmpeg for Twitch HLS; yt-dlp's native HLS path can truncate audio."""
    return [
        "yt-dlp", "--no-playlist",
        "--socket-timeout", "20", "--retries", "2",
        "--fragment-retries", "2", "--extractor-retries", "2",
        "-f", "bv*+ba/b",
        "--downloader", "m3u8:ffmpeg",
        "--downloader-args", "ffmpeg_i:-analyzeduration 20000000 -probesize 50000000",
        "--merge-output-format", "mp4",
        "-o", str(destination), source_url
    ]


def download_direct_twitch_mp4(download_url, destination):
    """Download only the temporary MP4 URL returned by Twitch's Clips Downloads API."""
    parsed = urlsplit(str(download_url or "").strip())
    if (parsed.scheme != "https" or not parsed.hostname
            or parsed.username or parsed.password or parsed.fragment):
        raise RuntimeError("A secure direct Twitch MP4 download URL is required.")
    if parsed.hostname.lower().rstrip(".") in {"twitch.tv", "www.twitch.tv", "clips.twitch.tv"}:
        raise RuntimeError("A Twitch clip page is not a direct MP4 download URL.")
    request = urllib.request.Request(
        str(download_url),
        headers={"User-Agent": "VI-RUSH-Shorts-Factory/1.0", "Accept": "video/mp4,video/*,application/octet-stream"},
    )
    total = 0
    limit = 500 * 1024 * 1024
    target = Path(destination)
    try:
        with urllib.request.urlopen(request, timeout=180) as response:
            final_url = urlsplit(response.geturl())
            if final_url.scheme != "https" or not final_url.hostname:
                raise RuntimeError("Twitch download redirected to a non-HTTPS destination.")
            content_type = str(response.headers.get("Content-Type", "")).lower()
            if "text/html" in content_type or "application/json" in content_type:
                raise RuntimeError("Twitch download endpoint returned a web page instead of MP4 bytes.")
            declared = response.headers.get("Content-Length")
            if declared and int(declared) > limit:
                raise RuntimeError("Twitch MP4 exceeds the 500 MB safety limit.")
            with target.open("wb") as output:
                while True:
                    chunk = response.read(1024 * 1024)
                    if not chunk:
                        break
                    total += len(chunk)
                    if total > limit:
                        raise RuntimeError("Twitch MP4 exceeded the 500 MB safety limit.")
                    output.write(chunk)
    except (OSError, ValueError) as exc:
        target.unlink(missing_ok=True)
        raise RuntimeError("Twitch API direct MP4 download failed: " + str(exc)[:500]) from exc
    if total == 0:
        target.unlink(missing_ok=True)
        raise RuntimeError("Twitch API returned an empty MP4 download.")
    return total

 
def download_public_twitch_clip(source_url, destination):
    """Download a public Twitch clip page without account cookies or editor access."""
    if not validate_source_url(source_url):
        raise RuntimeError("Only an existing public HTTPS Twitch clip page can use the public downloader.")
    target = Path(destination)
    target.unlink(missing_ok=True)
    run(build_twitch_download_command(source_url, target), timeout=180)
    if not target.is_file() or target.stat().st_size == 0:
        target.unlink(missing_ok=True)
        raise RuntimeError("Public Twitch clip downloader returned no MP4 file.")
    size = target.stat().st_size
    if size > 500 * 1024 * 1024:
        target.unlink(missing_ok=True)
        raise RuntimeError("Public Twitch clip exceeds the 500 MB safety limit.")
    return size


def check_audio_coverage(media, label="Source"):
    info = json.loads(run([
        "ffprobe", "-v", "error",
        "-show_entries", "format=duration:stream=codec_type,duration",
        "-of", "json", str(media)
    ]))
    duration = float(info.get("format", {}).get("duration") or 0)
    streams = info.get("streams", [])
    video = next((s for s in streams if s.get("codec_type") == "video"), {})
    audio = next((s for s in streams if s.get("codec_type") == "audio"), {})
    video_duration = float(video.get("duration") or duration or 0)
    audio_duration = float(audio.get("duration") or 0)
    if audio_duration > 0 and video_duration > 0 and audio_duration < video_duration - 0.75:
        raise RuntimeError(
            f"{label} audio track is truncated ({audio_duration:.1f}s of {video_duration:.1f}s); "
            "skipping this source rather than publishing silent footage."
        )
    return info

def validate_source_quality(duration, video):
    """Require at least 25s of HD-class source video at 30fps or better."""
    duration = float(duration or 0)
    width = int(video.get("width") or 0)
    height = int(video.get("height") or 0)
    fps = float(video.get("fps") or 0)
    if duration < 25.0:
        raise RuntimeError(f"Source clip is only {duration:.1f} seconds. The channel minimum is 25 seconds; shorter clips are rejected.")
    if min(width, height) < 720:
        raise RuntimeError(f"Source video is only {width}x{height}. Minimum accepted source quality is 720p.")
    if fps < 29.5:
        raise RuntimeError(f"Source video is {fps:.2f} fps. Minimum accepted source frame rate is 30 fps.")
    return {"source_duration_seconds": round(duration, 3), "source_width": width,
            "source_height": height, "source_fps": fps, "source_quality_passed": True}


def clean(s): return " ".join((s or "").split())

def validate_source_url(value):
    try:
        parsed = urlsplit(value)
        host = (parsed.hostname or "").lower().rstrip(".")
        if not host or host in ("localhost", "localhost.localdomain"):
            return False
        import ipaddress
        try:
            address = ipaddress.ip_address(host)
            if not address.is_global:
                return False
        except ValueError:
            if "." not in host or host.endswith(".local"):
                return False
        secure_public_url = (
            parsed.scheme == "https"
            and parsed.username is None
            and parsed.password is None
            and parsed.port in (None, 443)
            and not parsed.fragment
        )
        # Production inputs must be Twitch clips only. The isolated CI fixture
        # uses a local file and bypasses this URL check in main().
        twitch_clip = (
            (host == "clips.twitch.tv" and len([p for p in parsed.path.split("/") if p]) >= 1)
            or (
                host in ("twitch.tv", "www.twitch.tv", "m.twitch.tv")
                and len([p for p in parsed.path.split("/") if p]) >= 3
                and [p.lower() for p in parsed.path.split("/") if p][-2] == "clip"
            )
        )
        return secure_public_url and twitch_clip
    except ValueError:
        return False

def split_caption(text,limit=38):
    words=clean(text).split(); lines=[]; cur=""
    for word in words:
        nxt=(cur+" "+word).strip()
        if len(nxt)>limit and cur: lines.append(cur); cur=word
        else: cur=nxt
    if cur: lines.append(cur)
    return ["\n".join(lines[i:i+2]) for i in range(0,len(lines),2)]

def stamp(t):
    ms=int(max(0.0,float(t))*1000); h=ms//3600000; m=(ms%3600000)//60000; s=(ms%60000)//1000
    return f"{h:02}:{m:02}:{s:02},{ms%1000:03}"


def write_caption_srt(segments, destination, duration):
    """Write readable two-line English subtitle cues, preserving segment timing."""
    cues = []
    number = 1
    total_duration = max(0.0, float(duration or 0))
    for segment in segments:
        text = clean(str(getattr(segment, "text", "") or ""))
        if not text:
            continue
        no_speech = float(getattr(segment, "no_speech_prob", 0.0) or 0.0)
        average_logprob = float(getattr(segment, "avg_logprob", 0.0) or 0.0)
        if no_speech > 0.55 or average_logprob < -1.25:
            continue
        start = max(0.0, min(total_duration, float(getattr(segment, "start", 0.0) or 0.0)))
        end = max(start, min(total_duration, float(getattr(segment, "end", start) or start)))
        if end - start < 0.25:
            continue
        chunks = split_caption(text, limit=40)
        span = end - start
        for index, chunk in enumerate(chunks):
            cue_start = start + span * index / len(chunks)
            cue_end = start + span * (index + 1) / len(chunks)
            if cue_end - cue_start < 0.25:
                continue
            cues.append(f"{number}\n{stamp(cue_start)} --> {stamp(cue_end)}\n{chunk}\n")
            number += 1
    path = Path(destination)
    if cues:
        path.write_text("\n".join(cues) + "\n", encoding="utf-8")
        return len(cues)
    path.unlink(missing_ok=True)
    return 0


def generate_source_captions(media, workdir, duration):
    """Translate creator speech to English captions without changing original audio."""
    if os.environ.get("RENDER_TEST_MODE") == "1":
        return None, {"enabled": False, "reason": "isolated CI render"}
    if os.environ.get("VI_RUSH_SOURCE_CAPTIONS", "true").lower() not in {"1", "true", "yes", "on"}:
        return None, {"enabled": False, "reason": "disabled by configuration"}
    try:
        from faster_whisper import WhisperModel
        model_name = os.environ.get("VI_RUSH_WHISPER_MODEL", "base")
        model = WhisperModel(
            model_name, device="cpu", compute_type="int8",
            cpu_threads=max(1, min(4, os.cpu_count() or 2)),
        )
        segments, info = model.transcribe(
            str(media), task="translate", beam_size=3, vad_filter=True,
            condition_on_previous_text=False, temperature=0.0,
        )
        segments = list(segments)
        path = Path(workdir) / "vi-rush-source-captions.srt"
        cue_count = write_caption_srt(segments, path, duration)
        report = {
            "enabled": cue_count > 0,
            "model": model_name,
            "source_language": getattr(info, "language", None),
            "source_language_probability": round(float(getattr(info, "language_probability", 0.0) or 0.0), 3),
            "translated_to": "en",
            "caption_cues": cue_count,
            "original_audio_preserved": True,
            "reason": "speech translated to English" if cue_count else "no reliable speech segments detected",
        }
        return (path if cue_count else None), report
    except Exception as exc:
        return None, {
            "enabled": False, "translated_to": "en",
            "original_audio_preserved": True,
            "reason": "source transcription unavailable: " + str(exc)[:240],
        }

def summarize_frame_motion(frame_deltas, duration, sample_rate=2.0):
    """Summarize real frame-to-frame pixel movement from downsampled grayscale frames."""
    if not frame_deltas:
        return {
            "frame_motion_mean": None,
            "active_motion_ratio": 0.0,
            "max_static_seconds": float(duration or 0),
            "motion_samples": 0
        }
    # A mean absolute pixel delta >= 2.0/255 is a conservative movement signal.
    active = [float(delta) >= 2.0 for delta in frame_deltas]
    longest = current = 0
    for is_active in active:
        if is_active:
            longest = max(longest, current)
            current = 0
        else:
            current += 1
    longest = max(longest, current)
    return {
        "frame_motion_mean": round(sum(float(x) for x in frame_deltas) / len(frame_deltas), 3),
        "active_motion_ratio": round(sum(active) / len(active), 3),
        "max_static_seconds": round(longest / float(sample_rate), 3),
        "motion_samples": len(frame_deltas)
    }


def measure_frame_motion_samples(media, sample_rate=2):
    """Return timestamped frame-motion samples from a small grayscale preview."""
    width, height = 160, 90
    command = [
        "ffmpeg", "-nostdin", "-hide_banner", "-loglevel", "error", "-i", str(media),
        "-an", "-vf", f"fps={sample_rate},scale={width}:{height}:flags=area,format=gray",
        "-f", "rawvideo", "-pix_fmt", "gray", "pipe:1"
    ]
    result = subprocess.run(
        command, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        stdin=subprocess.DEVNULL, timeout=120
    )
    frame_size = width * height
    usable = len(result.stdout) - (len(result.stdout) % frame_size)
    frames = [result.stdout[i:i + frame_size] for i in range(0, usable, frame_size)]
    samples = []
    rate = max(0.1, float(sample_rate))
    for index, (previous, current) in enumerate(zip(frames, frames[1:]), start=1):
        total = sum(abs(a - b) for a, b in zip(previous, current))
        samples.append((index / rate, total / frame_size))
    return samples


def measure_frame_motion(media, duration, sample_rate=2):
    """Summarize timestamped motion samples for a whole clip."""
    samples = measure_frame_motion_samples(media, sample_rate=sample_rate)
    return summarize_frame_motion(
        [value for _, value in samples], duration, sample_rate=sample_rate
    )



def media_analysis(media, include_motion_samples=False):
    info=json.loads(run(["ffprobe","-v","error","-show_entries","format=duration:stream=index,codec_type,codec_name,width,height,r_frame_rate,channels,sample_rate","-of","json",str(media)]))
    streams=info.get("streams",[])
    video=next((s for s in streams if s.get("codec_type")=="video"),{})
    audio=next((s for s in streams if s.get("codec_type")=="audio"),{})
    duration=float(info.get("format",{}).get("duration") or 0)
    fps=video.get("r_frame_rate","0/1")
    try:
        n,d=(int(x) for x in fps.split("/",1)); fps_value=round(n/d,3) if d else 0
    except Exception: fps_value=0
    cmd=["ffmpeg","-nostdin","-hide_banner","-loglevel","info","-i",str(media),"-af","silencedetect=noise=-35dB:d=0.35","-f","null","-"]
    try:
        p=subprocess.run(cmd,text=True,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,stdin=subprocess.DEVNULL,timeout=120)
        log=p.stdout or ""
    except subprocess.TimeoutExpired:
        log=""
    silence_total=0.0
    silence_intervals=[]
    open_silence=None
    for line in log.splitlines():
        if "silence_start:" in line:
            try: open_silence=float(line.split("silence_start:",1)[1].strip().split()[0])
            except ValueError: pass
        if "silence_duration:" in line:
            try: silence_total+=float(line.rsplit("silence_duration:",1)[1].strip())
            except ValueError: pass
        if "silence_end:" in line and open_silence is not None:
            try:
                silence_end=float(line.split("silence_end:",1)[1].split("|",1)[0].strip())
                silence_intervals.append((open_silence,silence_end))
                open_silence=None
            except ValueError: pass
    if open_silence is not None: silence_intervals.append((open_silence,duration))
    scene_cmd=["ffmpeg","-nostdin","-hide_banner","-loglevel","info","-i",str(media),"-vf","select='gt(scene,0.30)',metadata=print","-an","-f","null","-"]
    try:
        scene_log=subprocess.run(scene_cmd,text=True,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,stdin=subprocess.DEVNULL,timeout=120).stdout or ""
        scene_times=[]
        for line in scene_log.splitlines():
            if "pts_time:" in line:
                try: scene_times.append(float(line.split("pts_time:",1)[1].split()[0]))
                except ValueError: pass
        scene_changes=len(scene_times)
    except (subprocess.TimeoutExpired, OSError):
        scene_times=[]
        scene_changes=None
    mean_volume_db=None
    if audio:
        try:
            vol_log=run(["ffmpeg","-nostdin","-hide_banner","-i",str(media),"-vn","-af","volumedetect","-f","null","-"])
            for line in vol_log.splitlines():
                if "mean_volume:" in line:
                    mean_volume_db=float(line.split("mean_volume:",1)[1].split("dB",1)[0].strip())
        except Exception:
            mean_volume_db=None
    motion_samples = []
    try:
        motion_samples = measure_frame_motion_samples(media, sample_rate=2)
        motion_metrics = summarize_frame_motion(
            [value for _, value in motion_samples], duration, sample_rate=2
        )
    except (subprocess.TimeoutExpired, OSError, RuntimeError):
        motion_metrics = {
            "frame_motion_mean": None,
            "active_motion_ratio": 0.0,
            "max_static_seconds": duration,
            "motion_samples": 0
        }
    result = {
        "duration":round(duration,3),
        "video":{"width":video.get("width"),"height":video.get("height"),"fps":fps_value,"codec":video.get("codec_name")},
        "audio":{"present":bool(audio),"codec":audio.get("codec_name"),"channels":audio.get("channels"),"sample_rate":audio.get("sample_rate")},
        "silence_ratio":round(min(1.0,silence_total/duration),3) if duration else 1.0,
        "scene_change_count":scene_changes,
        "mean_volume_db":mean_volume_db,
        **motion_metrics,
        "usable_for_shorts":bool(video and duration>=25),
        "_silence_intervals":silence_intervals,
        "_scene_change_times":scene_times
    }
    if include_motion_samples:
        result["_motion_samples"] = motion_samples
    return result




def vision_review(media, workdir, metrics=None, title=""):
    """Offline screening that rejects only genuinely unusable gameplay."""
    if os.environ.get("RENDER_TEST_MODE") == "1":
        return {"score":100,"compelling":True,"event":"CI synthetic fixture",
          "category":"other","youtube_safe":True,"age_restriction_recommended":False,
          "editing_treatment":"standard","editorial_tone":"neutral",
          "reasons":["isolated synthetic CI fixture"],"confidence":1.0,
          "status":"passed","provider":"test_fixture","model":"none","frames_sampled":0,
          "age_restriction_status":"not_recommended"}

    metrics = metrics or media_analysis(media)
    title_text = clean(title).lower()
    scene_count = metrics.get("scene_change_count")
    silence_ratio = float(metrics.get("silence_ratio") or 0)
    mean_volume = metrics.get("mean_volume_db")
    active_motion_ratio = metrics.get("active_motion_ratio")
    max_static_seconds = metrics.get("max_static_seconds")
    frame_motion_mean = metrics.get("frame_motion_mean")
    score = 54
    reasons = ["Offline media-activity screening; no paid AI service was called."]

    # A clip may contain pauses, quiet dialogue, or a single continuous camera
    # scene. Those are editing signals, not automatic rejection reasons.
    if mean_volume is None or float(mean_volume) < -45:
        raise RuntimeError("Quality gate rejected this clip: source audio is missing or too quiet.")
    if (not isinstance(active_motion_ratio, (int, float))
            or not isinstance(max_static_seconds, (int, float))
            or not isinstance(frame_motion_mean, (int, float))):
        raise RuntimeError("Quality gate rejected this clip: real frame-motion analysis unavailable.")
    if float(active_motion_ratio) < 0.12:
        raise RuntimeError(
            "Quality gate rejected this clip: too little actual gameplay movement; "
            "likely waiting, loading, menu, or static broadcast footage."
        )

    if isinstance(scene_count, (int, float)):
        if scene_count >= 12:
            score += 12
            reasons.append("High scene-change activity.")
        elif scene_count >= 6:
            score += 8
            reasons.append("Good scene-change activity.")
        elif scene_count >= 3:
            score += 4
            reasons.append("Some scene changes detected.")
        else:
            reasons.append("Continuous gameplay scene; evaluated using actual frame motion.")
    else:
        reasons.append("Scene-cut count unavailable; actual frame motion used instead.")

    motion = float(active_motion_ratio)
    if motion >= 0.65:
        score += 12
        reasons.append("Strong continuous gameplay movement.")
    elif motion >= 0.45:
        score += 8
        reasons.append("Usable gameplay movement.")
    elif motion >= 0.32:
        score += 5
        reasons.append("Moderate gameplay movement.")
    else:
        reasons.append("Low but usable movement; clip retained.")

    if silence_ratio <= 0.08:
        score += 8
        reasons.append("Low dead-air ratio.")
    elif silence_ratio >= 0.70:
        score -= 10
        reasons.append("Large quiet portions detected; trim where possible.")
    elif silence_ratio >= 0.35:
        score -= 6
        reasons.append("Some quiet portions detected; trim where possible.")

    if float(max_static_seconds) >= 8.0:
        score -= 6
        reasons.append("Long static section detected; retained because overall gameplay movement is sufficient.")
    elif float(max_static_seconds) >= 4.0:
        score -= 2
        reasons.append("Brief static section detected; not treated as a rejection.")

    if float(mean_volume) > -24:
        score += 5
        reasons.append("Usable source audio level.")

    matched = [term for term in ACTION_TERMS if term in title_text]
    if matched:
        score += 8
        reasons.append("Gameplay/action title signal: " + ", ".join(matched[:3]) + ".")
    if len(title_text) < 8:
        score -= 4
        reasons.append("Short source title; footage metrics carry more weight.")

    score = max(0, min(100, int(score)))
    minimum_score = int(os.environ.get("OFFLINE_MIN_SCORE", "70"))
    if score < minimum_score:
        reasons.append(f"Editorial score {score}/100 is below the required {minimum_score}/100.")
        raise RuntimeError(
            f"Offline quality rules rejected: editorial score {score}/100 is below "
            f"the required {minimum_score}/100; the clip is not compelling enough for publication."
        )

    return {
        "score": score, "compelling": score >= 70,
        "event": "Offline gameplay activity assessment",
        "category": "action" if matched else "other",
        "youtube_safe": True, "age_restriction_recommended": False,
        "editing_treatment": "standard",
        "editorial_tone": "neutral",
        "reasons": reasons, "confidence": 0.65,
        "status": "passed", "provider": "local_rules",
        "model": "deterministic-media-metadata", "frames_sampled": 0,
        "age_restriction_status": "not_recommended"
    }


def create_brand_sting(workdir, duration=4.0):
    """Create an original, non-sampled 4-second VI RUSH sonic logo."""
    sample_rate = 44100
    total = int(sample_rate * duration)
    # Original rising electronic motif: D minor / F / A with a warm low pulse.
    notes = [(146.83, 0.00, 0.85), (220.00, 0.34, 1.05),
             (293.66, 0.78, 1.35), (440.00, 1.28, 2.05),
             (587.33, 2.02, 3.10), (440.00, 2.55, 3.65)]
    frames = bytearray()
    for i in range(total):
        t = i / sample_rate
        value = 0.0
        # Soft cinematic low pulse, fading before the source clip takes over.
        bass_env = min(1.0, t / 0.08) * max(0.0, 1.0 - t / 3.8)
        value += 0.19 * bass_env * math.sin(2 * math.pi * (55 + 8 * t) * t)
        for freq, start, end in notes:
            local = t - start
            if 0 <= local <= 0.72:
                attack = min(1.0, local / 0.025)
                decay = math.exp(-3.0 * local)
                env = attack * decay
                phase = 2 * math.pi * freq * local
                value += 0.105 * env * (math.sin(phase) + 0.22 * math.sin(2 * phase))
        # Short airy upward sweep, entirely synthesized (no third-party samples).
        if 0.05 <= t <= 2.4:
            sweep = (t - 0.05) / 2.35
            env = math.sin(math.pi * sweep) ** 1.5
            freq = 520 + 1250 * sweep
            value += 0.035 * env * math.sin(2 * math.pi * freq * t)
        # Gentle stereo width without changing pitch or timing.
        left = max(-1.0, min(1.0, value * 0.92))
        right = max(-1.0, min(1.0, value * 0.86))
        frames.extend(struct.pack("<hh", int(left * 32767), int(right * 32767)))
    path = Path(workdir) / "vi-rush-original-sonic-logo.wav"
    with wave.open(str(path), "wb") as audio:
        audio.setnchannels(2)
        audio.setsampwidth(2)
        audio.setframerate(sample_rate)
        audio.writeframes(frames)
    return path


def branding_assets():
    root = Path("branding")
    # Keep only the small, persistent channel watermark. Full-screen outros and
    # oversized subscribe/notification graphics steal the final seconds from the clip.
    specs = [
        ("logo.png", "150:-1", "34", "34", "always"),
    ]
    return [(root / name, scale, x, y, timing) for name, scale, x, y, timing in specs if (root / name).is_file()]


def _drawtext_escape(text):
    return (clean(text)[:72].replace("\\", "\\\\").replace(":", "\\:")
            .replace("'", "\\'").replace("%", "\\%").replace("[", "\\[")
            .replace("]", "\\]").replace(",", "\\,").replace(";", "\\;"))


def fit_hook_font_size(text, max_width=1000, max_font=58, min_font=30):
    """Keep opening hooks within the safe horizontal area of a 1080px frame."""
    length = max(1, len(clean(text)))
    estimate = int(float(max_width) / (0.58 * length))
    return max(int(min_font), min(int(max_font), estimate))


def wrap_cover_lines(title, max_chars=24, max_lines=3):
    """Wrap vertical-cover titles so they remain readable instead of being cropped."""
    words = clean(title).split()
    lines = []
    current = ""
    for word in words:
        chunks = [word[i:i + max_chars] for i in range(0, len(word), max_chars)]
        for chunk in chunks:
            candidate = (current + " " + chunk).strip()
            if len(candidate) <= max_chars:
                current = candidate
            else:
                if current:
                    lines.append(current)
                current = chunk
    if current:
        lines.append(current)
    if len(lines) > max_lines:
        lines = lines[:max_lines]
        lines[-1] = (lines[-1][:max(0, max_chars - 3)].rstrip() + "...").strip()
    return lines


def video_filter(duration, assets, mature=False, hook_text="", subtitle_path=None):
    base = "scale=1080:1920:force_original_aspect_ratio=increase:flags=lanczos,crop=1080:1920,setsar=1,unsharp=5:5:0.30:3:3:0.0"
    hook = clean(hook_text).strip()
    hook_font_size = fit_hook_font_size(hook)
    if not assets:
        if hook:
            safe_hook = _drawtext_escape(hook)
            base += (
                f",drawtext=fontfile=/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf:"
                f"text='{safe_hook}':fontcolor=white:fontsize={hook_font_size}:borderw=4:bordercolor=black:"
                "box=1:boxcolor=black@0.68:boxborderw=18:x=(w-text_w)/2:y=270:"
                "enable='between(t,0,1.1)'"
            )
        if subtitle_path:
            subtitle_file = str(Path(subtitle_path).resolve()).replace("\\", "\\\\").replace(":", "\\:")
            base += (
                f",subtitles=filename='{subtitle_file}':"
                "force_style='FontName=DejaVu Sans,FontSize=28,PrimaryColour=&H00FFFFFF,"
                "OutlineColour=&HAA000000,Outline=4,Shadow=1,Alignment=2,MarginV=360'"
            )
        return base, []
    parts = [f"[0:v]{base}[base]"]
    inputs = []
    current = "base"
    for index, (_, scale, x, y, timing) in enumerate(assets, start=1):
        label = f"ov{index}"
        next_label = f"v{index}"
        if timing == "outro":
            image_filter = "scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,format=rgba"
        else:
            image_filter = f"scale={scale}:force_original_aspect_ratio=decrease,format=rgba"
        parts.append(f"[{index}:v]{image_filter}[{label}]")
        if timing == "always":
            enable = f"between(t,0,{duration:.3f})"
        elif timing == "ending":
            enable = f"between(t,{max(0,duration-5):.3f},{duration:.3f})"
        else:
            enable = f"between(t,{max(0,duration-3):.3f},{duration:.3f})"
        parts.append(f"[{current}][{label}]overlay=x={x}:y={y}:eof_action=pass:enable='{enable}'[{next_label}]")
        current = next_label
        inputs.extend(["-loop", "1", "-i", str(assets[index-1][0])])
    if hook:
        safe_hook = _drawtext_escape(hook)
        parts.append(
            f"[{current}]drawtext=fontfile=/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf:"
            f"text='{safe_hook}':fontcolor=white:fontsize={hook_font_size}:borderw=4:bordercolor=black:"
            "box=1:boxcolor=black@0.68:boxborderw=18:x=(w-text_w)/2:y=270:"
            "enable='between(t,0,1.1)'[hook]"
        )
        current = "hook"
    if mature:
        parts.append(
            f"[{current}]drawtext=fontfile=/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf:"
            "text='MATURE THEMES':fontcolor=white:fontsize=34:borderw=3:bordercolor=black:"
            "box=1:boxcolor=black@0.55:boxborderw=12:x=(w-text_w)/2:y=110:"
            "enable='between(t,0,5)'[mature]"
        )
        current = "mature"
    # Do not cover the closing gameplay with generic engagement prompts.
    # The clip remains visible through its final frame; the channel logo stays subtle.
    output_label = current
    if subtitle_path:
        subtitle_file = str(Path(subtitle_path).resolve()).replace("\\", "\\\\").replace(":", "\\:")
        parts.append(
            f"[{output_label}]subtitles=filename='{subtitle_file}':"
            "force_style='FontName=DejaVu Sans,FontSize=28,PrimaryColour=&H00FFFFFF,"
            "OutlineColour=&HAA000000,Outline=4,Shadow=1,Alignment=2,MarginV=360'[captioned]"
        )
        output_label = "captioned"
    return ";".join(parts), inputs + ["-map", f"[{output_label}]"]


def make_cover(video, title, duration, destination):
    """Create a sharp 9:16 frame and overlay a readable, wrapped title."""
    best_frame_time = select_sharp_frame_time(
        video, start_seconds=0.25, end_seconds=min(8.0, duration - 0.05)
    )
    frame_filter = "scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920"
    run([
        "ffmpeg", "-nostdin", "-hide_banner", "-loglevel", "error", "-y",
        "-ss", str(best_frame_time), "-i", str(video), "-frames:v", "1",
        "-vf", frame_filter, "-q:v", "2", str(destination)
    ])

    image = Image.open(destination).convert("RGB")
    draw = ImageDraw.Draw(image)
    font_path = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
    font = ImageFont.truetype(font_path, 64)
    lines = wrap_cover_lines(clean(title)[:68], max_chars=24, max_lines=3)
    text = "\n".join(lines)
    spacing = 12
    stroke = 4
    bounds = draw.multiline_textbbox(
        (0, 0), text, font=font, spacing=spacing, align="center",
        stroke_width=stroke
    )
    text_width = bounds[2] - bounds[0]
    text_height = bounds[3] - bounds[1]
    padding_x, padding_y = 28, 24
    x = (image.width - text_width) // 2
    y = int(image.height * 0.54 - text_height / 2)
    overlay = Image.new("RGBA", image.size, (0, 0, 0, 0))
    overlay_draw = ImageDraw.Draw(overlay)
    overlay_draw.rounded_rectangle(
        (x - padding_x, y - padding_y,
         x + text_width + padding_x, y + text_height + padding_y),
        radius=22, fill=(0, 0, 0, 190)
    )
    image = Image.alpha_composite(image.convert("RGBA"), overlay).convert("RGB")
    draw = ImageDraw.Draw(image)
    draw.multiline_text(
        (x, y), text, font=font, fill=(255, 255, 255),
        spacing=spacing, align="center", stroke_width=stroke,
        stroke_fill=(0, 0, 0)
    )
    image.save(destination, format="JPEG", quality=92, optimize=True)



def select_highlight_window(duration, silence_intervals, scene_times, window=175.0,
                            stride=10.0, motion_samples=None):
    """Choose the strongest continuous source window using motion, audio and scene changes."""
    duration = float(duration)
    if duration <= window:
        return 0.0, duration, 0.0
    window = min(float(window), duration)
    stride = max(1.0, float(stride))
    last = max(0.0, duration - window)
    starts = []
    cursor = 0.0
    while cursor < last:
        starts.append(cursor)
        cursor += stride
    starts.append(last)

    samples = [
        (float(timestamp), float(value))
        for timestamp, value in (motion_samples or [])
        if math.isfinite(float(timestamp)) and math.isfinite(float(value))
    ]
    best = (0.0, -1.0)
    for start in starts:
        end = start + window
        silent = 0.0
        for silence_start, silence_end in silence_intervals:
            silent += max(0.0, min(end, silence_end) - max(start, silence_start))
        audio_activity = max(0.0, window - min(window, silent)) / window
        scene_count = sum(1 for point in scene_times if start <= point < end)
        scene_density = min(1.0, scene_count / max(3.0, window / 8.0))
        window_motion = [value for timestamp, value in samples if start < timestamp <= end]

        if window_motion:
            active_motion = sum(value >= 2.0 for value in window_motion) / len(window_motion)
            mean_motion = sum(window_motion) / len(window_motion)
            motion_intensity = min(1.0, mean_motion / 8.0)
            # Movement is the leading signal; audio and cuts help break ties,
            # but a loud/static segment cannot outrank visibly active gameplay.
            score = (
                0.52 * active_motion
                + 0.18 * motion_intensity
                + 0.20 * audio_activity
                + 0.10 * scene_density
            )
        else:
            # Safe fallback when ffmpeg cannot provide timestamped motion.
            score = 0.70 * audio_activity + 0.30 * scene_density

        if score > best[1]:
            best = (start, score)
    return round(best[0], 2), round(window, 2), round(best[1] * 100.0, 2)


def auto_trim_silence(media, workdir, minimum_remaining=25.0):
    log=run(["ffmpeg","-nostdin","-hide_banner","-i",str(media),"-af","silencedetect=noise=-35dB:d=0.8","-f","null","-"])
    meta=json.loads(run(["ffprobe","-v","error","-show_entries","format=duration","-of","json",str(media)]))
    duration=float(meta.get("format",{}).get("duration") or 0)
    starts=[]; gaps=[]
    for line in log.splitlines():
        if "silence_start:" in line:
            try: starts.append(float(line.split("silence_start:",1)[1].strip().split()[0]))
            except ValueError: pass
        if "silence_end:" in line and "silence_duration:" in line and starts:
            try:
                end=float(line.split("silence_end:",1)[1].split("|",1)[0].strip())
                length=float(line.split("silence_duration:",1)[1].strip().split()[0])
                gaps.append((starts.pop(0),end,length))
            except ValueError: pass
    if starts: gaps.append((starts[0],duration,duration-starts[0]))

    trim_start,trim_end=0.0,duration
    internal_cuts=[]
    for silence_start,silence_end,length in sorted(gaps):
        if length<1.25:
            continue
        # Remove long lead-in/lead-out silence too; those sections waste the
        # opening hook or leave the Short ending on dead air.
        if silence_start<=0.20 and silence_end<duration-0.20:
            trim_start=max(trim_start,min(duration,silence_end+0.12))
        elif silence_end>=duration-0.20 and silence_start>0.20:
            trim_end=min(trim_end,max(0.0,silence_start-0.12))
        elif silence_start>0.20 and silence_end<duration-0.20:
            internal_cuts.append((silence_start,silence_end))

    if trim_end<=trim_start:
        return media,duration,0
    keep=[]; cursor=trim_start
    for silence_start,silence_end in internal_cuts:
        left=max(cursor,silence_start-0.12)
        right=min(trim_end,silence_end+0.12)
        if left-cursor>0.25:
            keep.append((cursor,left))
        cursor=max(cursor,right)
    if trim_end-cursor>0.25:
        keep.append((cursor,trim_end))
    kept=sum(b-a for a,b in keep)
    removed=round(duration-kept,2)
    # Never cut a valid Short below the requested duration floor.
    if not keep or kept<float(minimum_remaining) or removed<1.5:
        return media,duration,0

    parts=[]
    for i,(a,b) in enumerate(keep):
        part=workdir/f"trim-{i:02d}.mp4"
        run(["ffmpeg","-nostdin","-hide_banner","-loglevel","error","-y","-ss",str(a),"-i",str(media),"-t",str(b-a),"-map","0:v:0","-map","0:a:0","-c:v","libx264","-preset","medium","-crf","19","-profile:v","high","-pix_fmt","yuv420p","-c:a","aac","-b:a","192k",str(part)])
        parts.append(part)
    listing=workdir/"concat.txt"
    listing.write_text("".join("file '"+p.as_posix()+"'\n" for p in parts),encoding="utf-8")
    output=workdir/"trimmed.mp4"
    run(["ffmpeg","-nostdin","-hide_banner","-loglevel","error","-y","-f","concat","-safe","0","-i",str(listing),"-c","copy",str(output)])
    return output,kept,removed


def trailing_silence_seconds(log, duration):
    """Return the final silent tail reported by FFmpeg, or zero if audio reaches the end."""
    start = None
    for line in log.splitlines():
        if "silence_start:" in line:
            try:
                start = float(line.split("silence_start:", 1)[1].strip().split()[0])
            except ValueError:
                pass
        if "silence_end:" in line:
            start = None
    return max(0.0, duration - start) if start is not None else 0.0


def main():
    ap=argparse.ArgumentParser()
    ap.add_argument("--source-url",required=True, help="Original Twitch clip URL retained for attribution.")
    ap.add_argument("--download-url", help="Short-lived direct MP4 URL returned by Twitch Clips Downloads API.")
    ap.add_argument("--title",required=True)
    ap.add_argument("--hook-text", default="", help="Short factual event hook shown for the first 1.1 seconds.")
    ap.add_argument("--narration-text", default="", help="Original English commentary for local neural TTS and synchronized captions.")
    ap.add_argument("--tts-voice", default=os.environ.get("VI_RUSH_TTS_VOICE", "am_adam"))
    ap.add_argument("--output",default="short.mp4")
    ap.add_argument("--max-source-seconds",type=float,default=120.0,
                    help="Maximum permitted seconds of the creator's source footage in the final edit.")
    ap.add_argument("--test-local-source", help=argparse.SUPPRESS)
    a=ap.parse_args()
    if a.test_local_source:
        if os.environ.get("RENDER_TEST_MODE") != "1":
            raise SystemExit("Local test input is disabled outside the isolated CI test mode.")
        if not Path(a.test_local_source).is_file():
            raise SystemExit("Test source file does not exist.")
    elif not validate_source_url(a.source_url):
        raise SystemExit("Invalid source URL: production rendering accepts public HTTPS Twitch clip URLs only.")
    title=clean(a.title)[:90]
    max_source_seconds=float(a.max_source_seconds)
    if not math.isfinite(max_source_seconds) or max_source_seconds<25.0 or max_source_seconds>175.0:
        raise SystemExit("Permission limit must be between 25 and 175 seconds of source footage.")
    out=Path(a.output).resolve(); out.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory() as td:
        w=Path(td); media=w/"source.mp4"
        if a.test_local_source:
            shutil.copyfile(a.test_local_source, media)
        elif a.download_url:
            download_direct_twitch_mp4(a.download_url, media)
        else:
            download_public_twitch_clip(a.source_url, media)
        source_info=check_audio_coverage(media, "Downloaded Twitch clip")
        source_duration=float(source_info.get("format",{}).get("duration") or 0)
        streams=source_info.get("streams",[])
        has_source_audio=any(stream.get("codec_type")=="audio" for stream in streams)
        if source_duration < 25:
            raise RuntimeError(f"Source clip is only {source_duration:.1f} seconds. The channel minimum is 25 seconds; shorter clips are rejected.")
        if not has_source_audio:
            raise RuntimeError("Source clip has no audio stream; refusing to add synthetic audio.")
        source_analysis=media_analysis(media, include_motion_samples=True)
        source_quality=validate_source_quality(source_duration, source_analysis.get("video", {}))
        silence_intervals=source_analysis.pop("_silence_intervals",[])
        scene_times=source_analysis.pop("_scene_change_times",[])
        motion_samples=source_analysis.pop("_motion_samples",[])
        # Keep the most active continuous window up to 80 seconds. The
        # discovery score prefers 50–80 seconds; shorter source clips stay intact.
        target_source_window=min(max_source_seconds,80.0)
        highlight_start,highlight_duration,highlight_score=select_highlight_window(
            source_duration,silence_intervals,scene_times,
            window=target_source_window,motion_samples=motion_samples
        )
        selected_source=media
        if source_duration>highlight_duration:
            selected_source=w/"selected-highlight.mp4"
            run(["ffmpeg","-nostdin","-hide_banner","-loglevel","error","-y","-ss",str(highlight_start),"-i",str(media),"-t",str(highlight_duration),"-map","0:v:0","-map","0:a:0","-c:v","libx264","-preset","medium","-crf","19","-profile:v","high","-pix_fmt","yuv420p","-c:a","aac","-b:a","192k",str(selected_source)])
        preferred_minimum = 25.0
        media_for_render,edited_duration,removed_silence=auto_trim_silence(
            selected_source,w,minimum_remaining=preferred_minimum
        )
        check_audio_coverage(media_for_render, "Edited Twitch clip")
        if edited_duration < 25.0:
            raise RuntimeError(
                f"Edited gameplay is only {edited_duration:.1f} seconds. The minimum is 25 seconds; refusing to publish."
            )
        # Evaluate the actual selected/trimmed sequence, not quiet or static
        # material discarded before the final Short is assembled.
        visual_quality = inspect_visual_quality(media_for_render)
        if visual_quality["facecam_detected"]:
            raise RuntimeError(
                "Quality gate rejected: persistent streamer face-cam detected in the final 9:16 frame "
                f"({visual_quality.get('facecam_corner')}, {visual_quality.get('facecam_sample_hits')}/"
                f"{visual_quality.get('samples')} sampled frames)."
            )
        if visual_quality["blur_rejected"]:
            raise RuntimeError(
                "Quality gate rejected: gameplay footage is heavily blurred "
                f"(median sharpness {visual_quality.get('sharpness_median')})."
            )
        content_fingerprint = compute_content_fingerprint(media_for_render)
        duplicate = find_published_duplicate(content_fingerprint)
        if duplicate:
            raise RuntimeError(
                "Quality gate rejected: duplicate visual content already published "
                f"({duplicate.get('matched_frames')} matching frames, "
                f"{round(float(duplicate.get('coverage', 0))*100)}% overlap; "
                f"previous video {duplicate.get('video_url')})."
            )
        analysis=media_analysis(media_for_render)
        analysis["visual_quality_review"] = visual_quality
        analysis["content_fingerprint"] = content_fingerprint
        analysis["source_quality"]=source_quality
        analysis["source_duration_seconds"]=round(source_duration,3)
        analysis["permission_max_source_seconds"]=round(max_source_seconds,3)
        analysis["highlight_selection"]={
            "start_seconds":highlight_start,
            "duration_seconds":highlight_duration,
            "activity_score":highlight_score,
            "method":"measured frame motion + non-silent audio + scene-change density",
            "source_window_limit_seconds":target_source_window
        }
        analysis["vision_review"]=vision_review(media_for_render,w,analysis,title)
        analysis.pop("_silence_intervals",None)
        analysis.pop("_scene_change_times",None)
        analysis["silence_removed_seconds"]=removed_silence
        analysis["automatic_dead_air_trim"]=removed_silence>0
        analysis["preferred_minimum_duration_seconds"]=preferred_minimum
        analysis["duration_target_met"]=edited_duration>=preferred_minimum
        analysis_path=out.parent/"render-analysis.json"
        analysis_path.write_text(json.dumps(analysis,indent=2),encoding="utf-8")
        duration=min(175.0,edited_duration)
        narration_text = clean(a.narration_text)
        if not narration_text and os.environ.get("RENDER_TEST_MODE") == "1" and os.environ.get("RENDER_TEST_NO_VOICEOVER") != "1":
            narration_text = (
                "This is an isolated VI RUSH render test. "
                "The original clip audio stays in the mix beneath the narration. "
                "Captions follow the spoken sentences."
            )

        voiceover_report = None
        source_caption_report = {"enabled": False, "reason": "not requested"}
        subtitles_path = None
        voiceover_path = None
        if narration_text:
            voiceover_path = w / "vi-rush-ai-narration.wav"
            subtitles_path = w / "vi-rush-narration-captions.srt"
            voiceover_report = generate_voiceover(
                narration_text,
                voiceover_path,
                subtitles_path,
                Path("renderer/models"),
                voice=a.tts_voice,
            )
        else:
            # Transcribe/translate spoken audio to English subtitles while keeping
            # the creator's original track untouched underneath.
            subtitles_path, source_caption_report = generate_source_captions(
                media_for_render, w, edited_duration
            )

        assets=branding_assets()
        mature_edit=analysis["vision_review"].get("editing_treatment")=="mature_non_explicit"
        vf,overlay_inputs=video_filter(
            duration, assets, mature=mature_edit, hook_text=a.hook_text,
            subtitle_path=subtitles_path,
        )
        analysis["mature_content_editing"]={
            "applied":mature_edit,
            "opening_notice":"MATURE THEMES" if mature_edit else None,
            "narration_tone":analysis["vision_review"].get("editorial_tone","neutral"),
            "age_restriction_recommended":analysis["vision_review"].get("age_restriction_recommended",False),
            "age_restriction_status":analysis["vision_review"].get("age_restriction_status","not_recommended")
        }
        main_content=out.parent/"main-content.mp4"
        # CI and production use the same focused Shorts duration; only encoder speed differs.
        encoder_preset = "ultrafast" if os.environ.get("RENDER_TEST_MODE") == "1" else "medium"
        render_cmd=["ffmpeg","-nostdin","-hide_banner","-loglevel","info","-stats_period","1",
             "-filter_threads","1","-threads","2","-y","-i",str(media_for_render)]
        if assets:
            render_cmd+=overlay_inputs[:-2]
            video_map=overlay_inputs[-1]
        else:
            video_map="[vout]"
            vf=f"[0:v]{vf}[vout]"

        if voiceover_path:
            voice_input_index = 1 + len(assets)
            render_cmd += ["-i", str(voiceover_path)]
            vf += ";"
            vf += (
                f"[0:a:0]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo[sourceaudio];"
                f"[{voice_input_index}:a:0]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,"
                f"volume=1.08,apad=whole_dur={duration:.3f},atrim=duration={duration:.3f}[voice];"
                "[sourceaudio][voice]sidechaincompress=threshold=0.025:ratio=5:attack=18:release=520[ducked];"
                "[ducked][voice]amix=inputs=2:duration=first:dropout_transition=0:normalize=0,"
                "alimiter=limit=0.96[aout]"
            )
            audio_args=["-map","[aout]"]
        else:
            # Original source audio remains unchanged; no AI voice or generated music is mixed in.
            audio_args=["-map","0:a:0"]

        render_cmd += ["-filter_complex",vf,"-map",video_map,*audio_args,
             "-t",str(duration),"-r","30",
             "-c:v","libx264","-preset",encoder_preset,"-crf","19","-profile:v","high",
             "-pix_fmt","yuv420p","-c:a","aac","-b:a","192k","-movflags","+faststart",str(main_content)]
        print(
            "RENDER_STAGE: encoding vertical gameplay; original source audio preserved"
            + (" with optional neural commentary" if voiceover_report else " without added voice or background music")
            + f"; {len(assets)} channel overlays",
            flush=True,
        )
        run(render_cmd)

        cover_path=out.parent/"short-cover.jpg"
        make_cover(media_for_render,title,duration,cover_path)
        shutil.copyfile(main_content, out)
        captions_delivery = out.parent / "short-captions.srt"
        if subtitles_path and subtitles_path.is_file():
            shutil.copyfile(subtitles_path, captions_delivery)
        else:
            captions_delivery.write_text("", encoding="utf-8")
        analysis["ai_voiceover_added"]=bool(voiceover_report)
        analysis["voiceover"]=voiceover_report
        analysis["source_audio_captions"]=source_caption_report
        analysis["generated_subtitles_added"]=bool(subtitles_path and subtitles_path.is_file())
        analysis["subtitle_file"]=str(captions_delivery) if analysis["generated_subtitles_added"] else None
        analysis["soundtrack_added"]=False
        analysis["soundtrack"]={"added":False,"reason":"No background music is added by default."}
        analysis["opening_cover_seconds"] = 0.0
        analysis["audio_editing"]=(
            "Original creator audio is preserved with English speech captions; no generated voiceover or background music was added."
            if not voiceover_report and analysis["generated_subtitles_added"] else
            "Original creator audio is preserved; no generated voiceover or background music was added."
            if not voiceover_report else
            "Original creator audio is preserved and gently ducked only while explicitly supplied Kokoro neural commentary speaks; no background music is added."
        )
        analysis_path.write_text(json.dumps(analysis,indent=2),encoding="utf-8")
        print(
            "RENDER_STAGE: original audio preserved; "
            + ("optional narration and synchronized captions added" if voiceover_report else
               "English speech captions added" if analysis["generated_subtitles_added"] else
               "no speech captions, narration or background music")
            + f"; cover saved separately {cover_path}",
            flush=True,
        )
    check=json.loads(run(["ffprobe","-v","error","-show_entries","stream=codec_type,codec_name,width,height,duration",
                          "-show_entries","format=duration","-of","json",str(out)]))
    video=next((x for x in check["streams"] if x["codec_type"]=="video"),{})
    if video.get("width")!=1080 or video.get("height")!=1920 or video.get("codec_name")!="h264":
        raise RuntimeError("Output validation failed: expected 1080x1920 H.264.")
    if not any(x.get("codec_type")=="audio" and x.get("codec_name")=="aac" for x in check["streams"]):
        raise RuntimeError("Output validation failed: AAC audio missing.")
    output_duration=float(check.get("format",{}).get("duration") or 0)
    audio_stream=next((x for x in check["streams"] if x.get("codec_type")=="audio"),{})
    audio_duration=float(audio_stream.get("duration") or output_duration)
    if output_duration < 25.0 or output_duration > 80.0:
        raise RuntimeError(f"Output validation failed: final vertical video is {output_duration:.1f}s; required range is 25-80 seconds after the focused edit.")
    if audio_duration < output_duration - 0.5:
        raise RuntimeError(f"Output validation failed: audio track ends early ({audio_duration:.1f}s of {output_duration:.1f}s).")
    silence_log=run(["ffmpeg","-nostdin","-hide_banner","-i",str(out),"-vn","-af","silencedetect=noise=-45dB:d=3","-f","null","-"])
    trailing_silence=trailing_silence_seconds(silence_log,output_duration)
    if trailing_silence >= 3.0:
        raise RuntimeError(f"Output validation failed: audio is silent for the final {trailing_silence:.1f}s; refusing to publish.")
    print(json.dumps({"ok":True,"output":str(out),"duration":check["format"]["duration"],
                      "width":1080,"height":1920,"video":"h264","audio":"aac",
                      "original_audio_preserved":has_source_audio,
                      "ai_voiceover":bool(analysis.get("ai_voiceover_added",False)),
                      "burned_in_captions":bool(analysis.get("generated_subtitles_added",False)),
                      "original_soundtrack":bool(analysis.get("soundtrack_added",False)),
                      "analysis":analysis,"cover":str(cover_path),
                      "captions":str(out.parent/"short-captions.srt"),"branding_overlays":len(assets)}))

if __name__=="__main__":
    try: main()
    except Exception as e: print(f"RENDER_FAILED: {e}",file=sys.stderr); sys.exit(1)
