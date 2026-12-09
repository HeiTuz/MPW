# 이미지 프롬프트 4-매크로 압축 계약

이 문서는 기본 대상인 Seedream 5.5와 GPT Image·타 엔진 로어링 번들이 공통으로 쓰는 13층 IR·고정 몫·로어링 단일 진입 요약 계약이다. 이 번들로 13층·고정 몫·로어링 규칙이 이미 완결되므로, 사진 추출(§12)·다중 컷 시리즈 비교·특정 엔진 어댑터처럼 별도 명시가 없는 한 `image-brief.md`·`fixed-lines.md`·`common.md`를 추가 호출해 다시 펼치지 않는다. 상세 근거·예외·전체 예시는 정본([image-brief.md](image-brief.md), [fixed-lines.md](fixed-lines.md), [engine-levers.md](engine-levers.md), [layer-lexicon.md](layer-lexicon.md))을 필요할 때만 절 단위로 읽는다.

## 0. 4-매크로 지도와 13층 정준 구조

새 이미지·인물·추출 문안의 13층 장면 IR 구조다(대상 미정은 이 IR을 Seedream 5.5 한 문단으로 펴서 출력하고, GPT Image 2.5·2.6을 지정했을 때만 층 헤딩 그대로 출력). **첫 줄 1문장(매체 이름 + 피사체 + 장소 + 핵심 빛)** 뒤에 아래 순서대로 정준 `## <층 이름>` 헤딩을 둔다. 각 층(단 `Identity Reference`는 조건문 1문단)은 2~6줄의 `토큰 — 영어 시각 묘사 문장.`으로 쓴다. 쉼표 태그 나열과 포괄 헤딩(`## Person`, `## Details`, `## Quality`, `## Style notes`, `## Constraints`, `## Negative`)은 금지한다. GPT Image 2.6 표면·파라미터 분기는 [surface-contracts.md](surface-contracts.md) §4.5를 따른다.

| 매크로 그룹 | 정준 `## 층` 순서 | 소유권과 핵심 불변식 |
|---|---|---|
| **1. Identity & Face** | `Identity Reference`(인물 첫 층), `Hair and makeup`, `Expression` | 나이·타고난 얼굴형(`小脸`, `오똑한 콧대`, `턱선`)·피부톤·비율(`8등신`)은 `Identity Reference` 밖 금지. `Hair and makeup`은 베이스·눈썹·볼·입술(입술 1줄만). `Expression`은 시선·표정 긴장도. |
| **2. Styling & Action** | `Outfit`, `Legwear`(다리 보일 때만), `Props and nails`, `Pose`, `Style` | 한 컷 한 포즈(`A or B`·번호 선택지 금지). 긴 바지·롱스커트 아래 스타킹 금지(트임·시스루 예외). 거울 셀카의 폰·손 위치는 `Pose`, 폰 외형은 `Props and nails`. |
| **3. World & Light** | `Scene`, `Light` | `Light`는 광원 방향·하드/소프트·그림자·`catchlight`(1줄만, `Optics` 중복 금지). `Scene`은 공간·재질·깊이·배경 인물. 낮·밤 모순 금지. |
| **4. Capture & Finish** | `Optics`, `Camera`, `Finish`(사진 마지막 층, 그림·3D 제외) | `Optics`는 필름/센서·색 반응·할레이션·입자(필름 입자와 디지털 노이즈 혼용 금지, 켈빈 숫자 금지). `Camera`는 초점거리 1개만(광각+`자연 원근` 금지)·프레이밍·심도. `Finish`는 매체 closer·해상도·anti-CG(빛 사실 금지). |

## 1. 언어·혼합·토큰·도구 규칙

