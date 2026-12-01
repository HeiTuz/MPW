# AGENTS.md — 이 레포에서 일하는 에이전트 규칙

이 레포는 **MPW 스킬의 정본이자 유일한 실제 트리**다(2026-07-25 구조 전환). 배포 형식은 **플러그인 하나**다(2026-09-30 v3.0.0 전환):

- `scripts/build_plugin.mjs`가 정본 allowlist 트리에 `agents/plugin/` 오버레이를 적용해 `plugins/mpw/`(`.codex-plugin`·`.claude-plugin` 매니페스트 + `skills/mpw` payload)를 만든다. 이 산출물은 `main`에 커밋하지 않는다 — `scripts/release_plugin.mjs`가 `dist` 브랜치에 커밋하고 `mpw-plugin-v<버전>` 태그를 단다.
- 공개 카탈로그는 별도 저장소 https://github.com/HeiTuz/heituz-plugins (마켓플레이스 `heituz`, 설치명 `mpw@heituz`)다. 카탈로그 항목은 `git-subdir`로 `dist` 태그를 고정한다. 설치본은 Codex·Claude Code의 플러그인 캐시다.
- 2026-09-17 철회(v2.32.0)의 원인이던 두 문제 — 스킬 설치본과 플러그인이 함께 보이는 중복, `main`에 쌓이는 복사본 — 를 막으려고 호스트별 스킬 설치 대상(claude·codex·hermes)과 Grok Bot의 기존 비공개 스킬 설치 지원을 제거했다. 2026-11-06 추가한 수동 텍스트 전달 도구는 이 자동 설치 경로를 복원하지 않는다. `heituzmpw` CLI는 `--dest` 복사와 플러그인 설치 안내만 남는다.

**레포 루트를 스킬·플러그인 검색 경로에 심링크하지 않는다.** 루트에는 `SKILL.md`와 `agents/plugin/SKILL.md`가 함께 있어 호스트 인덱서가 같은 이름의 MPW를 둘로 잡는다(2026-07 실측 사례는 오버레이 셋에서 MPW 3개). 로컬 확인은 빌드 산출물이나 플러그인 캐시로 한다. 공통 references 일치만으로 호스트 통합이 일치한다고 판정하지 않는다 — 진입 파일까지 포함한 전체 payload를 비교한다.

편집은 여기서 한다 — 설치 경로나 플러그인 캐시에서 편집하지 않는다. 그게 v2.11~v2.13이 사라진 원인이었다. 공개 배포는 `main`·`dist` 태그 push와 카탈로그 ref 갱신 이후에만 유효하다.
운영 소유권(2026-08-04 개정 — 2026-08-02 정의를 대체): **어느 에이전트든 이 트리를 직접 편집하고 로컬 커밋할 수 있다.** Codex는 편집 독점자가 아니라 주 관리자(steward)로서 정합성 점검·플러그인 빌드 검증·doctrine 패리티·릴리스 준비를 맡는다. **편집한 에이전트는 `~/handoffs/<repo>-<주제>-<타임스탬프>.md`에 핸드오프를 남긴다**(무엇을 왜 / 건드린 파일 / 커밋 해시 / 플러그인 릴리스 필요 여부 / 검증한 것과 안 한 것 / 남은 작업). 편집 후 로컬 커밋까지 하거나 미커밋임을 핸드오프에 명시한다. 원격 push는 별도 승인 없이는 하지 않는다. Codex App 주간 doctrine runner의 정본도 `scripts/prompt_writing_doctrine_check.py`이며, 기본 reminder 상태는 `~/.codex/state/prompt-writing-doctrine/backlog.json`이고 `MPW_DOCTRINE_STATE` 또는 `--state`로만 바꾼다. 실행 결과와 알림은 Codex App가 처리하며 메신저 relay를 두지 않는다. 정본 변경 뒤 `npm test`(플러그인 빌드 검사 포함)와 doctrine 검사를 통과시키고, 릴리스 뒤 `node scripts/check_install_parity.mjs`로 설치된 플러그인 캐시를 확인한다. 버전 범프와 릴리스 push는 정본 커밋·검증을 끝낸 뒤 별도 릴리스 승인으로만 수행한다.

