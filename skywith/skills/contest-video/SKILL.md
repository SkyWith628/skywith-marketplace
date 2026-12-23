---
name: contest-video
description: 공모전·해커톤에 제출할 데모 영상을 만들 때 발동. 대회 작업 중에(contest-hub 대회 폴더, 대회 이름, 제출 얘기) "데모 영상", "시연 영상", "영상 만들어", "영상 편집해줘", "영상 다시 뽑아"라고 하면 쓴다. 대회와 무관한 "영상 만들어줘"·홍보영상은 cinetic-studio. 심사 기준에 맞춘 대본·콘티, 실제형 데모 데이터 준비, 웹 앱 자동 녹화(사람 같은 커서·타이핑), 사용자 목소리 나레이션(contest-voice), ffmpeg 편집(확대, 제목, 자막, 배경음 덕킹, 음량 정규화)과 점검까지 해서 contests/<id>/video/final.mp4를 만든다. 업로드는 contest-submit.
---

# contest-video — 데모 영상

먼저 `skywith:contest-kit`을 읽는다. `PLAN.md`와 동작하는 앱이 있어야 한다. 진행 기록 `5-video` `start`.

심사위원은 대개 앱을 직접 실행해 보지 않는다. **영상이 곧 작동 증거**다.

## 0. 규정 확인
`RULES.md`의 영상 규정(최대 길이, 언어, 플랫폼, 공개 범위, 음악)을 먼저 적는다. 길이 목표는 상한의 85~95%(3분 상한이면 2:35~2:50).

