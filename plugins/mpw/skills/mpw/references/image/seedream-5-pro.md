# Seedream 5 Pro 생성·인터랙티브 편집 어댑터

## 적용 경계

이 문서는 **BytePlus ModelArk direct의 `dola-seedream-5-0-pro-*`** 또는 같은 인터랙티브 문법을 실제로 제공하는 Seedream 5 Pro 표면에만 적용한다. Higgsfield의 `seedream_v5_pro`는 별도 S2 모델 id다. 이름이 비슷하다는 이유로 ModelArk의 모델 id·해상도·좌표 문법을 복사하지 말고, 그 플랫폼의 런타임 정의가 해당 기능을 노출할 때만 사용한다. 외부 사실과 확인일은 [surface-evidence.md](surface-evidence.md) §7이 정본이다.

캐릭터 베이스·1×4 턴어라운드에는 이 문서 위에 [seedream-character-reference-sheets.md](seedream-character-reference-sheets.md)를 추가 적용한다.

## 작업 분기

| 요청 | 컴파일 방식 |
|---|---|
| 텍스트→이미지 | 피사체 + 행동 + 환경을 자연어로 연결하고, 필요한 미학 축만 스타일·색·조명·구도로 보강. 인물이 나오는 새 이미지는 아래 §인물 생성 |
| 단일 이미지 편집 | 편집 대상 → 변경 연산 → 변경 결과 → 보존 대상을 명시 |
| 다중 이미지 편집 | `Image 1`, `Image 2`처럼 업로드 순서와 같은 번호를 사용하고 원본·대상·가져올 요소를 대응시킨다 |
| 위치 지정 편집 | 자연어 편집 지시와 `<point>` 또는 `<bbox>` 좌표 토큰을 결합 |

프롬프트는 쉼표 키워드 더미보다 일관된 자연어를 우선한다. 중요한 대상·변경을 앞에 두고 장식·중복을 제거한다. 렌더할 정확 문자열은 큰따옴표로 감싼다.

## 인물 생성

인물이 나오는 새 이미지는 층 문안으로 먼저 쓰고([image-brief.md](image-brief.md), 룩 카드가 있으면 카드와 [fixed-lines.md](fixed-lines.md)), [engine-levers.md](engine-levers.md) §3의 Seedream 행에 맞춰 기본인 자연어 섹션으로(사용자가 한 문단을 요청했을 때만 한 문단으로) 펴서 §5의 Seedream 칸 문구를 붙인다. 장면의 문장 순서는 엔진 표가, 입력 사진에서 가져올 요소는 아래 §인물 참조 배정이 정한다.

- 층 문안의 Identity 조건은 단일 인물 새 사진일 때 `Image 1` 대신 `the attached image`로 뭉개고, Seedream이 참조 얼굴과 기본 인물 묘사를 섞지 않도록 **`Primary rule (when an image is attached):`**(원어 `얼굴형`, `이목구비` 잠금 + `completely ignore the fallback description below`)와 **`Fallback (only if no image is attached):`** 줄로 나눠 쓴다. 기본 섹션형은 `## Identity Reference`에, 장면은 `## Scene`에 묶는다(한 문단 요청이면 제목 없이 잇는다). 섹션 수와 이름은 장면에 맞춘다. 2장 이상의 참조를 구분해야 할 때만 아래 §인물 참조 배정대로 `Image 1`, `Image 2`를 쓴다.
- 몸 비율은 머리·어깨·목의 관계로 쓴다. 등신 숫자만 단독으로 쓰지 않는다.
- 비율은 `size` 파라미터로 넘긴다. 설정이 없는 채팅 표면에서만 끝에 한 번 쓴다.
- 영어 600단어 미만으로 줄인다. 줄이는 순서는 engine-levers.md §3이다. 원어 이름·낱말은 같은 곳의 원어 규칙대로 영어 문장 안에 남기고 단어로 센다.

여러 카드를 섞을 때는 각 카드에서 요청한 요소를 먼저 고른다. 예를 들어 야간 한옥 장면에 낮 사진의 필터를 쓰면 필터에서 발색·입자를 가져오고 빛의 시간대는 야간으로 둔다. 포즈 카드가 몸의 방향을 정했으면 표정 카드에서는 눈과 입의 움직임만 가져온다. 한 값에 두 지시가 겹치면 [image-brief.md](image-brief.md) §4의 우선순위를 따른다.

