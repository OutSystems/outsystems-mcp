"""Run with: python3 -m pytest tests/legacy-modernization

Checks the prompt that app/lib/workflows.py assembles for /extract-requirements,
which is what the agent actually reads (preamble and steps together).
"""

import json
import re
import unittest
from pathlib import Path

from repo_modules import WORKFLOWS as _WORKFLOWS
from repo_modules import load_workflows


def _flat(text: str) -> str:
    return " ".join(text.split())


# A hand-kept copy of the extractor's caller-facing run results (see `_source` in the file). The tests
# below check the prompt against this copy, not against the extractor, so they can't see the extractor
# reword its warning: update the copy when that text changes.
_EXTRACTOR_RUNS = json.loads((Path(__file__).parent / "guards" / "fixtures" / "extractor_run_results.json").read_text(encoding="utf-8"))
_DO_NOT_REPORT = _EXTRACTOR_RUNS["do_not_report_complete"]
# The trigger list every surface gives, word for word.
_TRIGGERS = (
    "`analysis: standard` without `analysis_complete: true`, "
    "a non-empty `analysis_incomplete` list whatever `analysis` says, "
    f'or a warning that says "{_DO_NOT_REPORT}"'
)
_LEAD = "before the summary, right after the `gates_failed` verdict when the run has one"


