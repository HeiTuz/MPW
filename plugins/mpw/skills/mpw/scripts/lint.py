#!/usr/bin/env python3
"""MPW self-lint.

Checks the skill's own hardlines against its files:
- every measured-length label — "(N바이트 실측)" / "실측: N바이트" / "N바이트 실측" / bare "(…, N바이트)"
  — matches the adjacent ```text block's body length across ALL core files.
  Labels count trimmed example bodies in UTF-8 bytes. The prompt checker
  measures untrimmed input after removing a leading BOM. A label in the old
  character unit ("N자 실측") fails: the unit is bytes (surfaces.md §0-1).
  Labels bind to the nearest ```text fence before or after within BIND_WINDOW
  chars; far references (checklist/table mentions) must match some block in the
  same file.
- every ```text example block is <= 2000 chars (all core files; image-brief.md, portrait-variations.md, engine-levers.md and examples/*.prompt.txt are <= 10000 UTF-8 bytes)
- no approximate labels (`약 N자`, `약 N바이트`)
- YAML frontmatter parses and carries version + dated model/role review stamps (rejects future dates; re-verify after 6 calendar months)
- canonical inline `(YYYY-MM 실측...)` measurement stamps are current, non-future, and used across all repository-owned Markdown
- no Cyrillic/Greek lookalike letters
- canonical rules defined exactly once (gate necessity test, non-inferable slot list)
- package.json version matches SKILL.md frontmatter version
- agents/plugin/SKILL.md body (after its host-integration block) is byte-identical to SKILL.md body
- runtime/model names and operator-specific address stay out of core prompt files except image/video engine names
- documentation scan for labels, example caps, approximate lengths, lookalikes, and I0
  covers SKILL.md plus every references/** Markdown file; FILES is the required-existence list
- I21 compares validator area/name codes with the production.md code table in both directions
- I22 hashes published tokens against a retired-name set (hashes filled at integration)
- directories published wholesale by the package.json `files` manifest carry canon only:
  backup/duplicate artifacts (*.bak, *.bak-<suffix>, *.orig, *.rej, *.save, *~) fail instead
  of shipping a second stale copy of a canonical file

Exit 0 on pass, 1 on any failure. No dependencies beyond PyYAML (optional:
falls back to a minimal frontmatter parse when PyYAML is missing).
"""
import calendar, hashlib, json, operator, os, re, sys, unicodedata, pathlib
from datetime import date, timedelta
from urllib.parse import unquote