**상시 릴리스 승인 예외(2026-10-04 사용자 지시).** Codex App 예약 `MPW · 주간 코드 개선`(id `mpw`)은 승인된 릴리스로 본다. 그 실행이 정본 커밋을 만들고 아래 검증 루틴의 `npm test`와 새 `--state` 경로의 기본 doctrine 검사를 모두 통과했을 때만 패치 버전을 올리고(§배포 게이트 3번의 버전 번호 규칙을 따른다. 끝자리가 9면 4.1.10이 아니라 4.2.0이다) §배포 게이트 3번 절차를 끝까지 수행한다. 검사가 하나라도 실패하거나 NOT RUN이면, 또는 작업 트리에 다른 작업자의 미커밋 변경이 있거나 `main`이 `origin/main`보다 뒤처지거나 갈라졌으면 릴리스하지 않고 로컬 커밋 상태로 보고한다. 이미 있는 태그를 지우거나 덮어쓰지 않고 force push하지 않는다. 다른 에이전트·세션의 릴리스는 이 예외에 포함되지 않는다.

## 하드라인 (위반 = 완료 아님)

1. **정본 단일성** — 규칙은 한 곳에서 1회 정의, 다른 파일은 참조만. 같은 규칙을 두 파일에 다시 쓰면 드리프트가 시작된다. 현재 정본 배치:
   - 조립 구조(의존 순서·축별 단일 권한·배제·체인): `references/prompt-graph.md`
   - **실행 표면(S1/S2/S3)과 길이·비율·해상도·파라미터 소관: `references/image/surfaces.md`** — 다른 파일의 사이즈·길이 문장이 이 파일과 충돌하면 이 파일이 이긴다
   - 목적축 → 모델 후보 라우팅(플랫폼 로스터 dated snapshot): `references/image/model-routing.md`
   - 이미지 조립 원칙: `references/image/compiler.md`
   - 이미지 자연어 작성 규칙(층 모양·채우기·첫 줄 규칙·Identity Reference 조건 구획·기본 인물·편집·예시): `references/image/image-brief.md`(층별 토큰 사전: 색인 `references/image/layer-lexicon.md`, 층별 표 `references/image/lexicon/`가 사전의 정본이다. 표를 직접 고치고 추출·재생성 도구는 없다. 검색은 `scripts/find_tokens.mjs`). 인물 설정의 정본은 image-brief §5(기본 인물 공식 표는 `references/image/fixed-lines.md`), 이미지 언어 세부의 정본은 image-brief §2, 노출은 editorial-fashion §노출 수위. common §프롬프트 언어 결정은 요약+포인터다.
   - 층마다 늘 붙는 고정 몫(기본 인물 공식·메이크업 슬롯 줄·입자·무왜곡·화면비 기본·`## Finish`)과 끄는 조건, 문화권 고르기, 문장 속 원어 낱말 표(사진 용어·질감·표정 구절): `references/image/fixed-lines.md`
   - 룩 카드(룩 하나가 모든 층에 넣는 값: 고정 사실·갈래·끄는 고정 몫·층별 줄·장면 세트·포즈·구도 쌍): `references/image/looks/<slug>.md`, 색인 `references/image/looks/index.md`(카드 이름·문화권·갈래·축·요약. 부르는 이름·부르지 않는 말의 정본은 각 카드의 머리 표이고 `find_tokens.mjs`가 거기서 읽는다), Iris MIT 고지 `references/image/looks/LICENSE-Iris.md`. 카드는 `scripts/read_look.mjs`(`--outline`, `--branch <갈래> [--set S<n>] [--pair <n>]`)로 두 단계로 읽는다(그 밖의 옵션 `--list`·`--facts`·`--no-pairs`·`--only`·`--full`은 `--help`). 카드가 쓰는 토큰의 정본은 층별 사전이고, 카드는 그 토큰을 고르는 묶음일 뿐이다
   - 엔진별 효과 장치(효과 × 엔진 표, 층 → 엔진 배열표, 두 단계 변환 절차): `references/image/engine-levers.md`. 엔진 문법·파라미터의 세부는 그 엔진 문서가 정본이고 이 표는 문구·자리·근거 등급만 정한다
   - 텍스트·구조 이미지 결정: `references/image/text-structure.md`
   - 레인별 게이트(필수 요소·네거티브 정책): `references/image/lanes.md` §레인 게이트 카드
   - 이미지 슬롯 기본값: `references/image/lanes.md` §이미지 슬롯 기본값(GPT Image 웹·대상 미정의 새 인물 사진의 기본 비율만 `references/image/fixed-lines.md`의 ratio 슬롯이 정본)
   - 추론 불가 슬롯 목록: `references/templates/common.md` §슬롯 자동 채움
   - 프롬프트 언어 결정 규칙: `references/templates/common.md` §수신자·채널 적응 — SKILL.md와 오버레이는 요약+포인터만 둔다
   - S1 기계 계약 값(ar·size·quality enum): **문서가 아니라 `contracts/v1/*.schema.json`**. 문서는 스키마 값을 복제하지 않는다
   - 대량 생성 인계·검증기 코드표: `references/image/production.md`
   - 영상 규칙: `references/image/lanes.md` §영상 공통 규칙
   - 계약 갱신·미러 sync 절차: `references/contracts.md`