class AssembledExtractPromptTest(unittest.TestCase):
    def test_no_migration_plan_ban_without_the_recommended_migration_exception(self) -> None:
        """Every paragraph or step that bans a migration plan must carry the
        Recommended migration exception, or the same prompt both allows and
        forbids it."""
        wf = load_workflows()
        prompt = wf.build_workflow_prompt(wf.WORKFLOWS["extract-requirements"])
        chunks = [_flat(c) for c in re.split(r"\n\s*\n|\n(?=\d+\. \*\*)", prompt)]
        bans = [c for c in chunks if re.search(r"\bno migration plan\b", c, re.IGNORECASE)]
        # Positive control: the preamble and the review step both carry the ban.
        self.assertGreaterEqual(len(bans), 2, bans)
        for chunk in bans:
            with self.subTest(chunk=chunk[:80]):
                self.assertIn("Recommended migration", chunk)
        preamble = next(c for c in chunks if "It MUST NOT contain implementation work" in c)
        self.assertIn(
            "The ONE exception is the extractor's labelled \"Recommended migration\" section",
            preamble,
        )
        self.assertIn("the same content anywhere else is leakage", preamble)

    def test_every_main_business_spec_must_carry_the_recommended_migration(self) -> None:
        """Every main Business Spec has the section, as the ordered plan or as
        "migrate it as one app" with the other assets to consider: the review
        gate and the command fail a spec that lacks it and accept both forms."""
        wf = load_workflows()
        review = next(n for n in wf.WORKFLOWS["extract-requirements"]["nodes"] if n["id"] == "review")
        command = (_WORKFLOWS.parents[2] / "commands" / "extract-requirements.md").read_text(
            encoding="utf-8"
        )
        for text in (_flat(review["instructions"]), _flat(command)):
            self.assertIn("whatever the number of domains", text)
            # A re-run of the same extractor can't add the section, so it must never loop.
            self.assertNotIn("missing section is a FAILING check", text)
            self.assertIn("not a failing check", text)
            self.assertIn("never loop back to", text)
            self.assertIn("leave it out of the pass rate", text)
            self.assertIn("migrate it as one app", text)
            self.assertIn("other OutSystems assets to consider (libraries, workflows, AI agents)", text)
            self.assertNotIn("two or more business domains", text)
        gate = _flat(wf.WORKFLOWS["extract-requirements"]["gates"][0]["instructions"])
        self.assertIn("without the 'Recommended migration' section is a recorded finding", gate)
        self.assertIn("never a reason to loop", gate)
        # The finding must reach the user: the report step and the command's report section name it,
        # and the command's Gate section keeps it out of the loop.
        finding = "every recorded finding (a main Business Spec without the Recommended migration section, with the fix in the extractor)"
        report = next(n for n in wf.WORKFLOWS["extract-requirements"]["nodes"] if n["id"] == "report")
        self.assertIn(finding, _flat(report["instructions"]))
        self.assertIn(finding, _flat(command))
        command_gate = _flat(command.split("## Gate — after `review`", 1)[1].split("\n## ", 1)[0])
        self.assertIn(
            "A main Business Spec without the Recommended migration section is a recorded finding, "
            "not a failing check: it is not in the pass rate and is never a reason to loop.",
            command_gate,
        )
        planner = _flat((_WORKFLOWS.parents[2] / "app" / "prompts" / "planner.md").read_text(encoding="utf-8"))
        # The other assets are extractor suggestions, deferred like agentic suggestions, and
        # workflows and agents come from the slices, since the section's "none" lines can be wrong.
        self.assertNotIn("plan each one you take, or say in the plan why not", planner)
        self.assertIn("list each one as **(proposed)** with its provenance", planner)
        self.assertIn("plan it only when the user pulls it into scope or a REQ already needs it", planner)
        self.assertIn(
            "Read workflows and AI agents from the slices (`05-workflows-processes.md`, `11-agentic-suggestions.md`)",
            planner,
        )
        self.assertIn('treat every "none" it states', planner)
        # Deferred by default, but each asset still gets a disposition and a reason in the plan.
        self.assertIn("Give each one a disposition in the plan, with its reason: **deferred**", planner)
        self.assertIn("**planned** (naming the user request or the REQ that needs it)", planner)
        # An AI agent follows the stricter agentic rule: never planned on a REQ alone.
        self.assertIn("never on a REQ alone", planner)

    def test_no_aws_transform_path_and_analysis_depth_is_read(self) -> None:
        """AWS Transform is off on the service, so the prompt names no engine
        flag, and must tell the agent to read the analysis depth."""
        wf = load_workflows()
        prompt = _flat(wf.build_workflow_prompt(wf.WORKFLOWS["extract-requirements"]))
        self.assertNotIn("use_aws_transform", prompt)
        self.assertIn("never ask the user for AWS credentials", prompt)
        self.assertIn("analysis_complete", prompt)
        self.assertIn("analysis_incomplete", prompt)
        self.assertNotIn("ATX", prompt)

    def test_review_gate_passes_a_complete_standard_spec(self) -> None:
        """With Transform off every COBOL/Java/.NET/Node run is standard, so the
        review gate must not count a complete standard spec as a failing check."""
        wf = load_workflows()
        prompt = _flat(wf.build_workflow_prompt(wf.WORKFLOWS["extract-requirements"]))
        self.assertNotIn("a result with `analysis: standard` or a non-empty `warnings` list", prompt)
        self.assertIn("`analysis_complete: true` and no such warning is complete and passes this check", prompt)

    def test_an_incomplete_spec_never_passes_and_leads_the_report(self) -> None:
        """One failing check out of ~19 still scores ~95%, so an
        incomplete spec (incomplete standard analysis, degraded own-tools run,
        or the extractor's own warning) must be named as never passing the
        gate, must not loop, and must lead the report. Any other warning is
        quoted, not a failure."""
        wf = load_workflows()
        prompt = _flat(wf.build_workflow_prompt(wf.WORKFLOWS["extract-requirements"]))
        self.assertNotIn("or a non-empty `warnings` list", prompt)
        self.assertNotIn("or any warning, as incomplete", prompt)
        self.assertNotIn("no `analysis` that carries", prompt)
        self.assertIn("a degraded run (a non-empty `analysis_incomplete` list, whatever `analysis` says", prompt)
        self.assertIn(f'a run whose warnings say "{_DO_NOT_REPORT}"', prompt)
        self.assertIn(f"When the spec is incomplete ({_TRIGGERS}), lead the report with it, {_LEAD}:", prompt)
        self.assertIn(f"The same goes for an incomplete spec ({_TRIGGERS}): it never counts as a pass", prompt)
        self.assertIn(
            "Flags an incomplete standard analysis, a degraded run or the extractor's 'Do not report this run "
            "as a complete spec' warning as incomplete, even with green gates; other warnings are quoted only",
            next(n for n in wf.WORKFLOWS["extract-requirements"]["nodes"] if n["id"] == "review")["info"],
        )
        self.assertIn("An incomplete spec never passes the gate, whatever the pass rate.", prompt)
        self.assertIn("Any other warning is quoted in the report and fails no check.", prompt)
        self.assertIn("AND the spec is not incomplete (an incomplete spec never passes, whatever it scores)", prompt)
        self.assertIn("so don't loop on it. Go to the report and lead with it.", prompt)
        self.assertNotIn("before anything else", prompt)
        self.assertIn("quote every warning", prompt)