- 문장 뼈대는 영어이며, 줄 머리에는 사전([layer-lexicon.md](layer-lexicon.md)) 원어 토큰을, 영어 문장 안에는 `## 문장 속 낱말` 부분 명칭과 아래 표의 사진·질감·표정 낱말을 섞는다.
- **인물 사진 혼합 기준**: 장면 문화권과 무관하게 **한·중·일(KR·CN·JP) 3종 스크립트**를 자유 혼용한다. 원어 줄 머리 65% 이상, 원어 포함 설명 50% 이상, `Optics`/`Camera` 사진 용어 1개 이상, `Expression` 표정 낱말 1개 이상, `Finish`는 KR·CN·JP 원어 행을 쓴다.
- 슬롯·범주 이름(`hair color`, `lighting`, `background`, `road surface`, `passersby`)은 토큰으로 쓰지 않는다. 같은 대상을 별칭으로 두 번 부르지 않는다.
- **CLI 호출 문법(추측 금지)**:
  - 사전 검색: `node scripts/find_tokens.mjs --q "단어1,단어2,단어3" --layers outfit,pose,scene --limit 5`
  - 메이크업은 `--layers hair-makeup`으로 찾아 부분 보정은 기존 줄에 합치고 전체 룩은 겹치는 `blush`·`lip` 고정 몫을 끈다. 한 부위 수정은 [image-brief.md](image-brief.md) §7.
  - 정확한 11개 슬러그: `optics, light, pose, outfit, legwear, style, hair-makeup, expression, props-nails, scene, camera`
  - 룩 카드: `find_tokens`가 `## Look card`를 출력하면 `node scripts/read_look.mjs <slug> --outline` → `--branch <X>` 순으로 읽는다(요청이 카드보다 우선, 카드 규칙이 필요하면 `references/image/image-brief.md#룩 카드`).
  - **필수 검증**: 산출 전 `node scripts/check_prompt.mjs --engine seedream`(GPT Image 지정 시 `--engine gpt-image`, 타 엔진은 `--engine <대상>`)으로 후보를 검사해 모든 에러와 경고를 제거한다.

| 구분 | 자주 쓰는 문장 속 낱말 (영어 문장 안 삽입) |
|---|---|
| `Optics`·`Camera` | `高光`(하이라이트), `暗部`(그림자), `最暗部`, `白飛び`/`过曝`, `黒つぶれ`/`死黑`, `白平衡`, `胶片颗粒`(필름), `噪点`(디지털), `虚化`/`背景のボケ`, `パンフォーカス`, `广角`, `长焦`, `标准至中长焦`, `暗角` |
| 질감·빛·표정 | `哑光`/`무광`, `물광`, `은은한 광택`, `윤기`, `空気感`, `やわらかい影`, `透け感`, `눈꺼풀이 나른하다`, `입꼬리가 살짝 올라간다`, `눈빛이 아련하다`, `표정이 담담하다`, `눈빛이 멍하다` |

## 2. 정확 카피·안전·편집 불변식

- **정확 카피**: 요청된 문구는 큰따옴표(`"..."`)로 1회만 넣고 위치·크기·서체·단일 가독 가드(`no extra text`)를 붙인다. 따옴표 카피와 포괄 글자 금지(`no text`, `unlettered`, `글자 금지`, `--no text`)를 한 프롬프트에 같이 쓰지 않는다.
- **금지 구문**: `## Finish` 밖의 `8K`/`masterpiece`/`ultra-detailed`, 자리표시자(`{...}`/`[...]`), 가중치 `(x:1.3)`, 미지원 `--` 플래그, 문서 절 번호(`§`), 색명 옆 HEX 병기, 로컬 파일 경로(`/Users/example/...`), 실존 인물 닮음 지정.
- **비율**: API 파라미터로 넘기면 본문에서 빼고, 본문에 쓸 때는 `## Camera`에 1회만 쓴다(문장 끝 단독 `3:4` 금지).
- **아동·학생 안전**: 아동·학생 단서가 있으면 관능·글래머 어휘, 성인 비율(`8등신`/`直角肩`/`天鹅颈`), 성인 나이(`20s`), 고정 메이크업·스타킹 줄을 모두 끈다. 새로 지은 성인 나이는 20세 이상.

## 3. 고정 몫 표 (요청·룩 카드가 비워 둔 칸만 채운다)

