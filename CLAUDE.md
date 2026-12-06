# CLAUDE.md

운영 정본·하드라인·핸드오프·배포 게이트는 [AGENTS.md](AGENTS.md)를 따른다. 충돌 시 `AGENTS.md`가 우선한다.

- 산출물: `SKILL.md` + `references/**` (검증·빌드·릴리스 명령은 `package.json` `scripts` 참조; `npm test`가 `scripts/lint.py`, `scripts/test_*`, `scripts/check_prompt.mjs --test`를 실행).
- `docs-internal/`은 gitignore 대상인 운영자 전용 디렉터리다.
