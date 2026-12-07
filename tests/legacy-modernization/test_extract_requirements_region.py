"""Run with: python3 -m pytest -q tests/legacy-modernization

On a stamp that sends part of the analysis to another region, `modernize_run_start`
starts nothing and answers `status: needs_confirmation` with the region in
`analysis_region`, until `region_redirect_ok` names that region. Both copies of the
remote path ask the user once, in the same words, and carry the value on.
"""

import unittest
from pathlib import Path

_ROOT = Path(__file__).resolve().parents[2] / "legacy-modernization"
_DOCS = ("commands/extract-requirements.md", "skills/legacy-requirements-extraction/SKILL.md")


def _flat(text: str) -> str:
    return " ".join(text.split())


class RegionRedirectTest(unittest.TestCase):
    def test_a_region_redirect_is_asked_once_and_passed_on(self) -> None:
        for rel in _DOCS:
            text = _flat((_ROOT / rel).read_text(encoding="utf-8"))
            with self.subTest(doc=rel):
                self.assertIn("If it answers `status: needs_confirmation`, nothing", text)
                self.assertIn("Read that region from the answer's `analysis_region`", text)
                self.assertIn('ask the user once: "Your code will be analysed in <analysis_region>. OK?"', text)
                self.assertIn("`region_redirect_ok` set to that region", text)
                self.assertIn("pass the same `region_redirect_ok` on every later `modernize_run_start`", text)
                self.assertIn("the extraction stopped because the region wasn't agreed", text)
                self.assertIn("Never set `region_redirect_ok` without the user's yes.", text)
                self.assertIn("`region_redirect_mismatch`", text)


if __name__ == "__main__":
    unittest.main()
