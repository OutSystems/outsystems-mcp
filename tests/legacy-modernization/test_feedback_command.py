"""The /legacy-modernization:feedback command sends text and ids only, and only after the user says yes.

Run with: python3 -m pytest tests/legacy-modernization
"""

import re
from pathlib import Path

import pytest

from check_tool_names import named_tools

ROOT = Path(__file__).resolve().parents[2] / "legacy-modernization"
COMMAND = ROOT / "commands" / "feedback.md"
SEND_STEP = "## Step 4: send it"
CONSENT_STEP = "## Step 3: show it and ask"
YES = "Yes, send it to OutSystems"
NO = "No, don't send anything"


@pytest.fixture(scope="module")
def text() -> str:
    return COMMAND.read_text(encoding="utf-8")


def test_the_only_tools_it_names_are_the_access_check_and_the_feedback_tool(text):
    # An upload tool, a Mentor call or a publish has no place in this command.
    assert named_tools(text) == {"modernize_session_start", "submit_feedback"}


@pytest.mark.parametrize("word", ["curl", "presigned", "zip", "python3", "mailto:"])
def test_it_carries_no_way_to_send_a_file(text, word):
    assert not re.search(rf"\b{re.escape(word)}", text, re.I)


def test_it_says_what_is_never_sent(text):
    never = text.split("**Never sent:**", 1)[1].split("\n\n", 1)[0]
    for item in ("legacy source", "specs", "conversation", "files"):
        assert item in never


def test_consent_comes_before_the_send(text):
    assert text.index(CONSENT_STEP) < text.index(YES) < text.index(NO) < text.index(SEND_STEP)
    before_send = text[: text.index(SEND_STEP)]
    assert "Call `submit_feedback`" not in before_send
    assert "Call `submit_feedback`" in text


def test_it_checks_access_with_the_agreed_message(text):
    message = (
        "Legacy modernization is in limited availability and isn't enabled for your tenant yet. "
        "Contact OutSystems if you'd like access."
    )
    assert message in text


def test_every_place_that_lists_the_commands_lists_this_one():
    overview = ROOT / "skills" / "legacy-modernization-overview" / "references"
    assert "| `/legacy-modernization:feedback` |" in (ROOT / "README.md").read_text(encoding="utf-8")
    assert "| `/legacy-modernization:feedback` |" in (overview / "overview.md").read_text(encoding="utf-8")
    assert "<code>/legacy-modernization:feedback</code>" in (overview / "overview.html").read_text(encoding="utf-8")


@pytest.mark.parametrize("manifest", [".cursor-plugin/marketplace.json", "legacy-modernization/.cursor-plugin/plugin.json"])
def test_the_cursor_manifests_name_no_feedback_command(manifest):
    # What Cursor calls a plugin command is unchecked, and `/feedback` may be another one.
    description = (ROOT.parent / manifest).read_text(encoding="utf-8")
    assert "feedback to OutSystems" in description
    assert "feedback)" not in description
