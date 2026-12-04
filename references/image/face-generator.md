# 얼굴 생성 전용 — 48개 세부 요소 바스트샷

새로운 인물의 얼굴 원형(캐릭터 시트·캐스팅 컷, 이후 다른 장면의 `Identity Reference`로 쓸 마스터 얼굴)을 바스트샷으로 생성할 때 사용한다. 배경·의상·연출이 중심인 일반 인물 화보([image-brief.md](image-brief.md))와 구분한다.

## 1. 기본 원칙

1. **전 인종·국적·성별·성인 연령대 랜덤 기본**: 별도 지정이 없으면 8개 인종·지역 배경, 48개 패션 캐스팅 국적·디아스포라 혈통(`한국`·`한국계 미국인`·`일본`·`중국`·`태국`·`남수단`·`네덜란드`·`프랑스`·`미국` 등), 5개 성별 표현(`여성`·`남성`·`중성적 성인`·`트랜스젠더 여성`·`트랜스젠더 남성`), 성인 20~58세 구간에서 고르게 추첨한다. 미성년자는 랜덤 풀에 넣지 않으며, 실존 인물을 닮게 하는 묘사는 금지한다.
2. **48개 세부 요소 (9개 그룹, 인과 DAG 순서)**: 요소 정의와 후보·제약 규칙의 정본은 [face-traits.json](face-traits.json)이다. 이 문서에 후보 목록을 복제하지 않는다.
   - `identity` (5): 성별 표현(5종), 성인 나이대(5종), 인종·지역 배경(8종), 국적·지역 혈통(48종, 다민족 국가·디아스포라 포함), 목·어깨선(4종)
   - `vibe` (2 — 상위 부모 축): 얼굴 인상·분위기(`facial_vibe` 24종: 첫사랑상·고급상·염세상·청냉감·과즙상·두부상·늑대상·공룡상·소년미 등 포함), 시선·표정 기색(`gaze_micro_mood` 9종)
   - `bone` (9): 얼굴형·두상 비례(8종), 이마(상안부), 헤어라인(6종), 광대뼈, 볼살 볼륨, **중안부 길이(5단계)**, **하안부 길이(4단계)**, 턱선, 턱끝
   - `skin` (6): **피부 명도(10단계: 백옥 포슬린~딥 에보니)**, 언더톤, 피부 표면 광택감(7종: 奶油肌·陶瓷肌·琉璃肌 등 연동), 주름·표정선, 주근깨·점, 개성 표식
   - `eyes` (8): 눈 크기, 눈 모양(8종: 杏眼·桃花眼·小鹿眼·狐狸眼·狗狗眼 포함), 눈꼬리 각도, 눈 간격(求心顔·遠心顔), 눈꺼풀, 눈밑·애교살(卧蚕), 홍채 색, 타고난 속눈썹
   - `brows` (4): 굵기, 아치, 결·밀도, 눈·눈썹 거리
   - `nose` (5): 콧대 높이, 콧등 선(直鼻·驼峰鼻·小翘鼻), 코끝(5종: 水滴鼻 포함), 콧볼 너비, 인중
   - `lips` (5): 입술 두께(嘟嘟唇), 입 가로 폭, 입술산(4종: M唇·花瓣唇), 무표정 입꼬리(微笑唇), 타고난 입술 색감(7종)
   - `hair_ears` (4): 타고난 모발 색·질감(12종), 바스트샷 헤어 실루엣(25종: 남성 아이돌·데일리 댄디컷·시스루 댄디·쉼표머리·가르마 펌·애즈펌·리프컷·가일컷·쉐도우펌·아이비리그컷·투블럭 포마드 포함), 수염(여성·트랜스젠더 여성은 자동 생략), 귀 형태
3. **캐릭터 시트 기준 기본값 (완전 무표정 + 중립 스튜디오 바스트샷)**:
   - 기본값은 `## Expression`을 **완전 무표정(`gaze_micro_mood=steady_calm`, `표정이 담담하다`)**으로 고정해 이후 장면 참조 시 얼굴형·눈매·입매 왜곡을 막는다. 표정 기색 변화가 필요할 때만 `--allow-mood` 또는 `--lock gaze_micro_mood=...`를 쓴다.
   - 사용자가 배경·메이크업·조명을 따로 지정하지 않으면 밝은 웜화이트 무지 배경지, 연한 무채색(멜란지 그레이) 무광 티셔츠, 정면·좌/우 반측면(3/4) 중 시드 기반으로 결정되는 중립 바스트 구도, 3:4 가슴 위 바스트 프레임, 눈높이 표준~중망원 자연 원근, 방향성 강한 측광 없는 은은한 스튜디오 실내 확산광(천장 확산광 + 벽면 간접 바운스), 맨얼굴(`쌩얼`)로 고정한다.
