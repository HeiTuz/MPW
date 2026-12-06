#!/usr/bin/env python3
"""Check recorded model responses against mechanical MPW behavior cases."""
from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
from pathlib import Path
from typing import Any


ROOT = Path(__file__).resolve().parents[1]
DEFAULT_CASES = ROOT / "scripts" / "fixtures" / "behavioral" / "cases.json"
CHECK_PROMPT_SCRIPT = ROOT / "scripts" / "check_prompt.mjs"
FENCE_OPEN = re.compile(r"^ {0,3}(`{3,}|~{3,})(.*)$")
FENCE_CLOSE = re.compile(r"^ {0,3}([`~]+)[ \t]*$")
VALID_PROMPT_ENGINES = {"gpt-image", "unknown", "midjourney", "higgsfield", "seedream", "nano-banana", "soul", "video", "seedance", "grok-video", "genjutsu", "gemini-omni", "veo"}
VALID_PROMPT_PROFILES = {"native", "assembled"}
VALID_PROMPT_SURFACES = {"s1", "s2", "s3"}
VALID_PROMPT_CHANNELS = {"unbounded", "bounded"}
VALID_PROMPT_BLOCK_MODES = {"fenced_or_whole", "fenced_only", "whole"}


class InputError(ValueError):
    """Raised when an input file or its configuration is invalid."""


def read_json(path: Path, label: str) -> Any:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeError, json.JSONDecodeError) as error:
        raise InputError(f"cannot read {label} JSON {path}: {error}") from error


def require_string_list(value: Any, label: str, *, nonempty: bool = False) -> list[str]:
    if not isinstance(value, list) or any(not isinstance(item, str) for item in value):
        raise InputError(f"{label} must be a list of strings")
    if nonempty and any(not item for item in value):
        raise InputError(f"{label} entries must be nonempty strings")
    return value


def validate_format(value: Any, case_id: str) -> dict[str, Any] | None:
    label = f"case {case_id!r} format"
    if not isinstance(value, dict) or not isinstance(value.get("kind"), str):
        raise InputError(f"{label} must be an object with a kind")
    kind = value["kind"]
    if kind == "plain":
        if set(value) != {"kind"}:
            raise InputError(f"{label} plain objects may include kind and nothing else")
    elif kind == "code_blocks":
        allowed_keys = {"kind", "count"}
        extra = set(value) - allowed_keys - {"outside_prose"}
        if extra:
            raise InputError(f"{label} code_blocks accepts only kind, count, and optional outside_prose")
        if isinstance(value.get("count"), bool) or not isinstance(value.get("count"), int) or value["count"] < 0:
            raise InputError(f"{label} code_blocks requires a nonnegative integer count")
        if "outside_prose" in value and value["outside_prose"] not in ("forbid", "allow"):
            raise InputError(f"{label} outside_prose must be 'forbid' or 'allow'")
    elif kind == "json":
        if set(value) - {"kind", "keys"}:
            raise InputError(f"{label} json objects may include kind and keys only")
        if "keys" in value:
            keys = require_string_list(value["keys"], f"{label} keys")
            if len(set(keys)) != len(keys):
                raise InputError(f"{label} keys must be unique")
    else:
        raise InputError(f"{label} has unsupported kind {kind!r}")
    return value


def validate_prompt_check(value: Any, case_id: str) -> dict[str, Any]:
    label = f"case {case_id!r} prompt_check"
    if not isinstance(value, dict):
        raise InputError(f"{label} must be an object")
    allowed = {"engine", "profile", "surface", "channel", "fail_on_warnings", "blocks"}
    extra = set(value) - allowed
    if extra:
        raise InputError(f"{label} has unknown keys: {sorted(extra)}")
    config: dict[str, Any] = {
        "engine": value.get("engine", "gpt-image"),
        "profile": value.get("profile", "native"),
        "fail_on_warnings": value.get("fail_on_warnings", False),
        "blocks": value.get("blocks", "fenced_or_whole"),
    }
    if config["engine"] not in VALID_PROMPT_ENGINES:
        raise InputError(f"{label} engine must be one of {sorted(VALID_PROMPT_ENGINES)}")
    if config["profile"] not in VALID_PROMPT_PROFILES:
        raise InputError(f"{label} profile must be one of {sorted(VALID_PROMPT_PROFILES)}")
    if "surface" in value:
        if value["surface"] not in VALID_PROMPT_SURFACES:
            raise InputError(f"{label} surface must be one of {sorted(VALID_PROMPT_SURFACES)}")
        config["surface"] = value["surface"]
    if "channel" in value:
        if value["channel"] not in VALID_PROMPT_CHANNELS:
            raise InputError(f"{label} channel must be one of {sorted(VALID_PROMPT_CHANNELS)}")
        config["channel"] = value["channel"]
    if not isinstance(config["fail_on_warnings"], bool):
        raise InputError(f"{label} fail_on_warnings must be a boolean")
    if config["blocks"] not in VALID_PROMPT_BLOCK_MODES:
        raise InputError(f"{label} blocks must be one of {sorted(VALID_PROMPT_BLOCK_MODES)}")
    return config


