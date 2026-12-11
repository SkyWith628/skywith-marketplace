---
name: contest-voice
description: 사용자의 ElevenLabs 복제 목소리로 나레이션·음성을 만들 때 발동. "나레이션 만들어", "내 목소리로 읽어줘", "음성 만들어줘", "더빙"이라고 하거나 contest-video가 대본을 넘길 때 부른다. 대본을 문장 단위로 나눠 앞뒤 문맥과 함께 생성하고, 글자별 타이밍으로 자막(srt)과 장면 길이표를 만든다. 공모전 밖(발표 녹음, 피치)에서도 쓴다.
---

# contest-voice — 사용자 목소리 나레이션

공모전 작업이면 먼저 `skywith:contest-kit`을 읽는다. 진행 기록 `6-voice` `start`.

## 0. 준비 확인 (하나라도 없으면 멈추고 한 줄로 알린다)
- 환경 변수 `ELEVENLABS_API_KEY`가 있는가: `[ -n "$ELEVENLABS_API_KEY" ] && echo ok`. 값은 출력하지 않는다. 없으면 "클라우드 환경 설정(Project settings → Cloud environment → 환경 변수)에 `ELEVENLABS_API_KEY`를 넣고 새 세션을 열어 주세요"라고 알린다. 대화창에 키를 붙여 넣으라고 하지 않는다.
- `contest-hub/profile/voice.yaml`이 있는가(voice_id, model_id, output_format, 음성 설정).
- 네트워크: 클라우드에서 `api.elevenlabs.io`가 막히면 환경 허용 목록 문제다. 사용자 PC(Remote Control)에서 같은 스크립트를 돌려도 된다.
- 요금제·크레딧: voice.yaml의 `plan_note`를 보고, 구독이 끝났거나 크레딧이 부족해 보이면 생성 전에 알린다(대략 글자 1개 = 크레딧 1, 모델에 따라 다름). 복제 목소리는 유료 요금제에서만 쓸 수 있다.

## 1. 대본 다듬기
- `skywith:contest-kit`의 `references/human-tone.md` 영상 대본 규칙을 적용한다.
- 문장 하나가 장면 하나에 맞게 나눈다. 고유명사·영어 약어는 읽는 대로 풀어 쓰거나(예: "LLM" → "엘엘엠") 발음 사전을 voice.yaml에 적는다.
- 숫자·단위는 읽히는 형태로(“3.2초” → "삼 점 이 초"가 어색하면 문장을 바꾼다).
- `video/script.json`으로 저장: `[{"id":"s01","text":"..."}]`.

## 2. 생성
```bash
python3 <이 스킬 폴더>/scripts/narrate.py video/script.json \
  --voice-config <contest-hub>/profile/voice.yaml --out video/narration
```
- 문장마다 `with-timestamps` 엔드포인트를 부르고 `previous_text`·`next_text`를 같이 보내 억양을 잇는다.
- 결과: 문장별 mp3·타이밍 json, `narration.srt`, `manifest.json`(문장별 시작·길이). 장면 길이는 manifest를 따른다.
- 한 문장만 다시: `--only s03`.

## 3. 듣고 고치기
- 생성 결과를 사람이 들을 수 없으니, 타이밍으로 이상 징후를 본다: 글자당 0.25초가 넘는 문장(늘어짐), 0.06초 미만(빨라짐), 문장 끝 긴 무음. 의심 문장은 문장을 고쳐 다시 만든다.
- 사용자에게 들어 볼 문장 2~3개(첫 문장 포함)를 골라 파일 경로를 알려 준다.

## 4. 영어 나레이션
영어 대회면 영어 대본을 따로 만들어 같은 목소리로 생성한다. 다국어 모델(`eleven_multilingual_v2` 등)이 필요하다. 모델 목록은 바뀌므로 처음 쓸 때 [모델 문서](https://elevenlabs.io/docs/overview/models)를 확인한다.

## 5. 끝
진행 기록 `6-voice` `done`, link `video/narration/manifest.json`.
