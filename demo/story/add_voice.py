"""
Adds a soft, natural female voiceover to tab-court-demo.mp4.

Setup (once):
    pip install edge-tts
    winget install Gyan.FFmpeg        (Windows; macOS: brew install ffmpeg)

Run (in this folder):
    python add_voice.py
    python add_voice.py --voice en-US-EmmaNeural        # try another voice
    python add_voice.py --voice en-IN-NeerjaNeural --rate -4%

List voices:  edge-tts --list-voices
Output:       tab-court-demo-voiced.mp4
"""
import argparse, asyncio, json, os, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))


def duration(path):
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path],
                         capture_output=True, text=True, check=True).stdout.strip()
    return float(out)


async def synth(text, voice, rate, pitch, path):
    import edge_tts
    await edge_tts.Communicate(text, voice, rate=rate, pitch=pitch).save(path)


def main():
    cfg = json.load(open(os.path.join(HERE, "scenes.json"), encoding="utf-8"))
    ap = argparse.ArgumentParser()
    ap.add_argument("--voice", default=cfg["voice"])
    ap.add_argument("--rate", default=cfg["rate"])
    ap.add_argument("--pitch", default=cfg["pitch"])
    ap.add_argument("--video", default=os.path.join(HERE, "tab-court-demo.mp4"))
    ap.add_argument("--out", default=os.path.join(HERE, "tab-court-demo-voiced.mp4"))
    a = ap.parse_args()

    try:
        import edge_tts  # noqa: F401
    except ImportError:
        sys.exit("Install the voice engine first:  pip install edge-tts")

    vdir = os.path.join(HERE, "voice")
    os.makedirs(vdir, exist_ok=True)
    clips = []
    for s in cfg["scenes"]:
        path = os.path.join(vdir, f"{s['id']}.mp3")
        print(f"Voicing {s['id']} ...")
        asyncio.run(synth(s["vo"], a.voice, a.rate, a.pitch, path))
        d = duration(path)
        room = s["dur"] - cfg["lead_in"]
        flag = "" if d <= room else f"   <-- {d - room:.1f}s too long; try --rate -2% or +4%"
        print(f"   {d:.1f}s of {room:.1f}s{flag}")
        clips.append((path, s["start"] + cfg["lead_in"]))

    cmd = ["ffmpeg", "-y", "-i", a.video]
    for p, _ in clips:
        cmd += ["-i", p]
    parts = []
    for i, (_, start) in enumerate(clips, 1):
        ms = int(start * 1000)
        parts.append(f"[{i}:a]aresample=48000,aformat=channel_layouts=stereo,adelay={ms}|{ms},volume=1.0[v{i}]")
    mix = "".join(f"[v{i}]" for i in range(1, len(clips) + 1))
    parts.append(f"{mix}amix=inputs={len(clips)}:normalize=0,asplit=2[vo][key]")
    # music gently ducks under the voice, then everything is levelled for social platforms
    parts.append("[0:a]aresample=48000,volume=0.9[mus]")
    parts.append("[mus][key]sidechaincompress=threshold=0.02:ratio=5:attack=30:release=600[duck]")
    parts.append("[duck][vo]amix=inputs=2:normalize=0,loudnorm=I=-16:TP=-1.5:LRA=11[a]")
    cmd += ["-filter_complex", ";".join(parts), "-map", "0:v", "-map", "[a]",
            "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-shortest", a.out]
    print("Mixing ...")
    subprocess.run(cmd, check=True)
    print(f"\nDone: {a.out}")


if __name__ == "__main__":
    main()
