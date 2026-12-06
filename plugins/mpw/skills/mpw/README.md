<div align="center">

한국어 · [English](README.en.md)

<img src="https://raw.githubusercontent.com/HeiTuz/MPW/main/assets/hero.jpg" alt="MPW — 말을 결과로 컴파일합니다" width="100%">

# MPW

### 이미지·영상 요청을 **실행 가능한 프롬프트로 컴파일합니다.**

“예쁘게 만들어줘”를 구도·조명·매체·보존 조건·엔진 문법이 박힌 제작 지시로 컴파일합니다.

[![Release](https://img.shields.io/github/v/release/HeiTuz/MPW?style=for-the-badge&color=00d8ff&labelColor=0d1117)](https://github.com/HeiTuz/MPW/releases/latest)
[![CI](https://img.shields.io/github/actions/workflow/status/HeiTuz/MPW/ci.yml?branch=main&style=for-the-badge&label=CI&color=00d8ff&labelColor=0d1117)](https://github.com/HeiTuz/MPW/actions)
[![License: MIT](https://img.shields.io/badge/license-MIT-00d8ff?style=for-the-badge&labelColor=0d1117)](LICENSE)
[![Install](https://img.shields.io/badge/install-30초-ffb000?style=for-the-badge&labelColor=0d1117)](#-30초면-붙습니다)

```sh
bunx --package github:HeiTuz/MPW heituzmpw
```

이 명령은 직접 설치하지 않고 플러그인 설치 안내(`mpw@heituz`)를 출력합니다.

</div>

---

## ⚡ 긴 프롬프트보다 중요한 건 바로 쓰는 제작 지시

이미지 생성은 층별 시각 결과로, 편집은 변경점과 보존 경계로, 영상은 주어·동작·카메라·시간 순서로 닫혀야 합니다.
MPW는 요청한 결과와 조건을 보존한 이미지·영상 완성 프롬프트를 만듭니다(코딩·업무·시스템·자동화·리서치·문서 작성 프롬프트는 범위 밖). 단순 문안은 바로 쓰고, GPT Image·Seedream·Soul·Midjourney·Nano Banana·Flux·Seedance·Grok·Genjutsu의 표면·엔진 규칙은 필요한 경우에만 적용합니다. 대상 엔진을 정하지 않아도 자연어 초안을 쓸 수 있으며, 프롬프트 작성만 요청하면 생성 작업을 실행하지 않습니다.

| 그냥 던지면 | MPW를 통과하면 |
|---|---|
| “예쁘게 만들어줘” | 매체·구도·조명·재질·보존 조건이 박힌 장면 단위 제작 지시 |
| “배경만 바꿔줘” | 변경 대상·목표 배경·원본 피사체·로고·빛 정합 보존 계약 |
| “영상으로 만들어줘” | 주어·행동·카메라·시간 순서·소리 조건이 닫힌 샷 지시 |
| “Seedream으로 옮겨줘” | 원문 내용을 유지한 채 대상 엔진 문법·참조 슬롯·파라미터 경계로 변환 |

---

## 🎯 한 줄 요청이 하는 일

### 🎬 이미지와 영상은 보이는 장면으로

형용사는 쌓지 않습니다. 모델이 무엇을 그려야 하는지 장면 단위로 지시합니다.

패션 화보, 브랜드 비주얼, 포스터, 카드뉴스, 제품 사진, 배경 편집, 영상 클립까지 — 구도와 조명, 스타일, 보존해야 할 요소를 한 장면 안에 정리한 제작 지시를 만듭니다.

<img src="https://raw.githubusercontent.com/HeiTuz/MPW/main/assets/variations.jpg" alt="한 문장에서 100장의 서로 다른 자기완결 프롬프트로" width="100%">

한 문장 반복은 아이데이션이 아닙니다. “서브컬처·독립잡지 스타일 레퍼런스 100장”처럼 수량이 큰 요청은 내장 variation compiler가 맡습니다. 구도·시점·조명·팔레트·재질·공간 리듬을 서로 다르게 조합해 자기완결 프롬프트 JSONL을 뽑습니다.

```sh
python3 scripts/compile_image_variations.py --request request.json --count 100 --output variations.jsonl --seed 42
```

`locks`의 `composition`, `camera`, `lighting`, `palette`, `surface`, `rhythm`은 해당 축을 고정합니다. 남은 축만 변주하고, 만들 수 있는 고유 조합보다 큰 수량은 오류로 보고합니다.

> 이 단계는 외부 호출이나 이미지 QC를 실행하지 않습니다. 생성·재개·최종 이미지 수집은 호환 이미지 실행기가 맡습니다.

<br>

### ✂️ 틀린 축만 벱니다

톤만 바꾸고 싶다면 톤만. 구도만 바꾸고 싶다면 구도만.

바꿔야 할 축만 잡아 의도를 보존한 채 정밀하게 수정합니다. 좋았던 부분까지 갈아엎는 재작성은 하지 않습니다.

---

## 💬 짧게 던지는 예시

```text
서울 골목 카페 창가에서 커피잔을 든 인물 화보 프롬프트를 Seedream 5.5용으로 써줘.
이미지 1이 얼굴·체형 마스터 참조야.
```

```text
비 오는 저녁 책상 위 종이배가 바람에 천천히 밀리는 5초 고정 카메라 영상 프롬프트를 써줘.
대사와 배경음악 없이 작성해.
```

```text
이 상품 사진은 그대로 두고 배경만 서울의 새벽 골목으로 바꾸는 이미지 편집 프롬프트 만들어줘.
```

```text
이 GPT Image 프롬프트를 Midjourney V7 문법으로 옮겨줘.
비율과 정확 카피는 그대로 유지해.
```

---

## 🙋 이런 사람이라면 맞습니다

- 이미지·영상 프롬프트를 “예쁜 말 모음”이 아니라 제작 지시로 쓰고 싶은 사람
- 원본 인물·의상·로고를 지키면서 배경이나 조명만 정확히 편집하고 싶은 사람
- GPT Image, Seedream, Soul, Midjourney, Seedance 등 여러 엔진에 맞춰 문법을 옮기고 싶은 사람
- 대량 변형·핸드오프·검증을 스키마와 린터로 일관되게 관리하고 싶은 사람

---

## 🚀 30초면 붙습니다

MPW는 HeiTuz 마켓플레이스의 플러그인 `mpw@heituz`로 설치합니다. 마켓플레이스를 한 번 추가해 두면 앞으로 나오는 HeiTuz 스킬도 같은 곳에서 설치할 수 있습니다.

**Codex**

```sh
codex plugin marketplace add HeiTuz/heituz-plugins
codex plugin add mpw@heituz
```

**Claude Code**

```sh
claude plugin marketplace add HeiTuz/heituz-plugins
claude plugin install mpw@heituz
```

**ChatGPT (워크스페이스)**: 관리자가 Workspace settings → Plugins → Add → Import marketplace에 `https://github.com/HeiTuz/heituz-plugins`를 넣으면 워크스페이스 플러그인 목록에 올라옵니다.

설치한 뒤 새 세션을 열면 적용됩니다. "프롬프트 만들어줘"처럼 요청하면 자동으로 발동하고, 직접 부를 때는 Codex `$mpw:mpw`, Claude Code `/mpw:mpw`, ChatGPT `@mpw`를 씁니다.

업데이트는 `mpw update` 한 줄입니다. 설치된 Codex·Claude Code를 찾아 heituz 마켓플레이스를 새로 고치고 `mpw@heituz`를 최신 버전으로 받은 뒤, 갱신 전후 버전을 보여 줍니다. 한쪽만 갱신하려면 `--codex`나 `--claude`를, 실행할 명령만 보려면 `--dry-run`을 붙입니다. 설치된 버전은 `mpw version`으로 확인합니다.

```sh
npm install -g --allow-git=all github:HeiTuz/MPW   # mpw 명령 설치 (한 번만)
mpw update
```

npm 12부터는 GitHub에서 받는 설치를 기본으로 막으므로 `--allow-git=all`이 필요합니다. 전역 설치 없이 `bunx --package github:HeiTuz/MPW mpw update`로 실행해도 됩니다. `mpw` 명령이 하는 일은 호스트별로 아래 두 줄을 실행하는 것과 같습니다.

```sh
codex plugin marketplace upgrade heituz && codex plugin add mpw@heituz
claude plugin marketplace update heituz && claude plugin update mpw@heituz
```

<details>
<summary><b>다른 에이전트 · 스킬 폴더로 직접 설치</b></summary>

<br>

플러그인을 지원하지 않는 에이전트에는 같은 스킬 payload를 원하는 폴더로 복사할 수 있습니다.

```sh
bunx --package github:HeiTuz/MPW heituzmpw -- --dest /custom/skills/MPW
```

재설치는 `--force`, 조용한 설치는 `--quiet`입니다. 소스 체크아웃에서는 `node scripts/install.mjs --dest <path>`, 플러그인 폴더 자체는 `node scripts/build_plugin.mjs --out <dir>`로 만듭니다.

</details>

<details>
<summary><b>2.x에서 옮겨오기</b></summary>

<br>

3.0.0부터 호스트별 스킬 설치(`--target claude|codex|gpt|hermes|all`)와 Hermes·Grok Bot의 기존 설치 지원이 없어졌습니다. `--target`은 경고만 남기고 무시됩니다. 플러그인을 설치한 뒤 예전 설치본(`~/.codex/skills/MPW`, `~/.claude/skills/MPW`, `~/.hermes/skills/prompt-writing/MPW`)을 지우세요. 둘 다 있으면 MPW가 두 번 보입니다.

</details>

이미지 생성까지 필요하면 [HeiTuz 앱](https://github.com/HeiTuz/heituz-app)을 함께 쓰세요. MPW가 쓴 프롬프트를 Grok Imagine·GPT Image·fal 노드에서 바로 실행합니다.

---

## 📚 더 알아보기

- [작성 모델 평가](docs/evaluation.md): 언어 결정과 재현성, 행동 평가 사례, `run_live_eval.mjs`와 응답 검사기
- [유지보수 메모](docs/maintenance.md): 지원 범위 변경(2026-11-05), 이미지 검증기 이행, 상황별 참고 읽기
- [Grok Bot 텍스트 전달](docs/grok-bot.md): `export_grok_bot.mjs` 수동 전달용 내보내기와 수동 검증 체크리스트
- [계약 문서](references/contracts.md), [런타임 어댑터](references/adapters.md)

---

<div align="center">

## 프롬프트의 가치는 결과로 증명됩니다

그럴듯한 문장만 남기는 프롬프트는 실패입니다.

### 실행할 수 있는 지시 · 확인할 수 있는 결과 · 완료를 증명하는 근거

**MPW는 AI의 답변을 작업 결과로 바꿉니다.**

<br>

```sh
bunx --package github:HeiTuz/MPW heituzmpw
```

<br>

MIT License · [HeiTuz](https://github.com/HeiTuz)

</div>
