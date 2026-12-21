#!/usr/bin/env python3
"""Rewrite tests/legacy-modernization/guards/fixtures/outsystems_mcp_tools.json from saved `tools/list` results.

Usage: python3 tests/legacy-modernization/guards/refresh_outsystems_mcp_tools.py <tools-list.json> [<tools-list.json> ...]

Each file is the JSON an OutSystems MCP server returned for `tools/list`, either the
whole JSON-RPC response (`{"result": {"tools": [...]}}`) or just its result
(`{"tools": [...]}`). Save one per server or transport you want covered, from an
authenticated session on a tenant with Mentor and legacy extraction enabled, so the
forwarded mentor_* and modernize_* tools are listed too. The fixture's `tools` becomes
the sorted union of every name in them; its `_source` note is kept. A result still
carrying `nextCursor` is only one page and is rejected: merge every page's tools into
one file first, or the snapshot would silently drop the later pages.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

FIXTURE = Path(__file__).resolve().parent / "fixtures" / "outsystems_mcp_tools.json"


def names_in(payload: dict) -> set[str]:
    result = payload.get("result", payload)
    tools = result.get("tools")
    if not isinstance(tools, list) or not tools:
        raise ValueError("no `tools` list in this file; save the tools/list result")
    if result.get("nextCursor"):
        raise ValueError(
            "this tools/list result is one page of a paged catalog (it has a nextCursor); "
            "follow nextCursor and merge every page's tools into one file before refreshing"
        )
    return {t["name"] for t in tools}


def main(paths: list[str]) -> int:
    if not paths:
        print(__doc__.strip().splitlines()[2], file=sys.stderr)
        return 2
    names: set[str] = set()
    for path in paths:
        names |= names_in(json.loads(Path(path).read_text(encoding="utf-8")))
    fixture = json.loads(FIXTURE.read_text(encoding="utf-8"))
    fixture["tools"] = sorted(names)
    FIXTURE.write_text(json.dumps(fixture, indent=2) + "\n", encoding="utf-8")
    print(f"{FIXTURE.name}: {len(names)} tools")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