def validate_regex_list(value: Any, label: str) -> list[re.Pattern[str]]:
    patterns = require_string_list(value, label, nonempty=True)
    compiled: list[re.Pattern[str]] = []
    for pattern in patterns:
        try:
            compiled.append(re.compile(pattern))
        except re.error as error:
            raise InputError(f"{label} contains invalid regex {pattern!r}: {error}") from error
    return compiled


def load_cases(path: Path) -> list[dict[str, Any]]:
    value = read_json(path, "cases")
    if isinstance(value, dict):
        value = value.get("cases")
    if not isinstance(value, list):
        raise InputError("cases JSON must be a list or an object containing a cases list")
    cases: list[dict[str, Any]] = []
    seen: set[str] = set()
    for index, case in enumerate(value):
        if not isinstance(case, dict):
            raise InputError(f"case at index {index} must be an object")
        allowed = {"id", "request", "context", "letter", "expected", "forbidden",
                   "semantic_checks", "format", "preserved_strings",
                   "per_block_preserved_strings", "forbidden_strings",
                   "forbidden_regex", "prompt_check", "auto_pass"}
        if set(case) - allowed:
            raise InputError(f"unknown case keys at index {index}: {sorted(set(case) - allowed)}")
        case_id = case.get("id")
        if not isinstance(case_id, str) or not case_id:
            raise InputError(f"case at index {index} must have a nonempty string id")
        if case_id in seen:
            raise InputError(f"duplicate case id {case_id!r}")
        seen.add(case_id)
        if "context" in case and not isinstance(case["context"], str):
            raise InputError(f"case {case_id!r} context must be a string")
        if "expected" in case:
            expected = case["expected"]
            if isinstance(expected, list):
                require_string_list(expected, f"case {case_id!r} expected")
            elif not isinstance(expected, str):
                raise InputError(f"case {case_id!r} expected must be a string or list of strings")
        if "semantic_checks" in case:
            require_string_list(case["semantic_checks"], f"case {case_id!r} semantic_checks")
        if "forbidden" in case:
            require_string_list(case["forbidden"], f"case {case_id!r} forbidden")
        if "preserved_strings" in case:
            require_string_list(case["preserved_strings"], f"case {case_id!r} preserved_strings", nonempty=True)
        if "per_block_preserved_strings" in case:
            require_string_list(case["per_block_preserved_strings"], f"case {case_id!r} per_block_preserved_strings", nonempty=True)
        if "forbidden_strings" in case:
            require_string_list(case["forbidden_strings"], f"case {case_id!r} forbidden_strings", nonempty=True)
        if "forbidden_regex" in case:
            case["_forbidden_regex"] = validate_regex_list(case["forbidden_regex"], f"case {case_id!r} forbidden_regex")
        else:
            case["_forbidden_regex"] = []
        if "auto_pass" in case and not isinstance(case["auto_pass"], bool):
            raise InputError(f"case {case_id!r} auto_pass must be a boolean")
        case["_prompt_check"] = validate_prompt_check(case["prompt_check"], case_id) if "prompt_check" in case else None
        case["_format"] = validate_format(case["format"], case_id) if "format" in case else None
        cases.append(case)
    return cases