4. **언어·섞어쓰기·압축·기본 출력 형식**: `draw_face_spec.mjs`의 기본 출력은 **Seedream 한 문단(`--engine seedream`, `##` 제목·`토큰 — 문장` 라벨·줄바꿈 없음, 4,500자 이하)**이며, GPT Image 13층 형식이 필요할 때만 `--engine gpt-image`를 지정한다. 인물 정체성 서술은 정밀 영어를 뼈대로 삼되, 기본값(`mix: on`)에서 핵심 변별 축에 MPW 사전(`lexicon/*.md`)에 등재된 한·중·일 문화권 시각 앵커(`瓜子脸`, `杏眼`, `水滴鼻`, `奶油肌`, `清冷感`, `백옥피부`, `과즙상`, `儚げ`, `アーモンドアイ` 등)를 곁들여 **인물 배경·국적에 상관없이 한·중·일+영어를 고밀도로 혼용**한다. 순수 영어 정체성 서술이 필요하면 `--no-mix`를 쓴다. 기본 압축(Salience-First)은 중립 기본값(`is_default`) 군더더기를 생략하고 48개 전 축 출력은 `--full-traits`를 켠다. 나머지 배경·조명·카메라·실사 문구는 [image-brief.md](image-brief.md) §2.1과 [engine-levers.md](engine-levers.md) §3·§5를 따른다.

## 2. 난수 추첨과 부분 재추첨

48개 요소를 머릿속으로 지어내지 않고 반드시 `node scripts/draw_face_spec.mjs`로 추첨한다.

```sh
# 전체 랜덤 1명 (기본 Seedream 한 문단 · 캐릭터 시트 무표정 고정 · 요약표 + 완성 프롬프트 동시 출력)
node scripts/draw_face_spec.mjs --format both

# GPT Image 13층 섹션 형식이 필요할 때
node scripts/draw_face_spec.mjs --engine gpt-image --format both

# 범위 잠금(|) + 층화 다양성 배치 3명 (20대 동아시아 여성 · 청순/청초 · 오똑한 콧날 · 큰 눈 · 도톰한 입술)
node scripts/draw_face_spec.mjs --lock "gender=female,ethnicity=east_asian,age_band=early_20s|late_20s,facial_vibe=clear_airy|guileless_fresh,nose_bridge_height=high_defined_bridge,eye_size=large_open,lip_fullness=full_plush" --count 3 --format both

# 국적 단독 잠금 (인종 자동 정합) 또는 표정 기색 허용
node scripts/draw_face_spec.mjs --lock nationality=korean_american --allow-mood --format both

# 직전 스펙 JSON에서 특정 부위·그룹만 재추첨
node scripts/draw_face_spec.mjs --from-spec spec.json --reroll nose,eyelid_type,facial_vibe --format both

# 축·후보 ID 확인
node scripts/draw_face_spec.mjs --list-axes
node scripts/draw_face_spec.mjs --list-options nationality
```

- **인과 DAG 정합성 (`--mode realistic`, 기본)**: `identity(인종→국적)` → `vibe` → `bone/skin/eyes/brows/nose/lips/hair_ears` 순의 위상 정렬로 인종×국적·피부톤·타고난 홍채·모발·눈꺼풀, 피부 명도×맨입술 색감, 성별×수염(여성 자동 생략)·어깨선·헤어, 나이대×표정선·눈밑·볼살·흰머리, 얼굴형×중안부·하안부·턱선, 분위기×시선·입꼬리, **모발 질감×헤어 실루엣(직모↔아프로/컬, 코일↔스트레이트 차단)**, 헤어×귀 노출의 모순을 차단한다. 염색·컬러렌즈·비전형 조합이 필요하면 `--mode diverse` 또는 `--lock`을 쓴다.
- **층화 배치 (`--count N > 1`)**: 잠그지 않은 인종·성별·나이대·분위기(및 `|` 범위 잠금 후보)를 균등 순열로 배분하고 국적·헤어 실루엣 중복을 줄여 배치 다양성을 확보한다.
- **변별 축 예산 (`--salience 8`, 기본)**: 대표 해부학 풀 중 최소 8개 이상이 비기본(개성) 값이 되도록 보정해 평균 얼굴 수렴을 막는다.
- 난수 도구를 실행할 수 없는 환경이면 결과 앞에 “난수 도구 없이 고른 창작 변주입니다.”라고 밝힌다.

## 3. 조립·검수·납품

1. `draw_face_spec.mjs --format prompt`가 생성한 프롬프트를 기본 뼈대로 삼고, 사용자가 요청한 추가 연출(특정 메이크업·조명·야외 배경 등)이 있을 때만 해당 층을 [image-brief.md](image-brief.md) §4·§7과 `find_tokens.mjs --layers hair-makeup`으로 보강한다.
2. 타고난 얼굴형·피부색·나이는 반드시 `## Identity Reference` 안에만 둔다. `## Identity Reference` 안에 피부 모공·질감 금지 표현을 중복해 쓰지 않고, 사진적 모공 디테일은 `## Finish`의 `극사실` 줄에 맡긴다.
3. 출력 전 `node scripts/check_prompt.mjs --engine seedream`(또는 `--engine gpt-image`)로 검사해 에러·경고가 없는지 확인한다.
4. **납품 형식**: 사용자가 `프롬프트만`을 지정하지 않은 한, 코드블록 위에 **48개 스펙 요약(시드·변별 축 수·표정 고정 여부·축 키 포함)**을 짧게 보여 주고 아래에 복사 가능한 완성 프롬프트 코드블록을 낸다.

## 4. 후속 활용

- **부분 수정 / 재추첨**: 특정 부위만 바꾸라는 요청은 직전 스펙에서 해당 축만 `--reroll`하거나 `--lock`으로 교체해 `## Identity Reference`의 해당 문장만 갱신한다.
- **화보 장면으로 확장**: 생성된 바스트샷 이미지를 이후 장면의 첨부 참조 이미지로 쓸 때는 [image-brief.md](image-brief.md) §5의 조건절 `## Identity Reference`로 전환해 그 얼굴을 유지한다.
