# 체형·골격·의상 핏 가이드

인물 체형을 막연한 수식어가 아니라 관찰 가능한 골격·비율·의복 드레이프 물리로 쓰는 기준이다. 체형 지정 새 인물, 얼굴만 유지하고 체형을 바꾸는 Seedream `ref=face-only`, 전신 룩북·의상 핏 제어 요청에서 이 문서만 읽는다.

## §1 4축 체형 모델과 성인 아키타입

체형은 네 축으로 분해한다.

- **height**: petite / average / tall (아담·보통·장신)
- **frame**: narrow / balanced / broad (좁은 뼈대·균형·넓은 어깨)
- **volume**: lean / toned / soft-curvy / full-figured (슬림·탄탄·곡선·풍만)
- **ratio**: compact / balanced / elongated (컴팩트 균형·표준·긴 다리선)

성인 12종 아키타입 정본과 CLI 출력은 `node scripts/body_spec.mjs --list`로 확인한다.

- **성인 전용 가드레일**: 성인 아키타입과 글래머·곡선·비율 토큰(`슬림 글래머`, `볼륨 체형`, `풍만한 곡선 체형`, `沙漏身材`, `微胖丰腴`, `グラマー体型`, `soft hourglass curves`, `full-figured silhouette`, `8등신`, `直角肩`, `天鹅颈`)은 성인(20세 이상)에만 쓴다. 아동·학생·미성년 단서와 결합하면 `portrait/minor-safety`가 차단한다.

## §2 층 소유권 경계

[lexicon/pose.md](lexicon/pose.md)의 `체형·Identity` 행은 고유 체형 기준이고 [lexicon/outfit.md](lexicon/outfit.md)의 `체형핏` 행은 의복 물리 기준이다.

| 내용 | GPT Image 소유 층 | Seedream 평탄화 | 대표 토큰 |
|---|---|---|---|
| 고유 체형·골격·비율 | `## Identity Reference` | `ref=none` 또는 `ref=face-only` 본문 | `슬림 글래머`, `볼륨 체형`, `탄탄 애슬레틱`, `쁘띠 균형 체형`, `역삼각 상체`, `건장한 체격`, `슬림 모델 체격`, `풍만한 곡선 체형`, `微胖丰腴`, `沙漏身材`, `倒三角身材`, `精瘦身材`, `娇小匀称`, `健美线条`, `宽肩厚背`, `グラマー体型`, `スレンダー骨格`, `小柄バランス`, `引き締まった体格`, `逆三角形体格`, `petite balanced frame`, `athletic V-taper`, `broad muscular build`, `soft hourglass curves`, `full-figured silhouette`, `lean editorial frame`, `silhouette élancée`, `carrure athlétique`, `courbes harmonieuses` |
| 자세가 만드는 가변 라인 | `## Pose` | 본문 포즈 절 | `짝다리`, `사선 포즈`, `허리에 손`, `port de reine`, `allure nonchalante` |
| 의복 핏·드레이프·텐션 | `## Outfit` | 본문 의상 절 | `어깨선 자연 낙차`, `허리 다트 밀착`, `골반 라인 드레이프`, `가슴선 자연 텐션`, `收腰剪裁`, `垂坠贴合`, `肩线落肩`, `腰臀贴合`, `落ち感フィット`, `ウエスト絞り`, `肩なじみ`, `clean shoulder drop`, `nipped waist tension`, `natural hip drape`, `structured chest drape`, `tombé fluide sur les hanches`, `épaule structurée` |
| 전신 원근·화각 | `## Camera` | 본문 카메라 절 | `50mm`, `85mm`, `长焦压缩`, `全身`, `Cowboy Shot` |

## §3 엔진별 로어링과 참조 분기

| 모드 | Seedream 참조 문장 | 본문 체형·비율 | 본문 얼굴·나이·피부톤 |
|---|---|---|---|
| `ref=keep` | `Keep 参考人物の顔・肤色・年龄・体型 as-is (原貌、无美颜); take no 服装・髪型・背景・姿势・光 from it.` | 금지 (`portrait/identity-leak`) | 금지 (`portrait/identity-leak`) |
| `ref=face-only` | `Keep 参考人物の顔・肤色・年龄 as-is (原貌、无美颜); take no 体型・服装・髪型・背景・姿势・光 from it.` | 허용 (`body-ratio` 예외) | 금지 (얼굴·나이·민족·피부톤·리터칭 경고 유지) |
| `ref=none` | 없음 | 허용 (성인 전용 준수) | 허용 (성별·대명사 일관성 유지) |