| 층·슬롯 | 기본 줄 / 규칙 | 끄는 조건 |
|---|---|---|
| `Identity Reference` (여성 22세) | `If an attached image is provided, the woman in this photo is that person: take only the 얼굴형 and 이목구비 from it, adapting them naturally to this scene's expression, angle and light, and keep her own skin tone. Hair, makeup and everything else follow this prompt. If none is provided, she is a 22-year-old East Asian woman with 小脸, 오똑한 콧대, a clean 턱선 and 맑고 흰 피부. In either case 8등신, 小头 over 直角肩 and 天鹅颈.` | 비인물(0명), 얼굴 참조 없는 2명 이상, 호출자 완성 문단 제공 |
| `Identity Reference` (남성 24세) | 같은 조건절 + `he is a 24-year-old East Asian man with 小脸, 오똑한 콧대, a defined 턱선, clean 피부 and a lean build. In either case he has natural 8등신, 小头 and broad, level shoulders.` (`直角肩`·`天鹅颈` 금지) | 비인물, 아동·학생(대신 `a child`/`a student`, 비율·미화 끔) |
| `Hair and makeup` | `face clear`(앞머리·뒷모습 시 끔), `base`(`물광 피부`/`冷白瓷肌`/`透明感`), `under-eye`(`애교살`/`卧蚕`/`涙袋メイク`), `liner`(`内眼线`/`점막 아이라인`), `blush`(차가운 빛이면 `muted rose blush`), `lip`(`그라데이션 립`/`豆沙唇`/`シアーリップ`, 1줄만) | 맨얼굴, 아동·학생, 남성(요청 시만), 사용자·카드 지정 |
| `Light` | `face-light`(`立体光`/`soft key light`, 확산광·역광·직광 시 끔) + `catchlight — A small <창·램프·하늘> shaped point of light sits in each eye.` | 눈 안 보임, 사용자·카드 지정 |
| `Optics` | 필름: `胶片颗粒 — Fine, even 颗粒 sits across the whole frame, slightly heavier in the 暗部.` / 디지털: `数码噪点 — Very fine 噪点 sits only in the 最暗部 of the frame.` | 매체 불일치, 입자 제거 요청, 카드 지정 |
| `Camera` | `vertical frame — A vertical 3:4 frame from <위> to <아래>, <자리>.` + `自然透视 — The camera stands back with a 标准至中长焦 lens, so the face keeps natural perspective with no 广角 stretch on the nose or forehead.` | 셀카·광각·POV, 카드·사용자 지정, 비율 API 전달 시 비율만 생략 |
| `Finish` (고해상 사진) | closer(`실사`/`实拍`/`写真` 또는 카드 closer) + `극사실`/`超写实`/`高精細` `8K` 줄 + anti-CG(`실사 촬영`/`真人实拍`/`実写 — A real person photographed on location, never an illustration, anime frame, 3D render or plastic-skinned CGI.`) | 그림·애니·3D 요청 시 `## Finish` 자체 생략 |
| `Finish` (저해상 매체) | 캠코더·CCD·일회용·16mm·토이는 `8K`/모공 줄 대신 `native resolution — The frame holds the resolution of a <매체> and no more: <질감>, skin that shows no individual pores.` | 고해상 DSLR·중형·일반 35mm |

지정 축 비교나 프리셋 조합, 명시적 랜덤 요청은 [editorial/portrait-variations.md](editorial/portrait-variations.md)를 따른다.

## 4. 인물 압축 본보기 (구조 참고용, 문구 복사 금지)

