---
name: contest-submit
description: 공모전·해커톤 제출을 준비하거나 실제로 제출할 때 발동. "제출 준비", "제출 점검", "영상 올려", "폼 채워줘", "제출해"라고 하면 쓴다. RULES.md 체크리스트로 결과물을 대조하고 링크를 로그인 없이 열어 점검하며, 사용자가 요청하면 YouTube 일부공개 업로드(사용자 PC)와 제출 폼 입력(사용자 브라우저)까지 한다. 최종 제출 버튼은 사용자가 "제출해"라고 한 뒤에만 누른다.
---

# contest-submit — 제출

먼저 `skywith:contest-kit`을 읽는다. 진행 기록 `8-submit` `start`.

## 1. 점검 → `SUBMIT-CHECK.md`
`RULES.md` "꼭 지킬 것"과 제출 필드를 한 줄씩 대조해 표로 남긴다: 항목 · 상태(통과/실패/확인 필요) · 근거(링크, 파일, 스크린샷).

자동으로 확인하는 것
- 제출 저장소: 공개 여부(`gh api repos/<owner>/<repo>` 의 `private`), 라이선스 파일, README, 마지막 커밋이 마감 전인지, 비밀 파일(`.env`, 키 패턴)이 없는지.
- 링크: 데모 URL, 영상, 저장소, 문서를 **로그인하지 않은 새 브라우저**(Playwright)로 열어 200 응답과 내용을 확인한다. 영상은 재생 페이지가 열리는지와 공개 범위.
- 영상: `contest-kit/references/video-checklist.md`의 규정 항목(길이, 언어).
- 제출 문서: SUBMISSION.md의 필드별 글자 수가 제한 이하.
- 마감: 남은 시간(KST)과 버퍼. 12시간 이내면 맨 위에 경고.

실패 항목은 고칠 수 있는 건 고치고, 사용자가 해야 하는 건 STATUS.md "사용자가 할 일"로 올린다. 큰 결함이 보이면 먼저 `skywith:contest-judge`로 모의 심사를 권한다.

## 2. 영상 업로드 (사용자가 "올려"라고 했을 때)
- 기본은 **YouTube 일부공개**(규정이 공개를 요구하면 공개). 사용자 PC에서 실행한다: OAuth 토큰이 PC에만 있다.
- 사용자 PC 세션(Remote Control)에서:
  ```bash
  python <이 스킬 폴더>/scripts/youtube_upload.py video/final.mp4 --title "<작품명> — <한 줄>" \
    --description-file video/DESCRIPTION.md --thumbnail video/cover.png --privacy unlisted
  ```
  처음 한 번은 사용자가 Google Cloud에서 OAuth 클라이언트(데스크톱)를 만들어 `~/.config/contest-hub/youtube-client.json`에 둬야 한다(스크립트 맨 위 설명). 없으면 STATUS.md "사용자가 할 일"로 올리고 멈춘다.
- 업로드 뒤 로그인 없이 링크가 재생되는지 다시 확인하고 URL을 SUBMISSION.md와 STATUS.md에 적는다.
- 규정이 YouTube 외 플랫폼(Vimeo, 직접 업로드)을 요구하면 그 방식을 따르고, 계정이 필요하면 사용자가 할 일로 올린다.

## 3. 제출 폼 입력 (사용자가 "폼 채워줘"라고 했을 때)
- 사용자가 로그인한 브라우저(Claude in Chrome, 없으면 데스크톱 앱 브라우저)를 쓴다. 클라우드 브라우저는 로그인이 없어 쓰지 않는다.
- SUBMISSION.md 필드와 `contest-hub/profile/submitter.yaml`(이름, 학교, 연락처 등)로 채운다. 비밀번호·결제·신분증 번호는 입력하지 않고 사용자에게 넘긴다. 약관 동의 체크박스는 사용자에게 확인받는다.
- 임시 저장 버튼이 있으면 저장한다. **최종 제출 버튼 직전에서 멈추고**, 채운 내용을 필드별로 보여 준 뒤 "제출해"를 기다린다.

## 4. 최종 제출 (사용자가 "제출해"라고 했을 때만)
- 제출 버튼을 누르고 확인 화면·메일을 캡처해 `SUBMITTED.md`에 시각(KST), 제출 URL, 확인 번호를 적는다.
- 대시보드 상태 변경은 사용자의 "제출 완료" 버튼이나 메일 감시 작업이 한다. 진행 기록 `8-submit` `done`.
- 제출 후 `skywith:contest-retro`가 결과 발표 뒤 회고를 이어서 한다.
