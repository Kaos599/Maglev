"""Compare a short local HLS fixture with optional copied AAC and a pulled MP4 against the original video.

Usage: python3 scripts/device/check-hls-frames.py original.mp4 index.m3u8 saved.mp4
Requires ffmpeg and ffprobe. No device operations or downloads.
"""
import json
from pathlib import Path
import subprocess
import sys
import tempfile


def run(tool, path, *args):
    with tempfile.TemporaryFile() as log:
        result = subprocess.run(
            [tool, "-v", "error", "-protocol_whitelist", "file", *args],
            stdout=subprocess.PIPE, stderr=log, check=False,
        )
        if result.returncode or log.tell():
            log.seek(0)
            raise SystemExit(f"{path.name} failed {tool}\n{log.read(600).decode(errors='replace')}")
        return result.stdout


def frames(path):
    # Decode both tracks strictly, comparing only picture hashes. AAC priming may differ.
    rows = run("ffmpeg", path, "-nostdin", "-xerror", "-threads", "1", "-i", path,
               "-map", "0:v:0", "-map", "0:a:0?", "-fps_mode:v", "passthrough",
               "-threads", "1", "-f", "framemd5", "-")
    return [r.split(b",")[-1].strip() for r in rows.splitlines() if r.startswith(b"0,")]


def audio_packets(path):
    """Count packets without comparing decoded AAC priming samples."""
    data = run("ffprobe", path, "-select_streams", "a:0", "-count_packets",
               "-show_entries", "stream=nb_read_packets", "-of", "json", path)
    streams = json.loads(data)["streams"]
    return int(streams[0]["nb_read_packets"]) if streams else 0


def copied_aac(path):
    """Compare AAC frames in the same container without decoding or applying encoder delay."""
    return run("ffmpeg", path, "-nostdin", "-xerror", "-i", path,
               "-map", "0:a:0", "-c:a", "copy", "-f", "adts", "-")


def video(path):
    data = run("ffprobe", path, "-select_streams", "v:0", "-count_packets",
               "-show_entries", "stream=duration,nb_read_packets", "-of", "json", path)
    return json.loads(data)["streams"][0]


def main(source, playlist, saved):
    original = frames(source)
    if not original:
        raise SystemExit("No source frames")
    for path in (playlist, saved):
        decoded = frames(path)
        if original != decoded:
            raise SystemExit(f"{path.name} differs from source ({len(decoded)} vs {len(original)} frames)")
    # These fixtures copy AAC into the playlist and again into the downloaded MP4.
    # Decoding above catches damaged packets. The count also catches a missing track.
    expected_audio = audio_packets(source)
    audio = copied_aac(source) if expected_audio else None
    for path in (playlist, saved):
        count = audio_packets(path)
        if count != expected_audio:
            raise SystemExit(f"{path.name} has {count} audio packets, expected {expected_audio}")
        if audio is not None and (not audio or copied_aac(path) != audio):
            raise SystemExit(f"{path.name} has different AAC audio despite matching packet counts")
    track = video(saved)
    if int(track["nb_read_packets"]) != len(original):
        raise SystemExit("Expected exactly one MP4 video sample per picture")
    if abs(float(track["duration"]) - float(video(source)["duration"])) > 0.001:
        raise SystemExit("Video track duration differs by more than 1 ms")
    print(f'{len(original)} frames and {expected_audio} audio packets, including the last frame. Video duration {track["duration"]} s.')


if __name__ == "__main__":
    if len(sys.argv) != 4:
        raise SystemExit(__doc__)
    main(*(Path(arg).resolve(strict=True) for arg in sys.argv[1:]))
