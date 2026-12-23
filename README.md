# skywith

Claude Code에게 글로 부탁하던 규칙 중 어기면 사고가 되는 것들을, 모델 바깥의 훅으로 옮긴 개인 플러그인입니다.

```text
> Bash: git reset --hard
skywith 가드: `git reset --hard`다. 커밋하지 않은 변경이 사라진다.

> (Claude가 턴을 끝내려 함)
완료 전 검증 실패 (.claude/verify.json): `make lint` → 1
원인을 고친 뒤 끝낸다. 지금 고칠 수 없으면 실패한 명령과 출력을 사용자에게 그대로 보고하고 끝낸다.
```

실제 세션 출력입니다. 위는 가드가 위험한 명령을 멈춘 것이고, 아래는 검사가 실패해서 턴 종료가 보류된 것입니다.

## Overview

전역 규칙에 "푸시 전에 레포 공개 여부를 확인한다"고 적어 두었는데도, 공개 레포에 작업 중인 브랜치가 올라간 적이 있습니다. 규칙이 틀린 게 아니라, 모델이 그 순간에 그 줄을 떠올려야만 지켜지는 구조가 문제였습니다. 그래서 규칙을 하나씩 놓고 "어기면 다시 시키면 되는가, 사고인가"를 따졌고, 사고가 되는 규칙은 Claude Code가 직접 실행하는 훅으로 옮겼습니다.

| | |
| --- | --- |
| 기간 | 2026.11 |
| 팀 | 개인 (Windows 2대, Mac 1대에서 사용 중) |
| 결과 | 가드 2개, 종료 전 검증 훅, 스킬 27개(공모전 12개 포함), 에이전트 2개, 테스트 55개 |

## Features

- **가드**: force push, `reset --hard`, 공개 레포 푸시, 비밀 파일 읽기는 실행 전에 사용자에게 묻습니다.
- **종료 전 검증**: 턴이 끝나기 직전에 프로젝트의 검사 명령(`.claude/verify.json`)을 돌리고, 실패하면 종료를 보류하고 출력을 모델에게 돌려줍니다.
- **규칙 주입**: 세션 시작 때 전역 규칙(약 2,200자)을 넣고, 길이가 한도에 가까우면 경고합니다.
- **스킬과 에이전트**: 특정 작업에만 필요한 지침은 스킬로 내려 쓸 때만 읽히게 했고, 리뷰와 검증 실행은 별도 에이전트(`reviewer`, `verifier`)가 맡습니다.

## Tech Stack

| 영역 | 사용 기술 |
| --- | --- |
| Hooks | Node.js (의존성 없음, Windows·Mac 같은 파일로 동작) |
| Plugin | Claude Code 플러그인·마켓플레이스 형식 |
| Test | `node --test` |

## Getting Started

`~/.claude/settings.json`에 아래를 합칩니다.

```json
{
  "extraKnownMarketplaces": {
    "skywith-local": {
      "source": { "source": "github", "repo": "SkyWith628/skywith-marketplace" },
      "autoUpdate": true
    }
  },
  "enabledPlugins": { "skywith@skywith-local": true }
}
```

또는 명령으로 설치합니다.

```bash
claude plugin marketplace add SkyWith628/skywith-marketplace
claude plugin install skywith@skywith-local
```

프로젝트에서 종료 전 검증을 켜려면 그 레포에 `.claude/verify.json`을 둡니다.

```json
{ "commands": ["npm run lint"], "timeoutSec": 120 }
```

## Architecture

```mermaid
flowchart LR
  CC([Claude Code 세션]) -- 세션 시작 --> INJ[규칙 주입]
  CC -- 도구 호출 직전 --> GUARD[가드<br/>Bash · PowerShell · Read · Grep]
  CC -- 턴 종료 직전 --> VERIFY[종료 전 검증]
  GUARD -- 공개 여부 조회 --> GH[(GitHub)]
  GUARD -. 위험하면 묻기 .-> CC
  VERIFY -- verify.json 명령 실행 --> PROJ[(프로젝트 레포)]
  VERIFY -. 실패하면 종료 보류 .-> CC
```

