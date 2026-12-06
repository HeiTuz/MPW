# Google Gemini Omni Flash · Veo 3.1 — 영상 프롬프트

`Gemini Omni` / `Google Omni` / `구글 옴니`(`gemini_omni_flash_1_1`·`gemini_omni_flash_1_2`) 또는 `Veo` / `Veo 3.1`(`veo3_1`·`veo3_1_lite`)이 지정되고 산출물이 영상일 때 읽는다. 대상이 정해지지 않았으면 기본 영상 경로([lanes.md](lanes.md) §영상 공통 규칙)를 따른다. 실행·참조 업로드는 [../adapters.md](../adapters.md)의 현재 실행 어댑터 소관이다.

## 게이트 카드

| 항목 | 규칙 |
|---|---|
| 네거티브 | Higgsfield `veo3_1`·`gemini_omni_flash_*`에는 `negative_prompt` 필드가 없다([model-routing.md](model-routing.md) §3). 본문에 원하는 상태를 쓰고 Midjourney `--no` 스택은 쓰지 않는다. 직접 API의 별도 네거티브 입력란만 명사 나열을 쓴다([surface-evidence.md](surface-evidence.md) §7) |
| 비율·길이 | `aspect_ratios`와 `duration`은 호출 파라미터로 넘기고 본문에 `--ar`이나 `AR x:y`를 붙이지 않는다 |
| 참조 표기 | 첨부한 이미지·영상·오디오의 역할을 자연어 영어 문장으로 직접 연결한다. Grok `<IMAGE_0>`/`<AUDIO_0>`·Dreamina `@Image 1`/`@Video 1`·로컬 경로 금지 |
| 금지 보일러플레이트 | 정지 이미지용 `Ultra-realistic 8K`, `real pores on the skin`, `## Identity Reference`, `## Finish`, `frozen pose`를 넣지 않는다 |

---

## 모델과 표면 경계

- **Higgsfield 런타임 ID (2026-11-25 전수 목록 확인):** `gemini_omni` 구형 ID는 목록에서 사라졌고 후속 `gemini_omni_flash_1_1`·`gemini_omni_flash_1_2`가 활성 목록에 있다([model-routing.md](model-routing.md) §2·§5). Veo 계열은 `veo3_1`(`quality: basic/high/ultra`, `variant: veo-3-1-preview/veo-3-1-fast`, `duration: 4/6/8`)과 `veo3_1_lite`(`duration: 4/6/8`, `generate_audio: false` 지원)가 있다.
- **직접 API와 래퍼를 섞지 않는다.** Higgsfield 래퍼 필드(`variant`, `image_references`, `video_references`, `audio_references`, `start_image`, `end_image`)와 Google Cloud/Vertex 직접 API 필드를 서로 임의로 복사하지 않는다. 실제 입력 상한·비율·미디어 롤은 현재 모델 상세 조회로 확인한다.

---

## 1. Gemini Omni Flash — 다중 참조 · 연속 블록 영상

멀티모달 참조(`image_references`·`video_references`·`audio_references`)로 스타일·캐릭터·제품·배경 일관성을 유지하는 클립에 쓴다.

### 참조 역할 분리

- 첨부된 참조마다 **한 가지 고정 역할**을 영어 자연어로 짚는다(예: `Use the attached style-key illustration solely for the painterly cel-shaded palette and crisp ink linework; use the character sheet image solely for the courier's facial identity and yellow raincoat; keep the attached background plate locked as the alley layout.`).
- 여러 참조가 한 클립에 들어갈 때는 어느 이미지가 화풍(style key)이고 어느 이미지가 인물·사물·공간인지 겹치지 않게 나눈다.

### 연속 블록·해설 클립 규칙

- **유니버설 스타일 키 유지:** 여러 10초 블록을 이어 붙이는 해설·스토리 영상에서는 모든 블록 클립 호출에 동일한 스타일 키 이미지를 연결하되, 프롬프트 본문은 **정지 외형을 처음부터 되풀이하지 않고** 그 블록에서 일어나는 동작·카메라 이동·무대 전환만 서술한다.
- **오디오 경계:** 별도 외부 내레이션(TTS/성우)을 얹는 해설 블록이거나 `generate_audio: false` 설정일 때는 **대사·내레이션·배경음·효과음을 요구하지 말고** `Silent visual motion, with no spoken dialogue, narration, or background music.`처럼 무음 시각 연출로 비워 둔다.

### 예시 — Gemini Omni Flash 다중 참조 무음 블록 클립

```text
Continuous motion clip anchored to the attached style-key frame for the muted gouache color palette and clean shadow shapes, using the attached character sheet solely for the courier's appearance and yellow canvas satchel. Starting from the arched stone courtyard, the courier steps onto a wooden bicycle, pushes off along the damp cobblestones from left to right, and leans smoothly into the archway turn as dust motes drift across the sunlight shaft. Smooth low dolly tracking camera gliding parallel at wheel height with gentle parallax on the stone columns. Silent visual motion only, with no spoken dialogue, voiceover, sound effects, or background music.
```

---

## 2. Veo 3.1 — 시네마틱 · 콜론 대사 문법

T2V·I2V·시작/끝 프레임 지정(`veo3_1`·`veo3_1_lite`)에서 물리 감각과 음향·대사가 붙은 단일 씬 클립에 쓴다([surface-evidence.md](surface-evidence.md) §7).

### 작성 규칙

- **프롬프트 본문은 영어:** Veo 3.1 공식 가이드는 프롬프트 언어를 영어로 두되, 발화 언어는 별도로 지정할 수 있다. 한국어 대사가 필요해도 장면·동작·카메라·조명 지시는 영어로 쓰고 대사 원문만 한국어로 둔다.
- **대사는 콜론(:) 뒤 무따옴표:** 화면 안에 자막·글자가 잘못 박히는 현상을 막기 위해 대사는 **큰따옴표/작은따옴표 없이 콜론 뒤**에 쓴다(예: `Speaking in Korean, the barista says: 오늘 날씨가 정말 포근하네요.`).
- **길이와 비트:** `duration`은 열거값(`4`·`6`·`8`초)에 맞춘다. 한 클립에 여러 별개 씬을 우겨넣지 말고 **한 장소·한 핵심 행동의 연속 컷**으로 설계한다.
- **I2V / 시작·끝 프레임:** 시작 프레임(`start_image`)이 붙은 클립은 이미 보이는 배경·의상·얼굴 세부를 길게 다시 묘사하지 않고 변화와 카메라 움직임만 쓴다.

### 예시 — Veo 3.1 6초 한국어 대사 포함 시네마틱 클립

```text
Medium close-up shot inside a quiet neighborhood espresso bar in warm morning window light, 50mm lens with shallow depth of field. As soft steam curls from a ceramic cup on the oak counter, the barista looks warmly toward the camera, wipes the rim gently with a linen cloth, and gestures slightly toward the cup while speaking calmly in Korean: 오늘 원두는 산미가 부드러워서 첫 모금이 특히 편해요. Subtle handheld micro-movement staying steady at counter eye level, realistic bar acoustics with the soft hiss of espresso steam behind clear Korean speech, no background music and no on-screen captions.
```
