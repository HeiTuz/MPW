#!/usr/bin/env python3
"""Regression tests for lint.py Markdown relative #anchor validation."""
import importlib.util
from pathlib import Path
import tempfile
import unittest


LINT_PATH = Path(__file__).with_name("lint.py")
SPEC = importlib.util.spec_from_file_location("heituz_lint", LINT_PATH)
lint = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(lint)


class MarkdownAnchorTests(unittest.TestCase):
    def test_github_heading_slug_korean_emoji_and_punctuation(self):
        self.assertEqual(lint.github_heading_slug("지원 범위 (2026-11-05)"), "지원-범위-2026-11-05")
        self.assertEqual(
            lint.github_heading_slug("Grok Bot 개인 스킬 전달 (2026-11-14 공식 문서 확인)"),
            "grok-bot-개인-스킬-전달-2026-11-14-공식-문서-확인",
        )
        self.assertEqual(lint.github_heading_slug("🚀 30초면 붙습니다"), "-30초면-붙습니다")
        self.assertEqual(lint.github_heading_slug("`code` & [link](foo.md)"), "code--link")

    def test_extract_anchors_handles_duplicates_and_ignores_code_fences(self):
        doc = (
            "# Title\n"
            "## Repeat\n"
            "## Repeat\n"
            "## Repeat\n"
            "```sh\n"
            "# not-a-heading\n"
            "```\n"
            '<a id="custom-id"></a>\n'
        )
        anchors = lint.extract_markdown_anchors(doc)
        self.assertEqual(
            anchors,
            {"title", "repeat", "repeat-1", "repeat-2", "custom-id"},
        )

    def test_broken_cross_file_and_same_file_anchors_fail(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "SKILL.md").write_text(
                "# Root\n\n"
                "See [bad](guide.md#missing-anchor) and [same](#missing-same).\n",
                encoding="utf-8",
            )
            (root / "guide.md").write_text("# Guide\n\n## 실제 섹션\n", encoding="utf-8")

            errors = []
            lint.check_links_and_orphans(root, errors)

            self.assertEqual(len(errors), 2, errors)
            self.assertIn("SKILL.md:3:", errors[0])
            self.assertIn("broken markdown anchor", errors[0])
            self.assertIn("#missing-anchor", errors[0])
            self.assertIn("guide.md", errors[0])
            self.assertIn("SKILL.md:3:", errors[1])
            self.assertIn("#missing-same", errors[1])
            self.assertIn("SKILL.md", errors[1])

    def test_valid_anchors_pass(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "SKILL.md").write_text(
                "# Root\n\n"
                "## 🚀 시작하기\n\n"
                "## Repeat\n\n"
                "## Repeat\n\n"
                "[emoji](#-시작하기) "
                "[dup](#repeat-1) "
                "[cross](guide.md#지원-범위-2026-11-05) "
                "[encoded](guide.md#%EC%A7%80%EC%9B%90-%EB%B2%94%EC%9C%84-2026-11-05)\n",
                encoding="utf-8",
            )
            (root / "guide.md").write_text(
                "# Guide\n\n## 지원 범위 (2026-11-05)\n",
                encoding="utf-8",
            )

            errors = []
            lint.check_links_and_orphans(root, errors)
            self.assertEqual(errors, [])


if __name__ == "__main__":
    unittest.main()
