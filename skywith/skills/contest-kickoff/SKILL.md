---
name: contest-kickoff
description: 공모전·해커톤 대회 전용 프로젝트를 시작할 때 발동. 사용자가 "대회 시작", "킥오프", "이 대회 시작하자", "contest kickoff"라고 하거나 대회 이름·공고 URL과 함께 작업 공간을 만들자고 하면 쓴다. contest-hub의 contests/<id>/ 폴더를 만들거나 열고, 대회 핵심 5줄 요약·기존 작업 현황·사용자가 할 일을 STATUS.md에 정리한 뒤 공고 정리→벤치마킹→주제 추천까지 이어서 진행한다. 이미 진행 중인 대회를 이어갈 때는 dgaja가 아니라 이 스킬이 STATUS.md를 기준으로 다음 단계를 고른다.
---

# contest-kickoff — 대회 시작

먼저 `skywith:contest-kit`을 읽는다(공통 규칙·파일 위치·진행 기록).

## 1. 작업 공간
1. `contest-hub`에서 대상 대회 id를 정한다. 대시보드 DB `contests` 문서 id나 `contests/` 폴더 이름과 맞춘다. 사용자가 이름만 말했으면 `contests/`와 DB에서 찾는다.
2. 폴더가 없으면 `automation/templates/contest/`의 README·BRIEF·TASKS·CLAUDE 템플릿으로 만든다. 폴더 이름은 영문 소문자·숫자·하이픈.
3. 진행 기록: `0-kickoff` `start`.

## 2. 읽고 요약 (STATUS.md 맨 위에 둔다)
`BRIEF.md`, `CLAUDE.md`, `TASKS.md`, 조사 메모(`RESEARCH.md` 등), `RULES.md`가 있으면 읽고 **5줄**로 요약한다.
1. 개요 — 무엇을 겨루는 대회인가
2. 상금 — 1등 상금과 총상금, 비현금 혜택
3. 마감 — KST 날짜·시각과 남은 일수
4. 제출물 — 무엇을 어디에 (영상 길이 제한 포함)
5. 심사 기준·배점 — 항목과 비중

정보가 비거나 BRIEF.md가 2주 넘게 갱신되지 않았으면 `skywith:contest-rules`를 먼저 돌린다.

## 3. 이미 있는 것
폴더 안의 아이디어 문서, 코드(`prototype/` 등), 제출 기록을 훑어 "무엇이 있고 어디까지 됐나"를 3줄 이내로 쓴다. 제출용 공개 저장소 링크가 있으면 그 저장소의 최근 커밋도 본다.

## 4. 사용자가 할 일
가입, 등록, 팀 결성 신고, 결제, 공개 저장소 생성, 스폰서 API 키 발급, 최종 제출처럼 사람이 해야 하는 일을 **기한(KST)과 링크**를 붙여 STATUS.md `## 사용자가 할 일` 표에 모은다. 이미 끝난 일은 TASKS.md 체크 상태를 그대로 따른다.

## 5. 다음 단계 고르기
STATUS.md와 파일 존재 여부로 다음을 고른다.

| 상태 | 다음 |
|---|---|
| RULES.md 없음 | `skywith:contest-rules` |
| BENCHMARK.md 없음 | `skywith:contest-research` |
| TOPIC.md에 확정 주제 없음 | `skywith:contest-topic` (주제 후보 3개 → 사용자 선택) |
| PLAN.md 없음 | `skywith:contest-plan` |
| 구현 중 | 프로젝트 `CLAUDE.md`의 모드 스킬(`skywith:work` 기본)로 구현을 이어간다 |
| 마감 5일 이내이고 영상이 필요 | `skywith:contest-video` |
| 제출 문서 없음 | `skywith:contest-writeup` |
| 제출 직전 | `skywith:contest-judge` → `skywith:contest-submit` |

처음 시작이면 1~3단계를 이어서 돌리고 주제 선택에서 멈춘다. 사용자가 주제를 고르면 `contest-plan`으로 일정·설계를 쓰고 바로 구현을 시작한다.

## 6. 끝
진행 기록 `0-kickoff` `done`, next는 고른 다음 단계. 사용자에게는 5줄 요약, 현재 상태, 사용자가 할 일(있으면 맨 위), 다음 단계만 짧게 보여 준다.