규칙을 어디에 둘지는 "누가 지키게 하는가"로 나눴습니다.

| 층 | 담는 것 | 지키는 쪽 | 컨텍스트 비용 |
| --- | --- | --- | --- |
| 훅 | 가드, 종료 전 검증, 규칙 주입 | Claude Code | 걸렸을 때만 한두 줄 |
| 에이전트 | 독립 리뷰, 검사 실행 | 다른 컨텍스트의 모델 | 메인에는 보고만 돌아옴 |
| 전역 규칙 | 응답 형식, 원칙, 위임 기준 | 모델 | 매 세션 약 2,200자 |
| 스킬 | 작업별 체크리스트 | 모델 | 쓸 때만 |

## Design Decisions

**1. 가드는 막지 않고 묻습니다.**
force push가 필요한 날도 있어서 무조건 차단하면 결국 가드를 끄게 됩니다. 원래 규칙도 "하지 마라"가 아니라 "확인받고 해라"였습니다. 대신 사람이 없는 실행(`claude -p`)에서는 대답할 사람이 없어 묻는 것이 곧 거부가 됩니다.

**2. 확인하지 못하면 위험한 쪽으로 봅니다.**
푸시 가드는 `gh`로 레포 공개 여부를 조회하고, 조회가 실패하면 공개 레포로 간주해서 묻습니다. 처음 사고가 난 지점이라 "모르면 통과"는 두지 않았습니다. 그 대가로 `gh`가 없는 환경에서는 푸시할 때마다 한 번씩 묻습니다.

**3. 같은 상태는 한 번만 검사합니다.**
매 턴 검사를 돌리면 코드를 안 건드린 턴에도 시간이 들고, 고칠 수 없는 실패가 있으면 세션이 영영 끝나지 않습니다. 작업 트리의 지문(HEAD, diff, 미추적 파일)이 같으면 다시 돌리지 않고, 실패를 한 번 알린 뒤 아무것도 바꾸지 않았다면 통과시킵니다.

**4. 위임 기준은 제 사용 기록에서 정했습니다.**
처음엔 공식 문서를 보고 일반론으로 썼다가, 5개월치 세션 기록에서 서브에이전트 호출 42건을 집계했습니다. 에이전트 셋이 공용 설정 파일 하나를 동시에 고친 사례가 나와서 "같은 폴더를 여럿이 동시에 수정하지 않는다"를 넣었고, 위임은 넓은 탐색, 읽기 전용 점검, 파일이 겹치지 않는 병렬 구현 세 가지만 허용했습니다.

## Testing

- `node --test` 55개 통과(Windows·Mac 기준, 리눅스는 PowerShell 경로 테스트 1개가 원래 실패). 가드 판정, 종료 전 검증, 그리고 문서 안의 `skywith:<이름>` 참조가 실제 스킬·에이전트를 가리키는지까지 검사합니다.
- 이 레포에도 `.claude/verify.json`이 있어서, 규칙이나 스킬을 고친 턴이 끝날 때 위 테스트가 자동으로 돕니다.

## Limitations

- 가드는 완전한 셸 파서가 아닙니다. 스크립트 파일 안의 명령이나 `python -c`로 읽는 파일은 보지 못합니다. 실수를 잡는 장치이지, 작정한 우회를 막는 장치는 아닙니다.
- `verify.json`의 명령은 자동으로 실행되므로, 믿을 수 없는 레포에서는 이 파일을 먼저 봐야 합니다.
- 클라우드 세션에는 사용자 범위 플러그인이 적용되지 않습니다.
- 실수가 얼마나 줄었는지는 아직 숫자로 보이지 못했습니다. 세션 마무리 스킬의 회고 항목을 모아 측정할 계획입니다.

## Documentation

- 스킬·에이전트·훅별 설명과 기기별 추가 설정(`HANDOFF_DIR`, 갱신): [skywith/README.md](skywith/README.md)
- `skills/floorplan`, `skills/stack-diagram`, `skills/cinetic-studio`는 외부 MIT 프로젝트의, `skills/drawio`는 Apache-2.0 프로젝트(draw.io 공식)의 사본이며 출처는 각 폴더의 `UPSTREAM.md`에 있습니다.
