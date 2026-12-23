# cinetic-studio — 외부 스킬 사본

이 폴더는 외부 플러그인의 스킬을 복사한 것이다. **`SKILL.md`의 "우리 패치" 말고는 원본 그대로**다. 호출명은 `skywith:cinetic-studio`.

| 항목 | 값 |
|---|---|
| 원본 | https://github.com/Leonxlnx/cinetic (`skills/cinetic-studio/`) |
| 버전 | v3.0.0 (커밋 `ba59853731b5c1a8053fcdc979120f62921ce040`, 2026-12-16) |
| 복사한 날 | 2026-12-23 |
| 라이선스 | MIT (`LICENSE.txt`) |

같은 레포의 `skills/cinetic/`(Cinetic 2 Remotion 키트, 4.7MB)은 가져오지 않았다. 원본이 새 영상에는 Studio를 쓰라고 안내하고, 키트는 기존 Cinetic 2 프로젝트용이다. Remotion은 회사 규모에 따라 유료 라이선스가 필요하다.

## 복사 전 점검 (2026-12-23)
- 훅·MCP·설치 스크립트 없음. 스크립트는 전부 Python이고 `ffmpeg`·`ffprobe`만 실행한다(셸 문자열 실행 없음).
- 스크립트와 HTML 화면에 외부 통신 코드가 없다. `references/catalog.json`의 음악·효과음은 링크 목록일 뿐이고, 내려받기는 Claude가 따로 한다.
- 음원은 곡마다 라이선스가 다르다. 쓴 곡의 출처 표기를 영상과 함께 남긴다.

## 우리 패치
| 파일 | 바꾼 것 | 이유 |
|---|---|---|
| `SKILL.md` `description` | 한국어 트리거("영상 만들어줘", "홍보영상" 등)와 contest-video 구분을 앞에 추가 | 원본은 영어 설명뿐이라 한국어 요청에 안정적으로 걸리지 않고, contest-video와 겹친다 |
| `SKILL.md` 제목 아래 안내 | `[skywith patch]` 주석 사이의 한국어 안내 | 한글 글꼴, 클라우드에서 필요한 패키지, 나레이션 연결 |

패치가 빠지면 `tests/references.test.mjs`가 실패한다.

## 원본 갱신 방법
1. 원하는 태그의 `skills/cinetic-studio/`로 이 폴더를 덮어쓴다(`UPSTREAM.md`는 남긴다).
2. "우리 패치" 두 곳을 다시 적용하고 `node --test`로 확인한다.
3. `git diff`로 `scripts/`에 외부 통신이나 새 명령 실행이 생겼는지 보고, 위 표의 버전·커밋·날짜를 고친다.
