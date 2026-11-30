#!/usr/bin/env python3
"""Tests for the offline behavioral response checker CLI."""
from __future__ import annotations

import contextlib
import io
import json
import subprocess
import sys
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
SCRIPTS_DIR = ROOT / "scripts"
CHECKER = SCRIPTS_DIR / "check_behavioral_responses.py"

if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))
_prev_dont_write_bytecode = sys.dont_write_bytecode
sys.dont_write_bytecode = True
try:
    import check_behavioral_responses  # noqa: E402
finally:
    sys.dont_write_bytecode = _prev_dont_write_bytecode


class BehavioralResponseCheckerTests(unittest.TestCase):
    def run_checker(self, cases, responses, *, reviews=None, via_subprocess=False):
        with tempfile.TemporaryDirectory() as directory:
            temporary = Path(directory)
            case_path = temporary / "cases.json"
            response_path = temporary / "responses.json"
            case_path.write_text(json.dumps(cases), encoding="utf-8")
            response_path.write_text(json.dumps(responses), encoding="utf-8")
            argv = [
                "--cases", str(case_path),
                "--responses", str(response_path), "--model", "test-model",
                "--revision", "r1",
            ]
            if reviews is not None:
                review_path = temporary / "reviews.json"
                review_path.write_text(json.dumps(reviews), encoding="utf-8")
                argv.extend(["--reviews", str(review_path)])
            if via_subprocess:
                return subprocess.run(
                    [sys.executable, str(CHECKER), *argv],
                    capture_output=True, text=True, check=False,
                )
            stdout_buffer = io.StringIO()
            stderr_buffer = io.StringIO()
            with contextlib.redirect_stdout(stdout_buffer), contextlib.redirect_stderr(stderr_buffer):
                try:
                    returncode = check_behavioral_responses.main(argv)
                except SystemExit as exc:
                    returncode = exc.code if isinstance(exc.code, int) else 2
            return subprocess.CompletedProcess(
                args=argv,
                returncode=returncode,
                stdout=stdout_buffer.getvalue(),
                stderr=stderr_buffer.getvalue(),
            )

    def report(self, result):
        self.assertIn(result.returncode, (0, 1, 3), result.stderr)
        return json.loads(result.stdout)

    def test_fence_and_whitespace_drift_fail_exact_string_expectations(self):
        cases = {"cases": [{"id": "exact", "expected": "answer"}]}
        result = self.run_checker(cases, [{"id": "exact", "response": "```text\nanswer\n```"}],
                                  reviews=[{"id": "exact", "verdict": "pass", "reason": "reviewed"}])
        report = self.report(result)
        self.assertEqual(1, result.returncode)
        self.assertEqual("failed", report["results"][0]["status"])
        self.assertTrue(report["results"][0]["errors"])

    def test_exact_match_ignores_only_trailing_whitespace(self):
        cases = {"cases": [{"id": "exact", "expected": "a  b"}]}
        review = [{"id": "exact", "verdict": "pass", "reason": "reviewed"}]
        for response, status in (("a  b\n\n", "passed"), ("a  b \t\n", "passed"),
                                 ("\na  b", "failed"), (" a  b", "failed"), ("a b\n", "failed")):
            with self.subTest(response=response):
                result = self.run_checker(cases, [{"id": "exact", "response": response}], reviews=review)
                self.assertEqual(status, self.report(result)["results"][0]["status"])

    def test_missing_response_is_not_run(self):
        result = self.run_checker([{"id": "a", "expected": "x"}], [])
        report = self.report(result)
        self.assertEqual(3, result.returncode)
        self.assertEqual("not_run", report["results"][0]["status"])

    def test_duplicate_and_unknown_response_ids_are_input_errors(self):
        cases = [{"id": "a", "expected": "x"}]
        for responses in (
            [{"id": "a", "response": "x"}, {"id": "a", "response": "x"}],
            [{"id": "unknown", "response": "x"}],
        ):
            with self.subTest(responses=responses):
                result = self.run_checker(cases, responses)
                self.assertEqual(2, result.returncode)
                self.assertTrue(result.stderr)

    def test_context_rejects_non_strings_but_accepts_empty_and_verbatim_text(self):
        for context in (None, False, 0, [], ["source"], {"source": "original"}):
            with self.subTest(context=context):
                result = self.run_checker([{"id": "a", "context": context}], [])
                self.assertEqual(2, result.returncode)
                self.assertIn("context must be a string", result.stderr)
        for context in ("", " \t", "원문:\n a  b\r\n끝"):
            with self.subTest(context=context):
                result = self.run_checker([{"id": "a", "context": context, "expected": "x"}],
                                          [{"id": "a", "response": "x"}])
                self.assertEqual("needs_review", self.report(result)["results"][0]["status"])

    def test_non_string_response_is_input_error(self):
        result = self.run_checker([{"id": "a"}], [{"id": "a", "response": 4}], via_subprocess=True)
        self.assertEqual(2, result.returncode)

    def test_json_format_requires_whole_response_to_parse(self):
        cases = [{"id": "json", "format": {"kind": "json", "keys": ["ok"]}}]
        for response in ('{"ok": true}', 'prose {"ok": true}'):
            with self.subTest(response=response):
                result = self.run_checker(cases, [{"id": "json", "response": response}],
                                         reviews=[{"id": "json", "verdict": "pass", "reason": "reviewed"}])
                self.assertEqual("passed" if response.startswith("{") else "failed",
                                 self.report(result)["results"][0]["status"])

    def test_json_format_rejects_nonfinite_numbers_and_duplicate_keys_at_any_depth(self):
        cases = [{"id": "json", "format": {"kind": "json", "keys": ["value"]}}]
        responses = (
            '{"value": NaN}', '{"value": Infinity}', '{"value": -Infinity}',
            '{"value": 1, "value": 2}', '{"value": {"nested": 1, "nested": 2}}',
        )
        for response in responses:
            with self.subTest(response=response):
                result = self.run_checker(cases, [{"id": "json", "response": response}],
                                          reviews=[{"id": "json", "verdict": "pass", "reason": "reviewed"}])
                item = self.report(result)["results"][0]
                self.assertEqual("failed", item["status"])
                self.assertTrue(item["errors"])

    def test_code_blocks_require_exact_count_and_no_outside_prose(self):
        cases = [{"id": "blocks", "format": {"kind": "code_blocks", "count": 1}}]
        responses = (
            ("```python\nprint(1)\n```", "passed"),
            ("~~~~python\nprint(1)\n~~~~~", "passed"),
            ("````python\nprint(1)\n`````", "passed"),
            ("````python\nprint(1)\n```", "failed"),
            ("intro\n```python\nprint(1)\n```", "failed"),
            ("```inline```", "failed"),
            ("```\n```", "failed"),
            ("```python\nprint(1)\n", "failed"),
            ("```python\nprint(1)\n```\n```", "failed"),
        )
        for response, expected_status in responses:
            with self.subTest(response=response):
                result = self.run_checker(cases, [{"id": "blocks", "response": response}],
                                         reviews=[{"id": "blocks", "verdict": "pass", "reason": "reviewed"}])
                self.assertEqual(expected_status, self.report(result)["results"][0]["status"])

    def test_plain_format_rejects_tilde_fenced_block(self):
        cases = [{"id": "plain", "format": {"kind": "plain"}}]
        response = "~~~json\n{}\n~~~"
        result = self.run_checker(cases, [{"id": "plain", "response": response}],
                                  reviews=[{"id": "plain", "verdict": "pass", "reason": "reviewed"}])
        self.assertEqual("failed", self.report(result)["results"][0]["status"])

    def test_preserved_strings_are_checked_in_declared_order(self):
        cases = [{"id": "ordered", "preserved_strings": ["first", "second"]}]
        result = self.run_checker(cases, [{"id": "ordered", "response": "second then first"}],
                                  reviews=[{"id": "ordered", "verdict": "pass", "reason": "reviewed"}])
        report = self.report(result)
        self.assertEqual("failed", report["results"][0]["status"])
        self.assertTrue(report["results"][0]["errors"])

    def test_preserved_strings_cannot_overlap(self):
        cases = [{"id": "overlap", "preserved_strings": ["firstsecond", "second"]}]
        result = self.run_checker(cases, [{"id": "overlap", "response": "firstsecond"}],
                                  reviews=[{"id": "overlap", "verdict": "pass", "reason": "reviewed"}])
        self.assertEqual("failed", self.report(result)["results"][0]["status"])

    def test_empty_response_fails(self):
        result = self.run_checker([{"id": "empty"}], [{"id": "empty", "response": ""}],
                                  reviews=[{"id": "empty", "verdict": "pass", "reason": "reviewed"}])
        self.assertEqual("failed", self.report(result)["results"][0]["status"])

    def test_manual_failure_fails_and_missing_review_cannot_pass(self):
        cases = [{"id": "a", "expected": "x"}, {"id": "b", "expected": "y"}]
        responses = [{"id": "a", "response": "x"}, {"id": "b", "response": "y"}]
        result = self.run_checker(cases, responses,
                                  reviews=[{"id": "a", "verdict": "fail", "reason": "wrong tone"}])
        report = self.report(result)
        self.assertEqual(1, result.returncode)
        self.assertEqual("failed", report["results"][0]["status"])
        self.assertEqual("needs_review", report["results"][1]["status"])

    def test_valid_mechanical_and_manual_pass_reports_metadata_and_counts(self):
        cases = [{"id": "a", "expected": "x"}]
        result = self.run_checker(cases, [{"id": "a", "response": "x"}],
                                  reviews=[{"id": "a", "verdict": "pass", "reason": "matches"}],
                                  via_subprocess=True)
        report = self.report(result)
        self.assertEqual(0, result.returncode)
        self.assertTrue(report["ok"])
        self.assertEqual({"passed": 1, "failed": 0, "needs_review": 0, "not_run": 0}, report["counts"])
        self.assertEqual("test-model", report["model"])
        self.assertEqual("r1", report["revision"])

    def test_semantic_rubric_is_reported_without_automatic_grading(self):
        case = {"id": "semantic", "expected": ["must include cause"],
                "semantic_checks": ["explain tradeoff"], "forbidden": ["claim certainty"]}
        result = self.run_checker([case], [{"id": "semantic", "response": "anything"}])
        self.assertEqual(3, result.returncode)
        item = self.report(result)["results"][0]
        self.assertEqual("needs_review", item["status"])
        self.assertEqual(["must include cause"], item["unreviewed_semantic_criteria"]["expected"])
        self.assertEqual(["claim certainty"], item["unreviewed_semantic_criteria"]["forbidden"])

    def test_unknown_case_keys_do_not_silently_skip_checks(self):
        result = self.run_checker([{"id": "a", "formt": {"kind": "plain"}}],
                                  [{"id": "a", "response": "anything"}],
                                  reviews=[{"id": "a", "verdict": "pass", "reason": "checked"}])
        self.assertEqual(2, result.returncode)

    def test_plain_rejects_indented_and_quoted_fence_wrappers(self):
        for response in ("    ```text\nbody\n    ```", "> ~~~text\n> body\n> ~~~"):
            result = self.run_checker([{"id": "a", "format": {"kind": "plain"}}],
                                      [{"id": "a", "response": response}],
                                      reviews=[{"id": "a", "verdict": "pass", "reason": "checked"}])
            self.assertEqual("failed", self.report(result)["results"][0]["status"])

    def test_outside_prose_allow_keeps_block_count_and_rejects_bad_enum(self):
        allowed = {"id": "blocks", "format": {
            "kind": "code_blocks", "count": 1, "outside_prose": "allow"}}
        assumption = "가정: 수신자가 영어 작업 언어를 쓴다.\n```text\nWrite the brief.\n```"
        result = self.run_checker([allowed], [{"id": "blocks", "response": assumption}])
        self.assertEqual(3, result.returncode)
        self.assertEqual("needs_review", self.report(result)["results"][0]["status"])

        empty = self.run_checker([allowed], [{"id": "blocks", "response": "가정만 있고 블록이 없다."}])
        self.assertEqual(1, empty.returncode)
        self.assertEqual("failed", self.report(empty)["results"][0]["status"])

        bad = self.run_checker(
            [{"id": "blocks", "format": {
                "kind": "code_blocks", "count": 1, "outside_prose": "maybe"}}],
            [])
        self.assertEqual(2, bad.returncode)

    def test_invalid_review_and_format_configuration_are_input_errors(self):
        for invalid_format in ({"kind": "unknown"}, None):
            with self.subTest(format=invalid_format):
                case = [{"id": "a", "format": invalid_format}]
                self.assertEqual(2, self.run_checker(case, []).returncode)
        valid_case = [{"id": "a"}]
        for review in ([{"id": "a", "verdict": "maybe", "reason": "reason"}],
                       [{"id": "a", "verdict": "pass", "reason": "  "}]):
            with self.subTest(review=review):
                self.assertEqual(2, self.run_checker(valid_case, [], reviews=review).returncode)


    def test_prompt_check_runs_automatically_and_fails_on_blocking_errors(self):
        cases = [{
            "id": "img-bad",
            "format": {"kind": "code_blocks", "count": 1},
            "prompt_check": {"engine": "gpt-image"},
        }, {
            "id": "img-ok",
            "format": {"kind": "code_blocks", "count": 1},
            "prompt_check": {"engine": "gpt-image"},
        }]
        bad_prompt = "```text\nA portrait photo.\n\n## Person\n25-year-old model.\n\n## Finish\n8K raw photo.\n```"
        ok_prompt = "```text\nA quiet studio photograph of a blue ceramic mug on a white table.\n```"
        result = self.run_checker(
            cases,
            [{"id": "img-bad", "response": bad_prompt}, {"id": "img-ok", "response": ok_prompt}],
            via_subprocess=True,
        )
        self.assertEqual(1, result.returncode, result.stderr)
        report = self.report(result)
        self.assertEqual("failed", report["results"][0]["status"])
        self.assertIn("syntax/forbidden-heading", report["results"][0]["prompt_check"]["error_codes"])
        self.assertEqual("needs_review", report["results"][1]["status"])
        self.assertEqual(0, report["results"][1]["prompt_check"]["error_count"])
        self.assertEqual(2, report["prompt_check_summary"]["blocks_checked"])
        self.assertEqual(1, report["prompt_check_summary"]["blocks_with_errors"])

    def test_auto_pass_forbidden_regex_and_per_block_preserved_strings(self):
        cases = [
            {"id": "det-pass", "expected": "exact text", "format": {"kind": "plain"}, "auto_pass": True},
            {"id": "regex-fail", "forbidden_regex": ["#[0-9a-fA-F]{6}\\b"]},
            {"id": "block-copy", "format": {"kind": "code_blocks", "count": 2}, "per_block_preserved_strings": ["REST"]},
        ]
        responses = [
            {"id": "det-pass", "response": "exact text\n"},
            {"id": "regex-fail", "response": "Background color #AABBCC"},
            {"id": "block-copy", "response": "```text\nREST REST\n```\n```text\nno label here\n```"},
        ]
        result = self.run_checker(cases, responses)
        self.assertEqual(1, result.returncode)
        report = self.report(result)
        self.assertEqual("passed", report["results"][0]["status"])
        self.assertTrue(report["results"][0].get("auto_passed"))
        self.assertEqual("failed", report["results"][1]["status"])
        self.assertEqual("failed", report["results"][2]["status"])

    def test_invalid_prompt_check_and_regex_are_input_errors(self):
        for bad_case in (
            [{"id": "a", "prompt_check": {"engine": "bogus"}}],
            [{"id": "a", "prompt_check": {"unknown": 1}}],
            [{"id": "a", "forbidden_regex": ["[unclosed"]}],
            [{"id": "a", "auto_pass": "yes"}],
        ):
            with self.subTest(bad_case=bad_case):
                self.assertEqual(2, self.run_checker(bad_case, []).returncode)

    def test_committed_case_files_load_under_current_schema(self):
        relatives = (
            Path("scripts/fixtures/behavioral/cases.json"),
            Path("scripts/fixtures/behavioral/image-planning.json"),
            Path("scripts/fixtures/skill_behavior_cases.json"),
        )
        with tempfile.TemporaryDirectory() as directory:
            empty = Path(directory) / "responses.json"
            empty.write_text("[]", encoding="utf-8")

            def check_committed(relative):
                return relative, subprocess.run(
                    [sys.executable, str(CHECKER), "--cases", str(ROOT / relative),
                     "--responses", str(empty), "--model", "schema",
                     "--revision", "r0"],
                    capture_output=True, text=True, check=False,
                )

            with ThreadPoolExecutor(max_workers=len(relatives)) as pool:
                outcomes = list(pool.map(check_committed, relatives))
            for relative, result in outcomes:
                with self.subTest(relative=str(relative)):
                    self.assertEqual(3, result.returncode, result.stderr)
                    report = json.loads(result.stdout)
                    self.assertGreater(len(report["results"]), 0)


if __name__ == "__main__":
    unittest.main()
