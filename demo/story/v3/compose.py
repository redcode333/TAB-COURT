# Builds the v3 story video from:
#   - sketch scenes (1, 2, 3, 4, 9, 10): hand-drawn SVG, animated frame by frame (sketch.html)
#   - courtroom footage (5, 6, 7, 8): cut from the current story video, bottom captions cropped away
#   - sketch-style word-timed captions (Segoe Print on a cream card)
#   - the story's own music bed (kept, so the timing stays identical)
# Output: v3/story-v3-silent.mp4 (music only). Voice is added afterwards by add_voice.py.
import json, os, shutil, subprocess
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
STORY = os.path.dirname(HERE)
BUILD = os.path.join(HERE, "build")
FFBIN = r"C:\Users\abhinav\AppData\Local\Microsoft\WinGet\Packages\Gyan.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe\ffmpeg-9.1-full_build\bin"
FF, FP = os.path.join(FFBIN, "ffmpeg.exe"), os.path.join(FFBIN, "ffprobe.exe")
FPS = 30
SKETCH = {"s1-midnight": "s1", "s2-later": "s2", "s3-lists": "s3", "s4-idea": "s4", "s9-back": "s9", "s10-outro": "s10"}
LEAD_IN = 0.35

cfg = json.load(open(os.path.join(STORY, "v2", "scenes.json"), encoding="utf-8"))  # fun lines + timings
SCENES = cfg["scenes"]


def run(*args):
    subprocess.run([FF, "-y", "-loglevel", "error", *args], check=True)