```text
A 35mm film snapshot of a woman by a sunny window in a red-brick cafe in 성수동, iced coffee beside her elbow, late-afternoon sun cutting across the oak table.

## Identity Reference
If an attached image is provided, the woman in this photo is that person: take only the 얼굴형 and 이목구비 from it, adapting them naturally to this scene's expression, angle and light, and keep her own skin tone. Hair, makeup and everything else follow this prompt. If none is provided, she is a 22-year-old East Asian woman with 小脸, 오똑한 콧대, a clean 턱선 and 맑고 흰 피부. In either case 8등신, 小头 over 直角肩 and 天鹅颈.

## Hair and makeup
흑발 레이어드 — Long dark hair with a light 시스루뱅 catching warm edge light.
素肌感 — Sheer base, soft peach cheek tint and sheer rosy-beige lip tint.

## Expression
은은한 미소 — Eyes meet the lens calmly, faint 눈웃음 at the corners.

## Outfit
크림 니트 가디건 — Loose ribbed cream cardigan over a white tank, knit catching the 西日 sun.

## Props and nails
아아 — Clear iced americano cup with condensation on the oak table at frame left.
素爪 — Short natural unpainted nails beside the 아아 cup.

## Pose
턱 괴기 — Seated angled 30 degrees toward frame left, fingers resting below the cheek.

## Style
꾸안꾸 — Relaxed everyday 성수동 cafe mood in warm tones.

## Scene
성수동 — Converted red-brick cafe with steel windows and worn oak table.

## Light
西日 — Low late-afternoon sun from frame right casts やわらかい影 across the oak table.
catchlight — Small bright window reflection in each eye.

## Optics
Kodak Portra 400 — Warm negative color, soft 高光 roll-off and fine 胶片颗粒 in the 暗部.

## Camera
自然透视 — 50mm lens at eye level, waist-up vertical 3:4 frame separating the 성수동 brick wall.

## Finish
실사 — The whole frame reads as a real 35mm film snapshot.
극사실 — Ultra-realistic 8K photographic detail: real pores on the skin and real knit weave.
실사 촬영 — A real person photographed on location, never an illustration, anime frame, 3D render or plastic-skinned CGI.
```

## 5. 비인물 압축 본보기 (구조 참고용, 문구 복사 금지)

```text
A natural-light still life photograph of a hand-glazed ceramic teacup on a dark oak table beside a frosted café window in rain.

## Teacup
青花瓷杯 — Small white porcelain cup painted with cobalt brushwork, faint steam rising from warm tea inside.

## Table and window
목재 테이블 — Worn dark oak tabletop catching soft window reflection beside a vintage brass spoon.

## Light
窓光 — Soft overcast daylight from the rain-streaked window at frame left wraps the rim and casts a short gentle shadow right.

## Optics
Kodak Portra 400 — Muted cool-warm balance with creamy 高光 on the glaze and fine 胶片颗粒 in the 暗部.

## Camera
自然透视 — 50mm lens from a slight 30-degree high angle, vertical 3:4 frame with shallow 虚化 on the wet window pane.

## Finish
실사 — The whole frame reads as a real natural-light still life photograph.
극사실 — Ultra-realistic 8K photographic detail: real ceramic glaze micro-texture, real wood grain and water beads.
실사 촬영 — A real photograph of a real teacup on location, never an illustration, 3D render or CGI.
```

## 6. 타 엔진 로어링 계약 (`image-other-engine`)

13층 IR 확정(0~3절) 뒤 대상 형식으로 평탄화한다. **인물 사진 평탄화 시 한·중·일 3종 스크립트와 본문 원어 낱말(Seedream 200단어 이상 20개+·미만 비례, Midjourney·Soul 10개+)을 유지**하고 영어로 번역해 떨어뜨리지 않는다(`--source`로 `mix/dropped` 검사, Nano Banana·중국어 단독 Seedream 제외). 문장 첫머리 `"With/For <원어>,"` 반복 대신 명사·동사 자리에 바로 끼워 넣는다(예: `"a charcoal 精纺高领羊绒衫 turtleneck"`). 아래 표와 단일 어댑터 절만 읽는다.