class RemotePathDocsTest(unittest.TestCase):
    """The command and the extraction skill are what the plugin runs on the
    remote service, so they must apply the same standard-analysis rule as
    workflows.py and list the same stacks."""

    _ROOT = _WORKFLOWS.parents[2]
    _DOCS = ("commands/extract-requirements.md", "skills/legacy-requirements-extraction/SKILL.md")

    def test_standard_analysis_is_complete_when_analysis_complete(self) -> None:
        for rel in self._DOCS:
            text = _flat((self._ROOT / rel).read_text(encoding="utf-8"))
            with self.subTest(doc=rel):
                self.assertIn("so the spec is complete", text)
                self.assertIn("otherwise in the published `manifest.json`", text)
                self.assertNotIn("use_aws_transform", text)
                self.assertNotRegex(text, r"[Aa] standard spec is\s+incomplete")

    def test_only_the_extractor_warning_makes_a_spec_incomplete(self) -> None:
        """The remote-path docs apply the same completeness rule as
        workflows.py: the extractor's own warning or a degraded run makes a
        spec incomplete, and any other warning is only quoted."""
        for rel in self._DOCS:
            text = _flat((self._ROOT / rel).read_text(encoding="utf-8"))
            with self.subTest(doc=rel):
                self.assertIn(f'"{_DO_NOT_REPORT}"', text)
                self.assertIn("non-empty `analysis_incomplete` list, whatever `analysis` says", text)
                self.assertNotIn("no `analysis` that carries", text)
                self.assertNotIn("or any `warnings` is not complete", text)
                self.assertNotIn("or a non-empty `warnings` list", text)
        command = _flat((self._ROOT / self._DOCS[0]).read_text(encoding="utf-8"))
        self.assertIn("*and* the spec is not incomplete (see `review`), which never passes whatever it scores", command)
        self.assertIn("Don't loop on it: go to `report` and lead with it.", command)
        self.assertIn(f"When the spec is incomplete ({_TRIGGERS}), lead with it, {_LEAD}:", command)
        self.assertNotIn("before anything else", command)

    def test_out_of_time_is_not_retried_and_minute_warnings_are_passed_on(self) -> None:
        """`analysis_out_of_time` quotes the service's message, is never run again on
        the same upload (the service says it would stop the same way), `analysis_too_large`
        is gone, and the agent-minute warnings are passed on and never make a spec
        incomplete, in workflows.py and in both remote-path documents."""
        wf = load_workflows()
        flow = wf.WORKFLOWS["extract-requirements"]
        gate = _flat(flow["gates"][0]["instructions"])
        extract = _flat(next(n for n in flow["nodes"] if n["id"] == "extract")["instructions"])
        raw = (self._ROOT / self._DOCS[0]).read_text(encoding="utf-8")
        command = _flat(raw)
        skill = _flat((self._ROOT / self._DOCS[1]).read_text(encoding="utf-8"))
        message = (
            "The analysis stopped making progress before it finished any part of the spec, so no spec was "
            "produced. The same upload is likely to stop the same way; upload a smaller part of the application."
        )
        for text in (gate, command):
            with self.subTest(text=text[:40]):
                self.assertIn("A run that failed with `analysis_out_of_time` produced no spec", text)
                self.assertIn("ask for a smaller part of the application", text)
        self.assertIn("don't loop back to Extract with it", gate)
        self.assertIn("Don't loop back to `extract` with it", command)
        self.assertIn("- `analysis_out_of_time` (a terminal poll):", raw)
        for text in (command, skill):
            with self.subTest(text=text[:40]):
                self.assertIn(message, text)
                self.assertIn("Don't start the run again on the same upload", text)
                self.assertIn("ask the user for a smaller part of the application", text)
        self.assertIn("don't run it again, ask for a smaller part of the application", extract)
        for text in (gate, extract, command, skill):
            with self.subTest(text=text[:40]):
                self.assertNotIn("one retry", text)
                self.assertNotIn("could not be carried on", text)
                self.assertNotIn("analysis_too_large", text)
                self.assertNotIn("This source is large", text)
        for text in (extract, command, skill):
            with self.subTest(text=text[:40]):
                self.assertIn("This analysis is estimated at about N agent minutes. The spec is not affected.", text)
                self.assertIn("The analysis has used X agent minutes so far. The spec is not affected.", text)
                self.assertIn('any warning that ends "The spec is not affected." is one of them', text.replace("Any", "any"))
                self.assertIn("pass each one on to the user", text.replace("Pass", "pass"))

    def test_a_region_redirect_is_asked_once_and_passed_on(self) -> None:
        """`modernize_run_start` starts nothing on a redirected stamp until
        `region_redirect_ok` names the region in its `needs_confirmation`
        answer. Both remote-path docs read that field, ask once, and carry the
        value to every later start, in the same words."""
        answer = _EXTRACTOR_RUNS["region_redirect_answer"]
        self.assertIn(f'region_redirect_ok="{answer["analysis_region"]}"', answer["message"])
        for rel in self._DOCS:
            text = _flat((self._ROOT / rel).read_text(encoding="utf-8"))
            with self.subTest(doc=rel):
                self.assertIn(f"`status: {answer['status']}`", text)
                self.assertIn("Read that region from the answer's `analysis_region`", text)
                self.assertIn('ask the user once: "Your code will be analysed in <analysis_region>. OK?"', text)
                self.assertIn("`region_redirect_ok` set to that region", text)
                self.assertIn("pass the same `region_redirect_ok` on every later `modernize_run_start`", text)
                self.assertIn("the extraction stopped because the region wasn't agreed", text)
                self.assertIn("Never set `region_redirect_ok` without the user's yes.", text)
                self.assertIn("`region_redirect_mismatch`", text)

    def test_the_copied_runs_carry_the_trigger_sentence(self) -> None:
        """In the hand-kept copy of the extractor's run results, every
        incomplete run's warning carries the sentence the docs key on and no
        complete run's does, so a simplified PDF never fails a complete spec.
        This checks the copy, not the live extractor."""
        for name, run in _EXTRACTOR_RUNS["incomplete"].items():
            with self.subTest(run=name):
                self.assertTrue(any(_DO_NOT_REPORT in w for w in run["warnings"]))
        for name, run in _EXTRACTOR_RUNS["complete"].items():
            with self.subTest(run=name):
                self.assertFalse(any(_DO_NOT_REPORT in w for w in run.get("warnings", [])))
                self.assertNotIn("analysis_incomplete", run)

    def test_detect_keeps_a_full_stack_app_in_one_run(self) -> None:
        """An agent entering through the command reads only the detect step, so
        it must carry the one-run rule the skill states, while the skill states it."""
        skill = _flat(
            (self._ROOT / "skills/legacy-requirements-extraction/SKILL.md").read_text(encoding="utf-8")
        )
        self.assertIn("Never split a full-stack repo into two runs.", skill)
        self.assertIn("is still ONE application and gets ONE run", skill)
        wf = load_workflows()
        detect = next(n for n in wf.WORKFLOWS["extract-requirements"]["nodes"] if n["id"] == "detect")
        command = _flat((self._ROOT / "commands/extract-requirements.md").read_text(encoding="utf-8"))
        step = command.split("**1. `detect`**", 1)[1].split("**2. `extract`**", 1)[0]
        for text in (_flat(detect["instructions"]), step):
            with self.subTest(text=text[:60]):
                self.assertIn("A backend with its own front end is one app and one run", text)
                self.assertIn("don't split it", text)
                self.assertIn("don't re-run to get a longer screen list", text)
                self.assertIn("pass `source: auto` to `", text)
                self.assertIn("` and don't override `source` to force the front-end stack", text)
                self.assertIn("A front end in a separate repo is not covered by one run", text)
                self.assertIn("ask the user what to attach", text)
        for text in (_flat(detect["instructions"]), step, skill):
            with self.subTest(text=text[:60]):
                self.assertIn("When the backend was detected, don't wait on the answer", text)
                self.assertIn("run the backend alone", text)
                self.assertIn("name the missing front end as a gap in the report", text)
                self.assertIn("Attaching it later means a new run on one directory that holds both", text)

    def test_report_carries_the_front_end_screen_check(self) -> None:
        """The skill's After-the-run screen check is invisible to an agent that
        enters through /extract-requirements, so the command report step and the
        workflow report node must keep the same check while the skill has it."""
        skill = _flat(
            (self._ROOT / "skills/legacy-requirements-extraction/SKILL.md").read_text(encoding="utf-8")
        )
        marker = "compare its routes with the screens in `02-screens.md` and `requirements.json`"
        self.assertIn(marker, skill)
        wf = load_workflows()
        report = next(n for n in wf.WORKFLOWS["extract-requirements"]["nodes"] if n["id"] == "report")
        command = _flat((self._ROOT / "commands/extract-requirements.md").read_text(encoding="utf-8"))
        step = command.split("**4. `report`**", 1)[1].split("\n## ", 1)[0]
        for text in (_flat(report["instructions"]), step):
            with self.subTest(text=text[:60]):
                self.assertIn(marker, text)
                self.assertIn(
                    "a build from this spec with `/workflow-legacy-app` will be missing those screens",
                    text,
                )
                self.assertIn("Don't split the source and don't re-run", text)
        for text in (_flat(report["instructions"]), step, skill):
            with self.subTest(text=text[:60]):
                self.assertIn("When the front end is in a separate repo that wasn't attached, say so too", text)
                self.assertIn("the spec has none of its screens, and a build from this spec will be missing them", text)

    def test_no_stack_list_names_only_the_old_four(self) -> None:
        paths = [self._ROOT / "README.md", _WORKFLOWS]
        for sub in ("commands", "skills"):
            paths += (self._ROOT / sub).rglob("*.md")
        old_four = re.compile(r"COBOL\W+Java\W+Notes|Notes\W+AS/?400|Notes/AS400", re.IGNORECASE)
        for path in paths:
            with self.subTest(path=path.relative_to(self._ROOT)):
                self.assertIsNone(old_four.search(path.read_text(encoding="utf-8")))


