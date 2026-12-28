"""The "Check code quality after a build" workflow is the same in the five main skill docs.

The build skills point at it by name instead of repeating it, so it has to be
there, once, on every harness, and the name they use has to match.
"""
import json
import pathlib
import re

import pytest

REPO = pathlib.Path(__file__).resolve().parents[2]
DOCS = ["SKILL.md", "claude/skills/outsystems/SKILL.md", "copilot/skill.md",
        "cursor/skills/outsystems/SKILL.md", "kiro/outsystems/skills/outsystems/SKILL.md"]
BUILD_SKILLS = ["claude/skills/outsystems-spec-driven-build/SKILL.md",
                "design-to-app/skills/outsystems-app-build/SKILL.md",
                "design-to-app/skills/outsystems-design-to-app/SKILL.md"]
TITLE = "Check code quality after a build"


def read(path):
    return (REPO / path).read_text(encoding="utf-8")


def workflow(path):
    found = re.findall(rf"(?ms)^\*\*{TITLE}:\*\*\n.*?(?=^\*\*|^## )", read(path))
    assert len(found) == 1, f"{path} carries the workflow {len(found)} times"
    return found[0]


def domain(path):
    return re.findall(r"(?m)^- \*\*Code Quality\*\* .*$", read(path))


@pytest.mark.parametrize("doc", DOCS)
def test_the_workflow_is_identical_in_every_doc(doc):
    assert workflow(doc) == workflow(DOCS[0])
    assert len(domain(doc)) == 1 and domain(doc) == domain(DOCS[0])


@pytest.mark.parametrize("rule", [
    "a report without its result, or without the reason it wasn't checked, is incomplete",
    "that is not a result",
    "still `Pending` after about five minutes counts as failed",
    "if it completes, carry on with its findings",
    "go on until one comes back short",
    "Fix every finding in what this task built or changed, whatever its severity",
    "a finding being Medium or Low, is not a reason",
    "Never change who can open a screen to clear a finding",
    "don't fix them unasked",
    "keep the same rows, order, totals, messages and record locks",
    "Publish the fixes once the user confirms",
    "Repeat until every finding left has its reason, and stop when a round clears nothing more",
    "Don't give a score or a count you didn't read",
])
def test_the_workflow_keeps_its_rules(rule):
    assert rule in workflow(DOCS[0])


@pytest.mark.parametrize("skill", BUILD_SKILLS)
def test_the_build_skills_point_at_the_workflow_by_its_name(skill):
    assert f'"{TITLE}" workflow' in " ".join(read(skill).split())


def test_the_status_watchers_can_poll_an_analysis():
    tool = "code_quality_analysis_request_status"
    claude = read("claude/agents/status-watcher.md")
    granted = re.search(r"(?m)^tools: (.*)$", claude).group(1).split(", ")
    assert {f"mcp__outsystems__{tool}", f"mcp__plugin_outsystems_outsystems__{tool}"} <= set(granted)
    kiro = json.loads(read("kiro/agents/status-watcher.json"))
    assert f"@outsystems/{tool}" in kiro["tools"] and f"@outsystems/{tool}" in kiro["allowedTools"]
    ends = "A Code Quality analysis is terminal when its status is `Completed`, `Failed` or `Timeout`"
    assert ends in claude and ends in kiro["prompt"]


def test_the_legacy_modernization_developer_fixes_every_severity():
    plugin = "legacy-modernization/"
    playbook = " ".join(read(plugin + "app/prompts/developer.md").split())
    assert "**Fix every finding in what this run built or changed, whatever its severity**" in playbook
    assert "don't fix them unasked" in playbook
    assert "or a finding being Medium or Low, is not a reason" in playbook
    assert "stop when a round clears nothing more" in playbook
    for path in ["app/prompts/developer.md", "app/prompts/reporter.md", "app/lib/workflows.py",
                 "agents/developer.md", "agents/reporter.md", "commands/workflow-legacy-app.md"]:
        text = " ".join(read(plugin + path).split())
        assert "open_high_or_critical" not in text, path
        assert "every Critical and High finding" not in text, path