2. **사용자 결과 기준** — 사용자 요구·정확 문자열·수량·부분 수정 경계를 보존하고, **길이 상한·측정 요청·수치 보고가 있으면 어림짐작이 아니라 실측**한다. 위임 6요소·그래프·레인 카드는 필요할 때만 쓰는 작성 도구이며 기존 구조 자체를 보존할 의무는 없다. 기계 소비자 계약은 실제 사용처와 함께 변경·검증한다. 독립 프롬프트는 자기완결로 만들고 사용자 지정 출력 형식을 우선한다. (지켜야 할 것은 *실측*이지 특정 숫자가 아니다 — 상한은 채널·타깃·계약 중 가장 좁은 것이 준다.)
2-1. **길이·비율·해상도를 보편 상수로 되돌리지 않는다.** 이들은 표면의 속성이다. "모든 프롬프트는 2000자", "size는 6종" 같은 무조건 문장을 다시 들이면 하류 스키마와 어긋난다(GPT Image 웹·대상 미정의 새 인물 사진이 `fixed-lines.md`의 ratio 슬롯에서 3:4 세로를 기본으로 갖는 것은 사용자 비율이 없을 때의 조건부 기본값이다) — 실제로 기계 계약(`ar` 5종·`size` 3종)과 문서(8종·6종)가 어긋난 채 방치된 전례가 있다.
3. **예시 라벨 = 실측** — `(N바이트 실측)` 라벨은 뒤따르는 ```text 블록의 실제 UTF-8 바이트 수와 정확히 일치해야 한다(2026-11-25 사용자 지시: 길이는 글자가 아니라 바이트로 센다). 예시를 고치면 라벨을 재계산한다. "약 N바이트"·"약 N자" 표기 금지.
4. **모델·엔진 주장은 스탬프와 함께** — 근거 없는 모델 능력/플래그 서술 금지. 검증된 주장엔 날짜 스탬프(예: (YYYY-MM 실측)), 스탬프 6개월 경과 시 재검증 후 갱신. 플랫폼 로스터(`model-routing.md`)는 더 짧다: 30일 이내는 그대로, 30~90일은 파라미터를 런타임 확인, 90일 초과는 목록부터 다시 뜬다. **모델이 사라졌다고 결론내기 전에 목록 페이지네이션을 끝까지 따라간다** — 2026-07-21에 이 확인을 빠뜨려 "Seedream 계열 전체 소멸"로 오판한 전례가 있다.
4-1. **파라미터를 산문 규칙으로 승격하지 않는다** — 실행자가 레버로 갖는 축(비율·해상도·품질·길이·오디오·팔레트 배열·프리셋·장르)은 어휘 규칙이 아니라 `surface-contracts.md` §4 소관이다. 가드너 제안이 이 축의 후보를 올려도 반려한다.
5. **런타임 고유명은 `references/adapters.md`에만** — 코어 파일(SKILL.md·templates/*·image/*)에 특정 에이전트 제품명을 다시 들이지 않는다. 모델·엔진명(gpt-image-2, Higgsfield 등)은 허용.
6. **자동 수집은 편집 권한이 아니다** — 엔진 관측 수집기는 근거와 패치 제안을 남긴다. 사용자가 해당 스킬 수정·점검을 요청했다면 그 범위에서 공식 근거를 확인해 정본을 수정·검증·로컬 커밋한다. 같은 수정에 재승인을 요구하지 않는다. 버전 범프·원격 push는 별도 릴리스 권한을 따른다.
6-1. **인물 동일성과 운영자 취향은 이 레포가 보유하지 않는다**(2026-11-19 사용자 지시로 이미지 프롬프트 부분은 완전 리뉴얼: image-brief §5의 기본 인물(22세 동아시아 여성·24세 동아시아 남성)은 요청에 외모가 없을 때의 작성 기본값이며 특정 운영자의 취향이 아니다) — 실존 인물을 관측해 만든 얼굴 기하·identity lock, 그리고 특정 운영자의 실루엣·팔레트 기본값은 여기에 두지 않는다(초상·퍼블리시티, 그리고 취향은 보편 규칙이 아니라는 두 이유). 이 트리의 문서는 **축과 절차**를 적고 구체 토큰 세트는 각 설치가 공급한다. 예외(2026-11-19 사용자 지시): image-brief §5의 기본 인물과 `references/image/lexicon/`의 층별 토큰 표(브랜드·제품명, 룩을 가리키는 실존 인물 이름 포함)는 이미지 프롬프트의 작성 기본값으로 이 문단의 예외이고, 브랜드·제품명·실존 인물 이름도 룩을 가리키는 말로는 쓸 수 있다. 2026-11-21 사용자 승인으로 `references/image/fixed-lines.md`의 기본 인물 공식과 문화권별 메이크업 슬롯 줄, 그리고 룩 카드(`references/image/looks/`)도 같은 예외다. 미화 공식과 비율 문장은 성인 인물에만 붙고, 아이·학생에게는 관능 어휘와 노출 연출을 붙이지 않는다. 실존 인물을 닮은 얼굴 기하와 identity lock 금지는 그대로다. `references/**`는 배포 파일 목록에 글롭으로 포함되므로, 여기 넣는 순간 옵트인 게이트 없이 공개된다.

## 검증 루틴 (변경 후 필수)

```sh
npm test  # 문서 lint, Python·Node 회귀, 검증기 하네스, 플러그인 빌드 검사
node scripts/check_install_parity.mjs  # 릴리스 뒤 Codex·Claude 플러그인 캐시와 새 빌드 일치
```

운영자 전용 doctrine 검사 정본은 이 레포의 `scripts/prompt_writing_doctrine_check.py`이며 공개 소비자의 필수 검증 단계가 아니다. finding이 있어도 exit 0이고, 기존 reminder state가 같은 알림을 억제할 수 있으므로 stdout이 비어 있다는 사실만으로 로스터가 신선하거나 런타임 검증을 마쳤다고 판정하지 않는다. 검수·릴리스 점검에는 새 전용 `--state` 경로를 써 최초 finding을 확인하고, 기본 자동화 reminder state는 보존한다:

```sh
doctrine_audit_dir="$(mktemp -d)"
python3 scripts/prompt_writing_doctrine_check.py --state "$doctrine_audit_dir/backlog.json"
```

현재 지원 범위와 과거 외부 연동의 지원 종료는 `references/contracts.md` §지원 범위가 정본이다. **릴리스 게이트는 지원 범위의 `npm test`와 새 상태의 기본 doctrine 검사다.** `npm test`는 모든 repo-local Python·Node 회귀와 프롬프트 하네스·플러그인 빌드 검사를 실행하고 실패를 끝까지 누적한다. 지원 범위의 실패·스킵·미실행을 통과로 보고하지 않는다.

`tools/legacy/test_adapter_master_integration.py`는 과거 외부 구현을 조사할 때만 직접 실행하는 미지원 진단 하네스다. 일반 테스트와 배포 payload에서 제외하며 필수 소스가 없으면 실패한다. 실제 외부 연동을 검증했다고 주장하려면 해당 소스와 직접 실행 결과가 있어야 한다. 과거 필수 교차검증 규칙은 2026-11-05 지원 범위 정리로 대체되었으며, 이를 통과 처리하거나 가짜 adapter로 대신하지 않는다.

기본 doctrine 검사는 MPW의 로스터·스키마·길이 계약만 점검한다. 과거 sibling·가드너 backlog 진단은 `--legacy-integrations`를 명시한 별도 조사이며 릴리스 필수 검증이 아니다. 기존 `--canonical-root`·`--garden-root` 호출도 `--legacy-integrations`를 함께 명시해야 한다. 기본 reminder state와 다른 작업자의 파일을 보존한다.

검증기(`check_prompt.mjs`)와 문서 규칙이 어긋나면 어느 쪽이 맞는지 판정하고 한쪽을 고쳐 정렬한다 — 괴리를 남기는 게 최악이다(2026-07 캘리브레이션에서 헤더형 감지·조명 토큰 괴리를 이렇게 잡았다).

## 배포 게이트 — 승인된 릴리스에 적용

릴리스를 요청·승인받은 세션은 아래를 통과해야 "배포 완료"다. 로컬 변경만 요청받았다면 해당 검증을 마친 뒤 로컬 완료·미배포 상태와 남은 릴리스 작업을 보고하고 종료한다. 로컬 검증 통과만으로 배포 완료를 주장하지 않는다.

1. **롤백 폭탄 주의**: 플러그인 설치·업그레이드는 카탈로그가 고정한 `dist` 태그를 GitHub에서 받는다. 푸시되지 않은 로컬 개선분은 재설치 한 번에 통째로 구버전으로 덮인다. 2026-07-16에 v2.11~v2.13 세 릴리스분이 설치 트리에만 존재한 채 발견됐다 — 소비자 스킬의 fallback 관용 동작(가드너 사전 등) 때문에 겉으로는 멀쩡해 보여서 알아차리기 어렵다.
2. **버전 일치 확인(배포 완료 전)**: 승인된 배포를 완료로 보고하기 전에 원격 버전이 로컬 SKILL.md/package.json과 같은지 직접 확인한다:
   ```sh
   curl -s https://raw.githubusercontent.com/HeiTuz/MPW/main/package.json | python3 -c "import json,sys; print(json.load(sys.stdin)['version'])"
   ```
   값이 다르면 미배포 상태이며 배포 완료로 보고하지 않는다.
3. **승인된 릴리스 절차**: 이 저장소의 변경을 검토하고 `agents/plugin/SKILL.md` 본문과 frontmatter를 정본에 동기화 → 위 지원 범위의 필수 검증 → 영어 커밋 → `v<버전>` 태그 → 승인받은 범위의 `main` push → `node scripts/release_plugin.mjs --push --notes-file <노트>`(`dist` 커밋과 `mpw-plugin-v<버전>` 태그, 이어서 `v<버전>` 태그에 GitHub Release 생성. Release 노트는 직전 Release의 형식을 따르고 실제로 돌린 검증만 적는다. `--notes-file`을 빼면 `gh --generate-notes`로 만들고, 이미 Release가 있으면 건너뛴다. `gh` 실패 시 수동 복구 명령을 출력하고 0이 아닌 코드로 끝나며, dist 태그가 이미 push됐으니 스크립트를 다시 돌리지 말고 그 명령을 직접 실행한다) → 카탈로그 저장소에서 `node scripts/bump.mjs mpw mpw-plugin-v<버전>` 후 push → CI·원격 버전·설치 캐시·`gh release list`의 Latest 확인. 태그만 있고 GitHub Release가 없으면 Release를 보고 갱신하는 소비자의 자동 업데이트가 돌지 않는다(2026-12-01 4.5.2에서 누락됐다가 뒤늦게 만들었다). 설치본의 예상 밖 변경이 발견되면 먼저 출처와 의도를 확인하며, 설치본을 통째로 역복사하지 않는다. 버전 범프·push 권한은 위 운영 소유권 규칙을 따른다.

   **버전 번호 규칙(2026-11-22 사용자 지시).** 버전의 세 칸은 각각 0~9 한 자리만 쓴다. 끝자리가 9면 다음 릴리스는 가운데 자리를 올리고 끝자리를 0으로 한다(4.1.9 다음은 4.2.0, 4.9.9 다음은 5.0.0이고 4.1.10은 쓰지 않는다). 이미 나간 4.0.10과 4.0.11은 이 규칙 이전에 나간 번호라 그대로 두고(태그를 바꾸지 않는다) 각각 4.1.0·4.1.1에 해당하는 것으로 읽어, 그 다음 릴리스가 4.1.2다. `scripts/lint.py`가 현재 버전의 각 칸이 한 자리인지 검사한다(과거 태그는 검사하지 않는다).

## 작업 방식

- 규칙 신설·변경 전에 해당 정본 파일을 먼저 읽는다. `SKILL.md`는 디스패치 커널 — 상세를 넣지 말고 references로 내린다(커널 비대화 금지).
- 큰 규칙 변경(레인 정책·모드 라우팅·게이트)은 반영 후 architect류 read-only 리뷰 1회를 거치고, 발견을 수정한 뒤 완료 처리한다.
- 이미지 어휘 추가는 가능하면 실측 캘리브레이션(실제 생성 대조)으로 뒷받침하고 `(YYYY-MM 실측)` 스탬프를 단다. `examples/`의 모든 `*.prompt.txt`는 `node scripts/test_examples.mjs`로 다시 확인한다. 텍스트 검사 통과를 생성 품질 검증으로 보고하지 않는다.
- 커밋 메시지는 영어, 변경 요지+검증 결과 포함. 관련 없는 리팩토링 금지.

- 외부 소비자의 MPW 포인터 변경까지 별도로 맡았다면 해당 소비자의 실제 소스로 경로·파싱을 검증한다. MPW 내부 테스트를 외부 소비자 검증으로 대신하지 않는다.