ROOT = pathlib.Path(__file__).absolute().parent.parent
FILES = [
    "SKILL.md",
    "references/templates/common.md",
    "references/adapters.md",
    "references/image/surfaces.md",
    "references/image/surface-contracts.md",
    "references/image/image-brief.md",
    "references/image/model-routing.md",
    "references/image/compiler.md",
    "references/image/text-structure.md",
    "references/image/production.md",
    "references/image/editorial-fashion.md",
    "references/image/editorial/photo-results.md",
    "references/image/observed-examples.md",
]
VALIDATOR = ROOT / "scripts" / "check_prompt.mjs"
PRODUCTION = "references/image/production.md"
# 라벨 3+1포맷: "N바이트 실측"(괄호형 포함) / "실측: N바이트" / bare "(…, N바이트)" — "블록당 N바이트"(규칙 문구)와
# "1~2000바이트)" 범위 표기는 제외. bare 포맷은 실길이 라벨만 대상(N >= 50).
LABEL_PATTERNS = [r"(?<!블록당 )(?<!\d)(\d+)바이트 실측", r"실측:\s*(\d+)바이트", r"(?<![~〜-])(?<!\d)(\d+)바이트\)"]
LABEL_COMPILED = tuple(re.compile(p) for p in LABEL_PATTERNS)
LABEL_CHECKS = tuple(zip(("바이트 실측", "실측:", "바이트)"), LABEL_COMPILED))
# 옛 글자 단위 라벨. 단위가 바이트로 바뀌었으니 남아 있으면 오류다("제3자" 같은 비라벨과 범위 표기는 제외).
LEGACY_LABEL_PATTERNS = [r"(?<!블록당 )(?<!\d)(\d+)자 실측", r"실측:\s*(\d+)자", r"(?<!제)(?<![~〜-])(?<!\d)(\d+)자\)"]
LEGACY_LABEL_COMPILED = tuple(re.compile(p) for p in LEGACY_LABEL_PATTERNS)
LEGACY_LABEL_CHECKS = tuple(zip(("자 실측", "실측:", "자)"), LEGACY_LABEL_COMPILED))
TEXT_BLOCK_RE = re.compile(r"```text\n(.*?)```", re.S)
APPROX_LABEL_RE = re.compile(r"약 [\d,]+(?:자|바이트)")
EVIDENCE_PIPE_RE = re.compile(r"(?<!\\)\|")
MEASUREMENT_NEAR_MISS_RE = re.compile(r"실측[^\n]{0,12}\d{4}-\d{2}|\d{4}-\d{2}[^\n]{0,12}실측")
UNIVERSAL_2000_COMPILED = tuple(
    re.compile(p, re.I)
    for p in (
        r"(?:모든|전부|각|항상|언제나|무조건|일괄)\s*(?:프롬프트|출력|블록)[^\n.]{0,80}2000\s*자",
        r"2000\s*자[^\n.]{0,80}(?:모든|전부|각|항상|언제나|무조건|일괄)\s*(?:프롬프트|출력|블록)",
        r"전역\s*2000\s*자(?![^\n.]{0,24}(?:없|아닌|아님|않))",
        r"(?:표면|채널|엔진)[^\n.]{0,20}(?:무관|상관없)[^\n.]{0,40}2000\s*자",
        r"(?:프롬프트|출력|블록)[^\n.]{0,20}(?:항상|언제나|무조건|일괄)[^\n.]{0,60}2000\s*자",
    )
)
S2_TOKEN_RE = re.compile(r"(?<![A-Za-z0-9_])S2(?![A-Za-z0-9_])", re.I)
S2_CONCRETE_VALUE_RE = re.compile(
    r"(?:"
    r"`*(?:resolution|해상도)`*(?:은|는|을|를)?[ \t]*(?::|=)?[ \t\r\n]*"
    r"`*(?:\d+(?:\.\d+)?k|low|medium|high|basic|최상단|중간[ \t]*티어)`*"
    r"|"
    r"`*(?:quality|품질)`*(?:은|는|을|를)?[ \t]*(?::|=)?[ \t\r\n]*"
    r"`*(?:low|medium|high|basic|최상단|중간[ \t]*티어)`*"
    r")",
    re.I,
)
S2_CLAUSE_BOUNDARY_RE = re.compile(r"[.!?。|;；—·]")
S2_S13_RE = re.compile(r"(?<![A-Za-z0-9_])S[13](?![A-Za-z0-9_])", re.I)
S2_S1_RE = re.compile(r"(?<![A-Za-z0-9_])S1(?![A-Za-z0-9_])", re.I)
S2_REVERSE_BREAK_RE = re.compile(r"[.!?。]|—")
S2_LABEL_TAIL_RE = re.compile(
    r"(?:는|면|에서|에서는)?(?:[ \t]*(?:플랫폼|파라미터|platform))?[ \t]*[:：][ \t]*",
    re.I,
)
KEY_FILL_RATIO_RE = re.compile(r"\bkey\s*:\s*fill\s+(\d+)\s*:\s*(\d+)\b", re.I)
KEY_FILL_FAST_RE = re.compile(r"key\s*:\s*fill", re.I)
LOOKALIKE_PRE_RE = re.compile(
    r"[\u0370-\u052f\u1c80-\u1c8f\u1d26-\u1d78\u1f00-\u1fff\ua640-\ua69f\uab65\U0001e030-\U0001e06f]"
)
FRONTMATTER_RE = re.compile(r"---\n(.*?)\n---\n", re.S)
FRONTMATTER_STRIP_RE = re.compile(r"---\n.*?\n---\n", re.S)
VERSION_DIGITS_RE = re.compile(r"\d\.\d\.\d")
YYYY_MM_DD_RE = re.compile(r"\d{4}-\d{2}-\d{2}")
ROSTER_SNAPSHOT_RE = re.compile(r"<!--\s*roster-snapshot:\s*(\d{4}-\d{2}-\d{2})\s*-->")
GATE_CARD_RE = re.compile(r"^## 게이트 카드\s*$\n(.*?)(?=^## |\Z)", re.M | re.S)
BANNED_MJ_FLAGS_RE = re.compile(r"const BANNED_MJ_FLAGS = \[([^\]]*)\];")
MJ_DOC_FLAG_RE = re.compile(r"`--([a-z][a-z0-9-]*)\b", re.I)
MJ_CODE_FLAG_RE = re.compile(r'"([a-z][a-z0-9-]*)"', re.I)
HOST_SURFACE_LINE_RE = re.compile(r"^  host_surface:\s*[^\n]+", re.M)
OVERLAY_H1_RE = re.compile(r"^(\n?)# MPW — 디스패치 커널 \([^)\n]+ 표면\)\n\n")
OVERLAY_BLOCK_RE = re.compile(r"^(\n?# MPW — 디스패치 커널\n\n)> \*\*호스트 통합 —.*?\n\n", re.S)
OVERLAY_HOST_SURFACE_RE = re.compile(r"^  host_surface:\s*([^\n#]+)", re.M)
OVERLAY_CANONICAL_SOURCE_RE = re.compile(r"^  canonical_source:\s*[\"']?([^\n\"']+)", re.M)
VALIDATOR_HEADING_RE = re.compile(r"^## 검증기 코드\s*$", re.M)
NEXT_H2_RE = re.compile(r"^## ", re.M)
IMAGE_SUFFIXES = frozenset({".jpg", ".jpeg", ".png", ".gif", ".webp", ".ico"})
SEED_NO_INHERIT_PATTERN = r"상속(하지|시키지|\s*금지)"
SEED_ENGINE_CUES = {
    "references/image/seedream-5-pro.md": (
        ("direct surface", re.compile(r"ModelArk direct", re.S)),
        ("wrapper id kept separate", re.compile(r"seedream_v5_pro.{0,40}별도", re.S)),
    ),
    "references/image/seedance-2.md": (
        ("direct surface", re.compile(r"ModelArk direct", re.S)),
        ("wrapper id kept separate", re.compile(r"seedance_2_0.{0,80}별도", re.S)),
        ("2.5 is not an alias", re.compile(r"2\.5.{0,20}별칭이 아니", re.S)),
        ("no inheritance", re.compile(SEED_NO_INHERIT_PATTERN, re.S)),
        ("real-face reference boundary", re.compile(r"실제 인물 얼굴", re.S)),
    ),
    "references/image/seedance-2-5.md": (
        ("web surface", re.compile(r"Dreamina", re.S)),
        ("not a ModelArk contract", re.compile(r"ModelArk", re.S)),
        ("no inheritance", re.compile(SEED_NO_INHERIT_PATTERN, re.S)),
        ("wrapper boundary", re.compile(r"Higgsfield", re.S)),
    ),
    "references/image/lanes.md": (
        ("Seedance 2.0 pointer", re.compile(r"\(seedance-2\.md\)", re.S)),
        ("no inheritance", re.compile(SEED_NO_INHERIT_PATTERN, re.S)),
    ),
    "references/image/surface-evidence.md": (
        ("Dreamina 2.5 evidence row", re.compile(r"Dreamina 웹 Seedance 2\.5", re.S)),
        ("2.5 ModelArk unverified row", re.compile(r"Seedance 2\.5 ModelArk", re.S)),
        ("no inheritance", re.compile(SEED_NO_INHERIT_PATTERN, re.S)),
    ),
}
STAMP_FUTURE_SKEW_DAYS = 1  # author-local vs CI-UTC date skew
STAMP_WARN_DAYS = 30  # warn (stderr, exit 0) this many days before a stamp starts failing
TODAY_ENV = "MPW_LINT_TODAY"  # YYYY-MM-DD; lets tests and CI previews fix the clock
BARE_PATTERN_MIN = 50
BIND_WINDOW = 200  # 라벨-코드블록 펜스 간 인접 판정 거리(문자)
MEASUREMENT_STAMP_PATTERN = re.compile(r"\((\d{4})-(\d{2}) 실측[^)\n]*\)")
VERIFICATION_STAMP_PATTERN = re.compile(
    r"\((\d{4})-(\d{2})(?:-\d{2})?[^)\n]*?(?:확인|대조|검증)[^)\n]*\)"
)
STAMP_DATE_PATTERN = re.compile(r"(\d{4})-(\d{2})(?:-(\d{2}))?")
VALIDATOR_CODE_AREAS = ("input", "length", "copy", "syntax", "phrasing", "portrait", "coherence", "token", "manifest")
VALIDATOR_CODE_RE = re.compile(
    rf"(?:`|['\"])((?:{'|'.join(VALIDATOR_CODE_AREAS)})/[a-z0-9-]+)(?:`|['\"])"
)
HARNESS_CODES = frozenset({
    "harness/empty-cases",
    "harness/unregistered-fixture",
    "harness/uncovered-code",
    "harness/self-check",
})
# Lead fills 16-hex prefixes at integration. Plain retired names stay in scratchpad/handoff only.
RETIRED_NAME_HASHES = frozenset({
    "dad117306c830476",
    "85f46a2c90325b9b",
    "9023cfc3635b10c1",
    "50b8d76060fea43b",
    "5ad71c3fe3118ff8",
    "6cffa1bd7c4f72b2",
    "9f092397e9d96873",
    "8cc52660d89e45a2",
    "18908c310358f68d",
    "ad46c9aff5cbcc2b",
    "5a503ebc075e4123",
    "9a8dc2fd757fa9fd",
    "918f3b6e4f45a1ad",
    "411cd411e4576ea4",
    "f6b0e40ec18ac97b",
    "11aa175aa9517f22",
    "88fce2d5c4debcca",
    "2c3cfae82612d90f",
    "400f4ed05eead032",
    "b146f3649b5fbd5a",
    "6738375dd65b5deb",
    "e6dbb7e9242f6da0",
    "4ac6e296c1a70572",
    "06cd8c0878d46731",
})
TOKEN_RE = re.compile(r"[0-9A-Za-z가-힣_-]{2,}")
TOKEN_LOWER_RE = re.compile(r"[0-9a-z가-힣_-]{2,}")
TOKEN_ASCII_LOWER_RE = re.compile(r"[0-9a-z_-]{2,}", re.ASCII)
ENUM_COUNT_RE = re.compile(r"`?(ar|size|quality)`?\s*\d+종")
CODE_FAMILY_RE = re.compile(
    r"(?<![A-Za-z0-9])(?:C(?:1[0-2]|[1-9])|P(?:1[0-2]|[1-9])|TP(?:1[0-7]|[1-9])|L[1-9])(?![A-Za-z0-9])"
)
CODE_FAMILY_SCAN_RE = re.compile(r"(?:C(?:1[0-2]|[1-9])|P(?:1[0-2]|[1-9])|TP(?:1[0-7]|[1-9])|L[1-9])")
SOUL_LAYER_ALLOW = re.compile(r"(?<![A-Za-z0-9])L[1-4](?![A-Za-z0-9])")
# Look cards and the layer lexicon name real camera models whose number tail looks like a catalog id (DSC-P10, DMX-C1).
PRODUCT_MODEL_SCOPES = ("references/image/looks/", "references/image/lexicon/")
PRODUCT_MODEL_TAIL = re.compile(r"[A-Za-z0-9]-$")
NAMED_ANCHORS = {
    "references/image/compiler.md": (
        "# 이미지 프롬프트 조립 원칙",
        "## 적용 범위",
        "## 원칙",
        "### 결과로 쓴다",
        "### 필요한 수치만",
        "### 제공된 피사체와 브랜드 보존",
        "### 정확 카피",
        "### 후속 조판 경계",
        "### 피부·재질",
        "### 스타일은 화면 결과로",
        "### 독립 컷은 따로",
        "### 제외 조건의 형식",
        "### 실행 메타는 본문 밖",
        "## 조립 프롬프트 검사",
        "## 읽을 자료",
    ),
    "references/image/text-structure.md": (
        "## 먼저 가를 것",
        "## 산출물별 고정 요소",
        "## 이미지 안의 글자",
        "## 글자와 이미지의 관계",
        "## 판독 대상과 반복 텍스처",
        "## 시리즈·덱 일관성",
        "## 무드·스타일 단어",
        "## 점검",
    ),
    "references/image/editorial-fashion.md": (
        "## 읽을 자료",
        "## 인물 스틸 기본",
        "## 노출 수위가 있는 패션 요청",
        "## 시리즈·룩북",
        "## 점검",
    ),
    "references/image/editorial/photo-results.md": (
        "## 심도·원근",
        "## 빛",
        "## 색",
        "## 필름·매체 결과",
        "### 필름 스톡 결과",
        "### 노출·기법 결과",
        "### 감성 묶음",
        "## 구도",
        "## 재질·마감",
        "## 장르 조합",
        "## 룩북 감도",
        "## 실패 축의 결과형 재서술",
        "## 표기 언어",
    ),
    "references/image/editorial/locality.md": ("## 로컬리티 매트릭스", "## 판정"),
    "references/image/editorial/scene-craft.md": (
        "## 포즈·시선",
        "## 소재·질감",
        "## 조명 레시피",
        "## 시즌·로케이션 무드",
    ),
    "references/image/editorial/concept-collision.md": (
        "## 컨셉 충돌 문법",
        "### 조명·구도 양자택일",
        "### 제어구 보존",
        "### 문화 앵커 자격",
        "### 글로우 적층 제한",
        "## 예시",
    ),
    "references/image/production.md": (
        "## 적용 범위",
        "## 인계 경로",
        "## 시리즈 운영",
        "## 검증기",
        "## 검증기 코드",
    ),
}
OWNED_EXCLUDED_DIRS = frozenset({"node_modules", "docs-internal", "__pycache__", "build"})
REVIEW_STAMP_FIELDS = ("model_claims_reviewed_at",)
LINK_PATTERN = re.compile(r"(?<!!)\[[^\]]*\]\(([^\n)]+)\)")
PLAIN_PATH_PATTERN = re.compile(
    r"(?<![\w/{*/])((?:\.\.?/)*(?:(?:[A-Za-z0-9_-]+/)+)?[A-Za-z0-9_-]+\.(?:md|py))(?![\w/}*])"
)
RUNTIME_NAME_PATTERNS = (
    r"\bHermes\b", r"\bClaude\b", r"\bCodex\b", r"\bGJC\b",
    r"\bSol\b", r"\bTerra\b", r"\bLuna\b", r"\bOpus\b", r"\bSonnet\b",
    r"\bBoss\b", r"(?:이|해당|우리) 사용자(?:의)?\s+(?:기본|선호|설정|취향)",
    r"\bimage_generate\b",
)
RUNTIME_NAME_CHECKS = tuple(
    (needle, re.compile(pat))
    for needle, pat in zip(
        ("Hermes", "Claude", "Codex", "GJC", "Sol", "Terra", "Luna", "Opus", "Sonnet", "Boss", " 사용자", "image_generate"),
        RUNTIME_NAME_PATTERNS,
    )
)
RUNTIME_NAME_FAST_RE = re.compile(
    r"Hermes|Claude|Codex|GJC|Sol|Terra|Luna|Opus|Sonnet|Boss| 사용자|image_generate"
)


def read_cached_text(path, rel, text_cache=None):
    if text_cache is not None and rel in text_cache:
        return text_cache[rel]
    text = path.read_text(encoding="utf-8")
    if text_cache is not None:
        text_cache[rel] = text
    return text