def probe(path):
    return float(subprocess.run([FP, "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path],
                                capture_output=True, text=True, check=True).stdout.strip())


def render_sketches():
    frames_root = os.path.join(BUILD, "frames")
    os.makedirs(frames_root, exist_ok=True)
    with sync_playwright() as p:
        b = p.chromium.launch(headless=True)
        page = b.new_page(viewport={"width": 1920, "height": 1080}, device_scale_factor=1)
        page.goto("file:///" + os.path.join(HERE, "sketch.html").replace("\\", "/"))
        page.wait_for_timeout(500)
        for s in SCENES:
            if s["id"] not in SKETCH:
                continue
            name = SKETCH[s["id"]]
            d = s["dur"]
            out_dir = os.path.join(frames_root, name)
            os.makedirs(out_dir, exist_ok=True)
            for f in os.listdir(out_dir):
                os.remove(os.path.join(out_dir, f))
            n = int(round(d * FPS))
            for i in range(n):
                page.evaluate(f"setScene('{name}', {i / FPS})")
                page.screenshot(path=os.path.join(out_dir, f"f{i:05d}.png"))
            seg = os.path.join(BUILD, "seg", f"{s['id']}.mp4")
            os.makedirs(os.path.dirname(seg), exist_ok=True)
            run("-framerate", str(FPS), "-i", os.path.join(out_dir, "f%05d.png"), "-c:v", "libx264",
                "-pix_fmt", "yuv420p", "-crf", "16", "-r", str(FPS), seg)
            print("sketch", s["id"], n, "frames", flush=True)
        b.close()


def footage_segment(s):
    seg = os.path.join(BUILD, "seg", f"{s['id']}.mp4")
    os.makedirs(os.path.dirname(seg), exist_ok=True)
    # the old footage has white caption pills along the bottom: crop them off, then fill the frame
    run("-ss", f"{s['start_src']:.3f}", "-t", f"{s['dur']:.3f}", "-i", os.path.join(STORY, "tab-court-demo.mp4"),
        "-vf", f"crop=1920:920:0:0,scale=1920:1080,fps={FPS},format=yuv420p",
        "-c:v", "libx264", "-crf", "16", "-preset", "medium", "-an", seg)
    return seg


def chunks_for(words, max_words=7):
    out, cur = [], []
    for w in words:
        cur.append(w)
        if len(cur) >= max_words or (w.endswith((".", "?", "!")) and len(cur) >= 3):
            out.append(cur); cur = []
    if cur:
        out.append(cur)
    return out


def caption_plan():
    plan = []
    for s in SCENES:
        mp3 = os.path.join(STORY, "v2", "voice", f"{s['id']}.mp3")
        d = probe(mp3)
        words = s["vo"].split()
        weights = [len(w) + 1 for w in words]
        total = sum(weights)
        t, starts = LEAD_IN, []
        for wgt in weights:
            starts.append((t, t + d * wgt / total))
            t += d * wgt / total
        k = 0
        for ch in chunks_for(words):
            i0 = k; k += len(ch)
            a = starts[i0][0]; bnd = starts[k - 1][1] + 0.1
            plan.append({"scene": s["id"], "text": " ".join(ch), "start": round(a, 3), "end": round(bnd, 3)})
    return plan


def caption_pngs(plan):
    cap_dir = os.path.join(BUILD, "captions")
    os.makedirs(cap_dir, exist_ok=True)
    html = os.path.join(cap_dir, "_c.html")
    with sync_playwright() as p:
        b = p.chromium.launch(headless=True)
        page = b.new_page(viewport={"width": 1920, "height": 1080})
        for i, item in enumerate(plan):
            open(html, "w", encoding="utf-8").write(f"""<!doctype html><html><head><meta charset="utf-8"><style>
html,body{{margin:0;background:transparent;width:1920px;height:1080px;overflow:hidden;}}
.bar{{position:absolute;left:0;right:0;bottom:56px;display:flex;justify-content:center;}}
.pill{{max-width:1240px;font-family:'Segoe Print','Ink Free',cursive;font-size:50px;line-height:1.25;color:#2a2420;
 text-align:center;padding:16px 42px;background:#ffffff;border:4px solid #2a2420;border-radius:22px 26px 20px 28px;
 transform:rotate(-1deg);box-shadow:8px 8px 0 #ffd84d;}}
</style></head><body><div class="bar"><div class="pill">{item["text"]}</div></div></body></html>""")
            page.goto("file:///" + html.replace("\\", "/"))
            page.wait_for_timeout(80)
            item["png"] = os.path.join(cap_dir, f"c{i:03d}.png")
            page.screenshot(path=item["png"], omit_background=True)
        b.close()
    return plan


def compose(plan):
    # captions per scene, timed relative to the scene start, then concat all scenes
    starts, t = {}, 0.0
    for s in SCENES:
        starts[s["id"]] = t; t += s["dur"]
    parts = []
    for s in SCENES:
        base = os.path.join(BUILD, "seg", f"{s['id']}.mp4")
        caps = [c for c in plan if c["scene"] == s["id"]]
        out = os.path.join(BUILD, "scn", f"{s['id']}.mp4")
        os.makedirs(os.path.dirname(out), exist_ok=True)
        cmd = [FF, "-y", "-loglevel", "error", "-i", base]
        for c in caps:
            cmd += ["-loop", "1", "-i", c["png"]]
        chain, label = "[0:v]format=yuv420p[b0]", "b0"
        for k, c in enumerate(caps):
            nxt = f"b{k+1}"
            chain += f";[{label}][{k+1}:v]overlay=0:0:enable='between(t,{c['start']},{c['end']})'[{nxt}]"
            label = nxt
        cmd += ["-filter_complex", chain, "-map", f"[{label}]", "-t", f"{s['dur']:.3f}", "-r", str(FPS),
                "-c:v", "libx264", "-crf", "16", "-pix_fmt", "yuv420p", "-an", out]
        subprocess.run(cmd, check=True)
        parts.append(out)
    lst = os.path.join(BUILD, "scn", "list.txt")
    with open(lst, "w") as f:
        for p in parts:
            f.write("file '" + p.replace("\\", "/") + "'\n")
    video = os.path.join(BUILD, "video.mp4")
    run("-f", "concat", "-safe", "0", "-i", lst, "-c", "copy", video)
    # the music bed: the story's own audio, same length and timing
    silent = os.path.join(HERE, "story-v3-silent.mp4")
    run("-i", video, "-i", os.path.join(STORY, "tab-court-demo.mp4"), "-map", "0:v", "-map", "1:a",
        "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-shortest", silent)
    print("wrote", silent)


if __name__ == "__main__":
    import sys
    os.makedirs(BUILD, exist_ok=True)
    for s in SCENES:
        s["start_src"] = s["start"]
    # footage scenes come from the current story video at their scene start
    for s in SCENES:
        if s["id"] not in SKETCH:
            footage_segment(s)
    render_sketches()
    plan = caption_pngs(caption_plan())
    compose(plan)
