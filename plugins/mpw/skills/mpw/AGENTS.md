# AGENTS.md — MPW 플러그인 payload

이 디렉터리는 `mpw@heituz` 플러그인에 번들된 MPW 스킬 payload이며 정본 저장소가 아니다(레포 기여·배포 규칙 비적용).

- 진입점: `SKILL.md` (상세 규칙 `references/`, 기계 계약 `contracts/`, 도구 `scripts/`).
- 여기서 직접 편집하지 않는다. 수정은 https://github.com/HeiTuz/MPW 에서 반영하고 갱신은 https://github.com/HeiTuz/heituz-plugins 마켓플레이스로 받는다.
- 프롬프트 검증 프로필은 `references/image/surface-contracts.md` §3.1, 표면별 체크는 `references/image/surfaces.md` §6을 따른다. 기본 프로필은 `native`이며 MPW 조립 산출물만 `assembled`로 검사하고, 핸드오프는 각 `compile_*.py`의 입력 계약을 따른다.
