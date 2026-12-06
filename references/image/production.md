# 대량 생성 인계와 프롬프트 검증기

## 적용 범위

이 문서는 다중 컷의 제작 인계, 시리즈 운용, 텍스트 프롬프트 검증 경계를 설명한다. 이미지 표면과 파라미터는 [surfaces.md](surfaces.md), S1 기계 계약은 [계약 색인](../../contracts/manifest.json)과 `contracts/validate.py`가 정본이다. 두 계약을 혼용하지 않는다.

사용자에게 바로 전달할 네이티브 이미지 문안은 [surfaces.md](surfaces.md) §0의 우선순위로 대상 엔진·표면을 정한 뒤 그 계약을 따른다. Seedream 5.5 기본값은 엔진이 미지정일 때만 적용하며 명시된 다른 엔진을 바꾸지 않는다. MPW 조립 형식·전문 레인·기계 레코드를 요청한 경우에만 해당 계약을 적용한다. 네이티브 문안은 API 본문이나 기계 레코드가 아니며, 프롬프트 검증은 모델 호출·파라미터·참조 전달·렌더 결과를 증명하지 않는다.

## 인계 경로

1. 요청을 표면과 산출물로 분류하고, 지시된 표면의 길이·파라미터·참조 규칙을 확인한다.
2. 생성 대상, 보존할 기준 원본, 컷별 차이를 정리한다. 독립 컷은 각각 완성 프롬프트로 둔다.
3. 프롬프트와 실행 설정을 분리한다. S1이면 프로토콜 스키마에 맞춰 컴파일하고 `python3 contracts/validate.py`로 검증한다. S2·S3이면 실제 도구에 맞는 자연어와 입력 역할을 전달한다.
4. 배치 manifest는 활성 소비자 계약에 맞춰 검증한다. 프롬프트 필드 호환, 파일 경로, 참조, 실행 소유권, QC는 각각의 소비자가 소유하며 텍스트 검증으로 대신하지 않는다.
5. 초회 샘플은 해당 소비자의 pilot/QC 경로로 확인한 뒤, 승인된 범위에서만 나머지 컷을 진행한다. 결과 파일, 매니페스트, QC 기록을 서로 연결하고 실제 확인한 상태만 보고한다.

배치 크기는 소비자가 선언한 상한을 넘기지 않는다. 프로젝트별 러너에는 작업공간 쓰기만 허용하는 샌드박스를 적용한다. 아래는 실행 에이전트에 전달하는 지시이며 이미지 모델용 프롬프트 본문에는 붙이지 않는다([surface-contracts.md](surface-contracts.md) §3.2.3).

```text
Produce one image from the preceding brief through the authorized generation surface.
Place the completed artifact at {output_path}, keeping that destination unchanged.
Return its verified local path after the save succeeds.
```

러너 보고는 확인된 파일 경로, 컷별 실패 사유, 배치의 완료 수와 실패 수를 구분한다. 파일이 실제 저장되기 전에는 성공으로 보고하지 않는다.

## 시리즈 운영

제품별 컷 구성과 색상 변형의 권한은 [product-multicut-consistency.md](product-multicut-consistency.md)를 따른다.

- 같은 조건에서 좋은 결과를 고르는 **후보 배치**와 컷별 연출이 다른 **시리즈**를 구분한다. 후보 배치는 구도·표정이 비슷해도 요청에 맞는 품질을 기준으로 고를 수 있으며, 미선택을 곧 실패로 기록하지 않는다. 여러 장을 함께 쓰고 서로 다른 장면이나 구도가 요청됐다면 그 다양성 기준으로 선별하며 시리즈 규칙을 따른다. 원본 보존 요청에 다양성을 이유로 새 연출을 넣지 않는다.
- 먼저 고정할 요소를 정한다. 제품 형상·브랜드 표기·인물 정체성·장면의 핵심 중 요청에 해당하는 것만 잠근다.
- 의도한 시리즈에는 컷마다 달라지는 축과 유지되는 축을 명시한다. 차이가 없는 독립 생성을 같은 컷의 변주라고 부르지 않는다. 머리 각도·시선·크롭을 모두 고정해 놓고 `candid`나 반복 생성만으로 큰 변주를 요구하지 않는다. 다양성이 요청됐으면 변경 가능한 축을 정하고, 고정 조건과 충돌하지 않는지 확인한다. 재작성 전후에 길이와 연출 조건이 함께 바뀌었다면 길이만을 결과 차이의 원인으로 삼지 않는다.
- 대표 컷을 확인한 뒤 나머지 컷에 적용할 변경을 좁힌다. 기준 이미지가 제공되면 이미지별 역할과 보존 대상을 함께 적는다.
- 출력 파일은 컷별 고유 경로에 둔다. 덮어쓰기, 다른 작업의 파일 재사용, 확인되지 않은 자동 재시도는 하지 않는다.
- 매니페스트·참조·설정이 바뀌면 이전 승인과 같은 작업으로 간주하지 않는다. 소비자의 재개·재시도 계약을 따른다.

