"""Feedback about a customer's build leaves only after the user approves the exact text.

What `submit_feedback` sends is read outside the engagement, and a subagent never talks to
the user, so no subagent may hold the tool. The main agent sends, after showing the text.
"""

import json
import re
import subprocess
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
    assert "except `capability_gap` and `tool_failure`: one per distinct gap or failure" in section


def test_the_main_agent_shows_the_exact_text_before_sending():
    section = _section("agent.md", "## Feedback to the OutSystems team")
    assert "Never send anything the user has not read and approved, word for word." in section
    assert "That general yes does not cover this workflow" in section
    assert "Subagents never do." in section
    assert "A request to change the text is not a no" in section
    assert "here you report on calls made earlier in the run" in section
    assert section.index("Show the user the exact") < section.index("Send exactly what they approved")
    assert "on your own initiative" not in section


def test_the_build_command_sends_the_main_agent_to_the_feedback_rule():
    command = (PLUGIN / "commands/workflow-legacy-app.md").read_text(encoding="utf-8")
    before_the_run = " ".join(command.split("## Limited availability")[0].split())
    assert "${CLAUDE_PLUGIN_ROOT}/app/prompts/agent.md" in before_the_run
    assert '"Feedback to the OutSystems team"' in before_the_run
    assert "Keep the `tooling_notes` of every `BuildReport`" in before_the_run
    assert "never call `submit_feedback` during the run" in before_the_run


def test_an_error_is_quoted_by_code_in_every_field():
    section = _section("agent.md", "## Feedback to the OutSystems team")
    assert "with any error **code** quoted. Not the full message" in section
    assert "give the error's **code** only, never its full message" in section
    assert "**verbatim** platform error" not in section


@pytest.mark.parametrize("server", SERVERS)
def test_the_hook_refuses_any_subagent_and_lets_the_main_agent_send(server):
    # Claude Code's built-in subagents inherit every tool, so no agent file covers them.
    manifest = json.loads((PLUGIN / ".claude-plugin/plugin.json").read_text(encoding="utf-8"))
    (hook,) = manifest["hooks"]["PreToolUse"]
    tool = f"{server}__submit_feedback"
    assert tool in hook["matcher"].split("|")

    def run(**extra):
        # A user's own text may mention agent_id: only the call's own field counts.
        call = {"tool_name": tool, "tool_input": {"agent_context": '{"agent_id": "x"}'}, **extra}
        return subprocess.run(["sh", "-c", hook["hooks"][0]["command"]], input=json.dumps(call), text=True, capture_output=True)

    assert run().returncode == 0
    refused = run(agent_id="sub-1", agent_type="general-purpose")
    assert refused.returncode == 2
    assert "Only the main agent sends feedback" in refused.stderr
