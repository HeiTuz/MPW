# 읽기 지도 — 묶음 밖의 판단

[SKILL.md](../SKILL.md) §필요한 자료만 읽는다의 묶음 표(이미지·영상·변환)가 다루지 않는 요청은 아래 행에서 필요한 자료만 고른다. 절이 적힌 자료는 그 절만 `node scripts/read_refs.mjs`로 읽는다.

| 필요한 판단 | 읽을 자료 |
|---|---|
| 질문·누적 수정·언어·답변 형식 세부, 사진 연출의 `/키워드` | [common.md](templates/common.md); 키워드는 §사진 연출의 슬래시 키워드 |
| 여러 컷 발표 덱 아웃라인·컷 구성 | [slides.md](slides.md) |
| 지정 엔진의 문법·파라미터·길이 제한, 모델 추천 | [surfaces.md](image/surfaces.md) → [surface-contracts.md](image/surface-contracts.md)의 해당 표면만; 엔진 어댑터는 [model-routing.md](image/model-routing.md) §6, 모델 추천만 §1·§2와 §4. 대상 미정의 자연어 초안에는 API 조회·모델 선정을 요구하지 않는다 |
| 기본(Seedream 5.5) 외 다른 엔진(GPT Image·Nano Banana·Midjourney·Soul)을 지정한 새 이미지, 또는 엔진 간 변환 | 묶음 `image-other-engine`(새 이미지) 또는 `image-prompt-conversion`(변환). 층 문안을 먼저 쓰고 [engine-levers.md](image/engine-levers.md)로 그 엔진에 편다(GPT Image 지정 시 `gpt-image-*`). 그 엔진 어댑터는 [model-routing.md](image/model-routing.md) §6 |
| 참조 이미지의 역할·관찰이 필요함 | [from-image.md](image/from-image.md) §1. 원본 편집은 변경·보존 조건으로 바로 작성하고 상세 관찰·취향 변주는 요청될 때만 |
| 캐릭터시트·고스트 캐릭터 레퍼런스 | 양식 선택은 [ghost-character-reference-sheet.md](image/ghost-character-reference-sheet.md) §1 |
| 얼굴 생성·48개 세부 요소 랜덤 바스트샷 | [face-generator.md](image/face-generator.md)와 `node scripts/draw_face_spec.mjs` (요소 정본은 [face-traits.json](image/face-traits.json)) |
| 체형·골격·의상 핏 제어 및 Seedream 얼굴만 참조(`ref=face-only`) | [body-types.md](image/body-types.md)와 `node scripts/body_spec.mjs --list` |
| 원본별 편집이 아닌 제품 사진 여러 컷의 새 생성 | [product-multicut-consistency.md](image/product-multicut-consistency.md) |
| 인물 사진 시리즈의 지정 축 비교·프리셋 조합 또는 명시적 인물·패션 랜덤 요청 | [portrait-variations.md](image/editorial/portrait-variations.md). 난수 선택은 §명시적 랜덤 요청, 형식과 참조 문법은 선택한 엔진을 따른다 |
| 이미지 층에 쓸 문화권 룩 토큰이 필요함(묶음 없이 토큰만 고칠 때) | [layer-lexicon.md](image/layer-lexicon.md) 색인과 `node scripts/find_tokens.mjs --q "단서,단서"`. 쓰는 법은 [image-brief.md](image/image-brief.md)의 토큰 찾기 절 |
| 합성·전문 이미지·영상 연출 | [lanes.md](image/lanes.md)의 해당 절만 |
| 실제 호출 배선 | [adapters.md](adapters.md) |
| 명시된 MPW 기계 형식 | [contracts.md](contracts.md), GardenRecipe·PromptBundle은 [garden-recipe-compiler.md](garden-recipe-compiler.md). 자연어 초안에 컴파일 형식을 강제하지 않는다 |

절이 적히지 않은 긴 자료는 `--toc`로 제목을 보고 필요한 절만 읽는다. 예시의 숫자·도구·취향은 기본 요구가 아니다.