## 검증기

검증기는 프롬프트 텍스트 계약만 검사한다. 호출은 `node scripts/check_prompt.mjs <프롬프트 파일>`처럼 파일을 위치 인자나 `--file <프롬프트 파일>`로 준다(둘 다 없으면 표준입력을 읽고, 인자 목록은 `--help`). 결과는 JSON이고 `ok`·`errors`·`warnings`를 보며 `ok`가 false면 종료 코드가 1이다. 자주 쓰는 인자는 `--profile native|assembled`, `--engine`, `--channel`, `--channel-limit N`이다. 컴파일된 산출물에는 `--profile assembled`, 네이티브 GPT Image 문안에는 `--profile native --engine gpt-image`를 사용한다. 층 문안을 다른 엔진 형식으로 편 문안([engine-levers.md](engine-levers.md))은 `--engine seedream`·`nano-banana`·`soul`·`midjourney`로 돌려 길이와 `coherence/*`를 보고, 편 바탕이 된 층 문안 파일을 `--source <파일>`로 주면(`nano-banana`는 읽지 않는다) 원어 이름이 남았는지도 본다. 프로필별 입력·플래그·길이 층은 아래 검증기 코드 표와 `node scripts/check_prompt.mjs --test` 사례를 따른다. S1 기계 산출은 이 검사기 대신 `contracts/validate.py`를 반드시 실행한다.

길이는 계약·전달 채널·대상 엔진 층 중 가장 좁은 상한으로 판정하며, 구속 층이 아니어도 계약 위반은 따로 보고한다. 채널을 지정하지 않은 S3에서는 기본 채널 상한 10,000바이트(UTF-8)를 가정한다. 길이는 UTF-8 바이트로 재고 계약 층과 `gpt-image`·`seedream` 엔진 층만 글자(코드포인트)로 잰다(`seedream`은 바이트 수도 함께 보고). `--channel bounded`·`--channel-limit N`은 바이트다. `--engine seedream`·`midjourney`·`soul`의 엔진 층 값은 [surfaces.md](surfaces.md) §0-1이 정한다. 이는 S3 자체의 상한 선언이 아니다. 상한을 모르는 메신저형 전달은 `--channel bounded`(상한 2000)로 지정한다. 상한 없는 CLI·데스크톱 전달은 `--channel unbounded`, 측정된 유한 상한은 `--channel-limit N`으로 지정한다. 기본 가정으로 실패한 경우 검증기 메시지의 전달 채널 안내를 확인한다.

manifest 검사는 한 행에 하나의 객체를 받는다. 필수 텍스트는 `prompt` 또는 `full_prompt`이며, 각 행의 오류를 다른 행과 독립적으로 보고한다. 오래된 매니페스트는 이 텍스트 입력 호환만 이용할 수 있다. 구 필드가 현재 계약임을 뜻하지 않는다.

검증기 통과는 실제 생성, 렌더 품질, 픽셀 보존, 시각 QC의 증거가 아니다. 줄 기반 검사를 돌릴 수 없었던 프롬프트는 결과의 `scope.unchecked`에 이유가 남는다: `## 영어 이름` 층 제목이 둘 이상인데 `토큰 — 문장` 줄(U+2014 양옆 공백)을 하나도 읽지 못하면 `layer_line_checks`(줄 머리 검사와 `mix/*`가 돌지 않았다), 사전이나 fixed-lines.md를 읽지 못하면 `lexicon_checks`다. 편집 문안·한 문단 문안·Seedream 한 문단에는 `layer_line_checks`가 붙지 않는다. [텍스트 예시](../../examples/README.md)는 네이티브 프로필로 검사하며 실제 이미지를 생성한 결과가 아니다.

## 검증기 코드

아래 표는 검증기 코드의 단일 정본이다. 정확한 코드 집합 비교는 코드에 대응하는 검증기 테스트가 맡는다.

