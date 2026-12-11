---
name: contest-video
description: 공모전·해커톤 데모 영상을 만들 때 발동. "영상 만들어", "데모 영상", "시연 영상", "영상 편집해줘", "영상 다시 뽑아"라고 하면 쓴다. 심사 기준에 맞춘 대본·콘티, 실제형 데모 데이터 준비, 웹 앱 자동 녹화(사람 같은 커서·타이핑), 사용자 목소리 나레이션(contest-voice), ffmpeg 편집(확대, 제목, 자막, 배경음 덕킹, 음량 정규화)과 점검까지 해서 contests/<id>/video/final.mp4를 만든다. 업로드는 contest-submit.
---

# contest-video — 데모 영상

먼저 `skywith:contest-kit`을 읽는다. `PLAN.md`와 동작하는 앱이 있어야 한다. 진행 기록 `5-video` `start`.

심사위원은 대개 앱을 직접 실행해 보지 않는다. **영상이 곧 작동 증거**다.

## 0. 규정 확인
`RULES.md`의 영상 규정(최대 길이, 언어, 플랫폼, 공개 범위, 음악)을 먼저 적는다. 길이 목표는 상한의 85~95%(3분 상한이면 2:35~2:50).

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
단계: `goto`, `move`(selector 또는 x,y), `click`, `type`(enter), `scroll`(y), `waitFor`, `wait`/`hold`. `setup`은 녹화 전에 실행된다(로그인, 첫 화면).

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
- 한글 자막 글꼴이 없으면 `apt-get install -y fonts-noto-cjk` 후 `"font": "Noto Sans CJK KR"`.
- 배경음은 상업 이용 가능한 잔잔한 곡만(YouTube 오디오 보관함 등). 출처를 `video/CREDITS.md`에 적는다. 확신이 없으면 배경음 없이 간다.
- 썸네일·타이틀 카드가 필요하면 Canva 썸네일 스킬(canva-thumbnail-maker)로 실제 화면 캡처를 써서 만든다.

## 6. 자연스럽게, 수준 있게
- 전환은 컷 위주, 필요하면 0.3초 이하 크로스페이드. 회전·줌 전환, 글자 튀어나오는 애니메이션, AI 생성 스톡 영상은 쓰지 않는다.
- 확대는 장면당 한 번, 결과가 나오는 곳에만.
- 로딩·응답 시간을 다 자르지 않는다. 실제로 동작한다는 느낌이 남게 1초 안팎은 둔다. 기다림이 길어 녹화가 나레이션보다 길면 record.mjs가 경고한다. 그 장면은 edit.json에 `"fit": "speed"`로 빠르게 맞추고, 1.5배 넘게 빨라지면 대본에 "실제로는 n초 걸립니다"를 넣어 솔직하게 말한다.
- 결과 화면은 2초 이상 멈춘다.

## 7. 점검과 전달
1. `contest-kit/references/video-checklist.md`로 점검하고 `video/CHECK.md`에 결과를 남긴다. 확인용으로 몇 프레임을 뽑아(`ffmpeg -ss <초> -i final.mp4 -frames:v 1`) 직접 본다: 첫 프레임, 제목, 시연 결과, 마지막.
2. 음량 확인: `ffmpeg -i final.mp4 -af ebur128 -f null -`의 Integrated가 -14 안팎인지.
3. 사용자에게 `video/final.mp4` 경로와 2~3줄 요약(길이, 장면 수, 확인할 곳)을 보내고 확인을 받는다. 영상 파일은 크기 때문에 git에 넣지 않는다(`video/raw/`, `*.mp4`는 `.gitignore`). 프로젝트 파일 폴더가 있으면 거기에 복사해 붙인다.
4. 사용자가 "올려"라고 하면 `skywith:contest-submit`의 업로드 단계로 넘긴다.

진행 기록 `5-video` `done`, link `video/final.mp4`.
