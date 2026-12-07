"""Run with: python -m pytest -q tests/legacy-modernization

The report diagram kit (legacy-modernization/skills/outsystems-report-diagrams)
draws what the plan has and the build lacks dashed. This renders a site map
under node, with a stub text measurer in place of the browser canvas, and reads
the row each screen sits in. Skips where node is not installed.
"""

import json
import re
import shutil
import subprocess
import unittest
from pathlib import Path

KIT = (Path(__file__).resolve().parents[2]
       / "legacy-modernization/skills/outsystems-report-diagrams/kit/diagram-kit.js")

_RENDER = """
globalThis.document = { createElement: () => ({ getContext: () => ({
  font: "", measureText: (s) => ({ width: s.length * 7 }) }) }) };
require(process.argv[1]);
const data = JSON.parse(process.argv[2]);
const svg = DiagramKit.render("sitemap", data);
process.stdout.write(JSON.stringify({ svg, problems: DiagramKit.problems() }));
"""

SITEMAP = {"title": "x", "apps": [{"name": "Order Desk", "flows": [{"name": "MainFlow", "screens": [
    {"name": "Orders", "status": "implemented, tested"},
    {"name": "Pack list", "status": "not built", "depth": 1},
    {"name": "Returns", "status": "deferred"},
    {"name": "Invoices", "status": " Not  Built "},
    {"name": "Shipments", "status": "partial"}]}]}]}


def _render(data: dict) -> dict:
    return json.loads(subprocess.run(["node", "-e", _RENDER, str(KIT), json.dumps(data)],
                                     capture_output=True, text=True, check=True).stdout)


def _row(svg: str, name: str) -> str:
    """The list-row rect (rx 7) drawn last before the screen's name."""
    head = svg[: svg.index(f">{name}<")]
    return re.findall(r'<rect[^>]*rx="7"[^>]*>', head)[-1]


@unittest.skipUnless(shutil.which("node"), "node not installed")
class SiteMapNotBuiltTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        out = _render(SITEMAP)
        cls.svg, cls.problems = out["svg"], out["problems"]

    def test_a_not_built_screen_is_drawn_dashed(self) -> None:
        self.assertIn("stroke-dasharray", _row(self.svg, "Pack list"), "a not-built screen is drawn as a solid row")

    def test_a_deferred_screen_is_drawn_dashed(self) -> None:
        self.assertIn("stroke-dasharray", _row(self.svg, "Returns"))

    def test_a_mixed_case_status_is_read_as_its_key(self) -> None:
        self.assertIn("stroke-dasharray", _row(self.svg, "Invoices"))
        self.assertEqual(self.problems, [])

    def test_a_built_or_partial_screen_stays_solid(self) -> None:
        self.assertNotIn("stroke-dasharray", _row(self.svg, "Orders"))
        self.assertNotIn("stroke-dasharray", _row(self.svg, "Shipments"))

    def test_a_misspelled_status_is_drawn_dashed_and_reported(self) -> None:
        out = _render({"title": "x", "apps": [{"name": "Order Desk", "flows": [{"name": "MainFlow",
                       "screens": [{"name": "Credits", "status": "not bulit"}]}]}]})
        row = _row(out["svg"], "Credits")
        self.assertIn("stroke-dasharray", row, "a misspelled status is drawn as a solid, built-looking row")
        self.assertIn('stroke="#DB2400"', row)
        self.assertIn(">NOT BULIT<", out["svg"], "the typo badge is dropped")
        self.assertTrue(any("not bulit" in p for p in out["problems"]), out["problems"])


if __name__ == "__main__":
    unittest.main()