def load_records(path: Path, label: str, known_ids: set[str]) -> dict[str, dict[str, Any]]:
    records = read_json(path, label)
    if not isinstance(records, list):
        raise InputError(f"{label} JSON must be a list")
    result: dict[str, dict[str, Any]] = {}
    for index, record in enumerate(records):
        if not isinstance(record, dict):
            raise InputError(f"{label} entry at index {index} must be an object")
        record_id = record.get("id")
        if not isinstance(record_id, str) or not record_id:
            raise InputError(f"{label} entry at index {index} must have a nonempty string id")
        if record_id in result:
            raise InputError(f"duplicate {label} id {record_id!r}")
        if record_id not in known_ids:
            raise InputError(f"unknown {label} id {record_id!r}")
        if label == "responses":
            if not isinstance(record.get("response"), str):
                raise InputError(f"response for {record_id!r} must be a string")
        else:
            verdict = record.get("verdict")
            reason = record.get("reason")
            if verdict not in ("pass", "fail"):
                raise InputError(f"review verdict for {record_id!r} must be 'pass' or 'fail'")
            if not isinstance(reason, str) or not reason.strip():
                raise InputError(f"review reason for {record_id!r} must be a nonempty string")
        result[record_id] = record
    return result


def check_format(response: str, config: dict[str, Any] | None) -> list[str]:
    if config is None:
        return []
    kind = config["kind"]
    fence_count, fence_errors, outside, saw_fence = scan_fences(response)
    if kind == "plain":
        return ["response contains a fenced code block"] if re.search(r"(?m)^[ \t>]*(?:`{3,}|~{3,})", response) else []
    if kind == "code_blocks":
        errors = list(fence_errors)
        if fence_count != config["count"]:
            errors.append(f"expected {config['count']} fenced code blocks, found {fence_count}")
        allow_outside = config.get("outside_prose", "forbid") == "allow"
        if outside.strip() and not allow_outside:
            errors.append("response contains prose outside fenced code blocks")
        return errors
    try:
        parsed = json.loads(response, parse_constant=reject_json_constant,
                            object_pairs_hook=unique_json_object)
    except (json.JSONDecodeError, ValueError) as error:
        return [f"response is not valid whole-response JSON: {error}"]
    if "keys" in config:
        if not isinstance(parsed, dict):
            return ["JSON response must be an object when exact keys are configured"]
        if set(parsed) != set(config["keys"]):
            return [f"JSON keys must exactly match {config['keys']!r}"]
    return []


def reject_json_constant(value: str) -> None:
    raise ValueError(f"non-standard JSON constant {value}")


