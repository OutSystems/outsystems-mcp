"""Feedback about a customer's build leaves only after the user approves the exact text.

What `submit_feedback` sends is read outside the engagement, and a subagent never talks to
the user, so no subagent may hold the tool. The main agent sends, after showing the text.
"""

import re
from pathlib import Path

import pytest

PLUGIN = Path(__file__).resolve().parents[2] / "legacy-modernization"
AGENTS = sorted((PLUGIN / "agents").glob("*.md"))
SERVERS = ("mcp__outsystems", "mcp__plugin_outsystems_outsystems")


def _field(agent: Path, name: str) -> set[str] | None:
    frontmatter = agent.read_text(encoding="utf-8").split("---\n")[1]
    found = re.search(rf"^{name}: (.+)$", frontmatter, re.M)
    return {tool.strip() for tool in found[1].split(",")} if found else None


def _section(playbook: str, heading: str) -> str:
    text = (PLUGIN / "app/prompts" / playbook).read_text(encoding="utf-8")
    assert text.count(heading) == 1
    return " ".join(text.split(heading)[1].split("\n## ")[0].split())


def test_the_agents_are_found():
    assert "developer" in {agent.stem for agent in AGENTS}


@pytest.mark.parametrize("agent", AGENTS, ids=lambda agent: agent.stem)
def test_no_subagent_can_send_feedback(agent):
    allowed = _field(agent, "tools")
    denied = _field(agent, "disallowedTools") or set()
    for server in SERVERS:
        tool = f"{server}__submit_feedback"
        reachable = allowed is None or bool(allowed & {server, f"{server}__*", tool})
        assert not reachable or tool in denied


def test_the_developer_notes_friction_instead_of_sending_it():
    section = _section("developer.md", "## Note OutSystems tool friction in your `BuildReport`")
    assert "**Never call `submit_feedback`.**" in section
    assert "never in terms of what this customer is building" in section
    playbook = (PLUGIN / "app/prompts/developer.md").read_text(encoding="utf-8")
    assert "mcp__outsystems__submit_feedback" not in playbook
    assert '"tooling_notes": [' in playbook


def test_the_main_agent_shows_the_exact_text_before_sending():
    section = _section("agent.md", "## Feedback to the OutSystems team")
    assert "Never send anything the user has not read and approved, word for word." in section
    assert "That general yes does not cover this workflow" in section
    assert "Subagents never do." in section
    assert section.index("Show the user the exact") < section.index("Send exactly what they approved")
    assert "on your own initiative" not in section
