#!/usr/bin/env python3
"""Regression tests for lint.py review and measurement stamp checks."""
import importlib.util
from datetime import date, timedelta
import os
from pathlib import Path
import unittest
from unittest.mock import patch


LINT_PATH = Path(__file__).with_name("lint.py")
SPEC = importlib.util.spec_from_file_location("heituz_lint", LINT_PATH)
lint = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(lint)


class SixMonthsBeforeTests(unittest.TestCase):
    def test_year_boundary_and_end_of_month_clamping(self):
        self.assertEqual(lint.six_months_before(date(2026, 1, 31)), date(2025, 7, 31))
        self.assertEqual(lint.six_months_before(date(2026, 8, 31)), date(2026, 2, 28))
        self.assertEqual(lint.six_months_before(date(2024, 8, 31)), date(2024, 2, 29))


class ReviewStampTests(unittest.TestCase):
    TODAY = date(2026, 8, 31)

    def check(self, value):
        errors = []
        lint.check_review_stamps(
            {field: value for field in lint.REVIEW_STAMP_FIELDS}, errors, self.TODAY
        )
        return errors

    def test_fresh_and_exact_cutoff_pass(self):
        self.assertEqual(self.check("2026-08-31"), [])
        self.assertEqual(self.check("2026-02-28"), [])

    def test_one_day_ahead_is_timezone_skew_not_a_typo(self):
        # An author east of UTC stamps their local date; CI ages it in UTC and
        # reads it one day ahead. Exactly one day is tolerated, two is not.
        self.assertEqual(self.check("2026-09-01"), [])
        self.assertIn("future-dated review stamp", self.check("2026-09-02")[0])

    def test_stale_future_invalid_and_date_object(self):
        self.assertIn("6-month re-verification", self.check("2026-02-27")[0])
        self.assertIn("future-dated review stamp", self.check("2026-09-02")[0])
        self.assertIn("must be a YYYY-MM-DD string", self.check("invalid")[0])
        self.assertEqual(self.check(date(2026, 8, 31)), [])


class MeasurementStampTests(unittest.TestCase):
    TODAY = date(2026, 8, 31)

    def check(self, text):
        errors = []
        lint.check_measurement_stamps("fixture.md", text, errors, self.TODAY)
        return errors

    def test_age_future_invalid_month_and_suffix(self):
        self.assertEqual(self.check("(2026-02 실측)"), [])
        self.assertIn("6-month re-verification", self.check("(2026-01 실측)")[0])
        self.assertIn("future-dated measurement stamp", self.check("(2026-09 실측)")[0])
        self.assertIn("invalid measurement stamp", self.check("(2026-13 실측)")[0])
        self.assertEqual(self.check("(2026-07 실측, 표본 확인)"), [])

    def test_unclosed_multiline_stamp_is_not_canonical_but_near_missed(self):
        text = "(2026-02 실측, 계속\n다음 줄)"
        self.assertEqual(self.check(text), [])
        errors = []
        lint.check_measurement_near_misses("fixture.md", text, errors)
        self.assertIn("noncanonical measurement stamp", errors[0])


class NearMissTests(unittest.TestCase):
    def test_detects_only_date_bearing_noncanonical_forms(self):
        errors = []
        lint.check_measurement_near_misses("fixture.md", "실측 2026-07", errors)
        self.assertIn("fixture.md:1: noncanonical measurement stamp", errors[0])
        for text in ("(312바이트 실측)", "실측: 215바이트", "plain 2026-07"):
            errors = []
            lint.check_measurement_near_misses("fixture.md", text, errors)
            self.assertEqual(errors, [])
    def test_repository_markdown_scope_includes_agents_and_examples(self):
        from tempfile import TemporaryDirectory

        with TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "agents").mkdir()
            (root / "examples").mkdir()
            (root / ".cache").mkdir()
            (root / "agents" / "AGENTS.md").write_text("agent", encoding="utf-8")
            (root / "examples" / "README.md").write_text("example", encoding="utf-8")
            (root / ".cache" / "ignored.md").write_text("ignored", encoding="utf-8")
            names = {
                path.relative_to(root).as_posix()
                for path in lint.markdown_files(root)
            }

        self.assertEqual(names, {"agents/AGENTS.md", "examples/README.md"})


class VerificationStampTests(unittest.TestCase):
    TODAY = date(2026, 8, 31)

    def check(self, text):
        errors = []
        lint.check_verification_stamps("fixture.md", text, errors, self.TODAY)
        return errors

    def test_stale_fresh_reconfirmed_and_publication_ignored(self):
        self.assertIn("verification stamp", self.check("(2026-01 런타임 확인)")[0])
        self.assertEqual(self.check("(2026-07 공식 문서 확인)"), [])
        self.assertEqual(self.check("(2026-01 적용, 2026-07 재확인)"), [])
        self.assertEqual(self.check("(2025-04-01 게시)"), [])

    def test_measurement_overlap_is_skipped(self):
        errors = []
        lint.check_verification_stamps("fixture.md", "(2026-01 실측 확인)", errors, self.TODAY)
        self.assertEqual([], errors)


