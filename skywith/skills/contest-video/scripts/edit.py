#!/usr/bin/env python3
"""녹화한 장면과 나레이션을 합쳐 제출용 mp4를 만든다 (ffmpeg 필요).

사용: python edit.py video/edit.json [--manifest video/narration/manifest.json] [--dry-run]

edit.json 예:
{
  "shots": [
    {"id": "s01", "trim_start": 0.3, "zoom": [{"at": 2.0, "dur": 2.5, "x": 0.7, "y": 0.3, "scale": 1.35}]},
    {"id": "s02"}
  ],
  "title": {"text": "무엇을, 누구를 위해 한 줄", "sub": "작품 이름", "seconds": 4},
  "bgm": "video/assets/bgm.mp3", "bgm_volume": 0.12,
  "subtitles": true, "font": "Noto Sans CJK KR",
  "out": "video/final.mp4"
}
장면 길이는 manifest의 (나레이션 길이 + gap)을 따른다. 그래서 narration.srt 시각과 그대로 맞는다.
"""
from __future__ import annotations

import argparse
import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

W, H, FPS = 1920, 1080, 30
RAMP = 0.6  # 확대가 들어가고 나오는 시간(초)


def run(cmd: list[str], dry: bool) -> None:
    print("$ " + " ".join(cmd if len(cmd) < 40 else cmd[:40] + ["..."]))
    if not dry:
        subprocess.run(cmd, check=True)


def font_file(name: str) -> str:
    try:
        out = subprocess.run(["fc-match", "-f", "%{file}", name], capture_output=True, text=True, check=True).stdout.strip()
        return out
    except (OSError, subprocess.CalledProcessError):
        return ""