def core_runtime_name_files(root):
    """SKILL plus references top-level (except adapters) and the template/image trees."""
    names = ["SKILL.md"]
    refs = root / "references"
    if refs.is_dir():
        for path in sorted(refs.glob("*.md")):
            rel = path.relative_to(root).as_posix()
            if rel != "references/adapters.md":
                names.append(rel)
        for sub in ("templates", "image"):
            folder = refs / sub
            if folder.is_dir():
                names.extend(
                    path.relative_to(root).as_posix()
                    for path in sorted(folder.rglob("*.md"))
                )
    return tuple(dict.fromkeys(names))


CORE_RUNTIME_NAME_FILES = core_runtime_name_files(ROOT)
# External/conceptual filenames used as examples, not package pointers. A resolved
# path or removed mention makes its entry stale and therefore fails.
PLAIN_PATH_WHITELIST = {
    # Generated export artifact, deliberately absent from the canonical tree.
    ("docs/grok-bot.md", "HANDOFF.md"),
    ("references/adapters.md", "HANDOFF.md"),
}
# These operational references are deliberately not dispatched from the compact
# SKILL.md kernel. Keep exceptions explicit: a deleted or newly reachable file
# must not silently remain here.
# 고아 레퍼런스 화이트리스트 — 도달 불가능하지만 공개 문서 목적인 파일들만 기록.
# 현재 비어있음: 모든 문서가 도달 가능해야 함(장기 미사용은 git 청소 대상).
ORPHAN_REFERENCE_WHITELIST = set()


def fail(msgs):
    for m in msgs: print("FAIL", m)
    sys.exit(1)


def measured_len(body):
    """트림된 본문 코드포인트 수. 2000자 예시 상한(check_example_lengths)이 쓴다."""
    return len(body.strip())


def measured_bytes(body):
    """트림된 본문 UTF-8 바이트 수 — 실측 라벨의 단위(check_prompt.mjs의 bytes와 같은 단위)."""
    return len(body.strip().encode("utf-8"))


def line_of(s, pos):
    return s.count("\n", 0, pos) + 1


def six_months_before(today):
    """오늘 기준 6 calendar months 전의 같은 날(없는 날짜는 월말)."""
    month_index = today.year * 12 + today.month - 1 - 6
    year, month_zero_based = divmod(month_index, 12)
    month = month_zero_based + 1
    return date(year, month, min(today.day, calendar.monthrange(year, month)[1]))


def lint_today():
    """Today, or the YYYY-MM-DD in MPW_LINT_TODAY (an invalid value exits with one line)."""
    override = os.environ.get(TODAY_ENV)
    try:
        return date.fromisoformat(override) if override else date.today()
    except ValueError:
        raise SystemExit(f"{TODAY_ENV}={override!r} is not a YYYY-MM-DD date")