def unique_json_object(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
    value: dict[str, Any] = {}
    for key, item in pairs:
        if key in value:
            raise ValueError(f"duplicate JSON object key {key!r}")
        value[key] = item
    return value


def scan_fences_with_blocks(response: str) -> tuple[int, list[str], str, bool, list[str]]:
    lines = response.splitlines(keepends=True)
    outside: list[str] = []
    errors: list[str] = []
    blocks: list[str] = []
    count = 0
    saw_fence = False
    index = 0
    while index < len(lines):
        line = lines[index].rstrip("\r\n")
        opening = FENCE_OPEN.match(line)
        if opening is None or (opening.group(1)[0] == "`" and "`" in opening.group(2)):
            outside.append(lines[index])
            index += 1
            continue

        saw_fence = True
        marker = opening.group(1)[0]
        fence_length = len(opening.group(1))
        closing_index = index + 1
        while closing_index < len(lines):
            candidate = FENCE_CLOSE.match(lines[closing_index].rstrip("\r\n"))
            if (candidate is not None and candidate.group(1)[0] == marker
                    and len(candidate.group(1)) >= fence_length
                    and len(set(candidate.group(1))) == 1):
                break
            closing_index += 1

        if closing_index == len(lines):
            errors.append("response contains an unmatched fenced code block")
            index += 1
            continue

        body = "".join(lines[index + 1:closing_index])
        if not body.strip():
            errors.append("response contains an empty fenced code block")
        blocks.append(body)
        count += 1
        index = closing_index + 1

    return count, errors, "".join(outside), saw_fence, blocks


def scan_fences(response: str) -> tuple[int, list[str], str, bool]:
    count, errors, outside, saw_fence, _ = scan_fences_with_blocks(response)
    return count, errors, outside, saw_fence


def extract_prompt_blocks(response: str, mode: str) -> list[str]:
    if mode == "whole":
        return [response] if response.strip() else []
    _, _, _, _, blocks = scan_fences_with_blocks(response)
    nonempty_blocks = [block for block in blocks if block.strip()]
    if mode == "fenced_only":
        return nonempty_blocks
    if nonempty_blocks:
        return nonempty_blocks
    return [response] if response.strip() else []


def run_prompt_checks_batch(jobs: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    if not jobs:
        return {}
    driver = (
        "import { pathToFileURL } from 'node:url';\n"
        "let raw = '';\n"
        "for await (const chunk of process.stdin) raw += chunk;\n"
        "const payload = JSON.parse(raw);\n"
        "const mod = await import(pathToFileURL(payload.script).href);\n"
        "const out = {};\n"
        "for (const job of payload.jobs) {\n"
        "  const res = mod.checkText(job.text, job.options);\n"
        "  out[job.key] = {\n"
        "    ok: Boolean(res.ok),\n"
        "    errors: (res.errors ?? []).map(e => ({ code: e.code, message: e.message })),\n"
        "    warnings: (res.warnings ?? []).map(w => ({ code: w.code, message: w.message })),\n"
        "  };\n"
        "}\n"
        "process.stdout.write(JSON.stringify(out));\n"
    )
    completed = subprocess.run(
        ["node", "--input-type=module", "-e", driver],
        input=json.dumps({"script": str(CHECK_PROMPT_SCRIPT), "jobs": jobs}),
        capture_output=True,
        text=True,
        check=False,
    )
    if completed.returncode != 0:
        raise RuntimeError(f"check_prompt batch failed (exit {completed.returncode}): {completed.stderr.strip()}")
    return json.loads(completed.stdout)


def semantic_criteria(case: dict[str, Any]) -> dict[str, list[str]]:
    criteria = {}
    for key in ("semantic_checks", "expected", "forbidden"):
        value = case.get(key)
        if isinstance(value, list) and value:
            criteria[key] = value
    return criteria


def check_case(case: dict[str, Any], response_record: dict[str, Any] | None,
               review: dict[str, Any] | None,
               prompt_check_results: dict[str, dict[str, Any]] | None = None) -> dict[str, Any]:
    case_id = case["id"]
    auto_pass = bool(case.get("auto_pass", False))
    result: dict[str, Any] = {
        "id": case_id,
        "status": "not_run",
        "errors": [],
        "manual_reason": review["reason"] if review else None,
        "unreviewed_semantic_criteria": {} if (review is not None or auto_pass) else semantic_criteria(case),
    }
    if response_record is None:
        return result

    response = response_record["response"]
    errors: list[str] = []
    if not response.strip():
        errors.append("response is empty")
    expected = case.get("expected")
    # Trailing whitespace at the very end of a chat reply is invisible to the reader and
    # varies by host, so it is ignored. Leading and interior whitespace must still match.
    if isinstance(expected, str) and response.rstrip() != expected.rstrip():
        errors.append("response does not exactly equal expected string")
    errors.extend(check_format(response, case.get("_format")))
    if "preserved_strings" in case:
        cursor = 0
        for preserved in case["preserved_strings"]:
            position = response.find(preserved, cursor)
            if position < 0:
                errors.append(f"preserved string missing or out of order: {preserved!r}")
                break
            cursor = position + len(preserved)
    if "per_block_preserved_strings" in case:
        _, _, _, _, fenced_blocks = scan_fences_with_blocks(response)
        if not fenced_blocks:
            errors.append("per_block_preserved_strings requires at least one fenced code block")
        else:
            for block_index, block in enumerate(fenced_blocks):
                for needle in case["per_block_preserved_strings"]:
                    if needle not in block:
                        errors.append(f"block {block_index} missing required string: {needle!r}")
    for forbidden_literal in case.get("forbidden_strings", []):
        if forbidden_literal in response:
            errors.append(f"response contains forbidden string: {forbidden_literal!r}")
    for pattern in case.get("_forbidden_regex", []):
        match = pattern.search(response)
        if match:
            errors.append(f"response matches forbidden regex {pattern.pattern!r}: {match.group(0)!r}")

    pc_config = case.get("_prompt_check")
    if pc_config is not None:
        blocks = extract_prompt_blocks(response, pc_config["blocks"])
        block_reports: list[dict[str, Any]] = []
        error_codes: list[str] = []
        warning_codes: list[str] = []
        if not blocks:
            errors.append("prompt_check found no non-empty prompt block to validate")
        else:
            if prompt_check_results is None:
                options = {
                    "engine": pc_config["engine"],
                    "profile": pc_config["profile"],
                }
                if "surface" in pc_config:
                    options["surface"] = pc_config["surface"]
                if "channel" in pc_config:
                    options["channel"] = pc_config["channel"]
                local_jobs = [
                    {"key": f"{case_id}#{idx}", "text": block, "options": options}
                    for idx, block in enumerate(blocks)
                ]
                prompt_check_results = run_prompt_checks_batch(local_jobs)
            for idx, _ in enumerate(blocks):
                pc_item = prompt_check_results.get(f"{case_id}#{idx}")
                if pc_item is None:
                    errors.append(f"prompt_check missing result for block {idx}")
                    continue
                b_errors = pc_item.get("errors", [])
                b_warnings = pc_item.get("warnings", [])
                b_error_codes = [item["code"] for item in b_errors]
                b_warning_codes = [item["code"] for item in b_warnings]
                error_codes.extend(b_error_codes)
                warning_codes.extend(b_warning_codes)
                block_reports.append({
                    "index": idx,
                    "ok": bool(pc_item.get("ok")),
                    "errors": b_error_codes,
                    "warnings": b_warning_codes,
                })
                for item in b_errors:
                    errors.append(f"prompt_check[block {idx}] {item['code']}: {item['message']}")
                if pc_config["fail_on_warnings"]:
                    for item in b_warnings:
                        errors.append(f"prompt_check[block {idx}] warning {item['code']}: {item['message']}")
        result["prompt_check"] = {
            "engine": pc_config["engine"],
            "profile": pc_config["profile"],
            "blocks_checked": len(block_reports),
            "error_count": len(error_codes),
            "warning_count": len(warning_codes),
            "error_codes": error_codes,
            "warning_codes": warning_codes,
            "blocks": block_reports,
        }

    result["errors"] = errors
    if errors or (review and review["verdict"] == "fail"):
        result["status"] = "failed"
    elif review and review["verdict"] == "pass":
        result["status"] = "passed"
    elif auto_pass:
        result["status"] = "passed"
        result["auto_passed"] = True
    else:
        result["status"] = "needs_review"
    return result


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cases", type=Path, default=DEFAULT_CASES)
    parser.add_argument("--responses", type=Path, required=True)
    parser.add_argument("--model", required=True)
    parser.add_argument("--revision", required=True)
    parser.add_argument("--reviews", type=Path)
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    try:
        cases = load_cases(args.cases)
        known_ids = {case["id"] for case in cases}
        responses = load_records(args.responses, "responses", known_ids)
        reviews = load_records(args.reviews, "reviews", known_ids) if args.reviews else {}
    except InputError as error:
        print(f"input error: {error}", file=sys.stderr)
        return 2

    batch_jobs: list[dict[str, Any]] = []
    for case in cases:
        pc_config = case.get("_prompt_check")
        response_record = responses.get(case["id"])
        if pc_config is None or response_record is None:
            continue
        blocks = extract_prompt_blocks(response_record["response"], pc_config["blocks"])
        options: dict[str, Any] = {
            "engine": pc_config["engine"],
            "profile": pc_config["profile"],
        }
        if "surface" in pc_config:
            options["surface"] = pc_config["surface"]
        if "channel" in pc_config:
            options["channel"] = pc_config["channel"]
        for idx, block in enumerate(blocks):
            batch_jobs.append({"key": f"{case['id']}#{idx}", "text": block, "options": options})

    try:
        prompt_check_results = run_prompt_checks_batch(batch_jobs)
    except RuntimeError as error:
        print(f"checker error: {error}", file=sys.stderr)
        return 2

    results = [check_case(case, responses.get(case["id"]), reviews.get(case["id"]), prompt_check_results) for case in cases]
    counts = {status: sum(result["status"] == status for result in results)
              for status in ("passed", "failed", "needs_review", "not_run")}
    pc_results = [result["prompt_check"] for result in results if "prompt_check" in result]
    prompt_check_summary = {
        "cases_checked": len(pc_results),
        "blocks_checked": sum(item["blocks_checked"] for item in pc_results),
        "blocks_with_errors": sum(1 for item in pc_results for block in item["blocks"] if block["errors"]),
        "blocks_with_warnings": sum(1 for item in pc_results for block in item["blocks"] if block["warnings"]),
        "total_errors": sum(item["error_count"] for item in pc_results),
        "total_warnings": sum(item["warning_count"] for item in pc_results),
    }
    ok = bool(results) and counts["passed"] == len(results)
    report = {
        "model": args.model,
        "revision": args.revision,
        "counts": counts,
        "prompt_check_summary": prompt_check_summary,
        "results": results,
        "ok": ok,
    }
    print(json.dumps(report, ensure_ascii=False, indent=2))
    if ok:
        return 0
    if counts["failed"]:
        return 1
    if counts["needs_review"] or counts["not_run"]:
        return 3
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