class FrontmatterParserTests(unittest.TestCase):
    def test_version_in_metadata_matches_legacy_version_and_package(self):
        frontmatter = '''name: mpw
metadata:
  version: "2.28.0"
  model_claims_reviewed_at: "2026-09-06"
  platform_roster_reviewed_at: "2026-09-06"
'''
        fallback_version, fallback = lint.parse_frontmatter(frontmatter, use_yaml=False)
        yaml_version, yaml_metadata = lint.parse_frontmatter(frontmatter, use_yaml=True)
        self.assertEqual(fallback_version, "2.28.0")
        self.assertEqual(fallback_version, yaml_version)
        self.assertEqual(fallback, yaml_metadata)
        legacy = frontmatter.replace('  version: "2.28.0"\n', '')
        for use_yaml in (False, True):
            version, _ = lint.parse_frontmatter('version: 2.28.0\n' + legacy, use_yaml=use_yaml)
            self.assertEqual(version, "2.28.0")

    def test_fallback_matches_pyyaml_for_review_fields(self):
        frontmatter = """version: 2.12.0
metadata:
  model_claims_reviewed_at: \"2026-07-07\"
  platform_roster_reviewed_at: 2026-07-10
model_claims_reviewed_at: 2031-01-01
"""
        _, fallback = lint.parse_frontmatter(frontmatter, use_yaml=False)
        _, yaml_metadata = lint.parse_frontmatter(frontmatter, use_yaml=True)
        self.assertEqual(fallback, yaml_metadata)
        self.assertNotIn("2031-01-01", fallback.values())

    def test_fallback_matches_pyyaml_with_blank_lines_and_comments(self):
        frontmatter = """version: 2.12.0
metadata:
  category: prompt-writing
  # 검증 스탬프
  model_claims_reviewed_at: 2026-07-07  # 주석
"""
        keep = "  platform_roster_reviewed_at: \"2026-07-10\"\n"
        frontmatter += "\n" + keep + "updated: 2026-07-16\n"
        _, fallback = lint.parse_frontmatter(frontmatter, use_yaml=False)
        _, yaml_metadata = lint.parse_frontmatter(frontmatter, use_yaml=True)
        review = {field: yaml_metadata.get(field) for field in (*lint.REVIEW_STAMP_FIELDS, "platform_roster_reviewed_at")}
        self.assertEqual(fallback, review)
        self.assertEqual(fallback["model_claims_reviewed_at"], "2026-07-07")
        self.assertEqual(fallback["platform_roster_reviewed_at"], "2026-07-10")


class ExpiryWarningTests(unittest.TestCase):
    """30-day pre-expiry warnings; the clock is always injected, never read."""

    def test_expiry_dates_match_the_failing_rule(self):
        self.assertEqual(lint.month_stamp_expiry(2026, 7), date(2027, 2, 1))
        self.assertEqual(lint.month_stamp_expiry(2026, 6), date(2027, 1, 1))
        self.assertEqual(lint.month_stamp_expiry(2026, 12), date(2027, 7, 1))
        for reviewed in (date(2026, 9, 5), date(2026, 8, 31), date(2026, 1, 31)):
            expiry = lint.review_stamp_expiry(reviewed)
            for today, stale in ((expiry - timedelta(days=1), False), (expiry, True)):
                errors = []
                lint.check_review_stamps({f: reviewed.isoformat() for f in lint.REVIEW_STAMP_FIELDS}, errors, today)
                self.assertEqual(bool(errors), stale, (reviewed, today))

    def measurement(self, today):
        errors, warnings = [], []
        lint.check_measurement_stamps("f.md", "(2026-07 실측)", errors, today, warnings)
        return errors, warnings

    def test_measurement_warns_only_inside_the_window(self):
        self.assertEqual(self.measurement(date(2027, 1, 1)), ([], []))
        errors, warnings = self.measurement(date(2027, 1, 2))
        self.assertEqual(errors, [])
        self.assertIn("f.md:1: (2026-07 실측) expires 2027-02-01 (30d left)", warnings[0])
        self.assertEqual(self.measurement(date(2027, 1, 31))[0], [])
        errors, warnings = self.measurement(date(2027, 2, 1))
        self.assertIn("6-month re-verification", errors[0])
        self.assertEqual(warnings, [])

    def test_verification_and_review_stamps_warn(self):
        errors, warnings = [], []
        lint.check_verification_stamps("f.md", "(2026-07-25 스키마 직접 확인)", errors, date(2027, 1, 20), warnings)
        self.assertEqual((errors, len(warnings)), ([], 1))
        errors, warnings = [], []
        lint.check_review_stamps(
            {f: "2026-09-05" for f in lint.REVIEW_STAMP_FIELDS}, errors, date(2027, 2, 20), warnings
        )
        self.assertEqual((errors, len(warnings)), ([], len(lint.REVIEW_STAMP_FIELDS)))
        self.assertIn("expires 2027-03-06", warnings[0])

    def test_warnings_are_optional_for_existing_callers(self):
        errors = []
        lint.check_measurement_stamps("f.md", "(2026-07 실측)", errors, date(2027, 1, 15))
        self.assertEqual(errors, [])

    def test_clock_override_from_environment(self):
        with patch.dict(os.environ, {lint.TODAY_ENV: "2027-01-15"}):
            self.assertEqual(lint.lint_today(), date(2027, 1, 15))
        with patch.dict(os.environ, {lint.TODAY_ENV: "2027-13-45"}):
            with self.assertRaises(SystemExit) as raised:
                lint.lint_today()
        self.assertIn(lint.TODAY_ENV, str(raised.exception))