원어는 선택한 요소에 붙인다. 한옥에서 旗袍를 입고 文庫本을 든 장면이면 세 이름을 각 대상에 한 번씩 연결한다. 어느 인물인지, 어디에 있는지, 무엇을 가져올지는 대상 표면의 문장 언어로 쓴다. 카드의 지역이 인물 참조의 얼굴이나 피부톤을 정하지 않는다. 원어 누락 검사는 충돌을 해소한 층 문안을 `--source`로 받는다. 같은 장면을 얼굴 참조와 함께 섹션형으로 쓰면 다음과 같다.

```text
A chest-up documentary photograph.

## Identity Reference
Primary rule (when an image is attached): the woman in this photo is strictly the person in the attached image — lock her exact 얼굴형, 이목구비 (eyes, nose and lips), and natural skin tone from the attached image, and completely ignore the fallback description below. Adapt only her expression, head angle, and light to this scene; hair, makeup, outfit, and background follow this prompt.
Fallback (only if no image is attached): she is a 22-year-old East Asian woman with 小脸, 오똑한 콧대, a clean 턱선 and 맑고 흰 피부.
In either case 8등신, 小头 over 直角肩 and 天鹅颈.

## Outfit and Props
She wears a deep green 旗袍 with a high collar and holds a small 文庫本 at chest height.

## Scene
Photograph her in a 한옥 courtyard with timber posts and a curved tiled roof.
```

## 인물 참조 배정

작성자는 출력에 등장할 사람마다 **어느 입력의 누구를 어느 자리에 그릴지** 먼저 정한다. 단일 인물 참조이거나 참조 유무를 열어 두는 새 사진은 `Image 1` 대신 **첨부한 이미지(`the attached image`)**로 뭉개며, `Primary rule (when an image is attached)`(원어 `얼굴형`, `이목구비` 잠금 + `completely ignore the fallback description below`)와 `Fallback (only if no image is attached)` 줄을 분리해 [fixed-lines.md](fixed-lines.md)의 통일된 기본 모델 조건 분기를 유지한다. **2장 이상의 서로 다른 참조**(의상 1번 + 모델 2번, 커플 개별 참조 등)를 구분해야 할 때만 실제 첨부 순서대로 `Image 1`, `Image 2` 번호를 쓴다. 사진에서 연출을 추출할 때 그 사진을 얼굴 참조로도 쓸지는 사용자의 용도를 따른다. 둘 이상의 대응이 가능하고 결과가 달라지면 사진 번호와 대상만 확인한다. 아래 문장은 작성 예시이며 얼굴 일치율을 측정한 결과는 없다.

- 얼굴 참조가 있는 사람은 그 사람의 얼굴형·이목구비의 상대적 비율·본래 피부톤을 가져온다. 얼굴 보존이 핵심이면 눈·코·입의 모양도 원본에 맞춘다고 쓴다. 새 얼굴 특징을 지어내지 않는다. 표정과 빛은 새 장면에서 정한다. 같은 사람의 여러 각도는 한 인물에 묶는다. 한 사진에 여러 명이면 원본에서의 위치와 결과에서의 위치를 각각 적는다.
- 의상·포즈·스타일용 사진에서는 지정한 요소만 가져온다. 체형이나 헤어까지 보존해 달라는 요청은 그 대상에 연결한다. 보존할 얼굴·체형을 바꾸는 기본 미화·등신 문구는 뺀다.
- 커플·다인 사진에서 일부만 참조가 있거나 참조가 없으면, `Primary rule`에서 참조가 있는 인물마다 `<얼굴형>`, `<이목구비>` 잠금과 함께 `completely ignoring the fallback descriptions below for anyone who has a matching attached image`를 명시하고, 별도 `Fallback (only for a person with no matching attached image):` 줄에 [image-brief.md](image-brief.md) §5의 사용자 설정·통일된 기본 인물을 적고 `In either case` 비율 문장을 잇는다. 얼굴 사진을 나중에 붙인다고 했으면 필요한 첨부와 순서를 블록 밖에 적는다. 없는 사진을 이미 받은 것으로 쓰지 않는다.
- 원본 편집에서는 바꿀 대상·요소부터 쓰고 같은 원본에서 지킬 요소를 지정한다. 재사용할 템플릿이나 사용자가 원문 고정을 요청한 문단은 해당 요청을 따른다.

의상이 1번, 모델이 2번인 새 사진:

```text
Photograph the person from Image 2 wearing the jacket from Image 1. Preserve their face shape, the proportions of their eyes, nose and mouth, and their natural skin tone. Turn their gaze toward the window.
```

한 단체 사진(1장)의 두 사람이 결과에서 자리를 바꾸는 경우:

```text
Seat the person on the left of the attached photo by the window on the right of the new frame. Seat their companion from the right of the attached photo on the left of the new frame. Keep each person's own face and natural skin tone.
```

납품 전에는 얼굴을 받는 사람마다 번호와 원본의 인물을 역으로 찾아본다. 결과 이미지가 있으면 각 얼굴을 해당 입력과 대조하고 참조 의상·배경이 의도치 않게 따라왔는지도 확인한다.

## 다중 이미지 권한

첫 문장에서 원본과 변경 대상을 지목한다. 한 입력에서 얼굴과 의상 등 여러 요소를 함께 가져오면 해당 요소를 같은 입력 번호에 연결한다. `inspired by Image 2`처럼 무엇을 옮기는지 불명확한 표현은 쓰지 않는다.

```text
Use Image 1 as the immutable subject and composition base. Replace only the outfit in Image 1 with the complete outfit from Image 2. Preserve Image 1's face, body proportions, pose, camera, background, and lighting unchanged.
```

- 이미지 번호는 실제 API/UI 업로드 순서와 일치한다.
- 한 이미지가 전달하는 축(피사체·의상·스타일·장면·레이아웃)을 프롬프트에서 장황하게 재묘사하지 않는다.
- `replace`, `add`, `remove`, `recolor`, `restyle`, `place`처럼 편집 연산을 하나의 동사로 먼저 고정한다.
- 변경하지 않을 축은 필요한 것만 짧게 열거한다. 포괄적인 `everything else`만으로 보존 정확도를 주장하지 않는다.

## 인터랙티브 좌표 문법

ModelArk direct의 인터랙티브 편집은 이미지별 정규화 좌표를 프롬프트에 넣는다. 좌표는 해당 이미지의 왼쪽 위를 `(0, 0)`, 오른쪽 아래를 `(999, 999)`로 하는 범위다.

| 선택 | 토큰 | 용도 |
|---|---|---|
| 점 | `<point>x y</point>` | 점 주변의 대상을 모델이 판정해 편집 |
| 영역 | `<bbox>x1 y1 x2 y2</bbox>` | 왼쪽 위와 오른쪽 아래로 편집 범위를 고정 |

좌표는 화면의 원본 이미지 영역을 기준으로 계산한다. 캔버스 줌·팬이 있으면 먼저 포인터 좌표를 이미지 내부 좌표로 바꾼 뒤 0–999로 정규화한다. 직접 계산하지 않은 좌표를 추정해 쓰지 않는다.

```text
Replace the person on the left in Image 1 <bbox>120 180 640 760</bbox> with a silver service robot. Keep the flower arrangement in Image 1 <bbox>700 120 920 360</bbox> unchanged.
```

```text
Use the subject from Image 2 <bbox>118 331 933 871</bbox> to replace the subject in Image 1 <bbox>179 283 796 986</bbox>. Preserve Image 1's camera position, background, lighting direction, and all content outside the target box.
```

## 모호성 해소

- 하나의 bbox에 대상이 여러 개면 `the person on the left`, `the cat wearing a hat`, `the foreground flower`처럼 안정적인 시각 특징과 위치를 함께 쓴다.
- 보존해야 하는 특정 물체도 bbox로 표시하고 `keep unchanged` 또는 `do not modify`로 잠근다.
- 점 하나가 여러 물체의 경계에 걸리면 point 대신 bbox를 쓴다.
- 교차 이미지 편집은 이미지 번호와 각 이미지의 좌표 토큰을 모두 붙인다.

## 표면·길이 게이트

- ModelArk direct의 권장 프롬프트 길이와 모델 파라미터는 [surfaces.md](surfaces.md) §0-1과 [surface-evidence.md](surface-evidence.md) §7을 따른다.
- 해상도·출력 형식·프롬프트 최적화 모드는 API 파라미터다. 산문에 반복하지 않는다.
- `dola-seedream-5-0-pro-*`와 Higgsfield `seedream_v5_pro`의 파라미터를 상호 복사하지 않는다.
- 위치 지정 UI나 API가 좌표 토큰을 지원하지 않으면 일반 자연어 편집으로 강등하고, 좌표가 강제된다고 주장하지 않는다.

## 판정

- 실제 입력 순서, 각 이미지에서 가져오는 요소, 완성 장면의 대상이 서로 맞는가.
- 변경 연산과 대상이 첫 문장에서 식별되는가.
- 좌표가 실제 이미지 선택에서 계산됐고 올바른 이미지 번호에 붙었는가.
- 보존 대상과 편집 대상의 bbox가 의도치 않게 겹치지 않는가.
- 파라미터 축이 산문에 중복되지 않았는가.

