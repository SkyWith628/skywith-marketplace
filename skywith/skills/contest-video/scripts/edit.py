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
  "cover": {"shot": "s03", "at": 2.5, "intro": 1.5},
  "bgm": "video/assets/bgm.mp3", "bgm_volume": 0.12,
  "subtitles": true, "font": "Noto Sans CJK KR",
  "out": "video/final.mp4"
}
장면 길이는 manifest의 (나레이션 길이 + gap)을 따르고(또는 shot의 "seconds"), 자막은 실제로 놓인 위치로 다시 만든다.
녹화가 장면보다 길면 뒤가 잘린다. "fit": "speed"를 주면 장면 전체를 빠르게 해서 길이에 맞춘다.

표지(cover): title이 있으면 기본으로 만든다. "cover": false면 끈다.
- video/cover.png (1280x720, YouTube 썸네일용): 장면 shot의 at초 화면 위에 제목(title.text)과 부제(title.sub).
  shot·at을 안 주면 확대(zoom)가 있는 마지막 장면의 확대 한가운데, 없으면 첫 장면 60% 지점.
- 영상 맨 앞 표지 카드: 같은 그림(1920x1080)을 intro초(기본 1.5, 0이면 없음) 보여 준 뒤 시작한다.
  표지 카드가 있으면 첫 장면 위 제목 띠는 그리지 않는다(같은 말을 두 번 하지 않게).