어디서 녹화할지도 정한다. 클라우드 컨테이너에서 녹화하려면 앱이 그 안의 localhost에서 돌아야 하고, 앱이 부르는 외부 API 호스트가 클라우드 환경의 네트워크 허용 목록에 있고 키가 환경 변수에 있어야 한다. 막히면 (1) 배포된 데모 URL을 `url`로 녹화하거나 (2) 사용자 PC(Remote Control)에서 같은 스크립트를 돌린다. 편집(edit.py)은 리눅스(클라우드 또는 WSL)에서 한다. Windows 경로(`C:\`)는 ffmpeg 필터에서 깨진다.

## 1. 대본과 콘티 → `video/STORYBOARD.md`
| # | 길이 | 화면 | 나레이션 | 자막·강조 | 증명하는 심사 항목 |
|---|---|---|---|---|---|

순서:
1. **0~5초**: 무엇을, 누구를 위해. 결과 화면이나 가장 인상적인 순간으로 시작하고 제목 띠(한 줄)로 말한다. 자기소개·로고 인트로로 시작하지 않는다.
2. **문제 10~20초**: 실제 사용자 한 명의 장면.
3. **작동 시연 (가장 길게)**: 실제에 가까운 데이터로 입력 → 처리 → 결과. 심사 항목마다 증거 장면 하나(`contest-kit/references/judging-map.md`).
4. **어떻게 만들었나 15~25초**: 아키텍처 그림 한 장, 스폰서 기술이 어디에 쓰였나.
5. **마무리 5~10초**: 다음 계획 또는 실제 쓸 사람, 저장소·데모 링크.

대본은 `human-tone.md` 영상 규칙을 따르고, 한 장면에 나레이션 한 문장(id `s01`…)이 되게 쪼갠다.

## 2. 데모 데이터
- 자리표시자(Lorem ipsum, test, foo, John Doe, 샘플1, 1234) 금지.
- 주제에 맞는 그럴듯한 가상 데이터를 만든다: 한국 대회면 한국식 이름·주소 형식·원화, 해외면 현지 형식. 실존 인물·회사의 개인정보는 쓰지 않는다. 가능하면 공개 데이터셋(BENCHMARK.md)을 쓴다.
- 앱에 시드로 넣는 스크립트를 대회 저장소에 둔다(`scripts/seed_demo`). 시드 데이터는 시연을 다시 찍어도 같은 결과가 나오게 고정한다.
- LLM 응답처럼 매번 달라지는 부분은 녹화 전에 여러 번 돌려 좋은 결과가 안정적으로 나오는지 본다. 결과를 꾸며 넣지 않는다.

## 3. 나레이션
`skywith:contest-voice`로 `video/script.json` → `video/narration/`(문장별 mp3, `manifest.json`, `narration.srt`). 장면 길이는 manifest를 따른다.

## 4. 녹화 (웹 앱, 클라우드에서 가능)
`video/shots.json`:
```json
{"url": "http://localhost:3000/", "viewport": {"width": 1920, "height": 1080},
 "shots": [
  {"id": "s01", "setup": [{"do": "goto", "url": "/"}],
   "steps": [{"do": "type", "selector": "#query", "text": "나이키 에어맥스 $129", "enter": true},
             {"do": "waitFor", "selector": ".result"}, {"do": "hold", "ms": 1500}]}
 ]}
```
단계: `goto`(waitUntil 기본 `load`), `move`(selector 또는 x,y), `click`, `type`(enter), `scroll`(y), `waitFor`(timeout), `wait`/`hold`. `setup`은 녹화 전에 실행된다(로그인, 첫 화면).

- **장면은 기본으로 서로 독립**이다. 장면마다 새 브라우저에서 시작하므로 필요한 상태는 그 장면의 `setup`에서 만든다.
- 앞 장면 화면을 그대로 이어 찍으려면(입력 → 결과 → 상세처럼) 뒤 장면에 `"continue": true`를 준다. LLM 응답처럼 매번 달라지는 결과는 이렇게 한 번만 실행해 여러 장면에 걸쳐 보여 준다. `--only`로 다시 찍을 때는 이어지는 앞 장면부터 같이 고른다.
- 장면 하나가 실패해도 나머지는 계속 찍고, 끝에 실패한 장면과 다시 찍을 명령을 알려 준다(종료 코드 1).

```bash
node <이 스킬 폴더>/scripts/record.mjs video/shots.json --manifest video/narration/manifest.json --out video/raw
```
- Playwright `page.screencast`(v1.59 이상)로 장면마다 `video/raw/<id>.webm`을 만든다. 장면은 나레이션 길이만큼 이어서 찍는다.
- 커서는 곡선으로 움직이고 클릭 전 잠깐 멈추며, 타이핑 간격이 글자마다 다르다(녹화에 OS 커서가 안 찍혀 페이지 안에 커서를 그린다).
- 데스크톱·모바일 앱, 하드웨어 시연은 사용자 PC에서 녹화한다(Remote Control, OBS 등). 파일을 `video/raw/<id>.mp4`로 두고 edit.json에서 `src`를 지정한다.

## 5. 편집 (ffmpeg)
`video/edit.json`(형식은 `scripts/edit.py` 맨 위 설명):
```bash
python3 <이 스킬 폴더>/scripts/edit.py video/edit.json --manifest video/narration/manifest.json
```
- 장면 이어 붙이기(길이 = 나레이션 + 쉼), 결과가 나오는 순간만 확대(`zoom`), 첫 장면 위쪽 제목 띠, 나레이션 자막(반투명 상자), 배경음(있으면 나레이션이 나올 때 자동으로 줄어듦), 음량 -14 LUFS, 1080p 30fps H.264 mp4.
- **한글 글꼴 먼저 설치**: 클라우드 기본 환경에는 Noto CJK가 없다. 편집 전에 `fc-match -f '%{family}' "Noto Sans CJK KR"`이 그 이름을 돌려주는지 보고, 아니면 `apt-get install -y fonts-noto-cjk`. edit.py는 요청한 글꼴이 없으면 다른 한글 글꼴로 대신하며 경고하고, 한글 글꼴이 아예 없으면 멈춘다.
- 배경음은 상업 이용 가능한 잔잔한 곡만(YouTube 오디오 보관함 등). 출처를 `video/CREDITS.md`에 적는다. 확신이 없으면 배경음 없이 간다.
- **표지**: `title`이 있으면 edit.py가 표지를 함께 만든다.
  - `video/cover.png`(1280×720): 결과가 보이는 실제 앱 화면 위에 아래쪽 어두운 띠와 제목·부제. YouTube 썸네일로 쓴다(contest-submit `--thumbnail`). 제목은 2줄 안에 들어가게 글자 크기를 자동으로 줄이지만, 썸네일에서 읽히려면 12~20자 정도의 짧은 한 줄이 가장 좋다.
  - 영상 맨 앞 표지 카드: 같은 그림을 1.5초 보여 준 뒤 시연을 시작한다. 이때 첫 장면 위 제목 띠는 생략된다.
  - 바탕 화면은 `"cover": {"shot": "s04", "at": 2.0}`로 고른다. 안 주면 확대(zoom)가 있는 마지막 장면의 확대 순간(=결과 화면). 카드 길이는 `"intro"`(0이면 카드 없이 썸네일만), `"cover": false`면 표지를 만들지 않는다.
  - 표지에 로고·캐릭터 같은 그림이 더 필요하면 Canva 썸네일 스킬(canva-thumbnail-maker)로 이 cover.png를 바탕으로 다듬는다.

## 6. 자연스럽게, 수준 있게
- 전환은 컷 위주, 필요하면 0.3초 이하 크로스페이드. 회전·줌 전환, 글자 튀어나오는 애니메이션, AI 생성 스톡 영상은 쓰지 않는다.
- 확대는 장면당 한 번, 결과가 나오는 곳에만.
- 로딩·응답 시간을 다 자르지 않는다. 실제로 동작한다는 느낌이 남게 1초 안팎은 둔다. 기다림이 길어 녹화가 나레이션보다 길면 record.mjs가 경고한다. 그 장면은 edit.json에 `"fit": "speed"`로 빠르게 맞추고, 1.5배 넘게 빨라지면 대본에 "실제로는 n초 걸립니다"를 넣어 솔직하게 말한다.
- 결과 화면은 2초 이상 멈춘다.

## 7. 점검과 전달
1. `contest-kit/references/video-checklist.md`로 점검하고 `video/CHECK.md`에 결과를 남긴다. 확인용으로 몇 프레임을 뽑아(`ffmpeg -ss <초> -i final.mp4 -frames:v 1`) 직접 본다: 표지 카드, `cover.png`, 시연 결과, 마지막. 한글이 네모(□)로 나오지 않는지 꼭 본다. 녹화 길이가 실제 경과 시간과 1초 안팎 다를 수 있으니, 동작이 나레이션보다 늦게 시작하면 그 장면에 `trim_start`를 준다.
2. 음량 확인: `ffmpeg -i final.mp4 -af ebur128 -f null -`의 Integrated가 -14 안팎인지.
3. 사용자에게 `video/final.mp4`·`video/cover.png` 경로와 2~3줄 요약(길이, 장면 수, 확인할 곳)을 보내고 확인을 받는다. 영상 파일은 크기 때문에 git에 넣지 않는다(`video/raw/`, `*.mp4`는 `.gitignore`). 프로젝트 파일 폴더가 있으면 거기에 복사해 붙인다.
4. 사용자가 "올려"라고 하면 `skywith:contest-submit`의 업로드 단계로 넘긴다.

진행 기록 `5-video` `done`, link `video/final.mp4`.
