---
name: contest-plan
description: 공모전·해커톤 주제가 정해진 뒤 심사 기준에 맞춰 설계하고 일정을 짤 때 발동. "설계해줘", "기획서 써줘", "일정 짜줘", "마일스톤"이라고 하거나 contest-topic에서 주제를 고른 뒤 부른다. 심사 항목 배점→기능→영상 장면 매핑, 아키텍처, MVP 범위, 마감에서 거꾸로 계산한 마일스톤을 contests/<id>/PLAN.md와 STATUS.md에 쓰고 대시보드 캘린더용 마일스톤을 기록한 뒤 구현을 시작한다.
---

# contest-plan — 심사 기준으로 설계

먼저 `skywith:contest-kit`을 읽는다. `TOPIC.md`에 확정 주제가 없으면 `skywith:contest-topic`. 진행 기록 `4-plan` `start`.

## 1. 심사 기준 매핑
`contest-kit/references/judging-map.md` 양식으로 표를 만든다. 배점이 큰 항목의 기능부터 MVP에 넣고, 항목마다 "영상에서 몇 초에 무엇으로 증명하나"를 정한다. 필수 요건(스폰서 API, 언어, 라이선스)은 실격 방지 행으로 넣는다.

## 2. 설계
- 사용자 흐름: 데모 영상 순서 그대로 3~6단계.
- 아키텍처: 구성 요소와 데이터 흐름. 필요하면 `skywith:stack-diagram`으로 그림을 만든다.
- 데이터: 데모에 쓸 실제형 데이터 출처(공개 데이터셋, 직접 만든 가상 데이터). 실존 인물 개인정보는 쓰지 않는다.
- 외부 API·키: 무엇이 필요하고 누가 발급하나(사용자가 할 일).
- 위험과 대안: 막히면 무엇을 뺄지(컷 라인).
- 도메인 규칙: LLM·에이전트면 `skywith:llm-agent`, 학습·추론이면 `skywith:ai-ml`, 배포면 `skywith:deploy`를 함께 따른다.

## 3. 일정 (마감에서 거꾸로)
- 마감 KST에서 거꾸로: 최종 제출 버퍼(해외 대회 12시간 이상) → 제출 문서 1일 → 영상 2일 → 기능 동결 → 구현 마일스톤.
- STATUS.md `## 일정` 표에 날짜·마일스톤을 쓰고, PLAN.md에는 마일스톤별 완료 기준을 쓴다.
- 대시보드 캘린더: `contest-hub/automation/schema.md`의 DB에서 이 대회 `contests` 문서를 읽어 `plan` 필드만 `{milestones:[{date:"MM/DD",label}], updatedAt}`로 update한다(ifVersion 필수, status·checklist는 건드리지 않는다). 아침 브리핑 작업이 이걸 캘린더에 옮긴다. DB 쓰기가 안 되면 건너뛴다.

## 4. 저장소
- 제출 코드는 규정상 별도 공개 저장소에서 만든다. 이름을 제안하고, 뼈대는 `contest-hub/automation/templates/public-repo/`. 공개 저장소 생성은 STATUS.md 사용자가 할 일로 올린다(사용자가 만들어 달라고 하면 만든다).
- 대회 폴더 `CLAUDE.md`에 확정 주제·스택·검증 명령을 적는다(`mode: work`).

## 5. 끝
진행 기록 `4-plan` `done`, 이어서 `4-build` `start`를 남기고 구현을 시작한다. 구현 중 기록은 마일스톤을 끝낼 때만 남긴다.