class EvidenceRowMarkerTests(unittest.TestCase):
    def check(self, text):
        errors = []
        lint.check_evidence_row_markers("evidence.md", text, errors)
        return errors

    def test_dash_row_rejects_unverified_marker(self):
        self.assertIn("evidence.md:1:", self.check("| 항목 | 근거 **[미확인]** | — |")[0])

    def test_dash_row_with_trailing_empty_cell_or_escaped_pipe(self):
        self.assertTrue(self.check("| 항목 | 근거 **[미확인]** | — | |"))
        self.assertTrue(self.check(r"| a \| b | **[미확인]** | — |"))

    def test_allowed_rows(self):
        self.assertEqual(self.check("| 항목 | 근거 **[미확인]** | 2026-10-04 |"), [])
        self.assertEqual(self.check("| 항목 | 런타임 배선 값 | — |"), [])
        self.assertEqual(self.check("| 항목 | 근거 **[미확인]** | 2026-10-04 | |"), [])
        self.assertEqual(self.check("확인일이 `—`인 행에는 **[미확인]**을 달지 않는다."), [])

    def test_current_evidence_file_passes(self):
        path = lint.ROOT / "references/image/surface-evidence.md"
        self.assertEqual(self.check(path.read_text(encoding="utf-8")), [])


class PlatformRosterStampTests(unittest.TestCase):
    def test_matches_and_detects_drift_with_model_routing_snapshot(self):
        from tempfile import TemporaryDirectory

        with TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "references" / "image").mkdir(parents=True)
            (root / "agents" / "plugin").mkdir(parents=True)
            (root / "references" / "image" / "model-routing.md").write_text(
                "<!-- roster-snapshot: 2026-11-25 -->\n", encoding="utf-8"
            )
            (root / "agents" / "plugin" / "SKILL.md").write_text(
                "---\nmetadata:\n  platform_roster_reviewed_at: \"2026-11-25\"\n---\n",
                encoding="utf-8",
            )
            errors = []
            lint.check_platform_roster_stamp(root, {"platform_roster_reviewed_at": "2026-11-25"}, errors)
            self.assertEqual(errors, [])

            drift_errors = []
            lint.check_platform_roster_stamp(root, {"platform_roster_reviewed_at": "2026-10-10"}, drift_errors)
            self.assertEqual(len(drift_errors), 1)
            self.assertIn("2026-10-10 != model-routing.md roster-snapshot 2026-11-25", drift_errors[0])

            missing_errors = []
            lint.check_platform_roster_stamp(root, {}, missing_errors)
            self.assertEqual(len(missing_errors), 1)
            self.assertIn("platform_roster_reviewed_at missing", missing_errors[0])

    def test_roster_snapshot_30_90_day_lifecycle(self):
        from tempfile import TemporaryDirectory

        def run_age(snapshot_str, today):
            with TemporaryDirectory() as directory:
                root = Path(directory)
                (root / "references" / "image").mkdir(parents=True)
                (root / "references" / "image" / "model-routing.md").write_text(
                    f"<!-- roster-snapshot: {snapshot_str} -->\n", encoding="utf-8"
                )
                errors, warnings = [], []
                lint.check_platform_roster_stamp(
                    root, {"platform_roster_reviewed_at": snapshot_str}, errors, today=today, warnings=warnings
                )
                return errors, warnings

        today = date(2026, 12, 7)
        self.assertEqual(run_age((today - timedelta(days=30)).isoformat(), today), ([], []))

        for days in (31, 90):
            errors, warnings = run_age((today - timedelta(days=days)).isoformat(), today)
            self.assertEqual(errors, [], days)
            self.assertEqual(len(warnings), 1, days)
            self.assertIn("31-90d", warnings[0], days)

        errors, warnings = run_age((today - timedelta(days=91)).isoformat(), today)
        self.assertEqual(len(errors), 1)
        self.assertIn("> 90d", errors[0])
        self.assertEqual(warnings, [])

        errors, warnings = run_age((today + timedelta(days=2)).isoformat(), today)
        self.assertEqual(len(errors), 1)
        self.assertIn("future-dated roster stamp", errors[0])

        errors, warnings = run_age("2026-13-45", today)
        self.assertTrue(any("invalid roster-snapshot date" in e for e in errors), errors)


if __name__ == "__main__":
    unittest.main()
