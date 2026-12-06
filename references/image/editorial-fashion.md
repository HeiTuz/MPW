# 인물 스틸·패션 작성

우선순위: [lanes.md](lanes.md) §레인 게이트 카드 > [compiler.md](compiler.md) §원칙 > 이 파일.

요청한 사람·옷·화면 조건을 유지한다. 원본에 없는 피부결·그레인·로고 제거를 일반 화보에 자동으로 넣지 않는다. 제공된 피사체와 브랜드는 [compiler.md](compiler.md) §제공된 피사체와 브랜드 보존.

## 읽을 자료

필요한 파일만 연다. `editorial/` 전체를 한꺼번에 읽지 않는다.

| 주제 | 파일 |
|---|---|
| 새 인물 이미지의 참조 분기·장르 결정 축·검수 | [editorial/portrait-brief.md](editorial/portrait-brief.md) |
| 인물 시리즈의 비교 변주·프리셋 조합 또는 명시적 랜덤 요청 | [editorial/portrait-variations.md](editorial/portrait-variations.md) |
| 빛·심도·필름·구도·재질 결과 | [editorial/photo-results.md](editorial/photo-results.md) |
| 포즈·소재·조명·시즌 장소 | [editorial/scene-craft.md](editorial/scene-craft.md) |
| 층별 원어 토큰(광학·포즈·의상·레그웨어·스타일·헤어·표정·소품·장면·빛) | [layer-lexicon.md](layer-lexicon.md) |
| 장소·인물 단서와 국적 추론 금지 | [editorial/locality.md](editorial/locality.md) |
| 두 컨셉을 한 컷에서 증명 | [editorial/concept-collision.md](editorial/concept-collision.md) |

실패 처방의 피부 행은 [realism.md](realism.md) §1이 소유한다. 피부 어휘 풀은 [editorial/photo-results.md](editorial/photo-results.md) §재질·마감.

## 인물 스틸 기본

13층 IR 새 이미지(기본 Seedream 5.5·GPT Image)가 아닌 인물 문안은 라벨 칸을 채우지 말고, 결과를 가르는 절만 문장으로 적는다(13층 IR 새 이미지는 [image-brief.md](image-brief.md) §3의 층을 모두 채운 뒤 대상 형식으로 낸다). 사람·옷·소품·자세·배경·빛·시선·마감을 한 화면의 인과로 잇는다. 자세는 균형과 실루엣이 읽히게 쓰고, 방향이 중요하면 뷰어 기준 `camera left`/`camera right`를 쓴다.

새 인물 이미지는 [editorial/portrait-brief.md](editorial/portrait-brief.md)의 인물 설정과 참조 분기를 먼저 적용한다. 인물 설정과 모델 아이덴티티는 [image-brief.md](image-brief.md) §5가 정본이다.

원본 편집이면 새 모공·잔머리·그레인을 끼워 넣지 않는다([compiler.md](compiler.md) §피부·재질). 새로 그리는 실사에서만, 과매끈이 관측됐을 때 [realism.md](realism.md) §1을 본다.

## 노출 수위가 있는 패션 요청

고정 문구를 붙여 넣지 않는다. 요청이 성인 패션의 노출 수위를 실제로 가를 때만 조건을 결과로 적는다.

- 나이는 성인으로 유지하고, 의상은 요청한 가림·원단 농도를 화면에서 증명한다.
- 성적 연출이 요청이 아니면 제시 방식은 옷과 자세의 기능(지지, 균형, 실루엣)으로 쓴다.
- 사용자가 가림·비노출을 명시하면 그 상태를 긍정형으로 반복하고, 원단이 비치면 안 되는 구역을 불투명 결과로 적는다.
- 금지 목록을 한 줄에 모아 붙이지 않는다. 배제 형식은 [surface-contracts.md](surface-contracts.md) §4.

## 시리즈·룩북

동일 셋업의 비교 룩북을 요청했다면 높이·거리·키 위치·흰 밸런스를 고정하는 방식이 유용하다. 장면·시점·빛의 변화를 요청한 시리즈에는 이 셋업이나 한 축 변경을 강제하지 않는다. 요청별 유지·변경 축은 [production.md](production.md) §시리즈 운영을 따른다. 룩북 판독 축은 [editorial/photo-results.md](editorial/photo-results.md) §룩북 감도.

## 점검

- [ ] 요청한 사람·옷·로고가 바뀌지 않았는가
- [ ] 빛·자세·소재가 한 화면에서 모순되지 않는가
- [ ] 국적만으로 피부·얼굴·라인을 정하지 않았는가([editorial/locality.md](editorial/locality.md) §판정)
- [ ] 노출 수위가 있는 요청에만 가림 조건을 결과로 적었는가
- [ ] 룩북이면 옷 전체가 읽히는가