| 대상 엔진 | 형식·길이 상한 | 얼굴 고정 | 배제·anti-CG | 금지 사항 | 어댑터 경로 (`read_refs`) |
|---|---|---|---|---|---|
| **Seedream (5.5 기본)** | 첫 문장 매체 선언 + `##` 헤딩·층 라벨·줄바꿈 없는 한 문단. **4,500자 이하**(영어 600단어 미만 권장) | `Keep 参考人物の顔・肤色・年龄・体型 as-is (原貌、无美颜); take no 服装・髪型・背景・姿势・光 from it.` (매체 문장 뒤 1회) | 문장 끝 자연어 anti-CG 허용 | `##` 헤딩·줄바꿈·`--ar`/`--no`·`토큰 — 문장` 금지, 저해상 캠코더에 모공 금지 | `references/image/seedream-5-5.md` 또는 `seedream-5-pro.md` |
| **Nano Banana** | 배경 → 중경 → 전경 → 카메라/광학 3~4문단 영어 산문(`##` 헤딩 금지) | 짧은 영어 참조 문구(`Use the attached photo for her face...`) | 긍정 매체 선언(`a real photograph of a real person`), `never illustration/CGI` 금지 | `##` 헤딩·`--` 플래그·부정 텍스트 금지 | `references/image/nano-banana.md` |
| **Soul 2** | **2,000자 이내** 단일 밀도 문단(`##` 헤딩 금지) | 피사체 묘사 + 호출 파라미터 Soul ID | 긍정 매체 선언(`a real photograph`), 구어 금지문 금지 | **필름 브랜드명 금지**(`Kodak`/`Portra`/`Fujifilm`/`CineStill`/`Ilford`/`Vision3` → 테두리 유발), `flawless/porcelain/glass skin` 금지, `--` 금지 | `references/image/soul-v2-director.md#산출 형식~실측 법칙,최종 체크` |
| **Midjourney** | **1,500자 이내** 단일 압축 구절 + 말미 플래그(`--ar W:H --raw --no illustration, anime, cgi, text, watermark`). `##` 헤딩 금지 | 비율·CJK 핵심 단서 유지 + `--oref`/`--sref` | 모든 배제는 `--no` 안으로(본문 `never illustration` 금지) | `##` 헤딩 금지, 원하는 사물 단어와 충돌하는 `--no` 금지 | `references/midjourney-identity.md#5,6` |

## 7. 사진 추출 2-Pass 계약 (`seedream-extract` · `gpt-image-extract`: 관찰 → 조립)

사진 추출은 **Pass 1(관찰표 선확정) → Pass 2(관찰표 기반 13층 조립)** 2단계로 분리하며, **룩 카드 대조는 Pass 1 관찰 확정 뒤(`Look-After`)**에만 수행한다(관찰 전 카드 주입 시 장소·필름 스톡·메이크업 공기 환각 발생).

### Pass 1: 의존성 게이트 관찰표 (이미지 확인, 문안 조립 금지)

1. **매체·대조적 핵심 3축 선확정**: 아래 매체 표지로 첫 문장 매체를 고르고(영화 스틸 `film still` · 35mm 필름 `35mm film snapshot` · 일회용 `disposable-camera snapshot` · 콤팩트 CCD `compact digital camera snapshot` · 폰 `smartphone photo` · 셀카 `front-camera selfie` · 직광 플래시 `direct-flash snapshot` · 에디토리얼/중형 `editorial portrait`), 빛 방향·경도, 하이라이트 백화(`白飛び`)/블랙포인트(`黒つぶれ`), 심도·크롭 중 이 사진을 가르는 3축을 먼저 고정한다.
2. **기본 `Lock / Replace / Drop` 계약 (전체 장면 기본 Lock)**:
   - **Drop**: 덧씌운 워터마크, 카메라 날짜 스탬프(`02/23/2023` 등), 자막·테두리, 원본 인물의 타고난 얼굴 생김새·나이(조건절 밖).
   - **Replace**: 초점이 맞은 단일 인물은 `## Identity Reference` 조건문(§3 통일 동아시아 공식)으로 치환. 강한 모션블러나 얼굴이 흐린 다인 스냅은 `## Identity Reference`를 생략하고 실루엣·의상만 중립 서술. 사용자가 변경("배경만 흰 벽으로")을 붙이면 변경 대상만 새 값으로 쓰고, 그 물리 결과(흰 벽 반사광·그림자 완화·블랙포인트 상승)를 `Light`·`Optics`에 전파한다.
   - **Lock**: 별도 변경 지시가 없는 배경·의상·포즈·소품·읽히는 간판·빛·색보정·매체·구도를 모두 유지한다.