| 코드 | 심각도·프로필 | 발생 조건 |
|---|---|---|
| `input/flag` | 오류, 공통 | 알 수 없는 플래그·값·조합, 값 누락, 잘못된 수치, 중복 플래그 또는 위치 인자 |
| `input/unreadable` | 오류, 공통 | 입력 또는 매니페스트 파일 읽기 실패 |
| `input/empty` | 오류, 공통 | 빈 입력, BOM·공백만 있는 입력, 비율 토큰·색값만 있는 입력 |
| `input/structured-body` | 오류, native | JSON·JSONL·배열·API 본문 입력, 코드 펜스 포함 |
| `input/engine-scope` | 오류, 공통 | assembled에서 midjourney. native에서 gpt-image 이외 엔진은 이 코드 없이 길이와 `coherence/*`만 본다 |
| `length/contract` | 오류, 공통 | 계약 상한 초과. 더 좁은 층이 구속해도 별도 보고 |
| `length/channel` | 오류, 공통 | 명시·기본·가정 채널 상한 초과 |
| `length/engine` | 오류, 공통 | 엔진 길이 상한 초과(공식 값과 `--engine seedream`·`midjourney`·`soul`의 사용자 지정 작성 상한, 값은 [surfaces.md](surfaces.md) §0-1) |
| `length/engine-words` | 경고, 공통 | `--engine seedream`의 단어 수가 600 이상(영어 600단어 미만 권장, [surfaces.md](surfaces.md) §0-1) |
| `length/ungated` | 경고, 공통 | 수치 길이 상한이 적용되지 않음 |
| `copy/unquoted` | 오류, 공통 | 카피 지시가 있으나 인용된 카피가 없음 |
| `copy/repeated` | 오류, 공통 | 잠금 예외가 아닌 동일 인용 카피 반복 |
| `copy/repeated-lock` | 경고, native | 편집 보존 문맥에서 같은 카피를 재인용 |
| `copy/role-missing` | 경고, 공통 | 서로 다른 카피 둘 이상에 역할·위치 구분이 없음 |
| `copy/mixed-script` | 경고, 공통 | 하나의 카피 문자열에 한글과 라틴 문자가 혼재 |
| `copy/render-guard-missing` | 경고, 공통 | 렌더 의도에 읽기 쉬움·단일 렌더 조건이 없음 |
| `copy/text-ban-conflict` | 오류, 공통 | 인용된 렌더 텍스트·간판 카피와 포괄 글자 금지(`no text`, `unlettered`, `글자 금지`, `--no text`, `no readable lettering`)가 함께 있음 |
| `syntax/leading-meta` | 오류, 공통 | 입력 앞에 비율·픽셀·크기 메타데이터가 있음 |
| `syntax/placeholder` | 오류, 공통 | 치환되지 않은 대문자 슬롯(`[SUBJECT1]`처럼 뒤에 숫자가 붙은 것 포함) 또는 이중 중괄호(비-GPT 엔진 포함) |
| `syntax/weight` | 오류, 공통 | 어댑터 가중치 문법(비-GPT 엔진 포함) |
| `syntax/foreign-flag` | 오류, 공통 | assembled의 금지 플래그 또는 native 인용 밖 플래그 |
| `syntax/section-sign` | 경고, 공통 | 지시 텍스트에 섹션 기호가 남음(비-GPT 엔진 포함) |
| `syntax/ratio-token` | 경고, 공통 | 본문 끝에 구형 비율 토큰이 붙음(`AR 3:4.`처럼 뒤에 마침표·닫는 괄호가 붙어도 같다). native/S3의 자연어 `Aspect ratio`·`비율` 지시는 제외 |
| `syntax/forbidden-heading` | 오류, 공통 | `## Person`, `## Details`, `## Quality`, `## Style notes`, `## Constraints`, `## Negative` 같은 금지·포괄 헤딩 사용 |
| `syntax/layer-order` | 오류, 공통 | 비편집 층 프롬프트에서 `## Identity Reference`가 첫 층이 아니거나 `## Finish`가 마지막 층이 아님 |
| `syntax/missing-layer` | 경고, 공통 | 전체 층 프롬프트에서 `## Finish` 또는 인물 필수 핵심 층(`Identity Reference`, `Light`, `Camera`, `Pose`, `Scene`, `Optics`, `Expression`)이 누락됨 |
| `syntax/comma-tag-dump` | 경고, 공통 | 자연어 문장이나 층 없이 쉼표 태그를 8개 이상 나열한 줄 |
| `syntax/local-path` | 오류, 공통 | 프롬프트 본문에 로컬 파일 경로(`/Users/example/...`, `/home/example/...`, `C:\Users\example\...`, `file://`)가 포함됨 |
| `phrasing/exclusion-list` | native 경고, assembled 오류 | 제외 구획 라벨 또는 부정 항목의 나열 |
| `phrasing/negation` | 경고, assembled | 영어 부정문을 원하는 결과 상태로 바꿀 수 있음(`no`·`never`·`avoid`·`without`·`don't`·`do not`에 더해 `must not`·`should not`·`cannot`·`isn't`·`doesn't`·`is not` 같은 조동사·be 동사 부정) |
| `phrasing/ko-negation` | 경고, assembled | 한국어 지시형 부정문(`금지`, `하지 마`, `~지 말 것`·`~지 말고`·`~지 말아`, `~지 않도록`, `없어야`, `없게 한다`, `없는 상태로 둔다`, `빼고` 등)을 긍정형 결과로 바꿀 수 있음. 동사 어간은 가리지 않지만, `바꾸지 않도록`·`건드리지 마`·`고치지 말 것`처럼 보존·고정 동사 뒤는 보존 지시라 뺀다. `주차금지`·`출입금지`처럼 앞말에 붙은 표지 명사(주차·정차·출입·진입·통행·접근·촬영·흡연·추월·낚시·취식·반입)도 뺀다(띄어 쓴 `글자 금지`는 지시로 본다) |
| `phrasing/quality-tag` | 오류, assembled | 품질 태그 사용. native 새 이미지 문안의 Finish `8K`([fixed-lines.md](fixed-lines.md))는 보지 않는다. assembled도 `## Finish` 층 안의 첫 `8K` 하나는 보지 않고, 다른 곳의 `8K`와 둘째 `8K`는 오류다 |
| `phrasing/quality-tag-native` | 경고, native | native 층 프롬프트에서 `## Finish` 밖에 일반 품질 태그(`8K`, `masterpiece`, `ultra-detailed`, `best quality`)가 쓰임 |
| `phrasing/vague-adjective` | 경고, 공통 | 결과를 판정하기 어려운 평가형 수식어. 목록에 오른 칭찬 낱말(`beautiful`·`stunning`·`gorgeous`·`lovely`·`magnificent`·`wonderful` 등 영어, `예쁘게`·`멋진`·`아름다운`·`훌륭한` 등 한국어)과 그 부사형·활용형(`Beautifully`·`아름답게`)만 보고, 목록 밖 낱말은 보지 않는다. `a perfect circle` 같은 도형 사실, `perfectly centered`의 부사, 강조로도 쓰이는 `pretty`(`a pretty good match`, `pretty soft light`)는 목록에 없어 보지 않는다, 문장 중간에서 뒤에 대문자 낱말이 이어져 상호명 접미 낱말(Bakery·Cafe·Studio 등)로 끝나는 대문자 수식어(`the Lovely Day Bakery`)는 뺀다 |
| `phrasing/pick-one` | 경고, 공통 | 모델에게 선택을 넘기는 문구. 영어 `choose (exactly·only) one`·`choose one of`·`pick (exactly·only) one`·`select one of`는 문장 첫머리·콜론·대시·글머리표 뒤나 `you must` 뒤의 명령일 때만 본다(`She will choose one of the cups`·`pick one petal`은 장면 묘사). `one of the following`, `any one of these`, 한국어 `다음·아래·위·이·그 중 하나를·만`과 `하나를 고르세요·골라라`. 작성자가 값을 하나로 정해 쓰고 선택지 목록을 프롬프트에 남기지 않는다. 따옴표 안 정확 문구는 보지 않는다 |
| `phrasing/noise-trigger` | 경고, gpt-image 엔진의 assembled와 `Edit the attached`로 시작하는 편집 문안(새 이미지 native 문안은 입자·`8K`를 [fixed-lines.md](fixed-lines.md)가 정하므로 보지 않는다) | 부정·제거 구문 밖에 [surface-contracts.md](surface-contracts.md) §3.2.4 표의 어휘가 있음. 입자·매체와 과잉 세부 행 전체, 부유 입자 행의 `particles` 계열, 거친 표면 행의 `paper grain`·`canvas texture`·`rough texture`·거친 질감만 본다. 사물로도 흔히 쓰는 `sparkles`·`glitter`·`textured background`와 한국어 먼지·종이 질감은 보지 않는다. 삭제 지시가 아니라 알림 후보 |
| `portrait/skin-token` | 경고, assembled | 피부 어휘의 의도를 검토하되 요청 질감·부위·부분 수정 범위를 보존. 같은 문장이 유약·나무결 같은 비피부 재료를 말하고 피부·사람 낱말이 없으면(`glaze showing micro texture`) 뺀다 |
| `portrait/nationality-skin` | 경고, assembled | 색의 출처를 확인하며 요청 캐릭터색을 보존; 어휘만으로 국적 추론을 단정하지 않음 |
| `portrait/glow-stack` | 경고, assembled | 광택 어휘 중첩 검토 휴리스틱이며 실패 예측이나 매트 강제 아님 |
| `portrait/skin-repeat` | 경고 | 여러 구획의 피부 질감 표현을 검토하되 서로 다른 부위·부분 수정 조건을 보존. 비피부 재료 문장의 `visible pores`(참나무 결)는 세지 않는다 |
| `portrait/identity-leak` | 경고, 공통 | `## Identity Reference` 밖 층(또는 Seedream 참조 유지 문장이 있는 문단)에 나이·인종·타고난 얼굴형·피부톤 단정·몸 비율 공식·특정인 닮음·얼굴 보정이 누출되거나, 남성 인물에 여성 전용 어휘(`直角肩`/`天鹅颈`/`단아한 고전미` 등)·여성 대명사(`she`/`her`), 또는 여성 인물에 남성 전용 어휘(`조각미남`/`남자 웻 가르마` 등)·남성 대명사(`he`/`his`)가 혼용됨 |
| `portrait/minor-safety` | 오류, 공통 | 아동·학생 단서에 관능·글래머 어휘, 성인 비율(`8등신`/`直角肩`/`天鹅颈`), 성인 나이(`20대`) 모순이 결합되거나, 20세 미만 숫자 나이를 성인 지칭(`woman`/`man`/`여성`/`남성`)과 함께 씀 |
| `coherence/occlusion` | 경고, 공통 | 머리가 얼굴을 가린다는 문장과 얼굴을 비워 둔다는 문장(`stay clear`, `no hair across`)이 함께 있음 |
| `coherence/focal` | 경고, 공통 | 서로 다른 렌즈 mm(`85-millimeter`처럼 풀어 쓴 것 포함)가 둘 이상이거나, 광각 렌즈·28mm 이하와 자연 원근(`自然透视`·`natural perspective`·무왜곡) 문장이 함께 있음. 필름 규격(`35mm film`)은 세지 않는다 |
| `coherence/identity-skin` | 경고, 공통 | `keep her own skin tone`이 있는데 Identity Reference 밖 층에 피부색 서술이 있음 |
| `coherence/ratio-dup` | 경고, 공통 | 화면비(`3:4`, `16:9` 등 알려진 값, 전각 콜론과 `3 : 4`처럼 콜론 옆 공백 포함)가 둘 이상 적힘. 뒤에 `pm`·`am`·`hours`·`o'clock` 같은 시간 낱말이나 `sugar`·`water`·`milk` 같은 배합 재료가 바로 이어지면 시각·배합비(`3 : 4 pm`, `1 : 1 sugar`)라 세지 않는다 |
| `coherence/decimal` | 오류, 공통 | 소수점이 `。`로 바뀜(`7。5`) |
| `coherence/slot-dup` | 경고, 공통 | Hair and makeup(나눈 `Makeup` 층 포함)에 입술 줄이 둘 이상이거나, 캐치라이트를 적은 줄이 둘 이상 |
| `coherence/day-night` | 경고, 공통 | 밤 단서(`night`·`深夜`·`の夜`·`한밤`·`심야`·`야경`·`야간`·`밤하늘`·`밤에`, 밤 한 글자와 `밤색`, `midnight blue`, `night-blooming`은 뺀다)와 낮 단서(`noon`·`midday`·`正午`·`真昼`·`한낮`·`정오`·`대낮`)가 한 문안에 함께 있음. Light·Scene 줄 머리의 사전 행 태그 `밤 한정`·`한낮 한정`도 단서로 읽고(어느 언어의 머리든 같다) 경고에 그 줄 머리를 적는다. 낮과 밤에 다 가는 장소·랜드마크 행에는 이 태그를 달지 않는다 |
| `coherence/legwear` | 경고, 공통 | Outfit 줄 머리의 사전 행에 태그 `긴 기장`(긴 바지·점프수트·발목·바닥 기장 치마와 드레스)이 있는데 Legwear 줄 머리의 행에 태그 `스타킹류`(스타킹·타이츠)가 있음. 행이 없는 영어 머리는 `trousers`·`jeans`·`tights`·`stockings` 낱말로 읽고 `shorts`·`cropped`·`socks`·`knee`·`bare`는 뺀다. Outfit 문장에 트임·찢김·메시·크롭이, Legwear 문장에 찢김·트임이 있거나, 두 문장 어디든 발목·밑단과 신발 사이·`visible`·`show`가 있으면 다리를 보이려는 것이라 경고하지 않는다. `ankle-length`·`knee-length`·`hot pants`는 짧은 쪽으로 읽고, `lace-up`의 lace는 비침 신호로 읽지 않는다 |
| `coherence/body-dir` | 경고, 공통 | Expression 줄 머리의 행이 몸을 돌린다(태그 `몸:등`)는데 Pose 줄 머리의 행이 정면(태그 `몸:정면`)이거나, 그 반대. 몸의 각도는 Pose의 슬롯이다([image-brief.md](image-brief.md) §3). 한 머리의 행이 여럿이면 모두 그 태그여야 읽는다 |
| `coherence/pose-place` | 경고, 공통 | Pose 줄 머리의 행이 장소를 요구하는데(태그 `장소:차`·`난간`·`계단`·`침대`·`소파`·`물가`·`도로`·`엘리베이터`) 첫 줄, Pose 밖 층의 줄 머리와 문장, Pose 밖 줄 머리 행의 영어 모습 설명 어디에도 그 장소의 영어 낱말이나 원어 낱말(`계단`·`楼梯`·`階段`·`栏杆`·`엘리베이터` 등)이 없음. 한 포즈 행이 특정 장소 하나를 정의할 때만 `장소:*` 태그를 단다 |
| `coherence/pose-options` | 경고, 공통 | 이름이 `Pose`·`Posture`·`포즈`·`자세`로 시작하는 층(제목 수준·대소문자 무관, `## Pose and hands` 포함)에 번호·글머리표(`1.`, `2)`, `- `, `Option A`, `Pose 1`) 줄이 둘 이상이거나, 서로 다른 자세 낱말(standing·sitting·leaning·walking·kneeling·lying 등, 한국어 서 있·앉·기대·걷·누워)이 `or`·`또는`·`혹은`·`아니면`·`거나`(`;`·줄바꿈 너머 포함)으로 묶이거나, 부정 없이 세 가지 이상 나열됨. 한 자세를 부위별로 나눈 줄(weight shift·hands·turn), `either side`·`left or right hand`, `not leaning or sitting`처럼 부정으로 배제하는 줄은 보지 않는다. 자세 둘을 `or` 없이 `;`로만 나열한 줄은 놓친다 |
| `coherence/engine-layers` | 경고, 엔진 한정 | Nano Banana·Soul·Midjourney에서 `## 층` 제목이 둘 이상인 경우. Seedream에서는 줄바꿈·인라인 포함 `##`/`###` 제목이 있거나, 본문에 작업용 `토큰 — 문장` 줄이 있거나, 구형 `Primary rule`/`Fallback` 블록 또는 참조 정체성 문장 중복이 있는 경우(한 문단 규칙, [engine-levers.md](engine-levers.md) §3–5) |
| `coherence/engine-flag` | 경고, 엔진 한정 | `--engine seedream·nano-banana·soul`의 본문에 `--ar`·`--no`·`--oref` 같은 Midjourney 플래그나 `AR 3:4`. 호출 설정으로 옮긴다 |
| `coherence/engine-ban` | 경고, 엔진 한정 | `--engine nano-banana·soul·midjourney`에서 `never·not·no` + `illustration·anime·cartoon·3D render·CGI`. Midjourney는 `--no`, 나머지는 `a real photograph` 같은 긍정 매체로(Seedream 칸은 이 문장을 쓴다) |
| `coherence/engine-brand` | 경고, 엔진 한정 | `--engine soul`에서 Kodak·Kodachrome·Portra(`Portra400`처럼 숫자가 붙은 것 포함)·Fujifilm·Vision3·Agfa·Lomography 같은 필름 상표명. 필름 테두리가 그려진 실측이 있다(soul-v2-director.md 실측 법칙 3) |
| `coherence/keep-conflict` | 오류, 공통 | 편집 프롬프트의 `## Keep`이 잠근 요소(배경·조명·머리·의상·소파 천 등)를 편집 절에서 동시에 변경함 |
| `coherence/keep-missing` | 경고, 공통 | `Edit the attached photo/image`로 시작하는 층 편집 프롬프트에 `## Keep` 절이 없음 |
| `coherence/edit-hex` | 경고, 공통 | 편집 프롬프트에서 색 이름 옆에 HEX 코드(`#RRGGBB`)를 함께 적음 |
| `coherence/finish-conflict` | 경고, 공통 | 저해상 매체(CCD·16mm·캠코더·일회용 등)에 `8K`/모공 Finish를 쓰거나, `## Finish`에 빛 사실을 섞거나, 한국어 Finish에 `삼차원`/`컴퓨터 그래픽`을 씀 |
| `coherence/finish-anti-cg` | 오류, 공통 | 그림·애니·3D 매체로 시작하는 프롬프트의 `## Finish`에 `never an illustration`/`anime`/`3D render` 금지가 모순됨 |
| `coherence/optics-contract` | 경고, 공통 | 필름 입자와 디지털 노이즈 혼용, Light·Optics의 켈빈 숫자(`3200K`/`5600K`), 단일 컷의 분할·콜라주(`2x2 grid` 등), GPT Image 내 타 엔진 레버 유입, 거울 셀카의 인물 기준 좌우, Soul 2의 플라스틱 피부 어휘 |
| `coherence/video-still-bleed` | 경고, 영상 엔진 | 영상 프롬프트(`--engine video\|seedance\|grok-video\|genjutsu\|gemini-omni\|veo`)에 정지 이미지 전용 상용구(`Ultra-realistic 8K`, `8K photographic detail`, `real pores on the skin`, `## Identity Reference`, `## Finish`, `frozen pose`)가 섞여 들어감 |
| `coherence/video-audio-conflict` | 오류, 영상 엔진 | 무음·무대사 지시와 긍정 발화·내레이션·배경음악·효과음이 한 영상 프롬프트 안에서 충돌함 |
| `coherence/video-slot-conflict` | 오류, 영상 엔진 | `<IMAGE_...>` 태그 형식 오류, Grok Video 1.5에서 `<IMAGE_0>` 참조 전용과 `<IMAGE_1>`+ 첫 프레임 지정이 충돌함, 또는 Seedance·Gemini Omni·Veo에 타 엔진 참조 태그(`<IMAGE_N>`/`@Image N`)를 사용함 |
| `coherence/video-beat-overload` | 경고, 영상 엔진 | 5초 이하의 짧은 영상 클립에 4개 이상의 명시적 샷·타임코드 구간(`Shot N`, `0–1.5s` 등)을 과밀하게 배치함 |
| `coherence/nano-banana-synthid` | 오류, 엔진 한정 | `--engine nano-banana`에서 SynthID 워터마크 제거·삭제·은닉 요구가 포함됨([nano-banana.md](nano-banana.md)) |
| `coherence/veo-dialogue-quotes` | 경고, 영상 엔진 | `--engine veo`에서 발화 동사 뒤 대사를 큰따옴표로 감싼 경우(자막 혼입 방지를 위해 콜론 뒤 무따옴표 권장, [gemini-omni.md](gemini-omni.md)) |
| `token/slot-name` | 경고, 공통 | 층 안 `토큰 — 문장` 줄의 토큰이 `hair color`·`passersby`·`road surface`·`background`·`lighting` 같은 칸 이름. 그 대상을 부르는 이름(`黒髪ロング`, `manhole cover`, `cast shadows`)으로 쓴다([image-brief.md](image-brief.md) §12.2) |
| `mix/line` | 경고, native·gpt-image | 층 줄 문장에 원어 글자가 라틴 글자보다 많은 줄(영어 뼈대 없음), 또는 띄어 쓴 원어 구절(낱말 셋 이상)이 Expression·Style 밖에 있거나 한 줄에 둘. 원어 덩어리 수는 세지 않는다([image-brief.md](image-brief.md) §2.1 4항) |
| `mix/unlisted` | 경고, native·gpt-image | 사전 토큰·별칭, 룩 카드의 줄 칸(층 표의 `줄`, 쌍 표의 Pose·Camera, 줄 끝의 조건 괄호는 뺀다)과 고정 사실의 백틱, fixed-lines.md의 원어 칸(낱말 표·Identity·Finish·압축 낱말, 결과 칸은 뺀다)과 줄을 쓰는 절의 백틱, Identity 틀에 없는 원어. 장면 세트 표는 묶음 칸에서 층 이름(Hair·Lip·Outfit·Props·Scene·Light·Optics·Expression·Pose)으로 시작하는 조각의 값만 등재이고, 세트 이름과 `단서:`·`소품`·`시간대`·`의상` 요약·`쌍` 안내는 아니다. 카드의 갈래 고르기·끄는 고정 몫과 fixed-lines.md의 절차·입력 용도별 표에만 있는 일반 낱말은 등재가 아니다. 줄 머리의 낱말 하나나 이웃한 낱말들은 등재이고(낱말의 일부는 아니다), 줄 머리의 낱말에 조사가 붙은 것도 그 낱말이다. 띄어 쓰지 않는 한자·가나 머리는 머리 전체가 낱말 하나라 `青花瓷杯` 머리 뒤 문장의 `瓷杯`은 등재가 아니다(머리 그대로나 사전 낱말로 쓴다). 카드 절 이름을 가리키는 백틱(`끄는 고정 몫`)은 등재가 아니다. 따옴표 안 정확 문구는 보지 않고, Expression의 띄어 쓴 구절은 표정 구절 표의 한 구절을 낱말마다 담고 장면 말은 셋까지다. 세트의 Expression 값처럼 등재된 구절은 그대로 쓴다 |
| `mix/renamed` | 경고, native·gpt-image | 원어 줄의 설명이 영어 사전 별칭으로 시작하거나 줄 머리 토큰의 다른 별칭이 다른 줄에 나옴(한 물건 두 이름, 한글 별칭에 조사가 붙은 것도 같다). 층 제목, Identity 문단, 첫 줄의 매체·룩 구절, Finish closer는 보지 않는다 |
| `mix/culture` | 경고, native·gpt-image | 새 인물 사진 프롬프트의 Finish 줄 머리가 한·중·일 원어 없이 US·FR 영어 행(`photograph`·`photorealistic`·`real photograph`)뿐일 때, 또는 한·중·일 혼용 문안에 프랑스어(FR) 전용 줄 머리가 섞였을 때. 한·중·일(KR·CN·JP) 3개 언어 사이의 줄 머리·사진 용어·질감 낱말 교차 혼용은 문화권과 무관하게 전면 허용한다([image-brief.md](image-brief.md) §2.1, [fixed-lines.md](fixed-lines.md) §문화권 고르기) |
| `mix/thin` | 경고, native·gpt-image, 엔진 한정 | 사람이 나오는 새 사진 프롬프트의 한·중·일 원어 혼용이 부족할 때(장면 문화권과 무관하게 적용): GPT Image는 Finish 줄 머리가 한·중·일 원어 행이 아님, 새 인물 사진 문안에 `## Finish` 층이 없음(`s1`이거나 2,000자 이하로 줄인 문안, 그림·3D 매체는 제외), 줄 머리나 첫 줄에서 부른 한복·和室 같은 것의 부분 이름(`부분` 행)이 원어로 하나도 없음(사람 없이도 보고, 옷은 Outfit 층이 있을 때만), Finish 제외 줄이 8줄 이상인데 원어 줄 머리가 **65% 미만**이거나 **`—` 뒤 문장 본문에 원어가 들어간 줄이 50% 미만**, 본문에 **한·중·일 스크립트(한글·한자·가나)가 8줄 이상에서 3종 미만**(8줄 미만은 2종 미만) 사용됨, Optics·Camera에 사진 용어 없음, Expression에 표정 낱말 없음. `--engine seedream`은 참조 유지 문장을 제외한 본문에서 200단어 이상 원어 낱말이 **20개 미만**(200단어 미만은 10개 하한까지 비례 완화)이거나 한·중·일 스크립트가 **3종 미만**일 때, `--engine midjourney·soul`은 원어 낱말이 **10개 미만**이거나 한·중·일 스크립트가 **3종 미만**일 때(중문 단일 언어 문안과 근거가 적힌 Nano Banana는 제외) |
| `mix/dropped` | 경고, 엔진 한정, `--source` | `--engine seedream·midjourney·soul --source <층 문안>`에서 층 문안의 원어 이름(Identity·Finish 층 밖의 한자·가나·한글 줄 머리, Seedream은 문장 속 원어까지)이 편 문안에 없거나, 같은 사전 행의 다른 별칭(`惆怅` → `wistful`)으로 바뀜. 길이 때문에 일부러 줄인 문장의 이름은 둘 수 있다([engine-levers.md](engine-levers.md) §3). Midjourney·Soul은 층마다 한 구절로 줄이는 엔진이라 층의 이름이 하나도 남지 않을 때만 읽는다. `nano-banana`는 풀기가 허용돼 읽지 않고 결과의 `scope.unchecked`에 적는다 |
| `manifest/parse` | 오류, manifest | JSON 행 파싱 실패 |
| `manifest/not-object` | 오류, manifest | 행이 객체가 아님 |
| `manifest/empty` | 오류, manifest | 매니페스트에 행이 없음 |
| `manifest/missing-field` | 오류, manifest | id 또는 프롬프트 텍스트가 없거나 공백 |
| `manifest/duplicate-id` | 오류, manifest | 뒤 행에서 id가 중복됨 |

### 하네스 코드

아래 코드는 테스트 하네스 결과이며 검증기 코드 집합에 포함하지 않는다.

| 코드 | 발생 조건 |
|---|---|
| `harness/empty-cases` | cases가 배열이 아니거나 비어 있음 |
| `harness/unregistered-fixture` | pass/fail 폴더의 파일이 cases에 등록되지 않음 |
| `harness/uncovered-code` | 사례 기대값에 없는 검증기 코드가 있음. 커버리지 보고 전용 |
| `harness/self-check` | 하네스 비교기의 자기 점검 실패 |
