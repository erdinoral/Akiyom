"""Akiyom scroll-world hero: local asset pipeline (Qwen-Image stills + MiniMax H3 FL2VA clips).

Usage (any Python 3.10+, stdlib only):
  python generate.py stills            # Qwen keyframes -> WORK/keyframes/*.png
  python generate.py queue [draft|final_suggestion]
                                       # copy keyframes to ComfyUI input, queue H3 storyboard
  python generate.py status            # show queued H3 job progress
  python generate.py collect           # copy finished H3 clips -> WORK/clips/<clip-id>.mp4
  python generate.py encode            # ffmpeg -> public/scroll-world/ (desktop + mobile + webp posters)

Env: COMFY_URL (default http://127.0.0.1:8188), STUDIO_URL (default http://127.0.0.1:42003),
     H3_ROOT (default D:/pinokio/api/minimax-h3-studio.git), SW_WORK (default %TEMP%/sw-gen).
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.parse
import urllib.request
import uuid
from pathlib import Path

HERE = Path(__file__).resolve().parent
SITE = HERE.parents[1]
RECIPE = json.loads((HERE / "recipe.json").read_text(encoding="utf-8"))
COMFY = os.environ.get("COMFY_URL", "http://127.0.0.1:8188").rstrip("/")
STUDIO = os.environ.get("STUDIO_URL", "http://127.0.0.1:42003").rstrip("/")
H3_ROOT = Path(os.environ.get("H3_ROOT", "D:/pinokio/api/minimax-h3-studio.git"))
WORK = Path(os.environ.get("SW_WORK", Path(tempfile.gettempdir()) / "sw-gen"))
KEYS = WORK / "keyframes"
CLIPS = WORK / "clips"
STATE = WORK / "state.json"
OUT = SITE / "public" / "scroll-world"

QWEN_T2I = "qwen_image_2512_fp8_e4m3fn.safetensors"
QWEN_EDIT = "qwen_image_edit_2511_fp8mixed.safetensors"
QWEN_CLIP = "qwen_2.5_vl_7b_fp8_scaled.safetensors"
QWEN_VAE = "qwen_image_vae.safetensors"


def http_json(url, payload=None, timeout=60):
    data = None if payload is None else json.dumps(payload).encode()
    req = urllib.request.Request(url, data=data, headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        body = r.read()
    return json.loads(body) if body else {}


def load_state():
    return json.loads(STATE.read_text(encoding="utf-8")) if STATE.exists() else {}


def save_state(state):
    WORK.mkdir(parents=True, exist_ok=True)
    STATE.write_text(json.dumps(state, indent=2, ensure_ascii=False), encoding="utf-8")


def base_nodes(unet):
    return {
        "10": {"class_type": "UNETLoader", "inputs": {"unet_name": unet, "weight_dtype": "default"}},
        "12": {"class_type": "ModelSamplingAuraFlow", "inputs": {"model": ["10", 0], "shift": 3.1}},
        "20": {"class_type": "CLIPLoader", "inputs": {"clip_name": QWEN_CLIP, "type": "qwen_image", "device": "default"}},
        "21": {"class_type": "VAELoader", "inputs": {"vae_name": QWEN_VAE}},
    }


def t2i_graph(prompt, negative, seed, steps, w, h, prefix):
    g = base_nodes(QWEN_T2I)
    g.update({
        "30": {"class_type": "CLIPTextEncode", "inputs": {"clip": ["20", 0], "text": prompt}},
        "31": {"class_type": "CLIPTextEncode", "inputs": {"clip": ["20", 0], "text": negative}},
        "40": {"class_type": "EmptySD3LatentImage", "inputs": {"width": w, "height": h, "batch_size": 1}},
        "50": {"class_type": "KSampler", "inputs": {
            "model": ["12", 0], "positive": ["30", 0], "negative": ["31", 0], "latent_image": ["40", 0],
            "seed": seed, "steps": steps, "cfg": 4.0, "sampler_name": "euler", "scheduler": "simple", "denoise": 1.0}},
        "60": {"class_type": "VAEDecode", "inputs": {"samples": ["50", 0], "vae": ["21", 0]}},
        "70": {"class_type": "SaveImage", "inputs": {"images": ["60", 0], "filename_prefix": prefix}},
    })
    return g


def edit_graph(prompt, source_name, seed, steps, w, h, prefix):
    g = base_nodes(QWEN_EDIT)
    g.update({
        "25": {"class_type": "LoadImage", "inputs": {"image": source_name}},
        "30": {"class_type": "TextEncodeQwenImageEditPlus", "inputs": {
            "clip": ["20", 0], "prompt": prompt, "vae": ["21", 0], "image1": ["25", 0]}},
        "31": {"class_type": "TextEncodeQwenImageEditPlus", "inputs": {
            "clip": ["20", 0], "prompt": "", "vae": ["21", 0], "image1": ["25", 0]}},
        "40": {"class_type": "EmptySD3LatentImage", "inputs": {"width": w, "height": h, "batch_size": 1}},
        "50": {"class_type": "KSampler", "inputs": {
            "model": ["12", 0], "positive": ["30", 0], "negative": ["31", 0], "latent_image": ["40", 0],
            "seed": seed, "steps": steps, "cfg": 4.0, "sampler_name": "euler", "scheduler": "simple", "denoise": 1.0}},
        "60": {"class_type": "VAEDecode", "inputs": {"samples": ["50", 0], "vae": ["21", 0]}},
        "70": {"class_type": "SaveImage", "inputs": {"images": ["60", 0], "filename_prefix": prefix}},
    })
    return g


def run_comfy(graph, timeout_s=1800):
    pid = http_json(f"{COMFY}/prompt", {"prompt": graph, "client_id": str(uuid.uuid4())})["prompt_id"]
    deadline = time.time() + timeout_s
    while time.time() < deadline:
        time.sleep(3)
        hist = http_json(f"{COMFY}/history/{pid}")
        if pid in hist:
            entry = hist[pid]
            status = entry.get("status", {})
            if status.get("status_str") == "error":
                raise RuntimeError(json.dumps(status)[:800])
            for out in entry.get("outputs", {}).values():
                for img in out.get("images", []):
                    q = urllib.parse.urlencode({"filename": img["filename"], "subfolder": img.get("subfolder", ""),
                                                "type": img.get("type", "output")})
                    with urllib.request.urlopen(f"{COMFY}/view?{q}", timeout=120) as r:
                        return r.read()
            if status.get("completed"):
                raise RuntimeError("Comfy finished without an image output")
    raise TimeoutError(f"Comfy prompt {pid} timed out")


def comfy_input_name(kf_id):
    return f"akiyom_sw_{kf_id}.png"


def stage_input(kf_id):
    dest = H3_ROOT / "app" / "input" / comfy_input_name(kf_id)
    shutil.copy2(KEYS / f"{kf_id}.png", dest)
    return dest.name


def cmd_stills():
    KEYS.mkdir(parents=True, exist_ok=True)
    q = RECIPE["qwen"]
    w, h = q["size"]
    style, neg = RECIPE["style"], RECIPE["negative"]
    # All text-to-image frames first, then edits: avoids swapping the two 20 GB Qwen models per frame.
    for kf in sorted(RECIPE["keyframes"], key=lambda k: k["kind"] != "t2i"):
        path = KEYS / f"{kf['id']}.png"
        if path.exists():
            print("skip", kf["id"])
            continue
        t0 = time.time()
        prompt = f"{kf['prompt']} {style}"
        if kf["kind"] == "t2i":
            graph = t2i_graph(prompt, neg, kf["seed"], q["steps"], w, h, f"akiyom_sw/{kf['id']}")
        else:
            src = stage_input(kf["source"])
            graph = edit_graph(prompt, src, kf["seed"], q["steps"], w, h, f"akiyom_sw/{kf['id']}")
        path.write_bytes(run_comfy(graph))
        print(f"ok {kf['id']} {time.time() - t0:.0f}s")
    http_json(f"{COMFY}/free", {"unload_models": True, "free_memory": True})


def cmd_queue(profile="draft"):
    cfg = RECIPE[profile]
    clips = RECIPE["clips"]
    order = [clips[0]["first"]] + [c["last"] for c in clips]
    for a, b in zip(clips, clips[1:]):
        assert a["last"] == b["first"], "clip chain must share keyframes"
    names = [stage_input(k) for k in order]
    spectrum = cfg.get("spectrum") or {}
    accel = {"spectrum_enabled": bool(spectrum.get("enabled"))}
    if spectrum.get("enabled"):
        weight = spectrum.get("blend_weight", 0.5)
        presets = {0.25: "light", 0.5: "balanced", 0.75: "strong"}
        if weight in presets:
            accel["spectrum_preset"] = presets[weight]
        else:
            accel.update({"spectrum_preset": "custom", "spectrum_blend_weight": weight})
    print("spectrum:", http_json(f"{STUDIO}/api/h3-acceleration", accel))
    body = {
        "image_names": names,
        "prompts": [c["prompt"] for c in clips],
        "duration": cfg["duration"],
        "aspect": RECIPE["qwen"]["aspect"],
        "quality": cfg["quality"],
        "steps": cfg["steps"],
        "seed": cfg["seed"],
        "sampler": cfg.get("sampler", "res_multistep"),
        "scheduler": cfg.get("scheduler", "simple"),
        "silent_audio": cfg.get("silent_audio", True),
        "purpose": "commercial",
    }
    res = http_json(f"{STUDIO}/api/storyboard", body, timeout=120)
    state = load_state()
    state[profile] = {"batch_id": res["batch_id"], "jobs": {c["id"]: j["id"] for c, j in zip(clips, res["jobs"])},
                      "queued_at": time.time()}
    state["active"] = profile
    save_state(state)
    print("queued", res["batch_id"], state[profile]["jobs"])


def jobs_by_id():
    return {j["id"]: j for j in http_json(f"{STUDIO}/api/jobs")["jobs"]}


def cmd_status():
    state = load_state()
    run = state[state["active"]]
    jobs = jobs_by_id()
    for cid, jid in run["jobs"].items():
        j = jobs.get(jid, {})
        took = ""
        if j.get("started_at") and j.get("done_at"):
            took = f" {j['done_at'] - j['started_at']:.0f}s"
        print(f"{cid}: {j.get('status')} {j.get('progress')} {j.get('progress_label', '')}{took} {j.get('error') or ''}")


def cmd_collect():
    state = load_state()
    run = state[state["active"]]
    jobs = jobs_by_id()
    CLIPS.mkdir(parents=True, exist_ok=True)
    for cid, jid in run["jobs"].items():
        j = jobs.get(jid, {})
        if j.get("status") == "done" and j.get("local_path"):
            shutil.copy2(j["local_path"], CLIPS / f"{cid}.mp4")
            print("collected", cid)
        else:
            print("not ready", cid, j.get("status"))


def ffmpeg(*args):
    subprocess.run(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", *args], check=True)


def cmd_encode():
    OUT.mkdir(parents=True, exist_ok=True)
    for c in RECIPE["clips"]:
        src = CLIPS / f"{c['id']}.mp4"
        if not src.exists():
            print("missing", c["id"])
            continue
        common = ["-an", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-preset", "slow"]
        ffmpeg("-i", str(src), *common, "-crf", "20", "-g", "8", "-keyint_min", "8", "-sc_threshold", "0",
               str(OUT / f"{c['id']}.mp4"))
        ffmpeg("-i", str(src), "-vf", "scale=-2:480", *common, "-crf", "24", "-g", "4", "-keyint_min", "4",
               "-sc_threshold", "0", str(OUT / f"{c['id']}-m.mp4"))
        print("encoded", c["id"])
    for kf in RECIPE["keyframes"]:
        src = KEYS / f"{kf['id']}.png"
        if src.exists() and "wide" in kf["id"]:
            ffmpeg("-i", str(src), "-vf", "scale=1280:-2", "-c:v", "libwebp", "-quality", "80",
                   str(OUT / f"{kf['id']}.webp"))
    for f in sorted(OUT.iterdir()):
        print(f"{f.name}: {f.stat().st_size / 1024:.0f} KB")


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else "status"
    {"stills": cmd_stills, "queue": lambda: cmd_queue(sys.argv[2] if len(sys.argv) > 2 else "draft"),
     "status": cmd_status, "collect": cmd_collect, "encode": cmd_encode}[cmd]()