3. **가시성 4분기 & 필수 레이어 보충 (`observed` / `low-detail visible` / `occluded·blurred` / `out-of-frame`)**:
   - `observed`: 실제 픽셀 근거만 기록하며 각 색·재질을 해당 사물에 정확히 바인딩한다. 선명한 전경 표지(헤어 길이·실루엣·묶음, 두드러진 액세서리, 다인 컷의 인물별 상의 색)는 Pass 1에서 압축 생략하지 않는다.
   - `low-detail visible`(화면 안에 보이지만 거리·광량 때문에 세부가 약한 필수 레이어): **비워 두지 않는다.** 전신·역광·플래시 컷의 얼굴 베이스·입술 마감과 필수 층(`Style`·`Light`·`Optics`·`Camera`·`Pose`·`Finish`)은 보이는 상위 인상 + §3 고정 몫 + `Look-After` 카드의 매체 줄로 반드시 채워 생성기의 기본값 덮어쓰기를 막는다.
   - `occluded / blurred / illegible`(폰·손에 가린 얼굴, 심한 모션블러, 극소 판독 불가 글자): 눈·시선·입술·글자를 절대 추측하지 않는다. 대신 `Expression`·`Hair and makeup` 필수 층 자체를 비우지 말고 가림·블러 상태 자체로 채우고, 판독 불가 글자는 `illegible lettering`으로 남긴다.
   - `out-of-frame`(크롭 아래 다리·신발·프레임 밖 손·뒤판): 완전 생략(`SKIP`). 하위 슬롯이 전부 `SKIP`인 조건부 층(`## Legwear` 등)은 헤딩 자체를 출력하지 않고 `Camera`에 잘린 위치만 적는다.
4. **고유색(Intrinsic Albedo) vs 광원·색보정 분리**: 모든 주요 의상·사물의 본래 색·소재를 광원 색 쏠림·플레어·반사광과 분리해 적는다(예: 흰 면 블라우스 + 노을 황금빛 림, 검은 가죽 + 흰 직광 반사).
5. **3D 공간·거울·글자 위생**: `Pose` 첫 줄은 반드시 몸통 방향(정면 / 3/4 후면 / 측면)부터 쓴다. 반전된 글자나 거울 셀카 단서가 있으면 전체 프롬프트에서 화면 기준(`frame left`/`frame right`)만 쓰고 인물 기준 좌우를 금지한다. 장면에 읽히는 간판·로고가 있으면 해당 사물 줄에 따옴표로 1회 + 단일 가독 가드를 두고 포괄 `"no text"` 금지를 같이 쓰지 않는다.

### Pass 2: 관찰표 → 13층 조립 (재발명 금지)

- Pass 1 관찰표와 §3 고정 몫(인물 `Identity Reference` 원문 포함)만으로 13층 문안을 조립한다. Pass 1에서 `SKIP`된 슬롯·층을 되살리거나, 관찰표에 없는 촛점거리(mm)·필름 스톡·원본 픽셀 치수(`900 × 1200`)를 끼워 넣지 않는다.
- 룩 카드(`find_tokens` → `read_look --facts` → `--branch --no-pairs`)는 Pass 1 확정 뒤 매체·광학·입자 어휘 보강에만 쓰고, 카드의 장소명·필름명·메이크업·소품으로 Pass 1 사실을 덮어쓰지 않는다.
- 저해상 CCD·직광 플래시·모션블러 사진의 `Finish`는 `8K`/모공 줄을 끄고 `native resolution` 또는 모션블러 셔터 마감 줄을 쓴다.
- 조립 후 반드시 `node scripts/check_prompt.mjs`를 실행해 에러·경고를 제거한다.
