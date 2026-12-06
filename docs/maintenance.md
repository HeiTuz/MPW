# 유지보수 메모

[README](../README.md)에서 옮겨 온 변경 공지와 참고 문서 라우팅 설명입니다.

## 지원 범위 변경 (2026-11-05)

과거 네 동반 프로젝트의 외부 연동 지원을 종료하고, MPW 자체의 프롬프트·스키마·컴파일러·플러그인 검증을 릴리스 기준으로 정리했습니다. 기존 계약과 핸드오프는 유지합니다. 지원 종료 대상, 유지되는 기능과 수동 진단 경로는 [계약 문서의 지원 범위](../references/contracts.md#지원-범위-2026-11-05)를 확인하세요. 외부 연동을 테스트한 것으로 처리한 변경은 아닙니다.

## 이미지 문서·검증기 이행

이미지 문안은 기본 `native` 프로필로 검사하며, MPW 조립 산출물에는 `--profile assembled`를 명시합니다. 종료 코드와 진단 코드표는 [production.md](../references/image/production.md) §검증기가 소유합니다. 이전 옵션은 별칭 없이 제거되어 `input/flag`로 거절됩니다.

배치 텍스트는 `node scripts/check_prompt.mjs --manifest jobs.jsonl`로 확인합니다. 각 행의 `id`와 `prompt` 또는 `full_prompt`만 읽으며 나머지 옛 메타데이터를 검증하거나 해석하지 않습니다. 실행 핸드오프 스키마 검사는 `contracts/validate.py`로 별도 수행합니다.

홍보물·글자 중심 포스터의 결정 기준은 [text-structure.md](../references/image/text-structure.md), 사진 결과 사전은 [photo-results.md](../references/image/editorial/photo-results.md)에 있습니다. 삭제된 개별 패턴·프리셋 문서의 링크는 새 정본으로 바꿉니다. 예시는 생성 결과가 아닌 텍스트 6종이며 검사 통과가 이미지 품질을 증명하지 않습니다.

## 상황별 참고 읽기

MPW는 `SKILL.md`에서 요청을 구분하고 필요한 참고 절만 읽도록 안내하는 스킬입니다. 강제 실행 라우터나 모델 토큰 상한은 아닙니다.

- 단순 이미지·영상 문안이나 그대로 재출력은 커널만으로 충분하면 바로 작성합니다.
- 새 이미지(대상 미정·Seedream 5.5 기본)는 `seedream-new`·`seedream-portrait`, GPT Image 지정은 `gpt-image-new`·`gpt-image-portrait`, 사진 추출은 `gpt-image-extract`, 그 밖의 엔진 지정은 `image-other-engine`을 읽습니다.
- 이미지 원본 편집은 `seedream-edit`(GPT Image 지정은 `gpt-image-edit`, 도해·슬라이드·UI·만화·로고는 `gpt-image-edit-structured`), 영상은 `video`, 엔진 간 변환은 `image-prompt-conversion`을 사용합니다.
- 슬라이드 덱·참조 역할·캐릭터시트·얼굴 생성·합성 연출·기계 계약 같은 묶음 밖 판단은 `map`으로 읽기 지도를 확인합니다.
- 한 호출의 중복·겹침 참조는 한 번만 출력합니다. 이미 읽은 절의 재호출을 줄이는 것은 작성 모델의 지침 준수에 달려 있습니다.

`scripts/test_context_routing.mjs`는 정적 경로와 UTF-8 바이트 예산을 검사합니다. 바이트·문자 수는 모델 토큰 수나 실제 청구량이 아니며, 사용자 자료·호스트 지침·도구 출력·추론·답변·후속 참조는 별도입니다. 예산 초과 시 내용을 자르지 않고 검사에 실패해 범위를 재검토하게 합니다.
