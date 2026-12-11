#!/usr/bin/env python3
"""ElevenLabs 복제 목소리로 대본을 문장 단위 나레이션으로 만든다.

입력: 대본 JSON  [{"id": "s01", "text": "..."}, ...]  (장면 순서대로)
출력: <out>/<id>.mp3, <out>/<id>.json(글자별 타이밍), <out>/narration.srt, <out>/manifest.json

키는 환경 변수 ELEVENLABS_API_KEY에서만 읽는다. 출력·로그에 키를 쓰지 않는다.
목소리 설정은 --voice-config(평평한 key: value YAML, 예: contest-hub/profile/voice.yaml)에서 읽는다.
표준 라이브러리만 쓴다.

예: python narrate.py script.json --voice-config ~/dev/contest-hub/profile/voice.yaml --out video/narration
"""
from __future__ import annotations

import argparse
import base64
import json
import os
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

API = "https://api.elevenlabs.io/v1/text-to-speech/{voice_id}/with-timestamps"
SETTING_KEYS = ("stability", "similarity_boost", "style", "speed", "use_speaker_boost")


def read_flat_yaml(path: Path) -> dict[str, object]:
    """최상위 'key: value'만 읽는다(중첩·목록 없음). 숫자·불리언은 변환한다."""
    out: dict[str, object] = {}
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.split(" #", 1)[0].strip()
        if not line or line.startswith("#") or ":" not in line or raw.startswith((" ", "\t")):
            continue
        key, value = (part.strip() for part in line.split(":", 1))
        value = value.strip("\"'")
        if value.lower() in ("true", "false"):
            out[key] = value.lower() == "true"
        else:
            try:
                out[key] = float(value) if "." in value else int(value)
            except ValueError:
                out[key] = value
    return out


def srt_time(seconds: float) -> str:
    ms = int(round(seconds * 1000))
    h, ms = divmod(ms, 3_600_000)
    m, ms = divmod(ms, 60_000)
    s, ms = divmod(ms, 1000)
    return f"{h:02}:{m:02}:{s:02},{ms:03}"


def synthesize(key: str, voice_id: str, body: dict, output_format: str) -> dict:
    url = API.format(voice_id=voice_id) + f"?output_format={output_format}"
    req = urllib.request.Request(
        url,
        data=json.dumps(body).encode("utf-8"),
        headers={"xi-api-key": key, "Content-Type": "application/json", "Accept": "application/json"},
        method="POST",
    )
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=120) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as err:
            detail = err.read().decode("utf-8", "replace")[:300]
            if err.code in (429, 500, 502, 503) and attempt < 3:
                time.sleep(2 ** attempt * 2)
                continue
            raise SystemExit(f"ElevenLabs {err.code}: {detail}") from None
        except urllib.error.URLError as err:
            raise SystemExit(f"ElevenLabs에 연결하지 못했습니다: {err.reason} (네트워크 허용 목록에 api.elevenlabs.io가 있는지 확인)") from None
    raise SystemExit("ElevenLabs 재시도 한도 초과")


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("script", type=Path)
    ap.add_argument("--voice-config", type=Path, required=True)
    ap.add_argument("--out", type=Path, default=Path("video/narration"))
    ap.add_argument("--only", nargs="*", help="이 id만 다시 만든다")
    ap.add_argument("--force", action="store_true", help="이미 있는 문장도 모두 다시 만든다(크레딧 사용)")
    ap.add_argument("--gap", type=float, default=0.35, help="srt 계산용 문장 사이 쉼(초). 편집 때 같은 값을 쓴다")
    args = ap.parse_args()

    key = os.environ.get("ELEVENLABS_API_KEY", "")
    if not key:
        print("ELEVENLABS_API_KEY가 없습니다. 클라우드 환경 변수(또는 PC 환경 변수)에 넣은 뒤 새 세션에서 다시 실행하세요.", file=sys.stderr)
        return 2

    cfg = read_flat_yaml(args.voice_config)
    voice_id = str(cfg.get("voice_id", ""))
    if not voice_id:
        print("voice.yaml에 voice_id가 없습니다.", file=sys.stderr)
        return 2
    model_id = str(cfg.get("model_id", "eleven_multilingual_v2"))
    output_format = str(cfg.get("output_format", "mp3_44100_128"))
    settings = {k: cfg[k] for k in SETTING_KEYS if k in cfg}

    lines = json.loads(args.script.read_text(encoding="utf-8"))
    args.out.mkdir(parents=True, exist_ok=True)
    manifest: list[dict] = []
    cursor = 0.0
    srt: list[str] = []

    for i, line in enumerate(lines):
        sid, text = line["id"], line["text"].strip()
        mp3, timing = args.out / f"{sid}.mp3", args.out / f"{sid}.json"
        redo = args.force or (args.only is not None and sid in args.only)
        if redo or not mp3.exists() or not timing.exists():
            body: dict[str, object] = {"text": text, "model_id": model_id}
            if settings:
                body["voice_settings"] = settings
            if i > 0:
                body["previous_text"] = lines[i - 1]["text"]
            if i + 1 < len(lines):
                body["next_text"] = lines[i + 1]["text"]
            if "seed" in cfg:
                body["seed"] = cfg["seed"]
            res = synthesize(key, voice_id, body, output_format)
            mp3.write_bytes(base64.b64decode(res["audio_base64"]))
            timing.write_text(json.dumps(res.get("alignment") or {}, ensure_ascii=False), encoding="utf-8")
            print(f"생성 {sid} ({len(text)}자)")
        align = json.loads(timing.read_text(encoding="utf-8"))
        ends = align.get("character_end_times_seconds") or [0.0]
        duration = float(ends[-1])
        if duration <= 0:
            print(f"{sid}: 타이밍 정보가 비어 있습니다. --only {sid} 로 다시 만드세요.", file=sys.stderr)
            return 3
        manifest.append({"id": sid, "file": mp3.name, "start": round(cursor, 3), "duration": round(duration, 3), "text": text})
        srt += [str(i + 1), f"{srt_time(cursor)} --> {srt_time(cursor + duration)}", text, ""]
        cursor += duration + args.gap

    (args.out / "narration.srt").write_text("\n".join(srt), encoding="utf-8")
    (args.out / "manifest.json").write_text(json.dumps({"gap": args.gap, "total": round(cursor, 3), "lines": manifest}, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"총 {cursor:.1f}초, {len(manifest)}문장 → {args.out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
