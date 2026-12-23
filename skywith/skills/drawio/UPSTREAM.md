# drawio — 외부 스킬 사본

이 폴더는 draw.io 공식 저장소의 Claude Code 스킬을 복사한 것이다. **아래 "우리 패치" 말고는 원본 그대로**다. 호출명은 `skywith:drawio`.

| 항목 | 값 |
|---|---|
| 원본 | https://github.com/jgraph/drawio-mcp (`plugins/claude-code/skills/drawio/`, `shared/`의 참고 문서 3개) |
| 버전 | 플러그인 1.3.3 (커밋 `43cbb800b53778f4b60de21ae4d9d94e8c57be2c`, 2026-12-20) |
| 복사한 날 | 2026-12-23 |
| 라이선스 | Apache-2.0 (`LICENSE.txt`, Copyright 2025 JGraph Ltd) |

## 라이선스 주의: 이 커밋보다 새 버전을 그냥 복사하지 않는다
원본 저장소는 바로 다음 커밋 `49a92fb`(2026-12-21)에서 라이선스를 **AGPL-3.0으로 바꿨다**. 이 사본은 바뀌기 직전의 Apache-2.0 커밋이다. 그 뒤 버전을 넣으면 공개 저장소인 이 플러그인에 AGPL 조건이 걸릴 수 있으니, 갱신 전에 사용자에게 확인한다. (`plugin.json`에는 아직 Apache-2.0이라고 적혀 있어 `LICENSE`와 어긋난다.)

## 복사 전 점검 (2026-12-23)
- 훅·설치 스크립트 없음. 스크립트 2개는 Node.js 기본 모듈만 쓴다.
- `find-shapes.js`: 도형 목록을 GitHub에서 받고, **검색어**를 `icons.diagrams.net`에 보낸다. 그림 내용은 보내지 않는다.
- `mermaid-to-drawio.js`: `viewer.diagrams.net`의 변환기를 받아 설치된 Chrome·Edge·Chromium 안에서 실행한다. 그림은 로컬에서 변환된다. 변환기는 버전이 고정되지 않은 원격 코드다.
- `url` 출력은 그림을 주소의 `#` 뒤에 담는다. 서버로 전송되지는 않지만 주소를 공유하면 그림도 공유된다.
- 원본 플러그인의 `.mcp.json`(호스팅 서버 `mcp.draw.io`)은 **넣지 않았다**. 그림 내용이 외부 서버로 전송된다.

## 우리 패치
| 파일 | 바꾼 것 | 이유 |
|---|---|---|
| `SKILL.md` `description`, `license` | 한국어 트리거와 stack-diagram·floorplan 구분으로 교체, 라이선스 표기 추가 | 원본은 모든 다이어그램 요청에 발동해 두 스킬과 겹친다 |
| `SKILL.md` 제목 아래 안내 | `[skywith patch]` 주석 사이의 한국어 안내 | 라우팅, 외부 전송 주의, 한글 폭, 클라우드 세션 |
| `SKILL.md` 참고 문서 주소 3곳 | 원격 `main` 대신 `references/` | 실행할 때마다 바뀔 수 있는 원격 문서를 지시로 읽지 않게 |
| `scripts/find-shapes.js` `INDEX_URL` | `@main` 대신 위 커밋으로 고정 | 같은 이유 |

`references/`의 문서 3개는 같은 커밋의 `shared/` 파일을 고치지 않고 복사했다. 패치가 빠지면 `tests/references.test.mjs`가 실패한다.

## 원본 갱신 방법
1. 위 라이선스 주의를 먼저 확인한다.
2. 원하는 커밋의 스킬 폴더와 `shared/`의 문서 3개로 덮어쓰고(`UPSTREAM.md`는 남긴다) "우리 패치"를 다시 적용한다.
3. `git diff`로 `scripts/`에 새 접속 주소나 명령 실행이 생겼는지 보고, 위 표를 고친 뒤 `node --test`로 확인한다.
