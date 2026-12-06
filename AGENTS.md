# AGENTS.md — MPW 저장소 에이전트 규칙

이 저장소가 **MPW 스킬의 유일한 정본**이다. 설치 경로나 플러그인 캐시에서 편집하지 않는다.

- **심링크 금지**: 레포 루트를 호스트 스킬·플러그인 검색 경로에 심링크하지 않는다(루트 `SKILL.md`와 `agents/plugin/SKILL.md` 중복 인덱싱 방지). 로컬 확인은 `build/plugin` 산출물이나 플러그인 캐시로 하고, 호스트 통합 동등성은 진입 파일까지 포함한 전체 payload로 비교한다.
- **소유권과 핸드오프**: 어느 에이전트든 직접 편집하고 로컬 커밋할 수 있다. 편집 후 `~/handoffs/MPW-<주제>-<타임스탬프>.md`(무엇을 왜, 건드린 파일, 커밋 해시 또는 미커밋 여부, 플러그인 릴리스 필요 여부, 검증한 것과 안 한 것, 남은 작업)를 남긴다. 별도 승인 없이 버전 범프, 원격 `push`, 릴리스를 수행하지 않는다.
- **상시 릴리스 승인 예외(2026-10-04 사용자 지시)**: Codex App 예약 `MPW · 주간 코드 개선`(id `mpw`)만 정본 커밋을 만들고 `npm test`를 전부 통과했으며 다른 미커밋 변경이나 `origin/main`과의 분기·지연이 없을 때 패치 버전을 올리고 아래 릴리스 절차를 끝까지 수행할 수 있다. 기존 태그 삭제·덮어쓰기와 force push는 금지이며, 조건 미충족 시 로컬 커밋 상태로 보고한다. 다른 에이전트·세션은 제외한다.

## 하드라인 (위반 = 완료 아님)

1. **정본 단일성**: 규칙은 한 곳에서 1회 정의하고 다른 파일은 참조만 한다.
   - 실행 표면(S1/S2/S3)·길이·비율·해상도·파라미터: `references/image/surfaces.md` (충돌 시 최우선; S1 enum 정본은 `contracts/v1/*.schema.json`)
   - 목적축 모델 라우팅(dated roster): `references/image/model-routing.md`
   - 조립·자연어 작성·고정 몫·룩 카드·층별 사전: `references/image/compiler.md`, `references/image/image-brief.md`(§5 기본 인물), `references/image/fixed-lines.md`, `references/image/looks/`(`scripts/read_look.mjs`), `references/image/lexicon/`(`scripts/find_tokens.mjs`)
   - 엔진 효과·텍스트/구조·레인·영상·인계·계약 절차: `references/image/engine-levers.md`, `references/image/text-structure.md`, `references/image/lanes.md`, `references/image/production.md`, `references/contracts.md`, `references/templates/common.md`(§슬롯 자동 채움·§수신자·채널 적응)
   - 런타임 고유명: `references/adapters.md`(및 `agents/plugin/` 오버레이)에만 둔다.
2. **사용자 결과 기준·실측**: 사용자 요구·정확 문자열·수량·부분 수정 경계를 보존한다. 길이 상한·측정·수치 보고는 어림짐작하지 않고 실측하며(상한은 채널·타깃·계약 중 가장 좁은 값), 위임 도구는 필요할 때만 쓴다. 기계 소비자 계약은 실제 사용처와 함께 변경·검증한다.
3. **로스터·파라미터 경계**: `references/image/model-routing.md` 로스터에서 모델 소멸을 판정하기 전에 목록 페이지네이션을 끝까지 따라간다. 실행자가 레버로 갖는 파라미터 축(비율·해상도·품질·길이·오디오·팔레트 배열·프리셋·장르)은 `references/image/surface-contracts.md` §4 소관이며 어휘 규칙으로 승격하지 않는다.
4. **수집기·인물/미성년 정책**: 자동 관측 수집기는 제안만 남기며, 사용자가 해당 스킬 수정·점검을 요청한 범위에서 공식 근거를 확인해 정본을 수정·검증·로컬 커밋한다. `references/**`는 공개 배포되므로 실존 인물 얼굴 기하·identity lock·운영자 취향 기본값을 넣지 않는다(예외: `references/image/image-brief.md` §5 기본 인물, `references/image/fixed-lines.md` 공식·메이크업 슬롯, `references/image/lexicon/`, `references/image/looks/`의 룩 지시용 브랜드·제품·실존 인물명). 미화 공식과 비율 문장은 성인에게만 붙이고, 아이·학생에게 관능·노출 연출을 쓰지 않는다.

## 작업 및 검증 규칙

- 규칙 신설·변경 전에 해당 정본 파일을 먼저 읽고 `SKILL.md` 커널 비대화를 피한다. 큰 규칙 변경(레인 정책·모드 라우팅·게이트)은 반영 후 read-only 리뷰 1회를 거쳐 결함을 수정한다.
- 변경 후 `npm test`를 실행한다. 실패·스킵·미실행을 통과로 보고하지 않으며, 텍스트 검사 통과를 생성 품질 검증으로 보고하지 않는다. `scripts/check_prompt.mjs`와 문서 규칙이 어긋나면 어느 쪽이 맞는지 판정해 한쪽을 고쳐 정렬한다.
- `tools/legacy/test_adapter_master_integration.py`는 과거 외부 구현 조사 전용 미지원 진단이며, 가짜 adapter로 대신하거나 일반 스위트 통과로 보고하지 않는다. 외부 소비자 포인터를 바꿨다면 해당 소비자의 실제 소스로 경로·파싱을 검증한다.
- 커밋 메시지는 영어로 변경 요지와 검증 결과를 적고, 관련 없는 리팩토링을 섞지 않는다.

## 배포 게이트 (승인된 릴리스 전용)

로컬 검증 통과만으로 배포 완료를 보고하지 않는다. 설치본 캐시에서 예상 밖 변경이 보이면 출처·의도를 먼저 확인하며 역복사하지 않는다.

1. `agents/plugin/SKILL.md` 동기화 확인 후 `npm test` 통과.
2. 영어 커밋 → `v<버전>` 태그 → `main` push.
3. `node scripts/release_plugin.mjs --push [--notes-file <경로>]` 실행(`gh` 실패로 중단되면 `dist` 태그는 이미 push된 상태이므로 스크립트를 재실행하지 말고 출력된 수동 복구 명령을 직접 실행).
4. `HeiTuz/heituz-plugins`에서 `node scripts/bump.mjs mpw mpw-plugin-v<버전>` 후 push.
5. 원격 버전(`curl -s https://raw.githubusercontent.com/HeiTuz/MPW/main/package.json`), CI, `gh release list` Latest, `npm run check:installs`로 일치 확인.