- **Soul·Midjourney**: 해부학 장문 대신 관용 체형·핏 구절(`lean editorial frame`, `athletic V-taper`, `soft hourglass curves`, `clean shoulder drop`, `落ち感フィット`)을 짧게 보존한다.
- **GPT Image**: 고유 체형·비율은 `## Identity Reference`에만 두고 나머지 층은 자세·핏·화각만 적는다.

## §4 체형 × 의상 핏 × 전신 카메라

| 체형 축 | 의상 핏 물리 (`## Outfit`) | 전신 카메라 보정 (`## Camera`) |
|---|---|---|
| 아담·좁은 뼈대 | `肩なじみ`, `어깨선 자연 낙차`로 어깨 들뜸 방지, `ウエスト絞り`로 허리 위치 확보 | 50mm-85mm 허리~가슴 높이. 과도한 하이앵글 압축 회피 |
| 슬림 장신 | `落ち感フィット`, `肩线落肩`, `natural hip drape`로 수직 드레이프 유지 | 50mm-85mm 전신, 발끝 여백 확보. 광각 로우앵글 과장 금지 |
| 곡선·볼륨 | `허리 다트 밀착`, `가슴선 자연 텐션`, `골반 라인 드레이프`, `收腰剪裁`, `腰臀贴合`, `nipped waist tension`, `tombé fluide sur les hanches`로 가로 당김 없이 곡선 추적 | 70mm-85mm 중망원 압축으로 원근 왜곡 억제. 24-28mm 근접 회피 |
| 넓은 어깨·애슬레틱 | `clean shoulder drop`, `structured chest drape`, `épaule structurée`, `垂坠贴合`로 흉곽 볼륨 수용·라펠 들뜸 차단 | 50mm-85mm 눈높이 또는 가슴 높이. 근접 로우앵글 승모근 과장 회피 |

## §5 인접 층 경계 정리

비슷해 보이는 시각 효과를 한 층에 섞지 않고 아래 소유 경계로 분리한다.

| 경계 축 | 소유 층과 역할 | 겹치기 쉬운 항목 분리 |
|---|---|---|
| 색·톤 | `Style`(전체 색 팔레트·채도·무드 조합) / `Optics`(필름 스톡·센서 색보정·계조·입자) / `Light`(광원 색온도·네온·실내등 색 캐스트) | 의상·소품 고유색은 `Outfit`/`Scene`, 조명 반사 색감은 `Light`, 필름·센서의 발색 편향은 `Optics`에만 둔다. |
| 기상·동세 | `Light`(안개·빗줄기 빛 산란·역광 글로우) / `Scene`(젖은 노면·적설·물웅덩이·배경 인원·환경 상태) / `Optics`(셔터 속도·모션 블러·패닝 궤적) | 비·눈이 만든 바닥 반사·적설·우산 쓴 행인은 `Scene`, 그 빛 번짐은 `Light`, 느린 셔터 잔상은 `Optics`로 나눈다. |
| 텍스트·제품 | `Text`(정확 카피 원문·따옴표 고정·위치) / `Label`(용기·의류 라벨 인쇄·재질) / `Product`(제품 본체 형상·소재·디테일) | 읽혀야 할 원문은 따옴표 안에 한 번만 두고, 용기 형상(`Product`)·부착 라벨(`Label`)·지면 표기(`Text`)를 섞지 않는다. |
| 멀티 피사체·커플 | 좌·우 또는 전경·후경으로 인물을 명시적으로 분리(`Subject A` / `Subject B`) | 각 인물의 `Identity Reference`·`Hair and makeup`·`Outfit`·`Pose`를 분리해 속성 섞임을 막고, 상호작용(`손잡기`, `어깨동무` 등)만 공유 자세로 적는다. |