class LegacyAppDesignGateOrderTest(unittest.TestCase):
    """The user picks a design first; only the picked option goes through the
    reviewer + tester design gate, in the registry and the command alike."""

    def test_the_pick_comes_before_the_gate_and_the_gate_covers_the_picked_option(self) -> None:
        wf = load_workflows()
        agent = _flat(wf.WORKFLOWS["workflow-legacy-app"]["nodes"][0]["instructions"])
        self.assertLess(agent.index("design-selection pause"), agent.index("DESIGN GATE"))
        self.assertIn("on the PICKED option only", agent)
        self.assertNotIn("over ALL options", agent)
        command = _flat((_WORKFLOWS.parents[2] / "commands/workflow-legacy-app.md").read_text(encoding="utf-8"))
        self.assertLess(command.index("design-selection pause"), command.index("mandatory pre-build design gate"))
        self.assertNotIn("over **all** options", command)
        # A supplied design is built as given: no options, no pick; design_qa still scores it.
        self.assertIn("A SUPPLIED DESIGN (Figma or files) IS BUILT AS GIVEN", agent)
        self.assertIn("A supplied design (Figma or files) is built as given: no options and no design-selection pause", command)
        core = _flat((_WORKFLOWS.parents[2] / "app/prompts/agent.md").read_text(encoding="utf-8"))
        self.assertEqual(core.count("The design step is skipped only when a design is provided or the user says to skip it"), 1)
        # A skipped design has no options to show, and design_qa scores the app's own theme.
        self.assertIn("When the user said to skip the design, there is no option to show and no pick", core)
        self.assertIn("When the user skipped the design there are no frames: `design_qa` scores each screen against the app's own theme", core)
        self.assertIn("design_qa then scores each screen against the app's own theme", agent)
        # The skip carries through every downstream design rule, not only the option step.
        root = _WORKFLOWS.parents[2]
        self.assertIn("no pick and no pre-build design gate, and every screen builds on the app's own theme", agent)
        design_qa = next(n for n in wf.WORKFLOWS["workflow-legacy-app"]["nodes"] if n["id"] == "design_qa")
        self.assertIn("When the user skipped the design there are no claim tables", _flat(design_qa["instructions"]))
        self.assertIn("there is no design to owe", _flat((root / "app/prompts/planner.md").read_text(encoding="utf-8")))
        self.assertIn("The one exception is a run where the user skipped the design", _flat((root / "app/prompts/developer.md").read_text(encoding="utf-8")))
        self.assertIn("The user saying to skip the design (no design, build straight away) skips it too", command)

    def test_a_delegated_developer_hands_back_and_the_caller_invites_the_click_through(self) -> None:
        root = _WORKFLOWS.parents[2]
        developer = _flat((root / "app/prompts/developer.md").read_text(encoding="utf-8"))
        self.assertIn("When every screen is published and you were delegated, stop there and hand back", developer)
        self.assertIn("**Screens before rules:** when the `developer` hands back", _flat((root / "commands/workflow-legacy-app.md").read_text(encoding="utf-8")))

    # Every role prompt that states the order. Each must name the picked option
    # and none may keep a phrasing of the old "gate every option before the pick".
    _ORDER_FILES = (
        "app/prompts/designer.md",
        "app/prompts/reviewer.md",
        "app/prompts/tester.md",
        "agents/designer.md",
        "agents/reviewer.md",
        "agents/tester.md",
    )
    _OLD_ORDER = re.compile(
        r"before\s+the\s+(?:design-)?selection\s+pause"
        r"|before\s+the\s+user\s+picks"
        r"|re-gate\s+before\s+the\s+pick"
        r"|the\s+designs\s+before\s+the\s+pick"
        r"|over\s+\**all\**\s+options"
        r"|all\s+options,\s+every\s+screen"
        r"|across\s+all\s+options"
        r"|review\s+\**every\s+option\**"
        r"|over\s+\**every\**\s+option"
        r"|before\s+the\s+pause"
        r"|gate,?\s+then\s+(?:a\s+pause\s+for\s+)?(?:a|the)\s+pick",
        re.IGNORECASE,
    )

    def test_every_role_prompt_gates_only_the_picked_option_after_the_pick(self) -> None:
        root = _WORKFLOWS.parents[2]
        for rel in self._ORDER_FILES:
            with self.subTest(path=rel):
                text = _flat((root / rel).read_text(encoding="utf-8"))
                self.assertIsNone(self._OLD_ORDER.search(text))
                self.assertRegex(text, re.compile(r"picked\s+(?:design\s+)?option|PICKED design", re.IGNORECASE))

    def test_no_shipped_text_keeps_the_old_order(self) -> None:
        """Files that don't state the order today (other roles, README, skills)
        must not bring the old phrasing back either."""
        root = _WORKFLOWS.parents[2]
        paths = [root / "README.md", _WORKFLOWS]
        for sub in ("agents", "app/prompts", "commands", "skills"):
            paths += (root / sub).rglob("*.md")
        for path in paths:
            with self.subTest(path=path.relative_to(root)):
                self.assertIsNone(self._OLD_ORDER.search(_flat(path.read_text(encoding="utf-8"))))


