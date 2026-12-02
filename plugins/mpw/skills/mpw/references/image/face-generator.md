# 얼굴 생성 전용 — 46개 세부 요소 바스트샷

새로운 인물의 얼굴 원형(캐스팅 컷, 이후 다른 장면의 `Identity Reference`로 쓸 마스터 얼굴)을 바스트샷으로 생성할 때 사용한다. 배경·의상·연출이 중심인 일반 인물 화보([image-brief.md](image-brief.md))와 구분한다.

## 1. 기본 원칙

1. **전 인종·성별·성인 연령대 랜덤 기본**: 별도 지정이 없으면 8개 인종·지역 배경, 여성·남성·중성적 성별 표현, 성인 20~58세 구간에서 고르게 추첨한다. 미성년자는 랜덤 풀에 넣지 않으며, 실존 인물을 닮게 하는 묘사는 금지한다.
2. **46개 세부 요소 (9개 그룹, 인과 DAG 순서)**: 요소 정의와 후보·제약 규칙의 정본은 [face-traits.json](face-traits.json)이다. 이 문서에 후보 목록을 복제하지 않는다.
   - `identity` (4): 성별 표현, 성인 나이대, 인종·지역 배경, 목·어깨선
   - `vibe` (2 — 상위 부모 축): 얼굴 인상·분위기(`facial_vibe` 15종), 시선·표정 기색(`gaze_micro_mood` 9종)
   - `bone` (8): 얼굴형·두상 비례, 이마, 헤어라인, 광대뼈, 볼살 볼륨, 중안부 비율, 턱선, 턱끝
   - `skin` (6): 피부 명도, 언더톤, 피부 표면 광택감, 주름·표정선, 주근깨·점, 개성 표식
   - `eyes` (8): 눈 크기, 눈 모양(6종), 눈꼬리 각도, 눈 간격, 눈꺼풀, 눈밑·애교살, 홍채 색, 타고난 속눈썹
   - `brows` (4): 굵기, 아치, 결·밀도, 눈·눈썹 거리
   - `nose` (5): 콧대 높이, 콧등 선, 코끝, 콧볼 너비, 인중
   - `lips` (5): 입술 두께, 입 가로 폭, 입술산, 무표정 입꼬리, 타고난 입술 색감
   - `hair_ears` (4): 타고난 모발 색·질감(12종), 바스트샷 헤어 실루엣(15종), 수염, 귀 형태
3. **중립 캐스팅 스튜디오 바스트샷 기본값**: 사용자가 배경·메이크업·조명을 따로 지정하지 않으면 단색 무지 배경지, 무채색 무광 티셔츠, 3:4 가슴 위 바스트 프레임, 눈높이 표준~중망원 자연 원근, 45° 소프트박스 확산광, 맨얼굴(`쌩얼`)로 고정해 얼굴 구조가 가려지지 않게 한다.
4. **언어·섞어쓰기·압축 규칙**: `## Identity Reference`는 정밀 영어로 쓰며, 기본값은 **변별점 우선 압축(Salience-First)**으로 중립·평균 기본값(`is_default`) 군더더기를 생략하고 핵심 변별 축과 정체성 앵커를 중복 명사 없이 6~7문장으로 응축한다. 46개 축을 모두 프롬프트에 풀어 써야 하면 `--full-traits`를 켠다. 나머지 층(`## Hair and makeup` ~ `## Finish`)은 [image-brief.md](image-brief.md) §2.1의 한·중·일+영어 혼용 기준을 유지한다.

## 2. 난수 추첨과 부분 재추첨

46개 요소를 머릿속으로 지어내지 않고 반드시 `node scripts/draw_face_spec.mjs`로 추첨한다.

```sh
# 전체 랜덤 1명 (요약표 + 변별점 우선 완성 프롬프트 동시 출력)
node scripts/draw_face_spec.mjs --format both

# 특정 조건 고정 + 층화(stratified) 다양성 배치 5명
node scripts/draw_face_spec.mjs --lock gender=female,ethnicity=east_asian --count 5 --seed cast-01 --format both

# 변별 축 예산 조정 또는 46개 전 축 풀 출력
node scripts/draw_face_spec.mjs --salience 10 --full-traits --seed cast-02 --format both

# 직전 스펙 JSON에서 특정 부위·그룹만 재추첨
node scripts/draw_face_spec.mjs --from-spec spec.json --reroll nose,eyelid_type,facial_vibe --format both

# 축·후보 ID 확인
node scripts/draw_face_spec.mjs --list-axes
node scripts/draw_face_spec.mjs --list-options facial_vibe
```

- **인과 DAG 정합성 (`--mode realistic`, 기본)**: `identity` → `vibe` → `bone/skin/eyes/brows/nose/lips/hair_ears` 순의 위상 정렬로 성별×수염·어깨선·복합턱선, 나이대×표정선·눈밑·볼살·흰머리, 인종×피부톤·눈꺼풀·홍채·모발, 분위기×시선·입꼬리, 헤어×귀 노출의 모순을 차단한다. 비전형 조합이 필요하면 `--mode diverse`를 쓰거나 `--lock`으로 직접 고정한다(`--lock`은 기본 배제 규칙보다 우선한다).
- **층화 배치 (`--count N > 1`)**: 여러 명을 한 번에 뽑을 때 잠그지 않은 인종·성별·나이대·분위기를 균등 순열로 배분하고 헤어 실루엣 중복을 줄여 배치 다양성을 확보한다.
- **변별 축 예산 (`--salience 8`, 기본)**: 18개 대표 해부학 풀 중 최소 8개 이상이 비기본(개성) 값이 되도록 보정해 평균 얼굴 수렴을 막는다.
- 난수 도구를 실행할 수 없는 환경이면 결과 앞에 “난수 도구 없이 고른 창작 변주입니다.”라고 밝힌다.

## 3. 조립·검수·납품

1. `draw_face_spec.mjs --format prompt`가 생성한 프롬프트를 기본 뼈대로 삼고, 사용자가 요청한 추가 연출(특정 메이크업·조명·야외 배경 등)이 있을 때만 해당 층을 [image-brief.md](image-brief.md) §4·§7과 `find_tokens.mjs --layers hair-makeup`으로 보강한다.
2. 타고난 얼굴형·피부색·나이는 반드시 `## Identity Reference` 안에만 둔다. `## Identity Reference` 안에 피부 모공·질감 금지 표현을 중복해 쓰지 않고, 사진적 모공 디테일은 `## Finish`의 `극사실` 줄에 맡긴다.
3. 출력 전 `node scripts/check_prompt.mjs`로 검사해 에러·경고가 없는지 확인한다.
4. **납품 형식**: 사용자가 `프롬프트만`을 지정하지 않은 한, 코드블록 위에 **46개 스펙 요약(시드·변별 축 수·축 키 포함)**을 짧게 보여 주고 아래에 복사 가능한 완성 프롬프트 코드블록을 낸다. 이렇게 해야 사용자가 “코끝이랑 분위기만 다시 뽑아줘”처럼 즉시 부분 재추첨을 요청할 수 있다.

## 4. 후속 활용

- **부분 수정 / 재추첨**: 특정 부위만 바꾸라는 요청은 직전 스펙에서 해당 축만 `--reroll`하거나 `--lock`으로 교체해 `## Identity Reference`의 해당 문장만 갱신한다.
- **화보 장면으로 확장**: 생성된 바스트샷 이미지를 이후 장면의 첨부 참조 이미지로 쓸 때는 [image-brief.md](image-brief.md) §5의 조건절 `## Identity Reference`로 전환해 그 얼굴을 유지한다.
