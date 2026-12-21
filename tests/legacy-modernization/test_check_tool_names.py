"""Run with: python3 -m pytest tests/legacy-modernization"""

import json
import tempfile
import unittest
from pathlib import Path

from check_tool_names import FIXTURE, ROOT, catalog, check, named_tools
from refresh_outsystems_mcp_tools import names_in


def _write(root: Path, rel: str, text: str) -> None:
    path = root / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


class ToolNamesTest(unittest.TestCase):
    def test_this_repo_passes(self) -> None:
        self.assertEqual(check(ROOT, catalog()), [])

    def test_the_snapshot_is_sorted_and_not_empty(self) -> None:
        tools = json.loads(FIXTURE.read_text(encoding="utf-8"))["tools"]
        # Positive control: an empty or truncated snapshot would let every name through
        # as STALE-or-unknown noise, so pin a floor and the names the playbooks lean on.
        self.assertGreater(len(tools), 40)
        self.assertEqual(tools, sorted(set(tools)))
        for name in ("mentor_prompt", "mentor_get_run", "publish_status", "modernize_run_start"):
            self.assertIn(name, tools)

    def test_prefixed_and_bare_names_are_both_read(self) -> None:
        text = (
            "allowed-tools: Read mcp__outsystems__app_list mcp__plugin_outsystems_outsystems__env_app\n"
            "Call `mentor_prompt` then `mentor_get_run {sessionId}`; keep `app_key` and `mentor_session_id`.\n"
            "`context_*` is a family, not a tool."
        )
        self.assertEqual(named_tools(text), {"app_list", "env_app", "mentor_prompt", "mentor_get_run"})

    def test_an_unknown_name_fails_and_a_harness_name_passes(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            _write(root, "skills/a/SKILL.md", "allowed-tools: mcp__outsystems__authenticate mcp__outsystems__app_list\n")
            _write(root, "commands/go.md", "Poll `mentor_get_runs` until done.\n")
            problems = check(root, {"app_list", "mentor_get_run"}, stale={})
        self.assertEqual(problems, ["commands/go.md: `mentor_get_runs` is not an OutSystems MCP tool"])

    def test_a_code_quality_typo_fails_and_its_error_code_passes(self) -> None:
        text = "Run `code_quality_analysis_submitt`, then `code_quality_analysis_request_status`; on `code_quality_forbidden` stop.\n"
        self.assertEqual(named_tools(text), {"code_quality_analysis_submitt", "code_quality_analysis_request_status"})
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            _write(root, "commands/build.md", text)
            problems = check(root, catalog(), stale={})
        self.assertEqual(problems, ["commands/build.md: `code_quality_analysis_submitt` is not an OutSystems MCP tool"])

    def test_stale_only_shrinks(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            _write(root, "agents/dev.md", "Old flow: `mentor_start`.\n")
            stale = {"mentor_start": "kept", "mentor_cancel": "gone", "app_list": "served again"}
            problems = check(root, {"app_list"}, stale=stale)
        self.assertIn("STALE lists `mentor_cancel`, which nothing names any more: remove it from STALE", problems)
        self.assertIn("STALE lists `app_list`, which the catalog serves: remove it from STALE", problems)
        self.assertFalse(any("mentor_start" in p for p in problems), problems)

    def test_refresh_reads_both_tools_list_shapes(self) -> None:
        tools = [{"name": "b"}, {"name": "a"}]
        self.assertEqual(names_in({"tools": tools}), {"a", "b"})
        self.assertEqual(names_in({"jsonrpc": "2.0", "id": 1, "result": {"tools": tools}}), {"a", "b"})
        with self.assertRaises(ValueError):
            names_in({"result": {}})

    def test_refresh_rejects_a_partial_page(self) -> None:
        tools = [{"name": "a"}]
        with self.assertRaises(ValueError):
            names_in({"tools": tools, "nextCursor": "page-2"})
        with self.assertRaises(ValueError):
            names_in({"result": {"tools": tools, "nextCursor": "page-2"}})


if __name__ == "__main__":
    unittest.main()