def zoom_filter(zooms: list[dict]) -> str:
    """시간에 따라 확대했다가 돌아오는 필터. 확대 구간이 없으면 빈 문자열."""
    if not zooms:
        return ""
    z_terms, x_terms, y_terms = [], [], []
    for z in zooms:
        a, d, s = float(z["at"]), float(z["dur"]), float(z.get("scale", 1.3))
        ramp = f"clip((t-{a})/{RAMP}\\,0\\,1)*clip(({a + d}-t)/{RAMP}\\,0\\,1)"
        z_terms.append(f"({s - 1})*{ramp}")
        inside = f"between(t\\,{a}\\,{a + d})"
        x_terms.append(f"{inside}*{float(z.get('x', 0.5))}")
        y_terms.append(f"{inside}*{float(z.get('y', 0.5))}")
    zexpr = "1+" + "+".join(z_terms)
    # 확대 구간 밖에서는 가운데(0.5)를 기준으로 한다.
    xexpr = f"if(gt({'+'.join(x_terms)}\\,0)\\,{'+'.join(x_terms)}\\,0.5)"
    yexpr = f"if(gt({'+'.join(y_terms)}\\,0)\\,{'+'.join(y_terms)}\\,0.5)"
    return (
        f",scale=w='trunc({W}*({zexpr})/2)*2':h='trunc({H}*({zexpr})/2)*2':eval=frame"
        f",crop={W}:{H}:x='(in_w-{W})*({xexpr})':y='(in_h-{H})*({yexpr})'"
    )


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("config", type=Path)
    ap.add_argument("--manifest", type=Path, default=Path("video/narration/manifest.json"))
    ap.add_argument("--raw", type=Path, default=Path("video/raw"))
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    if not shutil.which("ffmpeg"):
        print("ffmpeg가 없습니다.", file=sys.stderr)
        return 2
    cfg = json.loads(args.config.read_text(encoding="utf-8"))
    man = json.loads(args.manifest.read_text(encoding="utf-8"))
    gap = float(man.get("gap", 0.35))
    lines = {l["id"]: l for l in man["lines"]}
    narr_dir = args.manifest.parent
    out = Path(cfg.get("out", "video/final.mp4"))
    out.parent.mkdir(parents=True, exist_ok=True)

    tmp = Path(tempfile.mkdtemp(prefix="contest-video-"))
    parts: list[Path] = []
    starts: list[tuple[Path, float]] = []
    cursor = 0.0
    for shot in cfg["shots"]:
        sid = shot["id"]
        length = float(shot.get("seconds", lines[sid]["duration"] + gap if sid in lines else 3.0))
        src = Path(shot.get("src", args.raw / f"{sid}.webm"))
        vf = (
            f"fps={FPS},scale={W}:{H}:force_original_aspect_ratio=decrease,pad={W}:{H}:(ow-iw)/2:(oh-ih)/2:color=white,"
            f"tpad=stop_mode=clone:stop_duration={length}" + zoom_filter(shot.get("zoom", [])) + ",format=yuv420p"
        )
        part = tmp / f"{sid}.mp4"
        run(["ffmpeg", "-y", "-v", "error", "-ss", str(shot.get("trim_start", 0)), "-i", str(src), "-t", f"{length:.3f}",
             "-vf", vf, "-an", "-c:v", "libx264", "-preset", "medium", "-crf", "16", str(part)], args.dry_run)
        parts.append(part)
        if sid in lines:
            starts.append((narr_dir / lines[sid]["file"], cursor))
        cursor += length

    listing = tmp / "parts.txt"
    listing.write_text("".join(f"file '{p}'\n" for p in parts), encoding="utf-8")
    joined = tmp / "joined.mp4"
    run(["ffmpeg", "-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", str(listing), "-c", "copy", str(joined)], args.dry_run)

    # 영상 위 글자: 첫 장면 제목(위쪽 띠, 자막과 겹치지 않게), 나레이션 자막(반투명 상자).
    font = cfg.get("font", "Noto Sans CJK KR")
    ffile = font_file(font)
    vfilters: list[str] = []
    title = cfg.get("title")
    if title and ffile:
        secs = float(title.get("seconds", 4))
        fade = f"if(lt(t\\,0.3)\\,t/0.3\\,if(gt(t\\,{secs - 0.4})\\,max(0\\,({secs}-t)/0.4)\\,1))"
        text_file = tmp / "title.txt"
        text_file.write_text(title["text"], encoding="utf-8")
        vfilters.append(f"drawbox=x=0:y=0:w=iw:h=210:color=black@0.62:t=fill:enable='lt(t\\,{secs})'")
        vfilters.append(f"drawtext=fontfile='{ffile}':textfile='{text_file}':fontsize=54:fontcolor=white:x=96:y=56:alpha='{fade}':enable='lt(t\\,{secs})'")
        if title.get("sub"):
            sub_file = tmp / "sub.txt"
            sub_file.write_text(title["sub"], encoding="utf-8")
            vfilters.append(f"drawtext=fontfile='{ffile}':textfile='{sub_file}':fontsize=34:fontcolor=white@0.85:x=96:y=132:alpha='{fade}':enable='lt(t\\,{secs})'")
    srt = narr_dir / "narration.srt"
    if cfg.get("subtitles", True) and srt.exists():
        style = f"FontName={font},FontSize=20,PrimaryColour=&H00FFFFFF,BackColour=&H90000000,BorderStyle=3,Outline=8,Shadow=0,MarginV=48"
        vfilters.append(f"subtitles='{srt}':force_style='{style}'")
    elif not ffile and title:
        print(f"경고: 글꼴 '{font}'을 찾지 못해 제목을 넣지 않았습니다 (apt-get install fonts-noto-cjk).", file=sys.stderr)

    # 소리: 문장별 나레이션을 제자리에 두고, 배경음은 나레이션이 나올 때 줄인다.
    cmd = ["ffmpeg", "-y", "-v", "error", "-i", str(joined)]
    for f, _ in starts:
        cmd += ["-i", str(f)]
    afil: list[str] = []
    labels = []
    for i, (_, st) in enumerate(starts, start=1):
        ms = int(st * 1000)
        afil.append(f"[{i}:a]aresample=48000,adelay={ms}|{ms}[n{i}]")
        labels.append(f"[n{i}]")
    if labels:
        afil.append(f"{''.join(labels)}amix=inputs={len(labels)}:normalize=0,apad[narr]")
    bgm = cfg.get("bgm")
    total = cursor
    if bgm and Path(bgm).exists():
        cmd += ["-stream_loop", "-1", "-i", bgm]
        bi = len(starts) + 1
        vol = float(cfg.get("bgm_volume", 0.12))
        afil.append(f"[{bi}:a]aresample=48000,volume={vol},afade=t=in:d=1.5,afade=t=out:st={max(0, total - 2.5)}:d=2.5[bg]")
        if labels:
            afil.append("[narr]asplit[narr1][narr2]")
            afil.append("[bg][narr1]sidechaincompress=threshold=0.03:ratio=8:attack=20:release=400[duck]")
            afil.append("[duck][narr2]amix=inputs=2:normalize=0[mix]")
        else:
            afil.append("[bg]anull[mix]")
    else:
        afil.append("[narr]anull[mix]" if labels else "anullsrc=r=48000:cl=stereo[mix]")
    afil.append("[mix]loudnorm=I=-14:TP=-1.5:LRA=11[aout]")
    fc = ";".join(afil)
    if vfilters:
        fc = f"[0:v]{','.join(vfilters)}[vout];" + fc
        vmap = "[vout]"
    else:
        vmap = "0:v"
    cmd += ["-filter_complex", fc, "-map", vmap, "-map", "[aout]", "-t", f"{total:.3f}",
            "-c:v", "libx264", "-preset", "slow", "-crf", "18", "-pix_fmt", "yuv420p", "-r", str(FPS),
            "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-movflags", "+faststart", str(out)]
    run(cmd, args.dry_run)
    if not args.dry_run:
        shutil.rmtree(tmp, ignore_errors=True)
    print(f"완성 {out} ({total:.1f}초)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
