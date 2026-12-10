# 유지보수 메모

[README](../README.md)에서 옮겨 온 참고 문서 운용 메모입니다.

## 이미지 문서·검증기 이행

검증기 옵션·종료 코드·진단 코드표는 [production.md](../references/image/production.md) §검증기와 `node scripts/check_prompt.mjs --help`가 소유합니다. 실행 핸드오프 스키마 검사는 `contracts/validate.py`로 별도 수행합니다.

홍보물·글자 중심 포스터의 결정 기준은 [text-structure.md](../references/image/text-structure.md), 사진 결과 사전은 [photo-results.md](../references/image/editorial/photo-results.md)에 있습니다. [예시 모음](../examples/README.md)은 생성 결과가 아닌 텍스트 예시이며, 검증기 통과가 이미지·영상 품질을 증명하지 않습니다.

## 상황별 참고 읽기

MPW는 [SKILL.md](../SKILL.md)에서 요청을 구분하고 필요한 참고 절만 읽도록 안내하는 스킬입니다. 강제 실행 라우터나 모델 토큰 상한은 아니며, 이미 읽은 절의 재호출을 줄이는 것은 작성 모델의 지침 준수에 달려 있습니다. 사용 가능한 번들 목록은 `node scripts/read_refs.mjs --bundles`로 확인합니다.

정적 예산 검사의 바이트·문자 수는 모델 토큰 수나 실제 청구량이 아니며, 사용자 자료·호스트 지침·도구 출력·추론·답변·후속 참조는 별도입니다.
