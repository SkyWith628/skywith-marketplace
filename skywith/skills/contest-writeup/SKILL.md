---
name: contest-writeup
description: 공모전·해커톤 제출 문서를 쓸 때 발동. "제출 글 써줘", "프로젝트 설명 써줘", "Devpost 스토리", "제안서 써줘", "제출 문서"라고 하면 쓴다. RULES.md의 제출 필드와 글자 수 제한에 맞춰 필드별 원고(국문·영문)를 사람이 쓴 것 같은 정중한 말투로 contests/<id>/SUBMISSION.md에 쓰고, 영상 설명란·README 초안과 영문 원어민 검수까지 한다.
---

# contest-writeup — 제출 문서

먼저 `skywith:contest-kit`을 읽는다. 진행 기록 `7-writeup` `start`.

## 1. 재료
`RULES.md`(제출 필드·글자 수·언어·AI 사용 표기 의무), `PLAN.md`(심사 매핑), `TOPIC.md`(왜 이 주제), `BENCHMARK.md`(근거), 구현 저장소 README와 측정 결과, 영상 링크.

## 2. SUBMISSION.md
필드마다 섹션을 만들고 제목에 `(최대 N자 · 현재 M자)`를 적는다. 글자 수는 실제로 센다(`python3 -c "print(len(open(f).read()))"`).

Devpost형 기본 필드: Inspiration / What it does / How we built it / Challenges we ran into / Accomplishments that we're proud of / What we learned / What's next / Built with. 국내 공모전은 공고의 양식(제안서 HWP·PDF 목차)을 그대로 따른다.

쓰는 원칙
- 각 필드의 첫 문장이 그 필드의 답이다.
- 심사 항목 이름에 쓰인 말을 자연스럽게 다시 쓴다(심사위원이 항목별로 근거를 찾기 쉽게). 단, 기준표를 복붙한 티가 나지 않게.
- 수치는 측정한 것만, 재현 방법과 함께. 없으면 쓰지 않는다.
- 한계 한두 줄을 솔직하게("What's next"나 "Challenges"에).
- 생성형 AI 사용 표기를 요구하면 어디에 무엇을 썼는지 정확히 적는다.
- 개인 참가면 1인칭 단수("저는", "I").

## 3. 말투 다듬기
`skywith:contest-kit`의 `references/human-tone.md`로 한 번 훑고, `contest-hub/profile/style/`에 사용자 글 요약이 있으면 말버릇을 맞춘다. 마지막으로 소리 내어 읽듯이 다시 읽는다.

## 4. 영문 (해외 대회)
영문을 먼저 쓰고 국문 대조본을 아래에 둔다(사용자 확인용). 원어민 검수 패스를 따로 한 번 더 한다: 직역, 관사, 시제, 콩글리시, 미국식 철자, 지나치게 화려한 단어.

## 5. 함께 만드는 것
- `video/DESCRIPTION.md`: 영상 설명란(한 줄 요약, 링크, 사용 기술, 음악 출처).
- 제출 저장소 README: `skywith:portfolio` 형식(데모 GIF·영상 맨 위, 문제, 사용법, 아키텍처, 라이선스). 공개 저장소에 올리기 전에 내부 메모·개인정보·키가 없는지 본다.
- 발표 자료가 필요하면 Canva 스킬로 만든다.

## 6. 끝
사용자에게 필드별 글자 수 표와 확인할 곳을 짧게 보여 준다. 진행 기록 `7-writeup` `done`.