"""
from __future__ import annotations

import argparse
import json
import shutil
import subprocess
import unicodedata
import sys
import tempfile
from pathlib import Path

W, H, FPS = 1920, 1080, 30
RAMP = 0.6  # 확대가 들어가고 나오는 시간(초)


def run(cmd: list[str], dry: bool) -> None:
    print("$ " + " ".join(cmd if len(cmd) < 40 else cmd[:40] + ["..."]))
    if not dry:
        subprocess.run(cmd, check=True)


def srt_time(seconds: float) -> str:
    ms = int(round(seconds * 1000))
    h, ms = divmod(ms, 3_600_000)
    m, ms = divmod(ms, 60_000)
    sec, ms = divmod(ms, 1000)
    return f"{h:02}:{m:02}:{sec:02},{ms:03}"


def probe_duration(path: Path) -> float:
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)],
                         capture_output=True, text=True, check=True).stdout.strip()
    return float(out or 0)


def _fc(args: list[str]) -> str:
    try:
        return subprocess.run(["fc-" + args[0], *args[1:]], capture_output=True, text=True, check=True).stdout.strip()
    except (OSError, subprocess.CalledProcessError):
        return ""


def font_file(name: str) -> tuple[str, str]:
    """(글꼴 파일, 실제 글꼴 이름). fc-match는 없는 글꼴도 대체 글꼴을 돌려주므로 이름을 확인한다.
    요청한 글꼴이 없으면 한글을 그릴 수 있는 다른 글꼴을 쓰고, 그것도 없으면 ("", "")."""
    got = _fc(["match", "-f", "%{family}\n%{file}", name]).split("\n")
    if len(got) == 2 and name.lower() in got[0].lower():
        return got[1], name
    ko = [l for l in _fc(["list", ":lang=ko", "file", "family"]).splitlines() if ":" in l]
    if not ko:
        return "", ""
    # Noto·Nanum 같은 본문용 글꼴을 먼저, 비트맵·Mono는 뒤로.
    ko.sort(key=lambda l: (not any(k in l for k in ("Noto", "Nanum", "Pretendard")), "Mono" in l or "Unifont" in l))
    path, fam = ko[0].split(":", 1)
    return path.strip(), fam.strip().split(",")[0]


def text_width(text: str) -> float:
    """대략적인 글자 폭(한글·전각 1, 나머지 0.55)."""
    return sum(1.0 if unicodedata.east_asian_width(c) in "WF" else 0.55 for c in text)


def wrap(text: str, width: float) -> list[str]:
    """단어 단위로 width 폭(text_width 기준)에 맞춰 줄을 나눈다."""
    lines: list[str] = []
    cur = ""
    for word in text.split():
        trial = f"{cur} {word}".strip()
        if cur and text_width(trial) > width:
            lines.append(cur)
            cur = word
        else:
            cur = trial
    if cur:
        lines.append(cur)
    return lines


def cover_filter(ffile: str, tmp: Path, title: dict, w: int, h: int) -> str:
    """앱 화면 위에 아래쪽 어두운 띠와 큰 제목(최대 2줄)·부제를 올린다. 길면 글자를 줄인다."""
    k = w / 1280
    margin = 72 * k
    for base in (76, 68, 60, 54, 48):
        size = int(base * k)
        lines = wrap(title["text"], (w - 2 * margin) / size)
        if len(lines) <= 2 and all(text_width(l) * size <= w - 2 * margin for l in lines):
            break
    lines = lines[:2]
    text = tmp / f"cover-title-{w}.txt"
    text.write_text("\n".join(lines), encoding="utf-8")
    line_h = int(size * 1.45)  # drawtext 줄 높이(CJK 글꼴은 글자 크기의 약 1.45배)
    sub = title.get("sub", "")
    sub_size = int(36 * k)
    pad = int(44 * k)
    band = pad + int(24 * k) + len(lines) * line_h + (int(sub_size * 1.6) if sub else 0) + pad
    top = h - band
    f = [
        f"scale={w}:{h}:force_original_aspect_ratio=increase,crop={w}:{h}",
        f"drawbox=x=0:y={top}:w=iw:h={band}:color=black@0.74:t=fill",
        f"drawbox=x={int(margin)}:y={top + pad}:w={int(64 * k)}:h={max(2, int(8 * k))}:color=0xFFC83D:t=fill",
        f"drawtext=fontfile='{ffile}':textfile='{text}':fontsize={size}:fontcolor=white"
        f":line_spacing=0:x={int(margin)}:y={top + pad + int(24 * k)}",
    ]
    if sub:
        sf = tmp / f"cover-sub-{w}.txt"
        sf.write_text(sub, encoding="utf-8")
        f.append(f"drawtext=fontfile='{ffile}':textfile='{sf}':fontsize={sub_size}:fontcolor=white@0.85"
                 f":x={int(margin)}:y={h - pad - sub_size}")
    return ",".join(f)


def zoom_filter(zooms: list[dict]) -> str:
    """시간에 따라 확대했다가 돌아오는 필터. 확대 구간이 없으면 빈 문자열."""
    if not zooms:
        return ""
    z_terms = []
    # 확대 구간 밖에서는 가운데(0.5)를 기준으로 한다. x·y가 0(왼쪽·위 끝)이어도 그대로 쓴다.
    xexpr = yexpr = "0.5"
    for z in reversed(zooms):
        a, d, s = float(z["at"]), float(z["dur"]), float(z.get("scale", 1.3))
        ramp = f"clip((t-{a})/{RAMP}\\,0\\,1)*clip(({a + d}-t)/{RAMP}\\,0\\,1)"
        z_terms.append(f"({s - 1})*{ramp}")
        inside = f"between(t\\,{a}\\,{a + d})"
        xexpr = f"if({inside}\\,{float(z.get('x', 0.5))}\\,{xexpr})"
        yexpr = f"if({inside}\\,{float(z.get('y', 0.5))}\\,{yexpr})"
    zexpr = "1+" + "+".join(z_terms)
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

    # 글꼴: 없는 글꼴을 대체 글꼴로 조용히 바꾸면 한글 제목이 네모(□)로 나온다. 먼저 확인한다.
    font = cfg.get("font", "Noto Sans CJK KR")
    ffile, font_used = font_file(font)
    title = cfg.get("title")
    if not ffile and (title or cfg.get("subtitles", True)):
        print(f"한글 글꼴이 없습니다. 'apt-get install -y fonts-noto-cjk' 후 다시 실행하세요 (요청 글꼴: {font}).", file=sys.stderr)
        return 2
    if ffile and font_used != font:
        print(f"경고: 글꼴 '{font}'이 없어 '{font_used}'({ffile})로 대신합니다. 원하는 글꼴은 'apt-get install -y fonts-noto-cjk'.", file=sys.stderr)

    cover = cfg.get("cover", {})
    if cover is True:
        cover = {}
    if not title or cover is False:
        cover = None
    intro = float(cover.get("intro", 1.5)) if cover is not None else 0.0

    tmp = Path(tempfile.mkdtemp(prefix="contest-video-"))
    parts: list[Path] = []
    shot_parts: dict[str, tuple[Path, float]] = {}
    starts: list[tuple[Path, float]] = []
    cues: list[tuple[float, float, str]] = []
    cursor = intro
    for shot in cfg["shots"]:
        sid = shot["id"]
        length = float(shot.get("seconds", lines[sid]["duration"] + gap if sid in lines else 3.0))
        src = Path(shot.get("src", args.raw / f"{sid}.webm"))
        speed = ""
        if shot.get("fit") == "speed" and not args.dry_run:
            raw_len = probe_duration(src) - float(shot.get("trim_start", 0))
            if raw_len > length + 0.05:
                speed = f"setpts=PTS*{length / raw_len:.5f},"
                print(f"{sid}: {raw_len:.1f}초를 {length:.1f}초로 빠르게 ({raw_len / length:.2f}배)")
        vf = (
            speed + f"fps={FPS},scale={W}:{H}:force_original_aspect_ratio=decrease,pad={W}:{H}:(ow-iw)/2:(oh-ih)/2:color=white,"
            f"tpad=stop_mode=clone:stop_duration={length},trim=duration={length:.3f}" + zoom_filter(shot.get("zoom", [])) + ",format=yuv420p"
        )
        part = tmp / f"{sid}.mp4"
        run(["ffmpeg", "-y", "-v", "error", "-ss", str(shot.get("trim_start", 0)), "-i", str(src),
             "-vf", vf, "-an", "-c:v", "libx264", "-preset", "medium", "-crf", "16", str(part)], args.dry_run)
        parts.append(part)
        shot_parts[sid] = (part, length)
        if sid in lines:
            starts.append((narr_dir / lines[sid]["file"], cursor))
            cues.append((cursor, cursor + lines[sid]["duration"], lines[sid]["text"]))
        cursor += length

    if cover is not None:
        # 표지 바탕 화면 고르기: 지정한 장면·시각, 없으면 확대가 있는 마지막 장면의 확대 한가운데.
        shots = cfg["shots"]
        pick = cover.get("shot")
        at = cover.get("at")
        if pick is None:
            zoomed = [sh for sh in shots if sh.get("zoom")]
            if zoomed:
                pick = zoomed[-1]["id"]
                z = zoomed[-1]["zoom"][0]
                at = at if at is not None else float(z["at"]) + float(z["dur"]) / 2
            else:
                pick = shots[0]["id"]
        if pick not in shot_parts:
            print(f"표지 장면 '{pick}'이 shots에 없습니다.", file=sys.stderr)
            return 2
        part, length = shot_parts[pick]
        at = min(float(at if at is not None else length * 0.6), max(0.0, length - 0.05))
        frame = tmp / "cover-frame.png"
        run(["ffmpeg", "-y", "-v", "error", "-ss", f"{at:.3f}", "-i", str(part), "-frames:v", "1", "-update", "1", str(frame)], args.dry_run)
        cover_png = Path(cover.get("out", out.parent / "cover.png"))
        run(["ffmpeg", "-y", "-v", "error", "-i", str(frame), "-vf", cover_filter(ffile, tmp, title, 1280, 720),
             "-frames:v", "1", "-update", "1", str(cover_png)], args.dry_run)
        print(f"표지 {cover_png} ({pick} {at:.1f}초 화면)")
        if intro > 0:
            card = tmp / "cover-1080.png"
            run(["ffmpeg", "-y", "-v", "error", "-i", str(frame), "-vf", cover_filter(ffile, tmp, title, W, H),
                 "-frames:v", "1", "-update", "1", str(card)], args.dry_run)
            intro_part = tmp / "intro.mp4"
            run(["ffmpeg", "-y", "-v", "error", "-loop", "1", "-framerate", str(FPS), "-i", str(card), "-t", f"{intro:.3f}",
                 "-vf", f"fps={FPS},format=yuv420p", "-an", "-c:v", "libx264", "-preset", "medium", "-crf", "16", str(intro_part)],
                args.dry_run)
            parts.insert(0, intro_part)

    listing = tmp / "parts.txt"
    listing.write_text("".join(f"file '{p}'\n" for p in parts), encoding="utf-8")
    joined = tmp / "joined.mp4"
    run(["ffmpeg", "-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", str(listing), "-c", "copy", str(joined)], args.dry_run)

    # 영상 위 글자: 첫 장면 제목(위쪽 띠, 자막과 겹치지 않게), 나레이션 자막(반투명 상자).
    # 표지 카드가 앞에 있으면 제목 띠는 생략한다.
    vfilters: list[str] = []
    if title and intro <= 0:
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
    # 자막은 실제 배치한 위치(cues)로 다시 만든다. 장면을 빼거나 길이를 바꿔도 소리와 맞는다.
    srt = tmp / "final.srt"
    srt.write_text("".join(f"{i}\n{srt_time(a)} --> {srt_time(b)}\n{t}\n\n" for i, (a, b, t) in enumerate(cues, 1)), encoding="utf-8")
    if cfg.get("subtitles", True) and cues:
        # BorderStyle=4: 줄 전체에 BackColour 상자(반투명). 3은 OutlineColour 불투명 상자에 위쪽이 톱니처럼 나온다.
        style = (f"FontName={font_used},FontSize=20,PrimaryColour=&H00FFFFFF,BackColour=&H60000000,"
                 "BorderStyle=4,Outline=1,Shadow=0,MarginV=26")
        vfilters.append(f"subtitles='{srt}':force_style='{style}'")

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