def month_stamp_expiry(year, month):
    """First day a (YYYY-MM) stamp fails: the 1st of the 7th month after it."""
    index = year * 12 + month - 1 + 7
    return date(index // 12, index % 12 + 1, 1)


def review_stamp_expiry(reviewed_at):
    """First day a YYYY-MM-DD review stamp fails the six_months_before cutoff."""
    day = reviewed_at + timedelta(days=1)
    while six_months_before(day) <= reviewed_at:
        day += timedelta(days=1)
    return day


def warn_expiring(warnings, where, stamp, expiry, today):
    """Record a warning when a still-valid stamp fails within STAMP_WARN_DAYS."""
    if warnings is not None and today >= expiry - timedelta(days=STAMP_WARN_DAYS):
        warnings.append(f"{where}: {stamp} expires {expiry.isoformat()} ({(expiry - today).days}d left) — re-verify")


def parse_frontmatter(fm, use_yaml=True):
    """Parse frontmatter consistently with and without optional PyYAML."""
    if use_yaml:
        try:
            import yaml
        except ImportError:
            pass
        else:
            parsed = yaml.safe_load(fm) or {}
            metadata = parsed.get("metadata") or {}
            return parsed.get("version", metadata.get("version")), {
                field: value.isoformat() if isinstance(value, date) else value
                for field, value in metadata.items()
            }

    vm = re.search(r"^version:\s*([^\n]+)", fm, re.M)
    version = vm.group(1).strip().strip("\"'") if vm else None
    metadata = {}
    # metadata 블록: 들여쓴 항목 + 빈 줄 + 주석 줄까지 포함, 다음 최상위 키에서 종료 (PyYAML과 동일 범위)
    block = re.search(r"^metadata:\s*\n((?:^(?: {2}.*|[ \t]*(?:#.*)?)(?:\n|$))*)", fm, re.M)
    if block:
        for field in (*REVIEW_STAMP_FIELDS, "platform_roster_reviewed_at", "version"):
            stamp = re.search(rf"^ {{2}}{field}:\s*(?:\"([^\"\n]*)\"|'([^'\n]*)'|([^#\n]*))", block.group(1), re.M)
            if stamp:
                value = next(g for g in stamp.groups() if g is not None).strip()
                if value:
                    metadata[field] = value
    return version or metadata.get("version"), metadata


def skill_body(text, overlay=False):
    """Body after frontmatter and the H1; the overlay also drops its leading host-integration blockquote."""
    m = FRONTMATTER_STRIP_RE.match(text)
    body = text[m.end():] if m else text
    lines = body.split("\n")
    while lines and not lines[0].startswith("# "):
        lines.pop(0)
    if lines:
        lines.pop(0)
    if overlay:
        while lines and (not lines[0].strip() or lines[0].startswith(">")):
            lines.pop(0)
    return "\n".join(lines).strip()


def check_version_digits(version, errors):
    # Each of the three version fields is one digit (0-9); a patch of 9 rolls the middle field (4.1.9 -> 4.2.0).
    if version and not VERSION_DIGITS_RE.fullmatch(str(version)):
        errors.append(
            f"version {version}: each of the three fields must be one digit 0-9; roll 9 to the next field (e.g. 4.1.9 -> 4.2.0, never 4.1.10)"
        )


def check_plugin_skill_sync(root, errors, *, text_cache=None):
    """The plugin overlay carries the canonical SKILL.md body verbatim; only its host block differs."""
    canonical = root / "SKILL.md"
    overlay = root / "agents" / "plugin" / "SKILL.md"
    if not overlay.is_file():
        errors.append("agents/plugin/SKILL.md: missing plugin overlay")
        return
    a = skill_body(read_cached_text(canonical, "SKILL.md", text_cache))
    b = skill_body(read_cached_text(overlay, "agents/plugin/SKILL.md", text_cache), overlay=True)
    if a != b:
        a_lines, b_lines = a.split("\n"), b.split("\n")
        first = next((i for i, (x, y) in enumerate(zip(a_lines, b_lines)) if x != y), min(len(a_lines), len(b_lines)))
        errors.append(
            f"agents/plugin/SKILL.md: body diverges from SKILL.md at body line {first + 1} — resync the overlay after editing the kernel"
        )


def check_review_stamps(metadata, errors, today, warnings=None):
    cutoff = six_months_before(today)
    for field in REVIEW_STAMP_FIELDS:
        value = metadata.get(field)
        if isinstance(value, date):
            value = value.isoformat()
        if not value:
            errors.append(f"frontmatter: {field} missing")
            continue
        if not isinstance(value, str) or not YYYY_MM_DD_RE.fullmatch(value):
            errors.append(f"frontmatter: {field} must be a YYYY-MM-DD string")
            continue
        try:
            reviewed_at = date.fromisoformat(value)
        except ValueError:
            errors.append(f"frontmatter: {field} must be a valid YYYY-MM-DD date")
            continue
        # Stamps are written in the author's local timezone; CI ages them in UTC,
        # so a stamp written today can read one day ahead. Tolerate exactly that.
        # A real typo (a year out) is hundreds of days ahead and still caught.
        if (reviewed_at - today).days > STAMP_FUTURE_SKEW_DAYS:
            errors.append(f"frontmatter: {field} {value} violates — future-dated review stamp")
        elif reviewed_at < cutoff:
            errors.append(
                f"frontmatter: {field} {value} violates the 6-month re-verification rule — re-verify claims and update {field}"
            )
        else:
            warn_expiring(warnings, f"frontmatter: {field}", value, review_stamp_expiry(reviewed_at), today)


def check_platform_roster_stamp(root, metadata, errors, *, text_cache=None, today=None, warnings=None):
    """Ensure SKILL.md and plugin overlay platform_roster_reviewed_at match model-routing.md roster-snapshot and enforce 30d/90d lifecycle."""
    routing_rel = "references/image/model-routing.md"
    if text_cache is not None and routing_rel in text_cache:
        routing_text = text_cache[routing_rel]
    else:
        routing = root / "references" / "image" / "model-routing.md"
        if not routing.is_file():
            return
        routing_text = read_cached_text(routing, routing_rel, text_cache)
    markers = ROSTER_SNAPSHOT_RE.findall(routing_text)
    if len(set(markers)) != 1:
        errors.append("references/image/model-routing.md: expected one unique roster-snapshot marker")
        return
    snapshot = markers[0]
    try:
        snap_date = date.fromisoformat(snapshot)
    except ValueError:
        errors.append(f"references/image/model-routing.md: invalid roster-snapshot date {snapshot}")
        snap_date = None
    if today is not None and snap_date is not None:
        if (snap_date - today).days > STAMP_FUTURE_SKEW_DAYS:
            errors.append(f"references/image/model-routing.md: roster-snapshot {snapshot} violates — future-dated roster stamp")
        else:
            age_days = (today - snap_date).days
            if age_days > 90:
                errors.append(
                    f"references/image/model-routing.md: roster-snapshot {snapshot} is {age_days}d old (> 90d) — re-fetch the platform model list and update platform_roster_reviewed_at"
                )
            elif age_days > 30 and warnings is not None:
                warnings.append(
                    f"references/image/model-routing.md: roster-snapshot {snapshot} is {age_days}d old (31-90d) — runtime-check parameters before relying on cached defaults"
                )
    targets = [("SKILL.md", metadata)]
    overlay_rel = "agents/plugin/SKILL.md"
    overlay_text = text_cache.get(overlay_rel) if text_cache is not None else None
    if overlay_text is None:
        overlay = root / "agents" / "plugin" / "SKILL.md"
        if overlay.is_file():
            overlay_text = read_cached_text(overlay, overlay_rel, text_cache)
    if overlay_text is not None:
        om = FRONTMATTER_RE.match(overlay_text)
        if om:
            _, overlay_meta = parse_frontmatter(om.group(1))
            targets.append(("agents/plugin/SKILL.md", overlay_meta))
    for label, meta in targets:
        value = meta.get("platform_roster_reviewed_at")
        if isinstance(value, date):
            value = value.isoformat()
        if not value:
            errors.append(f"{label}: frontmatter platform_roster_reviewed_at missing (model-routing.md roster-snapshot is {snapshot})")
        elif value != snapshot:
            errors.append(f"{label}: platform_roster_reviewed_at {value} != model-routing.md roster-snapshot {snapshot}")


def check_measurement_stamps(f, s, errors, today, warnings=None):
    if "실측" not in s:
        return
    for match in MEASUREMENT_STAMP_PATTERN.finditer(s):
        year, month = map(int, match.groups())
        stamp = match.group(0)
        line = line_of(s, match.start())
        if not 1 <= month <= 12:
            errors.append(f"{f}:{line}: invalid measurement stamp {stamp}")
        elif (year, month) > (today.year, today.month):
            errors.append(f"{f}:{line}: measurement stamp {stamp} violates — future-dated measurement stamp")
        elif (today.year - year) * 12 + today.month - month > 6:
            errors.append(
                f"{f}:{line}: measurement stamp {stamp} violates the 6-month re-verification rule — re-measure and update (YYYY-MM 실측)"
            )
        else:
            warn_expiring(warnings, f"{f}:{line}", stamp, month_stamp_expiry(year, month), today)


def check_verification_stamps(f, s, errors, today, warnings=None):
    """I-adjacent: '(YYYY-MM[-DD] …확인|대조|검증…)' ages like measurement stamps."""
    if "확인" not in s and "대조" not in s and "검증" not in s:
        return
    measurement_spans = None
    for match in VERIFICATION_STAMP_PATTERN.finditer(s):
        if measurement_spans is None:
            measurement_spans = [m.span() for m in MEASUREMENT_STAMP_PATTERN.finditer(s)] if "실측" in s else []
        if any(start <= match.start() and match.end() <= end for start, end in measurement_spans):
            continue
        dates = []
        for year_s, month_s, _day in STAMP_DATE_PATTERN.findall(match.group(0)):
            year, month = int(year_s), int(month_s)
            if 1 <= month <= 12:
                dates.append((year, month))
        line = line_of(s, match.start())
        stamp = match.group(0)
        if not dates:
            errors.append(f"{f}:{line}: invalid verification stamp {stamp}")
            continue
        year, month = max(dates)
        if (year, month) > (today.year, today.month):
            errors.append(f"{f}:{line}: verification stamp {stamp} violates — future-dated verification stamp")
        elif (today.year - year) * 12 + today.month - month > 6:
            errors.append(
                f"{f}:{line}: verification stamp {stamp} violates the 6-month re-verification rule — re-verify and update the stamp"
            )
        else:
            warn_expiring(warnings, f"{f}:{line}", stamp, month_stamp_expiry(year, month), today)


def check_evidence_row_markers(f, s, errors):
    """surface-evidence.md §7: a row with 확인일 '—' never carries [미확인] (the two are exclusive)."""
    if "[미확인]" not in s:
        return
    for number, row in enumerate(s.splitlines(), 1):
        if "[미확인]" not in row or not row.lstrip().startswith("|"):
            continue
        # unescaped pipes split cells; trailing empty cells (e.g. "| — | |") are ignored
        cells = [cell.strip() for cell in EVIDENCE_PIPE_RE.split(row.strip())[1:]]
        while cells and not cells[-1]:
            cells.pop()
        if cells and cells[-1] == "—":
            errors.append(f"{f}:{number}: row with 확인일 — must not carry [미확인] (surface-evidence.md §7)")


def check_measurement_near_misses(f, s, errors):
    if "실측" not in s:
        return
    canonical_spans = None
    for match in MEASUREMENT_NEAR_MISS_RE.finditer(s):
        if canonical_spans is None:
            canonical_spans = [m.span() for m in MEASUREMENT_STAMP_PATTERN.finditer(s)]
        if any(start <= match.start() and match.end() <= end for start, end in canonical_spans):
            continue
        errors.append(
            f"{f}:{line_of(s, match.start())}: noncanonical measurement stamp — use (YYYY-MM 실측) form"
        )


def check_universal_2000_regression(text, errors, filename="SKILL.md"):
    """I0: must not turn a surface-specific limit into a universal constant."""
    if "2000" not in text:
        return
    for pat in UNIVERSAL_2000_COMPILED:
        match = pat.search(text)
        if match:
            errors.append(
                f"{filename}:{line_of(text, match.start())}: [I0] universal 2000-character rule regression"
            )


def check_s2_parameter_redefinition(text, errors, filename):
    """I17: S2 runtime values belong to surfaces/model-routing, not prose rules."""
    if "S2" not in text and "s2" not in text and "\u017f2" not in text:
        return
    for token in S2_TOKEN_RE.finditer(text):
        line_start = text.rfind("\n", 0, token.start()) + 1
        found_line_end = text.find("\n", token.end())
        line_end = len(text) if found_line_end == -1 else found_line_end
        line = text[line_start:line_end]
        local_start = token.start() - line_start
        local_end = token.end() - line_start
        if "|" in line:
            cells = line.split("|")
            cell_index = line[:local_start].count("|")
            if cell_index < len(cells):
                label_cell = cells[cell_index]
                # A dedicated S2 row owns the immediately adjacent value cell.
                # A combined S1·S2·S3 pointer row does not make its S1 values S2 rules.
                if not S2_S13_RE.search(label_cell):
                    adjacent = label_cell
                    if cell_index + 1 < len(cells):
                        adjacent += " " + cells[cell_index + 1]
                    if S2_CONCRETE_VALUE_RE.search(adjacent):
                        errors.append(
                            f"{filename}:{line_of(text, token.start())}: [I17] S2 runtime parameter values redefined outside surfaces/model-routing"
                        )
                        return
        left_boundaries = list(S2_CLAUSE_BOUNDARY_RE.finditer(line, 0, local_start))
        clause_start = left_boundaries[-1].end() if left_boundaries else 0
        right_boundary = S2_CLAUSE_BOUNDARY_RE.search(line, local_end)
        clause_end = right_boundary.start() if right_boundary else len(line)
        forward = line[local_end:clause_end]
        if S2_CONCRETE_VALUE_RE.search(forward):
            errors.append(
                f"{filename}:{line_of(text, token.start())}: [I17] S2 runtime parameter values redefined outside surfaces/model-routing"
            )
            return
        backward = line[clause_start:local_end]
        for value in S2_CONCRETE_VALUE_RE.finditer(backward):
            between = line[clause_start + value.end():local_start]
            # A preceding machine-contract clause may name its canonical value before
            # a later "S1·S2·S3는 surfaces 참조" pointer. That is not an S2 rule.
            if S2_S1_RE.search(between):
                continue
            # Reversed declarations stay clause-local: "quality high를 S2에서".
            # A longer gap usually crosses into a new sentence or table clause.
            if len(between) > 32 or S2_REVERSE_BREAK_RE.search(between):
                continue
            errors.append(
                f"{filename}:{line_of(text, token.start())}: [I17] S2 runtime parameter values redefined outside surfaces/model-routing"
            )
            return
        # A label-only line may put the concrete declaration on the next line.
        # Do not scan arbitrary following prose: that recreates cross-row false positives.
        label_tail = line[local_end:]
        if S2_LABEL_TAIL_RE.fullmatch(label_tail):
            next_lines = text[line_end + 1:].splitlines()[:2]
            if S2_CONCRETE_VALUE_RE.search("\n".join(next_lines)):
                errors.append(
                    f"{filename}:{line_of(text, token.start())}: [I17] S2 runtime parameter values redefined outside surfaces/model-routing"
                )
                return


def check_seed_engine_boundaries(texts, errors):
    """I19: direct/wrapper boundaries and the Seedance 2.5 gate stay explicit.

    Checks meaning cues, not verbatim sentences, so wording can be revised:
    each file must still name its surface, keep wrapper ids separate and state
    that rules are not inherited across surfaces or versions.
    """
    for filename, cues in SEED_ENGINE_CUES.items():
        text = texts.get(filename, "")
        for label, pattern in cues:
            if not pattern.search(text):
                errors.append(f"{filename}: [I19] seed engine boundary cue missing: {label}")


def check_mj_flag_sync(root, errors, *, text_cache=None):
    """I16: Grok gate-card MJ flags and the validator constant stay byte-identical."""
    doc_rel = "references/image/grok-imagine.md"
    val_rel = "scripts/check_prompt.mjs"
    doc_path = root / "references" / "image" / "grok-imagine.md"
    validator_path = root / "scripts" / "check_prompt.mjs"
    try:
        doc = read_cached_text(doc_path, doc_rel, text_cache)
        validator = read_cached_text(validator_path, val_rel, text_cache)
    except OSError as exc:
        errors.append(f"[I16] MJ flag sync input missing — {exc}")
        return
    gate = GATE_CARD_RE.search(doc)
    constant = BANNED_MJ_FLAGS_RE.search(validator)
    if not gate or not constant:
        errors.append("[I16] MJ flag sync source is not parseable")
        return
    documented = list(dict.fromkeys(MJ_DOC_FLAG_RE.findall(gate.group(1))))
    implemented = MJ_CODE_FLAG_RE.findall(constant.group(1))
    if "\0".join(documented).encode("utf-8") != "\0".join(implemented).encode("utf-8"):
        errors.append(
            "[I16] Grok gate-card Midjourney flags and check_prompt.mjs BANNED_MJ_FLAGS byte mismatch"
        )


def check_runtime_names(texts, errors):
    """I1: runtime-specific names and operator address do not belong in core."""
    for f, scan_text in texts.items():
        # An installed host overlay replaces canonical SKILL.md and intentionally
        # names its runtime. Source checkouts have no host_surface here and still
        # receive the strict canonical scan; overlay bodies are checked by I14.
        if f == "SKILL.md" and HOST_SURFACE_LINE_RE.search(scan_text):
            continue
        if not RUNTIME_NAME_FAST_RE.search(scan_text):
            continue
        for needle, pat in RUNTIME_NAME_CHECKS:
            if needle in scan_text:
                match = pat.search(scan_text)
                if match:
                    errors.append(
                        f"{f}:{line_of(scan_text, match.start())}: [I1] runtime/operator token belongs in references/adapters.md or dated compatibility notes, not core ({match.group(0)})"
                    )


def is_owned_relative(relative):
    return not any(part.startswith(".") or part in OWNED_EXCLUDED_DIRS for part in relative.parts)


def owned_files(root):
    """Repository-owned files; hidden caches, docs-internal, and scratch outputs are excluded."""
    root_path = pathlib.Path(root)
    if not root_path.is_dir():
        return []
    found = []
    stack = [root_path]
    while stack:
        current = stack.pop()
        with os.scandir(current) as it:
            for entry in it:
                name = entry.name
                if name.startswith(".") or name in OWNED_EXCLUDED_DIRS:
                    continue
                if entry.is_dir(follow_symlinks=False):
                    stack.append(current / name)
                elif entry.is_file(follow_symlinks=True):
                    found.append(current / name)
    found.sort()
    return found


def markdown_files(root):
    """Repository-owned Markdown only; hidden caches and local session traces are not documentation."""
    return [path for path in owned_files(root) if path.suffix == ".md"]


def documentation_scan_files(root):
    """Label, length, lookalike, and I0 surface: SKILL.md plus every references/** page."""
    names = ["SKILL.md"]
    names.extend(
        rel
        for path in markdown_files(root)
        if (rel := path.relative_to(root).as_posix()).startswith("references/")
    )
    return list(dict.fromkeys(name for name in names if (root / name).is_file()))


HEADING_RE = re.compile(r"^[ ]{0,3}(#{1,6})[ \t]+(.+?)(?:[ \t]+#+[ \t]*)?$")
FENCE_RE = re.compile(r"^[ ]{0,3}(`{3,}|~{3,})")
INLINE_LINK_RE = re.compile(r"\[([^\]]+)\]\([^)]*\)")
INLINE_CODE_RE = re.compile(r"`([^`]*)`")
HTML_TAG_RE = re.compile(r"<[^>]+>")
HTML_ANCHOR_RE = re.compile(r"""<a\b[^>]*(?:id|name)=["']([^"']+)["']""", re.I)


def markdown_link_parts(raw):
    """Return (target, anchor) for a local Markdown link, or (None, None) for external links."""
    raw = raw.strip()
    if raw.startswith("<"):
        end = raw.find(">")
        if end == -1:
            return None, None
        raw = raw[1:end]
    else:
        raw = raw.split(None, 1)[0]
    if "#" in raw:
        target, anchor = raw.split("#", 1)
    else:
        target, anchor = raw, None
    if target and ("://" in target or target.startswith(("mailto:", "/"))):
        return None, None
    if not target and anchor is None:
        return None, None
    return target, anchor


def markdown_link_target(raw):
    """Return a local path component, ignoring anchors, titles, and external URI schemes."""
    target, _ = markdown_link_parts(raw)
    return target or None


def github_heading_slug(heading):
    """Generate a GitHub-style heading anchor slug (preserving Unicode/Korean letters)."""
    text = INLINE_LINK_RE.sub(r"\1", heading)
    text = INLINE_CODE_RE.sub(r"\1", text)
    text = HTML_TAG_RE.sub("", text)
    text = text.strip().lower()
    chars = []
    for ch in text:
        if ch in ("\ufe0e", "\ufe0f", "\u200d"):
            continue
        if ch in (" ", "-", "_"):
            chars.append(ch)
        elif unicodedata.category(ch)[0] in ("L", "M", "N"):
            chars.append(ch)
    return "".join(chars).replace(" ", "-")


def extract_markdown_anchors(text):
    """Return the set of GitHub-style heading anchors (with -1, -2 duplicate suffixes) in text."""
    anchors = set()
    counts = {}
    in_fence = None
    for line in text.splitlines():
        fence = FENCE_RE.match(line)
        if fence:
            marker = fence.group(1)
            if in_fence is None:
                in_fence = (marker[0], len(marker))
            elif marker[0] == in_fence[0] and len(marker) >= in_fence[1]:
                in_fence = None
            continue
        if in_fence is not None:
            continue
        for html_match in HTML_ANCHOR_RE.finditer(line):
            anchors.add(html_match.group(1).strip().lower())
        heading = HEADING_RE.match(line)
        if not heading:
            continue
        base = github_heading_slug(heading.group(2))
        if not base:
            continue
        if base not in counts:
            counts[base] = 0
            slug = base
        else:
            counts[base] += 1
            slug = f"{base}-{counts[base]}"
            while slug in anchors:
                counts[base] += 1
                slug = f"{base}-{counts[base]}"
        anchors.add(slug)
    return anchors


def link_base(root, source):
    """Installer overlays link as if copied into the payload root, not under agents/."""
    relative = source.relative_to(root)
    return root if relative.parts[0] == "agents" else source.parent


def _mask_markdown_link(match):
    s = match.group(0)
    if "\n" not in s:
        return " " * len(s)
    return "".join("\n" if ch == "\n" else " " for ch in s)


def check_plaintext_paths(root, errors, *, md_files=None, md_entries=None, repo_files=None, text_cache=None):
    """I2: path-like prose/code pointers resolve; routers use graph-visible links."""
    if md_entries is None:
        files = markdown_files(root) if md_files is None else md_files
        md_entries = [(path, path.relative_to(root).as_posix()) for path in files]
    repository_files = owned_files(root) if repo_files is None else repo_files
    basename_map = {}
    for path in repository_files:
        basename_map.setdefault(path.name, []).append(path)
    rel_is_file_cache = {}
    root_is_file_cache = {}
    unresolved = set()
    for source, source_name in md_entries:
        text = read_cached_text(source, source_name, text_cache)
        if ".md" not in text and ".py" not in text:
            continue
        # Markdown links are validated and added to the reachability graph below.
        scan_text = LINK_PATTERN.sub(_mask_markdown_link, text) if "](" in text else text
        base = root if source_name.startswith("agents/") else source.parent
        is_router = source.name.endswith("-router.md")
        seen = set()
        for lineno, line in enumerate(scan_text.split("\n"), 1):
            if ".md" not in line and ".py" not in line:
                continue
            for match in PLAIN_PATH_PATTERN.finditer(line):
                target = match.group(1)
                key = (source_name, target)
                if key in seen:
                    continue
                seen.add(key)
                rel_key = (base, target)
                is_rel = rel_is_file_cache.get(rel_key)
                if is_rel is None:
                    is_rel = (base / target).resolve().is_file()
                    rel_is_file_cache[rel_key] = is_rel
                if not is_rel:
                    is_root = root_is_file_cache.get(target)
                    if is_root is None:
                        is_root = (root / target).resolve().is_file()
                        root_is_file_cache[target] = is_root
                else:
                    is_root = False
                if is_rel or is_root:
                    if is_router and target.endswith(".md"):
                        errors.append(
                            f"{source_name}:{lineno}: [I2] router path pointer must be a Markdown link ({target})"
                        )
                    continue
                bare_hits = basename_map.get(target, ()) if "/" not in target else ()
                if len(bare_hits) > 1:
                    names = ", ".join(path.relative_to(root).as_posix() for path in bare_hits)
                    errors.append(
                        f"{source_name}:{lineno}: [I2] ambiguous bare path pointer ({target}: {names})"
                    )
                    continue
                if len(bare_hits) != 1:
                    unresolved.add(key)
                    continue
                if is_router and target.endswith(".md"):
                    errors.append(
                        f"{source_name}:{lineno}: [I2] router path pointer must be a Markdown link ({target})"
                    )

    # Installed payloads deliberately omit agents/. Only whitelist entries whose
    # source document exists in the current tree can become stale here.
    active_whitelist = {
        key for key in PLAIN_PATH_WHITELIST
        if (root / key[0]).is_file()
    }
    stale = active_whitelist - unresolved
    for source_name, target in sorted(stale):
        errors.append(
            f"{source_name}: [I2] plaintext path whitelist entry is stale ({target})"
        )
    for source_name, target in sorted(unresolved - active_whitelist):
        errors.append(f"{source_name}: [I2] broken plaintext path pointer ({target})")


def check_links_and_orphans(root, errors, *, md_files=None, md_entries=None, text_cache=None):
    """I2: validate local Markdown links and require canonical reachability for references."""
    if md_entries is None:
        files = markdown_files(root) if md_files is None else md_files
        md_entries = [(path, path.relative_to(root).as_posix()) for path in files]
    root_resolved = root.resolve()
    doc_names = {rel for _, rel in md_entries}
    graph = {name: set() for name in doc_names}
    resolve_cache = {}
    anchor_cache = {}
    for source, source_name in md_entries:
        text = read_cached_text(source, source_name, text_cache)
        if "](" not in text:
            continue
        base = root if source_name.startswith("agents/") else source.parent
        for match in LINK_PATTERN.finditer(text):
            target, anchor = markdown_link_parts(match.group(1))
            if target is None and anchor is None:
                continue
            if target == "":
                in_repo, target_name, exists, resolved_path = True, source_name, True, source
            else:
                ckey = (base, target)
                cached = resolve_cache.get(ckey)
                if cached is None:
                    resolved = (base / target).resolve()
                    try:
                        relative = resolved.relative_to(root_resolved)
                    except ValueError:
                        cached = (False, None, False, None)
                    else:
                        cached = (True, relative.as_posix(), resolved.is_file(), resolved)
                    resolve_cache[ckey] = cached
                in_repo, target_name, exists, resolved_path = cached
                if not in_repo:
                    errors.append(f"{source_name}:{line_of(text, match.start())}: [I2] relative link escapes repository ({target})")
                    continue
                if not exists:
                    errors.append(f"{source_name}:{line_of(text, match.start())}: [I2] broken relative link ({target})")
                elif target_name in graph:
                    graph[source_name].add(target_name)
            if exists and anchor is not None and target_name.endswith(".md"):
                norm_anchor = unquote(anchor).strip().lower()
                if not norm_anchor:
                    continue
                target_anchors = anchor_cache.get(target_name)
                if target_anchors is None:
                    target_text = read_cached_text(resolved_path, target_name, text_cache)
                    target_anchors = extract_markdown_anchors(target_text)
                    anchor_cache[target_name] = target_anchors
                if norm_anchor not in target_anchors:
                    link_display = f"{target}#{anchor}" if target else f"#{anchor}"
                    errors.append(
                        f"{source_name}:{line_of(text, match.start())}: [I2] broken markdown anchor ({link_display} -> missing #{norm_anchor} in {target_name})"
                    )

    reachable = set()
    pending = ["SKILL.md"]
    while pending:
        current = pending.pop()
        if current in reachable:
            continue
        reachable.add(current)
        pending.extend(graph.get(current, set()) - reachable)

    references = {name for name in doc_names if name.startswith("references/")}
    stale = ORPHAN_REFERENCE_WHITELIST - references
    for name in sorted(stale):
        errors.append(f"{name}: [I2] orphan whitelist entry no longer names a reference")
    for name in sorted(ORPHAN_REFERENCE_WHITELIST & reachable):
        errors.append(f"{name}: [I2] orphan whitelist entry is now reachable from SKILL.md")
    for name in sorted(references - reachable - ORPHAN_REFERENCE_WHITELIST):
        errors.append(f"{name}: [I2] orphan reference is not reachable from SKILL.md")


ARTIFACT_SUFFIXES = re.compile(r"(?:\.bak(?:[-.][^/]*)?|\.orig|\.rej|\.save|~)$")


def published_directories(root, *, text_cache=None):
    """Directories the npm `files` manifest ships wholesale (`dir/**` entries)."""
    manifest = root / "package.json"
    if not manifest.is_file():
        return []
    try:
        entries = json.loads(read_cached_text(manifest, "package.json", text_cache)).get("files", [])
    except (ValueError, OSError):
        return []
    directories = []
    for entry in entries:
        if not isinstance(entry, str) or entry.startswith("!") or not entry.endswith("/**"):
            continue
        candidate = root / entry[:-3]
        if candidate.is_dir():
            directories.append(candidate)
    return directories


def check_distribution_artifacts(root, errors, *, text_cache=None):
    """I20: an editor backup inside a published directory is a second, stale copy that ships."""
    excluded = {"node_modules", "__pycache__"}
    for base in published_directories(root, text_cache=text_cache):
        found = []
        stack = [base]
        while stack:
            current = stack.pop()
            with os.scandir(current) as it:
                for entry in it:
                    name = entry.name
                    if name.startswith(".") or name in excluded:
                        continue
                    if entry.is_dir(follow_symlinks=False):
                        stack.append(current / name)
                    elif entry.is_file(follow_symlinks=True) and ARTIFACT_SUFFIXES.search(name):
                        found.append(current / name)
        for path in sorted(found):
            relative = path.relative_to(root)
            errors.append(
                f"{relative.as_posix()}: [I20] backup/duplicate artifact in a published directory "
                "(delete it or keep it outside the repository)"
            )


def check_no_committed_plugin_build(root, errors):
    """I24: built plugin output stays out of the canonical repository tree."""
    if (root / "agents" / "plugin").is_dir() and (root / "plugins").exists():
        errors.append(
            "plugins/: [I24] built plugin output must not live in the canonical repo — build to build/plugin via node scripts/build_plugin.mjs and publish to dist via node scripts/release_plugin.mjs"
        )


def check_key_fill_ratios(root, errors, *, md_files=None, md_entries=None, text_cache=None):
    """I6: key:fill uses key-side:shadow-side notation; 1:n reverses its meaning."""
    if md_entries is None:
        files = markdown_files(root) if md_files is None else md_files
        md_entries = [(path, path.relative_to(root).as_posix()) for path in files]
    for path, name in md_entries:
        text = read_cached_text(path, name, text_cache)
        if ":" not in text or not KEY_FILL_FAST_RE.search(text):
            continue
        for match in KEY_FILL_RATIO_RE.finditer(text):
            key_val, fill_val = int(match.group(1)), int(match.group(2))
            if key_val == 1 and fill_val >= 2:  # 1:n where n >= 2 (all reversed ratios)
                errors.append(f"{name}:{line_of(text, match.start())}: [I6] key:fill ratio must be key-side:shadow-side, not 1:{fill_val}")


def skill_body_without_host_surface(text, is_overlay=False):
    """Normalize the only allowed overlay differences before comparing rule bodies."""
    frontmatter = FRONTMATTER_STRIP_RE.match(text)
    if not frontmatter:
        return None
    body = text[frontmatter.end():]
    if not is_overlay:
        return body
    body = OVERLAY_H1_RE.sub(r"\1# MPW — 디스패치 커널\n\n", body)
    body = OVERLAY_BLOCK_RE.sub(r"\1", body, count=1)
    return body


def check_agent_skill_sync(root, canonical_text, errors, *, md_entries=None, text_cache=None):
    """I14: each host overlay must preserve the canonical rule body exactly."""
    canonical_body = skill_body_without_host_surface(canonical_text)
    if canonical_body is None:
        return
    canonical_version, _ = parse_frontmatter(FRONTMATTER_RE.match(canonical_text).group(1))
    if md_entries is None:
        overlays = [(path, path.relative_to(root).as_posix()) for path in sorted((root / "agents").glob("*/SKILL.md"))]
    else:
        overlays = [
            (path, rel)
            for path, rel in md_entries
            if rel.startswith("agents/") and rel.count("/") == 2 and rel.endswith("/SKILL.md")
        ]
    for path, name in overlays:
        host = path.parent.name
        text = read_cached_text(path, name, text_cache)
        match = FRONTMATTER_RE.match(text)
        overlay_body = skill_body_without_host_surface(text, is_overlay=True)
        if not match or overlay_body is None:
            errors.append(f"{name}: [I14] missing parseable frontmatter or host integration block")
            continue
        _, metadata = parse_frontmatter(match.group(1))
        host_surface = OVERLAY_HOST_SURFACE_RE.search(match.group(1))
        source = OVERLAY_CANONICAL_SOURCE_RE.search(match.group(1))
        if not host_surface or host_surface.group(1).strip().strip("\"'") != host:
            errors.append(f"{name}: [I14] host_surface must match overlay directory ({host})")
        expected_source = f"HeiTuz/MPW SKILL.md v{canonical_version}"
        if not source or source.group(1).strip() != expected_source:
            errors.append(f"{name}: [I14] canonical_source must be {expected_source}")
        if text == canonical_text:
            errors.append(f"{name}: [I14] overlay must retain host migration evidence")
        if overlay_body != canonical_body:
            errors.append(f"{name}: [I14] rule body drift from SKILL.md")


def check_contract_index_table(root, errors, *, text_cache=None):
    """I15 — adapters.md 기계 계약 인덱스 표가 manifest의 계약 전부를 담는지.

    manifest·validate.py·테스트는 계약 추가 시 함께 움직이지만(test_contracts.py가
    강제) 인덱스 표는 사람 규칙으로만 유지돼 조용히 낡는다.
    """
    manifest_path = root / "contracts" / "manifest.json"
    adapters_path = root / "references" / "adapters.md"
    if not manifest_path.is_file() or not adapters_path.is_file():
        return
    try:
        files = json.loads(read_cached_text(manifest_path, "contracts/manifest.json", text_cache))["files"]
    except Exception as e:  # noqa: BLE001
        errors.append(f"contracts/manifest.json: [I15] 읽기 실패 — {e}")
        return
    schemas = sorted(
        rel.rsplit("/", 1)[-1]
        for rel in files
        if rel.startswith("v1/") and rel.endswith(".schema.json")
    )
    table = read_cached_text(adapters_path, "references/adapters.md", text_cache)
    for name in schemas:
        if name not in table:
            errors.append(
                f"references/adapters.md: [I15] 기계 계약 인덱스 표에 {name} 행이 없다"
                " — manifest에 계약이 추가되면 표도 갱신한다"
            )


def check_labels(f, s, errors):
    has_legacy = "자" in s
    has_measured = "바이트" in s
    if not has_legacy and not has_measured:
        return
    if has_legacy:
        for pi, (needle, pat) in enumerate(LEGACY_LABEL_CHECKS):
            if needle not in s:
                continue
            for lm in pat.finditer(s):
                if pi == 2 and int(lm.group(1)) < BARE_PATTERN_MIN:
                    continue
                errors.append(f"{f}:{line_of(s, lm.start())}: label {lm.group(0)!r} is in characters — labels count UTF-8 bytes (N바이트 실측)")
    if not has_measured:
        return
    blocks = None
    lengths = None
    seen = set()
    for pi, (needle, pat) in enumerate(LABEL_CHECKS):
        if needle not in s:
            continue
        for lm in pat.finditer(s):
            span = lm.span(1)
            if span in seen:
                continue
            seen.add(span)
            n = int(lm.group(1))
            if pi == 2 and n < BARE_PATTERN_MIN:
                continue
            if blocks is None:
                blocks = [(m.start(), m.end(), m.group(1)) for m in TEXT_BLOCK_RE.finditer(s)]
                lengths = {measured_bytes(b) for _, _, b in blocks}
            fwd = next(((b[0] - lm.end(), b) for b in blocks if b[0] >= lm.end()), None)
            back = None
            for b in blocks:
                if b[1] <= lm.start():
                    back = (lm.start() - b[1], b)
            cands = [c for c in (fwd, back) if c is not None and c[0] <= BIND_WINDOW]
            ln = line_of(s, lm.start())
            if cands:
                body = min(cands, key=lambda c: c[0])[1][2]
                actual = measured_bytes(body)
                if actual != n:
                    errors.append(f"{f}:{ln}: label {n}바이트 != 실측 {actual}바이트 (인접 text 블록)")
            elif n not in lengths:
                errors.append(f"{f}:{ln}: label {n}바이트 — 인접 블록 없음 + 파일 내 어떤 text 블록과도 불일치")


# image-brief examples are default-path paste blocks capped in UTF-8 bytes (surfaces.md §0-1), not machine contracts.
EXAMPLE_LIMITS = {
    "references/image/image-brief.md": 10000,
    "references/image/editorial/portrait-variations.md": 10000,
    "references/image/engine-levers.md": 10000,
}


def check_example_lengths(filename, text, errors):
    if "```text\n" not in text:
        return
    limit = EXAMPLE_LIMITS.get(filename)
    for i, match in enumerate(TEXT_BLOCK_RE.finditer(text)):
        body = match.group(1)
        if limit is None:
            actual = measured_len(body)
            if actual > 2000:
                errors.append(f"{filename}: text block #{i} is {actual} chars (> 2000)")
        elif (actual := len(body.strip().encode("utf-8"))) > limit:
            errors.append(f"{filename}: text block #{i} is {actual} bytes (> {limit})")


def check_examples_dir_lengths(root, errors, *, owned_entries=None, text_cache=None):
    """examples/*.prompt.txt are ChatGPT-web paste blocks: same 10000 cap as image-brief.md."""
    if owned_entries is None:
        targets = [(path, f"examples/{path.name}") for path in sorted((root / "examples").glob("*.prompt.txt"))]
    else:
        targets = [
            (path, rel)
            for path, rel in owned_entries
            if rel.startswith("examples/") and rel.count("/") == 1 and rel.endswith(".prompt.txt")
        ]
    for path, rel in targets:
        actual = len(read_cached_text(path, rel, text_cache).strip().encode("utf-8"))
        if actual > 10000:
            errors.append(f"{rel}: {actual} bytes (> 10000)")


def extract_validator_codes(text):
    return {code for code in VALIDATOR_CODE_RE.findall(text) if code not in HARNESS_CODES}


def check_validator_code_table(root, errors, *, text_cache=None):
    """I21: area/name codes in check_prompt.mjs and production.md ## 검증기 코드 match both ways."""
    production_path = root / PRODUCTION
    validator_path = root / "scripts" / "check_prompt.mjs"
    try:
        production = read_cached_text(production_path, PRODUCTION, text_cache)
    except OSError as exc:
        errors.append(f"[I21] {PRODUCTION} unreadable — {exc}")
        return
    heading = VALIDATOR_HEADING_RE.search(production)
    if not heading:
        errors.append(f"[I21] {PRODUCTION} is missing its validator code table")
        return
    rest = production[heading.end():]
    next_heading = NEXT_H2_RE.search(rest)
    end = heading.end() + next_heading.start() if next_heading else len(production)
    section = production[heading.start():end]
    documented = extract_validator_codes(section)
    try:
        implemented = extract_validator_codes(read_cached_text(validator_path, "scripts/check_prompt.mjs", text_cache))
    except OSError as exc:
        errors.append(f"[I21] scripts/check_prompt.mjs unreadable — {exc}")
        return
    if not documented or not implemented:
        errors.append("[I21] validator codes and their documentation must both be nonempty")
        return
    missing_doc = sorted(implemented - documented)
    missing_code = sorted(documented - implemented)
    if missing_doc:
        errors.append(f"[I21] production.md missing validator codes: {', '.join(missing_doc)}")
    if missing_code:
        errors.append(f"[I21] check_prompt.mjs missing documented codes: {', '.join(missing_code)}")


def token_fingerprint(text):
    norm = text if text.isascii() else unicodedata.normalize("NFKC", text)
    return hashlib.sha256(norm.lower().encode("utf-8")).hexdigest()[:16]


def check_retired_name_hashes(root, errors, hashes=None, *, owned_entries=None, text_cache=None):
    """I22: published tokens and adjacent pairs must not match retired-name prefixes."""
    digest_set = RETIRED_NAME_HASHES if hashes is None else hashes
    if not digest_set:
        errors.append("[I22] retired-name fingerprint configuration is empty")
        return
    raw_prefixes = {}
    for h in digest_set:
        if isinstance(h, str) and len(h) == 16:
            try:
                raw_prefixes[bytes.fromhex(h)] = h
            except ValueError:
                raw_prefixes = None
                break
        else:
            raw_prefixes = None
            break

    sha256 = hashlib.sha256
    normalize = unicodedata.normalize
    tok_findall = TOKEN_LOWER_RE.findall
    ascii_tok_findall = TOKEN_ASCII_LOWER_RE.findall
    encode = str.encode
    join_space = " ".join
    if raw_prefixes is not None:
        raw_set = frozenset(raw_prefixes)
        isdisjoint = raw_set.isdisjoint
        digest = type(sha256()).digest
        slice8 = operator.itemgetter(slice(8))

        def any_match(strs):
            return not isdisjoint(map(slice8, map(digest, map(sha256, map(encode, strs)))))

        def lookup_hash(s):
            return raw_prefixes.get(sha256(s.encode("utf-8")).digest()[:8])
    else:
        def any_match(strs):
            return any(sha256(s.encode("utf-8")).hexdigest()[:16] in digest_set for s in strs)

        def lookup_hash(s):
            h = sha256(s.encode("utf-8")).hexdigest()[:16]
            return h if h in digest_set else None

    safe_tokens = set()
    entries = (
        [(path, path.relative_to(root).as_posix()) for path in owned_files(root)]
        if owned_entries is None
        else owned_entries
    )

    def scan_bucket(bucket, cache):
        local_safe = set() if cache is None else cache
        bad_tokens = {}
        bad_pairs = {}
        found = []
        for idx, path, rel in bucket:
            try:
                text = read_cached_text(path, rel, text_cache)
            except (OSError, UnicodeDecodeError) as exc:
                found.append((idx, f"{rel}: [I22] cannot inspect distribution text — {exc}"))
                continue
            if text.isascii():
                tokens = ascii_tok_findall(text.lower())
            else:
                tokens = tok_findall(normalize("NFKC", text).lower())
            tok_set = set(tokens)
            unseen_tok = tok_set - local_safe
            if bad_tokens:
                unseen_tok -= bad_tokens.keys()
            if unseen_tok:
                if any_match(unseen_tok):
                    for tok in unseen_tok:
                        d = lookup_hash(tok)
                        if d is not None:
                            bad_tokens[tok] = d
                        else:
                            local_safe.add(tok)
                else:
                    local_safe.update(unseen_tok)
            if bad_tokens and not tok_set.isdisjoint(bad_tokens):
                for tok in tokens:
                    d = bad_tokens.get(tok)
                    if d is not None:
                        found.append((idx, f"{rel}: [I22] retired name token hash {d}"))
            if len(tokens) > 1:
                pair_set = set(map(join_space, zip(tokens, tokens[1:])))
                unseen_pairs = pair_set - bad_pairs.keys() if bad_pairs else pair_set
                if unseen_pairs and any_match(unseen_pairs):
                    for pair_str in unseen_pairs:
                        d = lookup_hash(pair_str)
                        if d is not None:
                            bad_pairs[pair_str] = d
                if bad_pairs and not pair_set.isdisjoint(bad_pairs):
                    for pair_str in map(join_space, zip(tokens, tokens[1:])):
                        d = bad_pairs.get(pair_str)
                        if d is not None:
                            found.append((idx, f"{rel}: [I22] retired name pair hash {d}"))
        return found

    indexed = [
        (idx, path, rel)
        for idx, (path, rel) in enumerate(entries)
        if path.suffix.lower() not in IMAGE_SUFFIXES
    ]
    workers = min(4, max(1, os.cpu_count() or 1))
    use_fork = (
        hashes is None
        and len(indexed) >= 40
        and workers > 1
        and hasattr(os, "fork")
        and sys.platform != "win32"
        and os.environ.get("MPW_LINT_SERIAL") != "1"
    )
    if use_fork:
        buckets = [[] for _ in range(workers)]
        loads = [0] * workers
        sized = []
        for idx, path, rel in indexed:
            if text_cache is not None and rel in text_cache:
                sz = len(text_cache[rel])
            else:
                try:
                    sz = os.path.getsize(path)
                except OSError:
                    sz = 0
            sized.append((sz, idx, path, rel))
        sized.sort(key=lambda item: (-item[0], item[1]))
        for sz, idx, path, rel in sized:
            bi = min(range(workers), key=loads.__getitem__)
            buckets[bi].append((idx, path, rel))
            loads[bi] += sz
        nonempty = [b for b in buckets if b]
        if len(nonempty) > 1:
            children = []
            fork_failed = False
            try:
                for bucket in nonempty[1:]:
                    r_fd, w_fd = os.pipe()
                    pid = os.fork()
                    if pid == 0:
                        os.close(r_fd)
                        try:
                            res = scan_bucket(bucket, None)
                            payload = json.dumps({"ok": True, "errors": res}).encode("utf-8")
                        except BaseException as exc:  # noqa: BLE001
                            payload = json.dumps({"ok": False, "error": repr(exc)}).encode("utf-8")
                        try:
                            with os.fdopen(w_fd, "wb") as wf:
                                wf.write(payload)
                        finally:
                            os._exit(0)
                    os.close(w_fd)
                    children.append((pid, r_fd))
            except OSError:
                fork_failed = True
                for pid, r_fd in children:
                    try:
                        os.close(r_fd)
                    except OSError:
                        pass
                    os.waitpid(pid, 0)
            if not fork_failed:
                collected = scan_bucket(nonempty[0], safe_tokens)
                child_error = None
                for pid, r_fd in children:
                    try:
                        with os.fdopen(r_fd, "rb") as rf:
                            msg = json.loads(rf.read().decode("utf-8"))
                        if msg.get("ok"):
                            collected.extend(msg["errors"])
                        elif child_error is None:
                            child_error = msg.get("error", "unknown child error")
                    finally:
                        os.waitpid(pid, 0)
                if child_error is not None:
                    raise RuntimeError(f"I22 worker failed: {child_error}")
                collected.sort(key=lambda item: item[0])
                for _, err in collected:
                    errors.append(err)
                return

    for _, err in scan_bucket(indexed, safe_tokens):
        errors.append(err)


def check_code_family_shapes(root, errors, *, owned_entries=None, text_cache=None):
    """I22b: retired catalog ids (C/P/TP/L families) stay out of image docs and examples."""
    if owned_entries is None:
        scopes = []
        for folder in (root / "references" / "image", root / "examples"):
            if folder.is_dir():
                scopes.extend(
                    (path, path.relative_to(root).as_posix())
                    for path in owned_files(folder)
                )
    else:
        scopes = [e for e in owned_entries if e[1].startswith("references/image/")] + [
            e for e in owned_entries if e[1].startswith("examples/")
        ]
    for path, rel in scopes:
        if path.suffix.lower() in IMAGE_SUFFIXES:
            continue
        try:
            text = read_cached_text(path, rel, text_cache)
        except (OSError, UnicodeDecodeError):
            continue
        if ("C" not in text and "P" not in text and "L" not in text) or not CODE_FAMILY_SCAN_RE.search(text):
            continue
        for match in CODE_FAMILY_RE.finditer(text):
            token = match.group(0)
            if rel == "references/image/soul-v2-director.md" and SOUL_LAYER_ALLOW.fullmatch(token):
                continue
            if rel.startswith(PRODUCT_MODEL_SCOPES) and PRODUCT_MODEL_TAIL.search(text[max(0, match.start() - 2):match.start()]):
                continue
            errors.append(f"{rel}:{line_of(text, match.start())}: [I22b] retired code-family token {token}")


def check_named_anchors(root, errors, *, text_cache=None):
    """I23: frozen heading strings exist when the owning file is present."""
    for rel, headings in NAMED_ANCHORS.items():
        if text_cache is not None and rel in text_cache:
            text = text_cache[rel]
        else:
            path = root / rel
            if not path.is_file():
                continue
            text = read_cached_text(path, rel, text_cache)
        for heading in headings:
            if heading not in text:
                errors.append(f"{rel}: [I23] missing named anchor {heading}")


def check_schema_enum_counts(texts, errors):
    """Optional surface-routing-11: documents must not restated schema enum cardinalities."""
    for name, text in texts.items():
        if (
            not name.startswith("references/")
            or name == "AGENTS.md"
            or "종" not in text
            or ("ar" not in text and "size" not in text and "quality" not in text)
        ):
            continue
        prev_pos = -1
        pos = text.find("종")
        while pos != -1:
            start = max(prev_pos + 1, pos - 64)
            window = text[start:pos + 1]
            match = ENUM_COUNT_RE.search(window)
            if match:
                errors.append(
                    f"{name}:{line_of(text, start + match.start())}: [I11] schema enum cardinality restated ({match.group(0)})"
                )
            prev_pos = pos
            pos = text.find("종", pos + 1)


def main():
    errors = []
    warnings = []
    today = lint_today()
    missing = [f for f in FILES if not (ROOT / f).exists()]
    if missing:
        fail([f"missing file: {m}" for m in missing])

    owned = owned_files(ROOT)
    owned_entries = [(path, path.relative_to(ROOT).as_posix()) for path in owned]
    md_entries = [(path, rel) for path, rel in owned_entries if rel.endswith(".md")]

    text_cache = {}
    stamp_texts = {}
    for path, rel in md_entries:
        txt = path.read_text(encoding="utf-8")
        text_cache[rel] = txt
        stamp_texts[rel] = txt

    scan_files = list(
        dict.fromkeys(
            name
            for name in ["SKILL.md", *(rel for _, rel in md_entries if rel.startswith("references/"))]
            if name in stamp_texts
        )
    )
    texts = {f: stamp_texts[f] for f in scan_files}

    top_refs = [
        rel for _, rel in md_entries
        if rel.startswith("references/") and rel.count("/") == 1 and rel != "references/adapters.md"
    ]
    tpl_refs = [rel for _, rel in md_entries if rel.startswith("references/templates/")]
    img_refs = [rel for _, rel in md_entries if rel.startswith("references/image/")]
    runtime_names = tuple(dict.fromkeys(["SKILL.md", *top_refs, *tpl_refs, *img_refs]))
    runtime_texts = {f: stamp_texts[f] for f in runtime_names if f in stamp_texts}

    # frontmatter
    skill = texts["SKILL.md"]
    m = FRONTMATTER_RE.match(skill)
    if not m:
        errors.append("SKILL.md: no frontmatter")
    else:
        fm = m.group(1)
        skill_version, metadata = parse_frontmatter(fm)
        if not skill_version:
            errors.append("frontmatter: version missing")
        check_version_digits(skill_version, errors)
        check_review_stamps(metadata, errors, today, warnings)
        check_platform_roster_stamp(ROOT, metadata, errors, text_cache=text_cache, today=today, warnings=warnings)

        check_plugin_skill_sync(ROOT, errors, text_cache=text_cache)

        try:
            pkg_version = json.loads(
                read_cached_text(ROOT / "package.json", "package.json", text_cache)
            ).get("version")
            if skill_version and pkg_version != skill_version:
                errors.append(f"version mismatch: package.json {pkg_version} != SKILL.md {skill_version}")
        except Exception as e:
            errors.append(f"package.json version check failed: {e}")

    # I0 — SKILL and references/** (except the surface-contract files) may describe
    # a surface-specific 2000-character contract, never a universal prompt constant.
    check_targets = ["SKILL.md"]
    check_targets += [f for f in texts.keys() if f.startswith("references/") and f not in {
        "references/image/surfaces.md",
        "references/image/surface-contracts.md",
        "references/image/surface-evidence.md",
    }]
    for f in check_targets:
        if f in texts:
            check_universal_2000_regression(texts[f], errors, f)

    # I17 — concrete S2 runtime values live in surfaces.md or the dated model roster.
    for f, s in stamp_texts.items():
        if f.startswith("references/") and f not in {
            "references/image/surfaces.md",
            "references/image/surface-contracts.md",
            "references/image/surface-evidence.md",
            "references/image/model-routing.md",
        }:
            check_s2_parameter_redefinition(s, errors, f)

    check_seed_engine_boundaries(stamp_texts, errors)

    check_contract_index_table(ROOT, errors, text_cache=text_cache)
    check_mj_flag_sync(ROOT, errors, text_cache=text_cache)

    # label == adjacent block length (전 FILES)
    for f, s in texts.items():
        check_labels(f, s, errors)

    # dated measurement/verification stamps and near-misses (all repository-owned Markdown)
    for f, s in stamp_texts.items():
        check_measurement_stamps(f, s, errors, today, warnings)
        check_verification_stamps(f, s, errors, today, warnings)
        check_measurement_near_misses(f, s, errors)
    # example blocks at or under 2000 characters, except files listed in EXAMPLE_LIMITS
    for f, s in texts.items():
        check_example_lengths(f, s, errors)
    check_examples_dir_lengths(ROOT, errors, owned_entries=owned_entries, text_cache=text_cache)

    # no approximate labels
    for f, s in texts.items():
        if "약 " in s and APPROX_LABEL_RE.search(s):
            errors.append(f"{f}: approximate length label found")

    # lookalike scan
    checked_chars = set()
    bad_chars = set()
    for f, s in texts.items():
        if s.isascii() or not LOOKALIKE_PRE_RE.search(s):
            continue
        chars = set(s)
        unseen = chars - checked_chars
        if unseen:
            checked_chars.update(unseen)
            for c in unseen:
                if unicodedata.category(c).startswith("L"):
                    cname = unicodedata.name(c, "")
                    if "CYRILLIC" in cname or "GREEK" in cname:
                        bad_chars.add(c)
        found_bad = chars & bad_chars
        if found_bad:
            errors.append(f"{f}: lookalike letters {sorted(found_bad)}")

    # canonical single definitions
    tm = texts.get("references/templates/common.md", "")
    if tm.count("추론 불가 슬롯 — 질문이 필요한 기준 (정본)") != 1:
        errors.append("non-inferable slot canon must appear exactly once in references/templates/common.md")

    # I1 — host names remain in adapters and host overlays, not the core.
    check_runtime_names(runtime_texts, errors)

    # I2 / I6 / I14 scan the full repository-owned documentation surface.
    check_links_and_orphans(ROOT, errors, md_entries=md_entries, text_cache=text_cache)
    check_plaintext_paths(ROOT, errors, md_entries=md_entries, repo_files=owned, text_cache=text_cache)
    check_key_fill_ratios(ROOT, errors, md_entries=md_entries, text_cache=text_cache)
    check_agent_skill_sync(ROOT, skill, errors, md_entries=md_entries, text_cache=text_cache)

    # I20 — published directories carry canon only, never backup/duplicate artifacts.
    check_distribution_artifacts(ROOT, errors, text_cache=text_cache)
    check_no_committed_plugin_build(ROOT, errors)

    check_validator_code_table(ROOT, errors, text_cache=text_cache)
    check_retired_name_hashes(ROOT, errors, owned_entries=owned_entries, text_cache=text_cache)
    check_code_family_shapes(ROOT, errors, owned_entries=owned_entries, text_cache=text_cache)
    check_named_anchors(ROOT, errors, text_cache=text_cache)
    check_schema_enum_counts(texts, errors)
    check_evidence_row_markers(
        "references/image/surface-evidence.md", stamp_texts.get("references/image/surface-evidence.md", ""), errors
    )

    for w in warnings: print("WARN", w, file=sys.stderr)
    if errors: fail(errors)
    total_labels = sum(len(pat.findall(s)) for needle, pat in LABEL_CHECKS[:2] for s in texts.values() if needle in s)
    print(f"OK — {len(texts)} files, {total_labels} measured labels, all checks passed")


if __name__ == "__main__":
    main()
