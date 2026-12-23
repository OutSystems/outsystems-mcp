#!/usr/bin/env python3
"""Every OutSystems MCP tool the plugin names must exist in the server's catalog.

Skills, commands, roles and prompts name OutSystems MCP tools in two ways: as
`mcp__outsystems__<name>` (allowed-tools lists, in-app tool names) and as a bare
backticked `<name>`. A name that drifts from the server's catalog fails silently: an
allowed-tools entry for a tool that doesn't exist grants nothing, and a playbook step
that calls it sends the agent hunting. The catalog is a committed snapshot,
`tests/legacy-modernization/guards/fixtures/outsystems_mcp_tools.json`; refresh it with
`tests/legacy-modernization/guards/refresh_outsystems_mcp_tools.py` when the server changes.

A bare name counts as a tool name only when it starts with one of the catalog's tool
prefixes and is not one of the argument, field or file names below that share a prefix.
The plugin leaves tool contracts (arguments, return fields, polling) to the tools' own
descriptions, so those lists stay short.

Exit 1 when a name is outside the catalog, or when a STALE entry is no longer named.
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3] / "legacy-modernization"
FIXTURE = Path(__file__).resolve().parent / "fixtures" / "outsystems_mcp_tools.json"

# Shipped surfaces that name tools. docs/ and scripts/ are repo tooling, not plugin text.
SCAN = ("agents", "app", "commands", "skills")
SCAN_FILES = ("README.md",)
SUFFIXES = {".md", ".py", ".json", ".txt", ".yaml", ".yml"}

PREFIXED = re.compile(r"\bmcp__(?:plugin_outsystems_)?outsystems__([A-Za-z0-9_]+)")
PREFIXES = (
    "app_", "auth_", "build_", "code_quality_", "context_", "deploy_", "env_", "extlib_",
    "mentor_", "modernize_", "publish_", "submit_", "test_setup_", "exec_in_", "db_",
)
BARE = re.compile(r"`((?:" + "|".join(PREFIXES) + r")[a-z0-9_]*[a-z0-9])(?=[`\s{(])")

# Tools the MCP host itself adds while a server waits for sign-in (Claude Code's OAuth
# pair). The server's tools/list never carries them.
HARNESS = {"authenticate", "complete_authentication"}

# Identifiers that share a tool prefix but are not tools: arguments, result fields,
# BuildReport keys, error codes, file and function names.
NOT_TOOLS = {
    "app_batch_processes_total", "app_integrations_total", "app_key", "app_landscape", "app_name",
    "app_roles_total", "app_screens_total", "app_tables_total", "app_url", "build_references",
    "build_workflow_event", "code_quality_forbidden", "code_quality_unavailable", "env_key", "mentor_calls_total", "mentor_conversations",
    "mentor_execution_time_in_secs", "mentor_log", "mentor_run_not_clean",
    "mentor_session_id", "mentor_session_token", "mentor_turn_id",
}

# Names the plugin still uses that the catalog no longer serves, each with why it is
# kept. This list only shrinks: an entry the plugin stops naming fails the check, so
# it is removed with the last mention. Never add a name here to silence a typo.
STALE = {
    "mentor_start": "the run-based Mentor surface; the playbooks still branch on it",
    "mentor_cancel": "the run-based Mentor surface",
    "mentor_publish": "named only to say it is retired",
    "app_create": "the run-based surface's app creation; the playbooks still branch on it",
    "exec_in_app": "retired; the auth-and-deploy and tester notes on its harness remain",
}


def catalog() -> set[str]:
    return set(json.loads(FIXTURE.read_text(encoding="utf-8"))["tools"])


def files(root: Path) -> list[Path]:
    found = [root / f for f in SCAN_FILES if (root / f).is_file()]
    for top in SCAN:
        found += sorted(p for p in (root / top).rglob("*") if p.is_file() and p.suffix in SUFFIXES)
    return found


def named_tools(text: str) -> set[str]:
    names = set(PREFIXED.findall(text))
    names |= {n for n in BARE.findall(text) if n not in NOT_TOOLS}
    return names


def check(root: Path, tools: set[str], stale: dict[str, str] = STALE) -> list[str]:
    allowed = tools | HARNESS | set(stale)
    problems: list[str] = []
    seen: set[str] = set()
    for path in files(root):
        names = named_tools(path.read_text(encoding="utf-8", errors="replace"))
        seen |= names
        for name in sorted(names - allowed):
            problems.append(f"{path.relative_to(root)}: `{name}` is not an OutSystems MCP tool")
    for name in sorted(set(stale) & tools):
        problems.append(f"STALE lists `{name}`, which the catalog serves: remove it from STALE")
    for name in sorted(set(stale) - seen):
        problems.append(f"STALE lists `{name}`, which nothing names any more: remove it from STALE")
    return problems


def main() -> int:
    problems = check(ROOT, catalog())
    for p in problems:
        print(p)
    if problems:
        print(f"\n{len(problems)} problem(s). Fix the name, or refresh the catalog snapshot "
              "with tests/legacy-modernization/guards/refresh_outsystems_mcp_tools.py if the server changed.")
        return 1
    print("OK: every OutSystems MCP tool the plugin names is in the catalog snapshot")
    return 0


if __name__ == "__main__":
    sys.exit(main())
