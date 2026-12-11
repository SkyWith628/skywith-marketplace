#!/usr/bin/env python3
"""YouTube에 영상을 올린다 (기본 일부공개). 사용자 PC에서만 실행한다.

준비 (한 번만, 사용자가 직접):
  1. Google Cloud Console에서 YouTube Data API v3를 켜고 OAuth 클라이언트(데스크톱 앱)를 만든다.
  2. 받은 JSON을 ~/.config/contest-hub/youtube-client.json 에 둔다 (git 밖).
  3. pip install google-api-python-client google-auth-oauthlib
처음 실행하면 브라우저가 열려 계정 동의를 받고, 토큰을 ~/.config/contest-hub/youtube-token.json 에 저장한다.
이 두 파일은 클라우드·저장소에 올리지 않는다.

사용:
  python youtube_upload.py video/final.mp4 --title "..." --description-file video/DESCRIPTION.md \
      [--thumbnail video/thumb.png] [--privacy unlisted|public|private] [--tags a,b]
출력: 올린 영상 URL (마지막 줄)
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

SCOPES = ["https://www.googleapis.com/auth/youtube.upload"]
CONF = Path.home() / ".config" / "contest-hub"


def credentials():
    from google.auth.transport.requests import Request
    from google.oauth2.credentials import Credentials
    from google_auth_oauthlib.flow import InstalledAppFlow

    token = CONF / "youtube-token.json"
    client = CONF / "youtube-client.json"
    creds = Credentials.from_authorized_user_file(str(token), SCOPES) if token.exists() else None
    if creds and creds.valid:
        return creds
    if creds and creds.expired and creds.refresh_token:
        creds.refresh(Request())
    else:
        if not client.exists():
            raise SystemExit(f"OAuth 클라이언트 파일이 없습니다: {client}")
        creds = InstalledAppFlow.from_client_secrets_file(str(client), SCOPES).run_local_server(port=0)
    CONF.mkdir(parents=True, exist_ok=True)
    token.write_text(creds.to_json(), encoding="utf-8")
    try:
        token.chmod(0o600)
    except OSError:
        pass
    return creds


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("video", type=Path)
    ap.add_argument("--title", required=True)
    ap.add_argument("--description-file", type=Path)
    ap.add_argument("--thumbnail", type=Path)
    ap.add_argument("--privacy", default="unlisted", choices=["unlisted", "public", "private"])
    ap.add_argument("--tags", default="")
    ap.add_argument("--category", default="28", help="28 = Science & Technology")
    args = ap.parse_args()

    try:
        from googleapiclient.discovery import build
        from googleapiclient.http import MediaFileUpload
    except ImportError:
        print("pip install google-api-python-client google-auth-oauthlib 가 필요합니다.", file=sys.stderr)
        return 2
    if not args.video.exists():
        print(f"영상이 없습니다: {args.video}", file=sys.stderr)
        return 2

    yt = build("youtube", "v3", credentials=credentials())
    body = {
        "snippet": {
            "title": args.title[:100],
            "description": args.description_file.read_text(encoding="utf-8")[:5000] if args.description_file else "",
            "tags": [t.strip() for t in args.tags.split(",") if t.strip()],
            "categoryId": args.category,
        },
        "status": {"privacyStatus": args.privacy, "selfDeclaredMadeForKids": False},
    }
    req = yt.videos().insert(part="snippet,status", body=body,
                             media_body=MediaFileUpload(str(args.video), chunksize=8 * 1024 * 1024, resumable=True))
    resp = None
    while resp is None:
        status, resp = req.next_chunk()
        if status:
            print(f"업로드 {int(status.progress() * 100)}%")
    vid = resp["id"]
    if args.thumbnail and args.thumbnail.exists():
        # 사용자 지정 썸네일은 채널 인증이 필요할 수 있다. 실패해도 영상은 올라간 상태다.
        try:
            yt.thumbnails().set(videoId=vid, media_body=MediaFileUpload(str(args.thumbnail))).execute()
        except Exception as err:  # noqa: BLE001 - 썸네일 실패는 치명적이지 않다
            print(f"썸네일 설정 실패: {err}", file=sys.stderr)
    print(f"https://youtu.be/{vid}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
