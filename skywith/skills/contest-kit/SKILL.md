---
name: contest-kit
description: 공모전·해커톤 contest-* 스킬들이 같이 쓰는 공통 규칙(폴더·프로필 위치, 대시보드 진행 기록, 사람이 쓴 말투, 사용자가 할 일 표기). 사용자가 직접 부르는 스킬이 아니라 contest-kickoff·contest-rules 등 다른 contest-* 스킬이 시작할 때 먼저 읽는다. "공모전 공통 규칙"이라고 하면 이것을 보여준다.
---

# contest-kit — 공모전 스킬 공통 규칙

모든 `contest-*` 스킬은 시작할 때 이 문서를 읽고 따른다. 이 플러그인 저장소는 **공개**다. 개인 값(실명, 학교, 학번, 이메일, voice_id, 아티팩트 id, 키)은 여기에 쓰지 않고, 아래 위치에서 읽는다.

## 1. 어디서 무엇을 읽나

| 무엇 | 위치 | 없을 때 |
|---|---|---|
| 대회 작업 폴더 | `contest-hub` 저장소의 `contests/<id>/` | `skywith:contest-kickoff`로 만든다 |
| 대회 정보 | `contests/<id>/BRIEF.md` → `RULES.md` | `skywith:contest-rules` |
| 대시보드 DB 위치·쓰기 규칙 | `contest-hub/automation/schema.md` | 진행 기록을 건너뛰고 STATUS.md에만 남긴다 |
| 사용자 강점·스택·자격 | `contest-hub/automation/profile.yaml` | 묻지 말고 STATUS.md "확인 필요"에 적는다 |
| 제출자 정보 | `contest-hub/profile/submitter.yaml` | 폼 입력 단계에서 빈 칸을 사용자가 할 일로 올린다 |
| 목소리 설정 | `contest-hub/profile/voice.yaml` | `skywith:contest-voice`가 멈추고 알린다 |
| 말투 예시 | `contest-hub/profile/style/` | `references/human-tone.md`만 쓴다 |
| ElevenLabs 키 | 환경 변수 `ELEVENLABS_API_KEY` | 멈추고 어디에 넣는지 한 줄로 알린다. 대화창에 붙여 넣으라고 하지 않는다 |

`contest-hub` 위치: 클라우드는 세션에 붙은 체크아웃(보통 `/home/user/contest-hub`), 사용자 PC는 `~/dev/contest-hub`. 둘 다 없으면 묻는다.

규칙: 대회 전용 프로젝트는 자기 `contests/<id>/` 밖을 고치지 않는다(`profile/`, `automation/`은 읽기만). 사용자가 쓴 코드와 TASKS.md 체크 상태는 덮어쓰지 않는다.

## 2. 파일 산출물

| 단계 | 스킬 | 파일 |
|---|---|---|
| 0 | contest-kickoff | `STATUS.md` |
| 1 | contest-rules | `RULES.md` |
| 2 | contest-research | `BENCHMARK.md` |
| 3 | contest-topic | `TOPIC.md` |
| 4 | contest-plan | `PLAN.md`, `STATUS.md` 일정 |
| 5 | contest-video | `video/` |
| 6 | contest-voice | `video/narration/` |
| 7 | contest-writeup | `SUBMISSION.md` |
| 8 | contest-submit | `SUBMIT-CHECK.md`, `SUBMITTED.md` |
| + | contest-judge | `JUDGE.md` |
| + | contest-retro | `RETRO.md` |

각 파일 맨 위에 `> 갱신: YYYY-MM-DD HH:MM KST · <스킬 이름>` 한 줄을 둔다. 다시 돌릴 때는 덮어쓰되, 사용자가 손으로 쓴 줄(`<!-- 사용자 -->` 표시 또는 git log상 사용자 커밋)은 살린다.

## 3. STATUS.md 형식

```markdown
# <대회명> 진행 상황
> 갱신: ...

## 사용자가 할 일
| 할 일 | 기한 (KST) | 링크 | 왜 사람이 해야 하나 |
|---|---|---|---|

## 지금 단계
<단계 번호·이름> — <한 줄>

## 일정 (마감에서 거꾸로)
| 날짜 | 마일스톤 | 끝났나 |
|---|---|---|

## 기록
- YYYY-MM-DD HH:MM <스킬> <한 줄>
```

"사용자가 할 일"에는 가입, 등록, 결제, 공개 저장소 생성, 계정 연결, 최종 제출처럼 사람 계정·돈·동의가 필요한 일만 넣는다. 나머지는 Claude가 한다.

## 4. 대시보드 진행 기록 (토큰 절약형)

단계를 **시작할 때, 끝낼 때, 막혔을 때만** 공모전 레이더 DB에 이벤트 한 건을 쓴다. 중간 진행률, 주기적 확인, 폴링은 하지 않는다.

1. `contest-hub/automation/schema.md`에서 아티팩트 slug를 읽는다. DB 도구가 없으면 ToolSearch로 `claude-artifacts db`를 한 번만 찾는다.
2. `db_write`로 컬렉션 `progress`에 **새 문서**를 `set`한다(새 문서라 읽기·ifVersion이 필요 없다). 문서 id: `<contestId>-<YYYYMMDDHHmmss>`.

```json
{"contest":"<contestId>","stage":"3-topic","state":"start|done|blocked","note":"한 줄","next":"다음 할 일 (사용자가 할 일이면 '사용자: ' 접두)","link":"산출 파일 경로나 URL","at":"YYYY-MM-DD HH:MM"}
```

3. 실패하면(도구 없음, 권한 없음) 다시 시도하지 않고 STATUS.md `## 기록`에만 남긴다. 다음 기록이 성공할 때 빠진 이벤트를 같이 쓴다(최대 5건).
4. stage 값: `0-kickoff` `1-rules` `2-research` `3-topic` `4-plan` `4-build`(구현 중, 기존 work 스킬) `5-video` `6-voice` `7-writeup` `8-submit` `judge` `retro`.

## 5. 사람이 쓴 말투

영상 대본, 제출 문서, UI 문구, 메일은 모두 `references/human-tone.md`를 따른다. `contest-hub/profile/style/`에 사용자 글 요약이 있으면 거기 적힌 말버릇을 우선한다.

## 6. 멈추는 지점

- 주제 선택: 결정 카드(또는 질문)로 사용자가 고른다.
- 돈이 드는 일, 계정 생성, 약관 동의, 공개 게시, 최종 제출: 사용자가 그 단계를 직접 요청했을 때만 한다. 최종 제출 버튼은 사용자가 "제출해"라고 한 뒤에만 누른다.
- 비밀 값은 읽지도 출력하지도 않는다. 환경 변수 존재 여부만 확인한다(`[ -n "$ELEVENLABS_API_KEY" ]`).