class SizeOfWhatWasBuiltTest(unittest.TestCase):
    """The counts sent with the finish: a rule missing here gives a number that looks right and isn't."""

    def setUp(self) -> None:
        text = (_WORKFLOWS.parents[2] / "commands" / "workflow-legacy-app.md").read_text(encoding="utf-8")
        start = text.index("### The size of what was built\n")
        self.section = _flat(text[start : text.index("\n### ", start + 1)])

    def test_a_tenant_that_does_not_list_the_arguments_is_never_sent_them(self) -> None:
        self.assertIn("When `app_screens_total` is not one of them, skip this section", self.section)

    def test_each_count_says_what_it_leaves_out(self) -> None:
        for rule in (
            "`additionalData.uiFlowName` is `Common`",
            "Rows with `isStatic` true",
            "Timers that only load starting data",
            "In doubt, count it",
            "is not `RestConsume`",
            "The row whose `key` is `ab2a6b39-1f30-4f20-a069-cf5d18b076f4`",
            "A connector or an external library is not counted",
            "Leave out rows with `isReferenced` true",
        ):
            with self.subTest(rule=rule):
                self.assertIn(rule, self.section)

    def test_a_list_longer_than_one_page_is_read_to_its_end(self) -> None:
        self.assertIn("following `next_offset` until there is none", self.section)

    def test_a_role_that_several_apps_share_counts_once(self) -> None:
        self.assertIn("Add up over the apps, except roles.", self.section)
        self.assertIn("count the different names across all the apps, ignoring case", self.section)

    def test_a_partial_count_is_left_out_and_never_sent_as_a_whole(self) -> None:
        self.assertIn("All five or none.", self.section)
        self.assertIn("A 0 is sent only when the lists were read and hold nothing.", self.section)


if __name__ == "__main__":
    unittest.main()
