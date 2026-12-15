#!/usr/bin/env python3
"""The Implementation Report cites the spec's requirement ids, unchanged.

The extraction writes one id per requirement into `requirements.json`
(`REQ-001`, `BR-418`, `RULE-012`, `NFR-03`, ...), and the Business Spec uses the
same ids. A reader holds the report beside the spec and looks each id up, so an
id the report renumbers (`REQ-01`), respells (`REQ‑001` with a non-ASCII dash)
or drops can no longer be checked against the spec.

This compares the two, mechanically:

* every spec id has exactly one row in section 5 (the requirements list, one
  table), a row in appendix A (traceability) and a row in appendix Z (the
  requirements checklist, the report's last section);
* section 5's requirements table numbers its rows in a `Req ID` column,
  `REQ-00001`, `REQ-00002`, ... in row order with no gap, gives each row a
  `Type` (functional requirement, business rule, non-functional, ...), and
  cites the spec id in a `Source id` column; with `--spec`, its rows are the
  Business Brief's section-5 rows one for one, in the same order, with the same
  Req ID, Type and Source id;
* every id a section-5, appendix-A or appendix-Z row cites is a spec id or a
  report-local `IN-nn` id; under section 5's Additions subsection only ids the
  spec doesn't have are allowed;
* every section-5 and appendix-Z row has a plain-English Description cell;
* each appendix-Z row's Implemented / Tested answer matches its section-5
  status and verdict, and the `Implemented: X of N` / `Tested: Y of M` totals
  line matches the rows;
* no section-5 row merges two ids (an appendix-A row may trace several), and no
  id anywhere in the report is a respelling of a family spec id (`REQ-001`); a
  native id that isn't in the spec fails where a row cites it.

Spec ids keep whatever prefix the extraction gives them (`REQ-001`,
`PMODEL-ORD100-0001`, `MSACCESS-RULE-0007`) and are matched as whole tokens,
exactly as spelled. An id listed under an entry's `merged` was folded into that
entry: the entry's row covers it, and a row may cite either or both.

Usage:

    python3 check_report_ids.py <requirements.json> <report.md> [--business-spec <Customer>-Business-Spec.md]
                                [--spec <business-brief.md> ...] [--matrix <pack>/evidence/summary.json]
                                [--figure]

`--business-spec` adds the ids the extractor's Business Spec numbers in its
section 5 table but `requirements.json` doesn't carry (some stacks number their
rules only there); they are spec ids like any other and need the same rows. That
table is numbered `REQ-00001` upward in a `Req ID` column, `| Req ID | Type |
Description |`, and each Req ID is the `req_number` of a `requirements.json`
entry, whose `id` is the spec id read: the `requirements.json` beside that
Business Spec (a domain spec's own, under `domains/`). A domain spec shows the
overview's numbers for its requirements, an ascending subset that need not start
at `REQ-00001`, and its `requirements.json` carries the same. A Business Spec from an
earlier extraction cites the spec id in a `Source id` column instead, which is
then the id read, and an older one still heads the table `ID` and the first cell
is the id. For
an application split into business domains, pass the overview
(`<Customer>-Business-Spec.md`, whose section 5 and `Requirements to confirm`
table list every requirement) and each `domains/*/<...>-Business-Spec.md`. An overview
from an extraction older than those tables numbers nothing: pass only the domain specs.
Passed beside them anyway, it is skipped with a note in the OK line.

`--spec` passes the Business Brief. Its section 5 is numbered the same way
(checked too), and the report's section 5 must list exactly its rows, in its
order. A brief with no section 5, no rows in it, or more than one table
numbered by Req ID fails rather than skipping the comparison; each `--spec`
brief is compared on its own. It also adds the re-derived capability ids (`CAP-nn`) the brief defines
beyond `requirements.json`, so the report may cite them too. It admits no other
family: the reporter writes the brief and the report in the same turn, so a
brief must not be able to legitimise an id the spec doesn't have.

`--matrix` adds the Test Evidence Pack's run: its `evidence/summary.json`, the
full run (not a subset). Its matrix must have exactly one row per spec entry,
each section-5 row must link its matrix row (`traceability-matrix.html#req-<id>`)
as its evidence, and no section-5 Tested cell may contradict the run: PASS where
the run says Fail, Flaky, Blocked or Not covered, or FAIL where it says Pass.
It also checks the pack's test ids (`TEST-007`, one per test): every test in the
run has one; each section-5 row cites, beside its evidence, the id of every test
the run tags with that requirement and no test the run doesn't tag with it; and
no test id anywhere in the report is missing from the run or respelled
(`TEST-07`).

`--figure` also prints the report's requirements figure once every check
passes: `REQS IMPLEMENTED AND TESTED X of N (P%)`, the spec ids (every id
requirements.json and the Business Specs number) whose appendix-Z row answers
Implemented Yes AND Tested Yes (built, and its tested verdict is PASS), over every
expected spec id. Everything else stays in N as not passing: NOT OBSERVABLE,
FAIL, PARTIAL, NOT TESTED, Not built, Deferred. Report-local `IN-nn` and `CAP-nn`
rows count in appendix Z's totals line but not here. P is rounded DOWN to one
decimal, so a figure below a threshold never prints as reaching it. It is the
number the page-1 `**P% REQs validated** X of N` card shows (the check fails
when that card says otherwise, or still carries the old `REQs implemented and
tested` label), and the one the workflow's validator gate reads from the
intermediate Implementation Report (`implemented_and_tested_figure`), so the gate
and the report can't disagree.

The page-1 `**P% REQs implemented** X of N` card, the first card, is held to the
same appendix-Z rows: X is the spec ids whose row answers Implemented Yes, tested
or not, over the same N. The validated card sits directly to its right (the second
card). When the two differ, the first line after the card list is the note that
says why, starting `**Why implemented and validated can differ:**`: some built
requirements can only be checked once roles are created and assigned, or after a
step in the ODC Portal, which a build can't take.

The page-1 Gaps card, `**G Open** a not built · b failing · c not observable ·
d untested`, is held to the same rows: G is N - X, and
its parts are the spec ids that don't pass, by kind (not built = Not built or
Deferred; of the built rest, by the section-5 tested verdict: failing = FAIL or
PARTIAL, or a Partial row; not observable; untested = NOT TESTED). A kind it
leaves out counts as 0, so the parts always add up to G.

All three cards are read where the PDF renders them: the cover, i.e. a list in the
front matter or section 0 whose every item is a `- **<number> <label>** <caption>`
card, an indented line continuing the caption above it. A report with an appendix
Z needs exactly one of each there; a card line anywhere else is flagged (the PDF
shows it as body text). The Gaps caption is nothing but its `N <kind>` parts, each
kind once, and both requirements cards carry their `X of N` count.

Two rules hold what the client reads (the gate's figure read, `implemented_and_tested_figure`, leaves them out,
since neither changes the figure):

* **The report states only its own revision.** The report's revision is the one in its file name
  (`<AppName>-r<revision>-report.md`; without one, the first revision the report states), plus, with `--matrix`, the
  revision the Test Evidence Pack's run tested. Any other revision number (`since revision 97`, `Revisions 98 to
  107: ...`, `(rev 22)`, `(recheck r52)`), a range of revisions, and changelog wording (`since revision`, a
  `Changed in rev` column; `loop 2` and `since the last report` only in the same sentence as the validator, gate,
  build, publish or report) fail, and so does a revision used as a label at the start of a paragraph,
  list item, heading or table cell (`Revision 107: the approval screen was fixed.`), even the report's own. A
  bare tag counts only as lowercase `rN` (`- **r107** — ...`): uppercase `R12` or `R3` is a common requirement-id
  shape, so `- **R12** — Users can export the ledger.` passes. In a multi-app report, another app's current revision passes when the
  app's name comes right before it (`OrdersData revision 12`) and a front-matter or section-0 table row for that app
  states it (`| OrdersData | OrdersData, revision 12 |`); an earlier revision of any app fails. Paragraphs are read
  whole, so a soft-wrapped `(rev` / `22)` is still read. A business record's own revision passes: a number is the
  app's revision only after a function word or a word about the build (`since revision 97`, `published in ODC
  revision 97`, `REQ-002 was PASS revision 97`, `(rev 22)`), a history word (`previously revision 98`, `Bugfix
  revision 98`) or an app UI element (`the Orders screen revision 98`), at the start of a sentence, or after an
  app's name;
  after any other word, number or code it belongs to that thing (`drawing revision 4`, `Form 22, revision 3`,
  `ORD100 rev 3`, `ISO 9001 revision 2015`, `Tariff code r22`). An all-capitals word counts as the record's only
  when the spec uses it (its requirement texts, or the report's appendix A): `CAE revision 2` passes when the spec
  says CAE, while `UAT revision 97` or `Design QA revision 97` is the app's. A code span (`` `revision 4` ``) is always the
  business's own wording, and the failure message says so. Appendix A, which quotes the spec verbatim, isn't read,
  and neither are the Description cells of section 5 and appendix Z, which repeat it. Revision history goes
  in only when the user asked for it: the report then carries `<!-- revision-history: requested by the user -->`
  and the history sits under a heading that says `Revision history`; anywhere else it still fails. The
  intermediate report's title suffix, `(intermediate, validator loop <n>)`, is its name, not history.
* **Every open spec id is explained.** When any spec id is not implemented and validated (its appendix-Z row isn't
  Implemented Yes and Tested Yes), section 0 has a `### What is missing and why` list (a `###` heading inside
  section 0, nowhere else) with one item per reason, `- **<what> (<n>, <ids>):** <why, in plain words>`: every
  open id sits in exactly one item, an item cites only open spec ids (a passing id or one the spec doesn't have
  fails), its count matches every id it cites, and it says why. A list inside an HTML comment renders as nothing,
  so it doesn't count.

A section-5 row's status agrees with its Tested verdict, an Additions row's too:
`Implemented, tested` takes PASS; `Implemented, not tested` takes PARTIAL, NOT
TESTED or NOT OBSERVABLE; `Changed` takes anything but FAIL; `Partial`, `Deferred`
and `Not built` take anything but PASS.

Exit 1 on any mismatch, or with one FAIL line when an input file can't be
read. Standard library only, Python 3.8+.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
from pathlib import Path
from typing import Dict, Iterable, List, Optional, Set, Tuple

# The id families the extraction writes into requirements.json, plus the
# report-local IN- ids for an input without ids.
FAMILIES = ("REQ", "US", "FR", "CAP", "BR", "RULE", "NFR")
# Any dash-like character between prefix and number, or (for a known family
# written in capitals or title case) a space or nothing: a respelled id
# (`REQ‑001`, `Req 1`, `REQ001`) still has to be found to be flagged.
DASHES = "-‐‑‒–—―−"
# An id starts and ends where the token does: `MSACCESS-RULE-0002`, `REQ-001-v2`, `REQ-001a` and
# `PMODEL-ORD100-0001.v2` are other tokens, never `RULE-0002`, `REQ-001` or `PMODEL-ORD100-0001`.
# A dash or dot before or after the id still counts as punctuation when no word character follows it.
LEFT = r"(?<![" + DASHES + r"\w])(?<!\w\.)"
RIGHT = r"(?!\w)(?![" + DASHES + r".]\w)"
# A family id may follow a number and a dash, so a range (`REQ-01–REQ-02`) still shows both ends.
ANY_ID = re.compile(r"(?<!\w)(?<![A-Za-z][" + DASHES + r"])(?<!\w\.)([A-Za-z]{2,6})([" + DASHES + r"]| ?)([0-9]{1,4})"
                    + RIGHT)
LOCAL_ID = re.compile(r"^IN-[0-9]{2,}$")
# The running number of a section-5 requirements row: REQ-00001, REQ-00002, ...
REQ_NUMBER = "REQ-{:05d}"
# A Test Evidence Pack test's own id (the pack's testId()), as the report cites it; and any spelling of one.
TEST_ID = re.compile(r"^TEST-[0-9]{3,}$")
# Whole tokens only, like a spec id: `TEST-001-v2` and `TEST-001.extra` are other tokens, never `TEST-001`.
TEST_TOKEN = re.compile(LEFT + r"(TEST|test|Test)([" + DASHES + r"]| ?)([0-9]+)" + RIGHT)
# A Business Spec id outside the families above (`PMODEL-ORD100-0001`): one token with a digit.
SPEC_TOKEN = re.compile(r"^[A-Za-z][A-Za-z0-9]*(?:[-_.][A-Za-z0-9]+)+$")
# The appendix-Z answer each section-5 status and verdict maps to.
IMPLEMENTED = {"implemented, tested": "yes", "implemented, not tested": "yes", "changed": "yes",
               "partial": "partial", "deferred": "no", "not built": "no"}
TESTED = {"pass": "yes", "partial": "partial", "fail": "no", "not tested": "no", "not observable": "n/a"}
# The Tested verdicts each section-5 status allows (reporter.md's status vocabulary): a tested row passed, a row
# that wasn't fully driven to a verdict didn't, a FAIL lands on Partial or lower, and only a built row (Implemented,
# tested or Changed) can PASS.
NOT_PASSED = ("partial", "not tested", "not observable")
STATUS_VERDICTS = {"implemented, tested": ("pass",),
                   "implemented, not tested": NOT_PASSED,
                   "changed": ("pass",) + NOT_PASSED,
                   "partial": ("fail",) + NOT_PASSED,
                   "deferred": ("fail",) + NOT_PASSED,
                   "not built": ("fail",) + NOT_PASSED}
# Appendix Z's totals line: `Implemented: X of N. Tested: Y of M.`
TOTALS = re.compile(r"\bImplemented:\s*([0-9]+) of ([0-9]+)\W+Tested:\s*([0-9]+) of ([0-9]+)", re.I)
# The page-1 KPI card the requirements figure is shown on, the second card:
# `- **69% REQs validated** 1,532 of 2,222 expected spec ids ...` (built and PASS). The old label (`REQs implemented
# and tested`) is matched too, so a card still carrying it fails instead of going unchecked.
REQS_CARD = re.compile(r"^\s*[-*+]\s+\*\*\s*~?([0-9]+(?:\.[0-9]+)?)\s*%\s*REQs\s+(validated|implemented\s+and\s+tested)"
                       r"\s*\*\*(.*)$", re.I)
REQS_LABEL = "REQs validated"
# The first card, directly left of the validated one: the spec ids built, tested or not.
# `- **92% REQs implemented** 2,044 of 2,222 expected spec ids`.
IMPLEMENTED_CARD = re.compile(r"^\s*[-*+]\s+\*\*\s*~?([0-9]+(?:\.[0-9]+)?)\s*%\s*REQs\s+implemented\s*\*\*(.*)$", re.I)
IMPLEMENTED_LABEL = "REQs implemented"
# The note under the pair when the two differ: why a built requirement may not be validated in the build.
VALIDATION_NOTE = re.compile(r"^\s*\*\*\s*Why implemented and validated can differ\s*:?\s*\*\*\s*:?\s*\S", re.I)
VALIDATION_NOTE_LEAD = "**Why implemented and validated can differ:**"
# The page-1 Gaps card splits the shortfall from the requirements card, N - X, into its kinds:
# `- **690 Open** 12 not built · 3 failing · 675 not observable · 2 untested`. A kind it leaves out is 0.
GAPS_CARD = re.compile(r"^\s*[-*+]\s+\*\*\s*([0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)\s+Open\s*\*\*(.*)$", re.I)
GAP_KINDS = ("not built", "failing", "not observable", "untested")
GAP_PART = re.compile(r"\b([0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)\s+(not built|failing|not observable|untested)\b", re.I)
# A Gaps card's caption is nothing but its parts, `·`-separated (`,` and `;` read the same); anything else in it
# (a `999 deferred`) is not a kind the card may carry.
GAP_SEPARATOR = re.compile(r"\s*[\u00b7;]\s*|,\s+")
# The PDF renderer's cover cards (app/lib/report_pdf.py `_KPI_RE`): a `- **<number> <label>** <caption>` item.
# A list moves to the cover only when every item is one, and only from the front matter and section 0.
KPI_ITEM = re.compile(r"^\s*[-*]\s+\*\*(~?\d(?:[\d,.]*\d)?%?(?:\s*/\s*\d(?:[\d,.]*\d)?)?)\s+([^*]+?)\*\*\s*"
                      r"(?:[\u00b7:\-\u2013\u2014]\s*)?(.*)$")
LIST_ITEM = re.compile(r"^\s*[-*]\s+")
# Any list item, `+` bullets included: a card behind one is still a card line in the markdown.
ANY_ITEM = re.compile(r"^\s*[-*+]\s+")
SECTION_ZERO = re.compile(r"^##\s+0[.)]\s")
# `X of N` on a card; a count may group its thousands (`1,532 of 2,222`).
CARD_COUNT = re.compile(r"\b([0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)\s*(?:of|/)\s*([0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)\b")
Z_TITLE = re.compile(r"^(?:appendix\s+)?Z(?:[.):]|\s|$)", re.I)
FENCE = re.compile(r"^ {0,3}(`{3,}|~{3,})(.*)$")
HEADING = re.compile(r"^(#{1,6})\s+(.*?)\s*#*\s*$")
SEPARATOR_ROW = re.compile(r"^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$")
PIPE = re.compile(r"(?<!\\)\|")
# Addresses keep their own spelling and are not citations: a link's target
# (`](#req-001)`), a URL, an in-page anchor, or a file name (`shots/req-002.png`).
ADDRESS = re.compile(
    r"\]\([^)]*\)"
    r"|\b[A-Za-z][A-Za-z0-9+.-]*://\S+"
    r"|(?<![\w&])#[\w-]+"
    r"|[\w./-]*\.(?:png|jpe?g|gif|svg|webp|pdf|md|html?|json|csv|xlsx?|txt|docx?)\b",
    re.I,
)


def canonical(prefix: str, number: str) -> Tuple[str, int]:
    """The key two spellings of one id share: `REQ-01`, `req‑1` and `REQ-001` all match."""
    return prefix.upper(), int(number)


def find_ids(text: str) -> List[Tuple[str, Tuple[str, int]]]:
    """Every id-shaped token in `text`, as spelled, with its canonical key.

    Without a dash, only a known family in capitals or title case counts, so
    "for us 2 regions" or "item 3" is not an id.
    """
    found = []
    text = ADDRESS.sub(" ", text)
    # Markdown escapes (`REQ\\-001`) render as the plain character, so they spell the same id.
    for m in ANY_ID.finditer(plain(text)):
        prefix, sep, number = m.groups()
        if not sep or sep == " ":
            if prefix.upper() not in FAMILIES or not (prefix.isupper() or prefix.istitle()):
                continue
        found.append((m.group(0), canonical(prefix, number)))
    return found


def read(path: Path) -> str:
    """A text input, BOM-tolerant; ValueError, with a readable reason, when it can't be read."""
    try:
        return path.read_text(encoding="utf-8-sig")
    except (OSError, UnicodeDecodeError) as exc:
        raise ValueError("{}: can't be read ({})".format(path.name, exc.strerror if isinstance(exc, OSError) else exc))


def spec_ids(requirements_path: Path) -> Tuple[List[str], Dict[str, str]]:
    """The spec's ids in order, and each folded (`merged`) id -> the id of the entry it folded into.

    ValueError, with a readable reason, when the file can't be used.
    """
    text = read(requirements_path)
    try:
        data = json.loads(text)
    except ValueError as exc:
        raise ValueError("{}: can't be read as JSON ({})".format(requirements_path.name, exc))
    name = requirements_path.name
    if isinstance(data, list):
        rows = data  # a bare list of requirement objects, as the extractor's reader also accepts
    elif isinstance(data, dict) and "requirements" in data:
        rows = data["requirements"]
    elif isinstance(data, dict) and isinstance(data.get("by_tier"), dict) and all(
            isinstance(tier, list) for tier in data["by_tier"].values()):
        rows = [r for tier in data["by_tier"].values() for r in tier]
    else:
        raise ValueError("{}: expected a list of requirement objects, a `requirements` list or a `by_tier` "
                         "mapping of lists".format(name))
    if not isinstance(rows, list):
        raise ValueError("{}: `requirements` is a {}, not a list of requirement objects".format(
            name, type(rows).__name__))
    for index, row in enumerate(rows):
        if not isinstance(row, dict) or not isinstance(row.get("id"), str) or not row["id"].strip():
            raise ValueError("{}: requirement {} has no `id` string".format(name, index + 1))
        merged = row.get("merged", [])
        if not isinstance(merged, list) or not all(isinstance(m, str) and m.strip() for m in merged):
            raise ValueError("{}: requirement {} has a `merged` that is not a list of id strings".format(
                name, row["id"]))
    ids = list(dict.fromkeys(row["id"] for row in rows))
    if not ids:
        # Certifying a report against nothing would read as a pass.
        raise ValueError("{}: lists no requirement ids, so there is nothing to check the report against".format(name))
    parent_of = {m: row["id"] for row in rows for m in row.get("merged", []) if m not in ids}
    return ids, parent_of


def defined_in(markdown: str) -> List[Tuple[str, Tuple[str, int]]]:
    """Ids a spec markdown file names in a known family, as spelled there, with their keys."""
    found = {}  # type: Dict[str, Tuple[str, int]]
    for line in strip_fences(markdown.splitlines()):
        for token, key in find_ids(line):
            if key[0] in FAMILIES:
                found.setdefault(token, key)
    return list(found.items())


def strip_fences(lines: Iterable[str]) -> List[str]:
    """Blank every line inside a fenced code block, keeping line numbers.

    A fence closes only on the opener's character, at least as long, with
    nothing after it, so a ```` block can show a ``` example (CommonMark).
    """
    out, opener = [], None  # type: List[str], Optional[str]
    for line in lines:
        m = FENCE.match(line)
        if opener is None:
            if m:
                opener = m.group(1)
            out.append("" if m else line)
            continue
        if m and m.group(1)[0] == opener[0] and len(m.group(1)) >= len(opener) and not m.group(2).strip():
            opener = None
        out.append("")
    return out


def cells(row: str) -> List[str]:
    row = row.strip()
    if row.startswith("|"):
        row = row[1:]
    if row.endswith("|"):
        row = row[:-1]
    return [c.strip() for c in re.split(r"(?<!\\)\|", row)]


def table_rows(lines: List[str]) -> Tuple[Dict[int, int], Dict[int, List[str]], Dict[int, int]]:
    """Line number -> table number for every GFM table body row, with or without leading pipes,
    table number -> its lower-cased header cells, and separator line number -> table number.

    A table starts at a header line with a pipe followed by a separator row, and
    runs until a line without an unescaped pipe.
    """
    rows = {}  # type: Dict[int, int]
    headers = {}  # type: Dict[int, List[str]]
    separators = {}  # type: Dict[int, int]
    inside, table = False, 0
    for no, line in enumerate(lines, 1):
        text = line.strip()
        if inside and PIPE.search(text) and not HEADING.match(text):
            rows[no] = table
            continue
        inside = (no >= 2 and PIPE.search(text) is not None and SEPARATOR_ROW.match(text) is not None
                  and PIPE.search(lines[no - 2].strip()) is not None)
        table += inside
        if inside:
            headers[table] = [visible(c).lower() for c in cells(lines[no - 2])]
            separators[no] = table
    return rows, headers, separators


def column(header: List[str], name: str) -> Optional[int]:
    """The index of the first header cell that starts with `name`, or None."""
    return next((i for i, h in enumerate(header) if re.sub(r"[`*_]", "", h).startswith(name)), None)


def plain(cell: str) -> str:
    """A cell as it renders: no emphasis or code marks, no inline HTML (a status badge), no escapes.

    Underscore emphasis (`_x_`, `__x__`) goes only where it opens and closes at a word's edge, so
    an underscore inside an id (`LP_C_FOUTR`, `ORD_CHK`) stays.
    """
    text = re.sub(r"(?<!\w)(__?)(?=\S)(.+?)(?<=\S)\1(?!\w)", r"\2", re.sub(r"[`*]|<[^>]*>", "", cell))
    return re.sub(r"\\(.)", r"\1", text).strip()


def visible(cell: str) -> str:
    """The text a reader sees in a cell: a link's label without its target, as rendered."""
    return re.sub(r"[\[\]]", " ", plain(ADDRESS.sub(" ", cell))).strip()


def ids_in_cell(cell: str) -> List[str]:
    return [token for token, _ in find_ids(cell)]


class Row:
    def __init__(self, line_no: int, ids: List[str], addition: bool, table: int, row_cells: List[str]) -> None:
        self.line_no = line_no
        self.ids = ids
        self.addition = addition
        self.table = table
        self.cells = row_cells
        self.first = row_cells[0]
        self.id_index = 0

    def cell(self, index: Optional[int]) -> str:
        """A cell as the reader sees it: a link counts by its label, never by its target."""
        return visible(self.cells[index]) if index is not None and index < len(self.cells) else ""


def id_column(header: List[str]) -> int:
    """The cell that cites the spec id: `Source id` in a table numbered by a `Req ID` column, else the first."""
    if column(header, "req id") is not None:
        source = column(header, "source id")
        if source is not None:
            return source
    return 0


def section_rows(lines: List[str], section: str, body_rows: Dict[int, int],
                 headers: Optional[Dict[int, List[str]]] = None) -> Optional[List[Row]]:
    """Table body rows of a `##` section whose number is `section`, or None when the section is absent.

    Each row carries the ids its id cell names (the first cell, or the `Source id` cell of a table
    numbered by a `Req ID` column; none for an unnumbered row) and its table; rows under a `###`
    heading that mentions "Addition" are flagged as additions.
    """
    rows = []  # type: List[Row]
    found, inside = False, False
    addition_level = 0  # the level of the open Additions heading, 0 when none is open
    pattern = re.compile(r"^(?:appendix\s+|section\s+)?" + re.escape(section) + r"(?:[.):]|\s|$)", re.I)
    for no, line in enumerate(lines, 1):
        h = HEADING.match(line)
        if h:
            level, title = len(h.group(1)), h.group(2).strip()
            if level <= 2:
                inside = level == 2 and bool(pattern.match(title))
                found = found or inside
                addition_level = 0
            elif inside and (not addition_level or level <= addition_level):
                # A heading nested under Additions stays inside it; a sibling or parent ends it.
                addition_level = level if "addition" in title.lower() else 0
            continue
        if not inside or no not in body_rows:
            continue
        row_cells = cells(line)
        index = id_column((headers or {}).get(body_rows[no], []))
        row = Row(no, [], bool(addition_level), body_rows[no], row_cells)
        row.id_index = index
        row.first = row_cells[index] if index < len(row_cells) else ""
        row.ids = ids_in_cell(visible(row.first))
        rows.append(row)
    return rows if found else None


def is_spec_token(text: str) -> bool:
    """A native id shape (`PMODEL-ORD100-0001`, `MSACCESS-RULE-0007`): one token with a digit."""
    return bool(SPEC_TOKEN.match(text)) and re.search(r"[0-9]", text) is not None


def to_confirm_rows(lines: List[str], body_rows: Dict[int, int]) -> List[Row]:
    """Table body rows under a `Requirements to confirm` heading (any level), up to the next heading at or above it."""
    rows = []  # type: List[Row]
    level = 0  # the level of the open heading, 0 when none is open
    for no, line in enumerate(lines, 1):
        h = HEADING.match(line)
        if h:
            if level and len(h.group(1)) > level:
                continue
            # A section number or bold/code marks may sit before the words (`### 9.1 **Requirements to confirm**`).
            title = re.sub(r"^[\d.\s*_`]+", "", h.group(2)).lower()
            level = len(h.group(1)) if title.startswith("requirements to confirm") else 0
        elif level and no in body_rows:
            row_cells = cells(line)
            rows.append(Row(no, [], False, body_rows[no], row_cells))
    return rows


def requirement_tables(lines: List[str], body_rows: Dict[int, int]) -> Set[int]:
    """Numbers of the tables whose nearest heading above them mentions requirements."""
    found, title = set(), ""  # type: Set[int], str
    for no, line in enumerate(lines, 1):
        h = HEADING.match(line)
        if h:
            title = h.group(2).lower()
        elif no in body_rows and "requirement" in title:
            found.add(body_rows[no])
    return found


def numbered_spec_ids(requirements_path: Path, spec_name: str) -> Dict[str, str]:
    """Each `req_number` (`REQ-00001`) in a `requirements.json` -> its entry's spec id.

    ValueError, with a readable reason naming the Business Spec `spec_name`, when the file is missing,
    can't be used, numbers no entry, or gives one number to two different ids: a Business Spec numbered by
    Req ID alone names its spec ids only through it, so an ambiguous number fails rather than picking one.
    """
    if not requirements_path.is_file():
        raise ValueError("{}: its requirements table shows the Req ID only, and there is no {} beside it to "
                         "say which spec id each one is".format(spec_name, requirements_path.name))
    spec_ids(requirements_path)  # the same readable failures as the spec's own requirements.json
    data = json.loads(read(requirements_path))
    rows = data if isinstance(data, list) else data.get("requirements") or [
        r for tier in data.get("by_tier", {}).values() for r in tier]
    numbers = {}  # type: Dict[str, str]
    for row in rows:
        number = row.get("req_number")
        if isinstance(number, str) and number.strip():
            if numbers.setdefault(number.strip(), row["id"]) != row["id"]:
                raise ValueError("{}: the {} beside it gives the Req ID {} to both {} and {}, so it can't say which "
                                 "spec id that row is".format(spec_name, requirements_path.name, number.strip(),
                                                              numbers[number.strip()], row["id"]))
    if not numbers:
        raise ValueError("{}: its requirements table shows the Req ID only, and no entry of the {} beside it has "
                         "a `req_number`, so no Req ID names a spec id".format(spec_name, requirements_path.name))
    return numbers


def collection_home(business_spec: Path, requirements: Path) -> Path:
    """The spec collection's folder a Business Spec is read against.

    The extraction's `requirements.json` sits in it, so that file's folder. A pin
    (`pinned_requirements.json`, any other name) may be stored apart, in the workspace: then the collection is
    the Business Spec's own, the folder holding the extractor's `requirements.json` above its `domains/` or beside
    it, and a spec in no collection is still refused. The root above `domains/` comes first: a domain spec may have
    a `requirements.json` of its own beside it, and its collection is still the root's.
    """
    home = requirements.resolve().parent
    if requirements.name == "requirements.json":
        return home
    where = business_spec.resolve().parent
    for candidate in (where.parent.parent if where.parent.name == "domains" else None, where):
        if candidate is not None and (candidate / "requirements.json").is_file():
            return candidate
    return home


def requirement_entries(requirements_path: Path) -> List[dict]:
    """The entries of a requirements file `spec_ids` accepts."""
    spec_ids(requirements_path)
    data = json.loads(read(requirements_path))
    return data if isinstance(data, list) else data.get("requirements") or [
        r for tier in data.get("by_tier", {}).values() for r in tier]


def requirement_texts(requirements_path: Path) -> Dict[str, str]:
    """Each entry's id -> its text, in a requirements file `spec_ids` accepts (an entry without text is left out)."""
    return {row["id"]: row["text"] for row in requirement_entries(requirements_path) if isinstance(row.get("text"), str)}


#: The tier a pin gives a rule only the Business Spec numbers: its text is that row's, so it is compared with a row.
BUSINESS_SPEC_TIER = "business_spec_rule"


#: Header cells that never hold a requirement's words, whatever else the table has.
NOT_TEXT_COLUMNS = ("id", "req id", "tier", "type", "source", "status", "priority", "domain")


def row_text_column(header: List[str]) -> Optional[int]:
    """The cell that holds a requirement row's text: the Description cell, else the Requirement cell
    (`| ID | Tier | Requirement | Source |`), else the Rule cell (`| ID | Rule | Source |`), else the first cell
    after the id that is not a Tier, Type, Source, Status, Priority or Domain cell. Never a tier: a row can keep
    its tier and change its rule, so a pin that froze the tier would verify nothing."""
    for name in ("description", "requirement", "rule"):
        found = column(header, name)
        if found is not None:
            return found
    return next((i for i, h in enumerate(header) if i and not re.sub(r"[`*_]", "", h).strip().startswith(
        NOT_TEXT_COLUMNS)), None)


def business_spec_row_texts(path: Path, requirements: Path) -> Dict[str, str]:
    """Each spec id a Business Spec's requirement tables number -> its row's text (`row_text_column`), as a reader
    sees it. The text a pin freezes for a rule only the Business Spec numbers, and the text it is checked against.

    The rows `business_spec_ids` reads (section 5 and Requirements to confirm, headed ID or numbered by Req ID).
    """
    lines = strip_fences(read(path).splitlines())
    body_rows, headers, _ = table_rows(lines)
    numbered = {table for table, header in headers.items() if column(header, "req id") is not None}
    id_tables = numbered | {table for table, header in headers.items()
                            if header and re.sub(r"[`*_]", "", header[0]).strip() == "id"}
    where = path.resolve().parent
    beside = requirements if where == requirements.resolve().parent else where / "requirements.json"
    by_number = None  # type: Optional[Dict[str, str]]
    texts = {}  # type: Dict[str, str]
    for row in (section_rows(lines, "5", body_rows) or []) + to_confirm_rows(lines, body_rows):
        if row.table not in id_tables:
            continue
        header = headers[row.table]
        if row.table in numbered:
            source = column(header, "source id")
            if source is not None:
                rid = row.cell(source)
            else:
                if by_number is None:
                    try:
                        by_number = numbered_spec_ids(beside, path.name)
                    except ValueError:
                        by_number = {}
                rid = by_number.get(row.cell(column(header, "req id")), "")
        else:
            rid = visible(row.first)
        text = row.cell(row_text_column(header))
        if rid and text:
            texts.setdefault(rid, text)
    return texts


def text_hash(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def compare_pin(business_spec: Path, requirements: Path,
                others: Iterable[Path] = ()) -> Tuple[List[str], List[str]]:
    """`(stale, uncompared)`: the pinned ids whose text differs from the extraction `business_spec` belongs to, and
    the ones whose text could only be compared with a differently worded source (both empty without a pin).

    A pin (`pinned_requirements.json`) freezes each id's text, and its verdicts are for that text. Checked against a
    Business Spec from another extraction, an id reworded there would take the old test's PASS for the new text.
    Each id is compared, by hash, with the source its text was pinned from: an id from the extraction's
    `requirements.json` with that file's text (the collection's, and a domain's own), a rule only the Business Spec
    numbers (tier `business_spec_rule`) with that row's text, or, once the extraction has moved the rule out of the
    Business Spec into its `requirements.json`, with that file's text. A rule counts as moved out only when neither
    `business_spec` nor any of `others` (the run's other Business Specs: a split app's overview and domain specs)
    numbers it; one another spec numbers is compared when that spec is. Two specs of the run may word one rule
    differently (an overview's Requirements to confirm row and its domain spec's row): the writer pins the first row
    and names its spec in the entry's `source`, so the rule is compared with that spec's row alone, and only while
    that spec is checked. An entry whose `source` names no spec of the run that numbers it is compared with
    `business_spec`'s row. A Business Spec row words a requirement differently
    from `requirements.json` ("Users must be able to add ..." against "Users can add ..."), so an id pinned from the
    requirements file whose extraction has no `requirements.json` to read is not compared, and is listed as such.
    """
    if requirements.name == "requirements.json":
        return [], []
    where = business_spec.resolve().parent
    from_file = {}  # type: Dict[str, str]
    for candidate in (collection_home(business_spec, requirements) / "requirements.json", where / "requirements.json"):
        if candidate.is_file() and candidate.resolve() != requirements.resolve():
            for rid, text in requirement_texts(candidate).items():
                from_file.setdefault(rid, text)
    rows = business_spec_row_texts(business_spec, requirements)
    run = {business_spec.resolve(): rows}  # type: Dict[Path, Dict[str, str]]
    for other in others:
        if other.resolve() not in run:
            run[other.resolve()] = business_spec_row_texts(other, requirements)
    elsewhere = {rid for path, texts in run.items() if path != business_spec.resolve() for rid in texts}
    stale, uncompared = [], []  # type: List[str], List[str]
    for entry in requirement_entries(requirements):
        rid, text = entry["id"], entry.get("text")
        if not isinstance(text, str):
            continue
        if entry.get("tier") == BUSINESS_SPEC_TIER and (rid in rows or rid in elsewhere):
            # The row the writer pinned: the one in the spec its `source` names, when the run has it.
            origin = [path for path, texts in run.items() if path.name == entry.get("source") and rid in texts]
            if origin:
                if business_spec.resolve() in origin and all(
                        text_hash(run[path][rid]) != text_hash(text) for path in origin):
                    stale.append(rid)
            elif rid in rows and text_hash(rows[rid]) != text_hash(text):
                stale.append(rid)
        elif rid in from_file:
            if text_hash(from_file[rid]) != text_hash(text):
                stale.append(rid)
        elif rid in rows:
            uncompared.append(rid)
    return stale, uncompared


def stale_pin_ids(business_spec: Path, requirements: Path) -> List[str]:
    """The pinned ids whose text differs from the extraction `business_spec` belongs to (`compare_pin`)."""
    return compare_pin(business_spec, requirements)[0]


def uncompared_pin_ids(business_spec: Path, requirements: Path) -> List[str]:
    """The pinned ids `compare_pin` could compare only with a differently worded Business Spec row, so didn't."""
    return compare_pin(business_spec, requirements)[1]


def business_spec_ids(path: Path, requirements: Path, split: bool = False) -> Optional[List[str]]:
    """The spec ids an extractor Business Spec's requirement table rows name, in order.

    A current Business Spec numbers its rows in a `| Req ID | Type | Description |` table (`REQ-00001`
    upward), and each Req ID is the `req_number` of an entry of the `requirements.json` beside it, whose
    `id` (`REQ-233`, `RULE-047`, `NFR-001`) is the id read here. One from an earlier extraction cites the
    spec id in a `Source id` cell, which is then the id read; an older one heads the table `| ID | ...`
    and the first cell is the id. Those tables are section 5's and, on a split application's overview, the `Requirements to
    confirm` one that lists the requirements no domain can claim yet. None for a split application's
    overview (`split`: domain specs were passed too) with no such table under a requirements heading or
    with a Domains column: one written before the extractor added those tables numbers nothing (another
    ID table, a glossary say, doesn't change that), and its domain specs carry the ids. ValueError when
    the file isn't one: a Business Brief (it would turn the reporter's own ids into spec ids), a file
    outside the spec collection, or any other file with neither table; and when rows of a table numbered
    by Req ID name no spec id: a Source id cell that is not a single spec id or, with no Source id column,
    a Req ID the `requirements.json` beside it doesn't number (every such row is named at once).
    """
    home = collection_home(path, requirements)
    where = path.resolve().parent
    if path.name.lower().endswith("-business-brief.md"):
        raise ValueError("{}: is a Business Brief, not the extractor's Business Spec; pass it with --spec".format(
            path.name))
    if where != home and where.parent != home / "domains":
        raise ValueError("{}: is not in the spec collection beside {} (or under its domains/), so it isn't the "
                         "extractor's Business Spec".format(path.name, requirements.name))
    lines = strip_fences(read(path).splitlines())
    body_rows, headers, separators = table_rows(lines)
    # Tables numbered by a Req ID column cite the spec id in Source id; older ones are headed ID.
    numbered = {table for table, header in headers.items() if column(header, "req id") is not None}
    id_tables = numbered | {table for table, header in headers.items()
                            if header and re.sub(r"[`*_]", "", header[0]).strip() == "id"}
    rows = [row for row in (section_rows(lines, "5", body_rows) or []) + to_confirm_rows(lines, body_rows)
            if row.table in id_tables]
    headed = {row.table for row in (section_rows(lines, "5", separators) or []) + to_confirm_rows(lines, separators)}
    # A current table shows the Req ID only; its spec ids are the requirements.json entries it numbers.
    no_source = {table for table in numbered & {row.table for row in rows}
                 if column(headers[table], "source id") is None}
    by_number = {}  # type: Dict[str, str]
    if no_source:
        beside = where == requirements.resolve().parent
        by_number = numbered_spec_ids(requirements if beside else where / "requirements.json", path.name)
    if not rows and id_tables & headed:
        # A header-only requirements table under the right heading: nothing left to confirm, so zero ids.
        return []
    if not rows:
        # An older overview may hold other ID tables (a glossary); only an ID table under a heading about
        # requirements, or one with the to-confirm table's Domains column, is a current overview whose
        # heading drifted, and that still fails.
        current = id_tables & requirement_tables(lines, body_rows) or any(
            column(headers[table], "domains") is not None for table in id_tables)
        overview = where == home and (home / "domains").is_dir()
        if split and overview and not current:
            return None
        # A flat spec, a domain spec, and a drifted heading have no other file to pass instead.
        if id_tables and not (overview and not current):
            raise ValueError("{}: has an ID table that is not under a section-5 or Requirements to confirm "
                             "heading (an ID or Req ID table); fix the heading".format(path.name))
        # An older overview passed without its domain specs is the one case with a file to pass instead.
        advice = "; pass each domains/*/ Business Spec" if overview else ""
        raise ValueError("{}: has no section-5 or Requirements to confirm table headed ID or numbered by Req "
                         "ID, so it numbers no requirements{}".format(path.name, advice))
    ids, bad = [], []  # type: List[str], List[str]
    for row in rows:
        if row.table not in numbered:
            if is_spec_token(visible(row.first)):
                ids.append(visible(row.first))
            continue
        if row.table in no_source:
            number = row.cell(column(headers[row.table], "req id"))
            if number in by_number:
                ids.append(by_number[number])
            else:
                bad.append("{}:{}: the Req ID {!r} is no `req_number` in the requirements.json beside it, so the "
                           "row names no spec id".format(path.name, row.line_no, number))
            continue
        source = row.cell(column(headers[row.table], "source id"))
        if is_spec_token(source):
            ids.append(source)
        else:
            bad.append("{}:{} ({}): the Source id cell {!r} is not a single spec id, so the row names no spec "
                       "id".format(path.name, row.line_no, row.cell(column(headers[row.table], "req id")) or "?",
                                   source))
    if bad:
        # Every bad row at once, so one run names them all.
        raise ValueError("{}; every row numbered by Req ID names one spec id: the requirements.json entry whose "
                         "`req_number` it is, or one token such as REQ-233, RULE-047 or NFR-001 in its Source id "
                         "cell".format("; ".join(bad)))
    return list(dict.fromkeys(ids))


def last_section(lines: List[str]) -> str:
    """The title of the report's last `#`/`##` heading."""
    titles = [h.group(2) for h in map(HEADING.match, lines) if h and len(h.group(1)) <= 2]
    return titles[-1] if titles else ""


def figure_pct(done: int, total: int) -> float:
    """`done` of `total` as a percentage rounded DOWN to one decimal: 189 of 199 is 94.9, never 95."""
    return (1000 * done // total) / 10 if total else 0.0


def check(requirements: Path, report: Path, specs: Iterable[Path] = (),
          business_specs: Iterable[Path] = (), matrix: Optional[Path] = None) -> Tuple[List[str], str]:
    problems, summary, _ = _check(requirements, report, specs, business_specs, matrix)
    return problems, summary


def _check(requirements: Path, report: Path, specs: Iterable[Path] = (), business_specs: Iterable[Path] = (),
           matrix: Optional[Path] = None, client_text: bool = True) -> Tuple[List[str], str, Optional[Tuple[int, int]]]:
    """`check`, plus the requirements figure `(X, N)` over the spec ids (None without an appendix Z).

    `client_text` adds the two rules on what the client reads (no other revision, every open id explained);
    the gate's figure read leaves them out, since neither changes the figure.
    """
    problems = []  # type: List[str]
    figure = None  # type: Optional[Tuple[int, int]]
    try:
        expected, parent_of = spec_ids(requirements)
        # The pack is built from requirements.json alone, so only these ids can have a matrix row.
        packed = list(expected)
        business_specs = list(business_specs)
        split = any(spec.resolve().parent.parent == collection_home(spec, requirements) / "domains"
                    for spec in business_specs)
        skipped = []  # type: List[str]
        uncompared = []  # type: List[Tuple[str, List[str]]]
        for business_spec in business_specs:
            numbered = business_spec_ids(business_spec, requirements, split)
            # Only once the file is known to be an extraction's Business Spec: its texts are then that extraction's.
            stale, unread = compare_pin(business_spec, requirements, business_specs)
            if unread:
                uncompared.append((business_spec.name, unread))
            if stale:
                raise ValueError("{}: its extraction words {} pinned id{} differently from {} ({}), so the pin's "
                                 "verdicts don't cover the new text; re-pin from this extraction and test those "
                                 "ids again".format(business_spec.name, len(stale), "" if len(stale) == 1 else "s",
                                                    requirements.name, ", ".join(stale)))
            if numbered is None:
                skipped.append(business_spec.name)
                continue
            expected += [rid for rid in numbered if rid not in expected and rid not in parent_of]
    except ValueError as exc:
        return [str(exc)], "", None
    by_key = {}  # type: Dict[Tuple[str, int], str]
    for rid in list(expected) + list(parent_of):
        found = find_ids(rid)
        # Only an id that is one family token as a whole (`REQ-001`) has respellings to catch;
        # `MSACCESS-RULE-0001` merely contains `RULE-0001`.
        if len(found) == 1 and found[0][0] == rid:
            by_key.setdefault(found[0][1], rid)
    known_set = set(expected) | set(parent_of)
    expected_set = set(expected)
    # Every spec id, whatever its prefix, is matched first as a whole token, exactly as spelled.
    spelled = re.compile(LEFT + "(?:" + "|".join(
        re.escape(rid) for rid in sorted(known_set, key=len, reverse=True)) + ")" + RIGHT)
    try:
        for spec in specs:
            # A brief adds only capability ids of its own (CAP-nn); any other family, or a
            # respelling of a spec id it quotes, is not the spec's and stays unknown.
            for token, key in defined_in(read(spec)):
                if key[0] == "CAP" and key not in by_key:
                    by_key[key] = token
                    known_set.add(token)
        raw_report = read(report)
        lines = strip_fences(raw_report.splitlines())
    except ValueError as exc:
        return [str(exc)], "", None
    name = report.name
    body_rows, headers, _ = table_rows(lines)

    def classify(token: str) -> Optional[str]:
        """Why a cited id is wrong, or None when it is a spec or report-local id."""
        if token in known_set or LOCAL_ID.match(token):
            return None
        found = find_ids(token)
        twin = by_key.get(found[0][1]) if found and found[0][0] == token else None
        if twin:
            return "respells spec id {} as {}".format(twin, token)
        return "cites {}, which is not in the spec{}".format(
            token, "" if found else " (if the Business Spec numbers it, pass --business-spec)")

    def native_ids(cell: str) -> List[str]:
        """Id-shaped tokens no family pattern reads as a whole (an unknown `MSACCESS-RULE-0099`)."""
        return [t for t in re.findall(r"[A-Za-z][\w.-]*[A-Za-z0-9]", ADDRESS.sub(" ", cell))
                if is_spec_token(t) and [tok for tok, _ in find_ids(t)] != [t]]

    # Rows whose first cell is checked here; the prose scan below reads their other cells.
    row_lines = {}  # type: Dict[int, int]
    spec_rows = {}  # type: Dict[str, Dict[str, Row]]
    for label, section in (("section 5", "5"), ("appendix A", "A"), ("appendix Z", "Z")):
        rows = section_rows(lines, section, body_rows, headers)
        if rows is None:
            problems.append("{}: no {} heading (`## {}. ...`)".format(name, label, section))
            continue
        for row in rows:
            # Only what the reader sees counts: a link's target or an anchor is an address, not a citation.
            first = visible(row.first)
            row.ids = spelled.findall(first) + ids_in_cell(spelled.sub(" ", first))
        # An unknown native id is a citation only in a requirements table: one headed by an id
        # column, or one that already cites a known id. Another table's first column is just text.
        cites = {row.table for row in rows if row.ids} | {
            row.table for row in rows if re.search(r"\bids?\b", re.sub(r"[`*_]", "", headers.get(row.table, [""])[0]))}
        for row in rows:
            if row.table in cites:
                row.ids += native_ids(spelled.sub(" ", visible(row.first)))
        seen = {}  # type: Dict[str, int]
        spec_rows[section] = {}
        # The requirements and traceability tables are the ones whose rows cite ids; another
        # table in the section (a per-app summary, say) has none and isn't checked row by row.
        id_tables = {row.table for row in rows if row.ids}
        listed = sorted({row.table for row in rows if row.ids and not row.addition})
        if section != "A" and len(listed) > 1:
            problems.append("{}: {} splits the spec ids over {} tables; keep every id in one list".format(
                name, label, len(listed)))
        described = set()  # type: Set[int]
        for row in rows:
            if not row.ids:
                if row.table in id_tables and not row.addition:
                    problems.append("{}:{} ({}): a row with no spec id ({}); every row cites one, or sits under "
                                    "Additions".format(name, row.line_no, label, row.first or "empty"))
                continue
            row_lines[row.line_no] = row.id_index
            where = "{}:{} ({})".format(name, row.line_no, label)
            if section != "A" and not row.addition:
                index = column(headers.get(row.table, []), "description")
                if index is None:
                    if row.table not in described:
                        problems.append("{}: the table has no Description column; every requirement says in plain "
                                        "English what it is".format(where))
                    described.add(row.table)
                # An id, any id, says what the requirement is no better than a blank does.
                elif not re.sub(r"[\W_]", "", " ".join(
                        t for t in re.findall(r"\S+", row.cell(index)) if not is_spec_token(t.strip(".,;:()")))):
                    problems.append("{}: {} has no description".format(where, row.ids[0]))
            # A folded id stands for the entry it folded into, so a row may list it beside its parent.
            if len({parent_of.get(token, token) for token in row.ids}) > 1 and section != "A":
                problems.append("{}: one row merges {}; give each id its own row".format(where, ", ".join(row.ids)))
            for token in row.ids:
                rid = parent_of.get(token, token)
                if row.addition:
                    # An addition is work the spec didn't ask for: a spec id, or a respelling of one, isn't one.
                    if rid in expected_set:
                        problems.append("{}: {} is a spec id; it belongs in the requirements list, not under Additions"
                                        .format(where, token))
                    else:
                        why = classify(token)
                        if why and why.startswith("respells"):
                            problems.append("{}: {}".format(where, why))
                    continue
                why = classify(token)
                if why:
                    problems.append("{}: {}".format(where, why))
                    continue
                if section != "A" and seen.get(rid, row.line_no) != row.line_no:
                    problems.append("{}: {} already has a row at line {}".format(
                        where, token if rid == token else "{} (folded into {})".format(token, rid), seen[rid]))
                seen.setdefault(rid, row.line_no)
                spec_rows[section].setdefault(rid, row)
        if section == "5":
            # Additions aren't spec ids, so appendix Z never restates them; their own two halves still agree.
            problems += status_pairing(name, headers, (row for row in rows if row.addition))
        missing = [rid for rid in expected if rid not in seen]
        if missing:
            shown = ", ".join(missing[:20]) + (" and {} more".format(len(missing) - 20) if len(missing) > 20 else "")
            problems.append("{}: {} of {} spec ids have no {} row: {}".format(
                name, len(missing), len(expected), label, shown))
    numbered = requirement_list(name, lines, body_rows, headers, problems)
    if numbered is not None:
        for spec in specs:
            try:
                brief_lines = strip_fences(read(spec).splitlines())
            except ValueError as exc:
                problems.append(str(exc))
                continue
            brief_rows, brief_headers, _ = table_rows(brief_lines)
            planned = requirement_list(spec.name, brief_lines, brief_rows, brief_headers, problems, required=True)
            if planned is not None:
                problems += same_list(name, numbered, spec.name, planned)
    if "Z" in spec_rows:
        found, figure = checklist(name, lines, headers, spec_rows.get("5", {}), spec_rows["Z"], expected_set)
        problems += found
        if client_text:
            problems += missing_and_why(name, blank_comments(lines), open_ids(headers, spec_rows["Z"], expected), spelled, parent_of,
                                        known_set)
    if matrix is not None:
        try:
            problems += matrix_check(matrix, expected, packed, parent_of, spec_rows.get("5", {}), headers, name, lines)
        except ValueError as exc:
            problems.append(str(exc))

    # Prose, captions, other tables and a row's other cells: a respelled id anywhere still breaks the lookup.
    for no, line in enumerate(lines, 1):
        # Addresses go first, so blanking an id inside a URL can't leave a piece of it to read as prose.
        if no in row_lines:
            row_cells = cells(line)
            line = "|".join(row_cells[:row_lines[no]] + row_cells[row_lines[no] + 1:])
        text = spelled.sub(" ", ADDRESS.sub(" ", line))
        for token, key in sorted(set(find_ids(text))):
            twin = by_key.get(key)
            if twin and token not in known_set:
                problems.append("{}:{}: respells spec id {} as {}".format(name, no, twin, token))

    try:
        pack_revision = [] if matrix is None or not client_text else [
            int(r) for r in [json.loads(read(matrix)).get("revision")] if str(r).isdigit()]
    except (ValueError, AttributeError):
        pack_revision = []  # an unreadable pack is already reported
    if client_text:
        try:
            spec_text = "\n".join(requirement_texts(requirements).values())
        except ValueError:
            spec_text = ""  # an unreadable spec is already reported
        problems += revision_history(name, report.name, blank_comments(lines), raw_report, pack_revision, spec_text)

    summary = ("{} spec ids{}, each with one described section-5 row, an appendix-A row and a matching appendix-Z "
               "checklist row, spelled as the spec spells them{}").format(
        len(expected), " (plus {} folded into them)".format(len(parent_of)) if parent_of else "",
        "; each links its Test Evidence Pack matrix row, cites the test ids that prove it and agrees with its "
        "result" if matrix is not None else "")
    summary += "; the report states only its own revision and explains every open spec id by reason"
    if skipped:
        summary += ("; skipped {}: an overview from before the extractor numbered requirements in it, so only "
                    "the domain specs were read").format(", ".join(skipped))
    for spec_name, ids in uncompared:
        summary += ("; the pinned text of {} ({}) was not compared with {}: its extraction has no requirements.json "
                    "beside it, and a Business Spec row words a requirement differently from that file").format(
            "1 id" if len(ids) == 1 else "{} ids".format(len(ids)), ", ".join(ids), spec_name)
    return problems, summary, figure


def requirement_list(name: str, lines: List[str], body_rows: Dict[int, int], headers: Dict[int, List[str]],
                     problems: List[str], required: bool = False) -> Optional[List[Tuple[int, str, str, str]]]:
    """Section 5's numbered requirements rows, as `(line, Req ID, Type, Source id)`, in order.

    Adds a problem when the table has no Req ID, Type or Source id column, when a Req ID breaks the
    `REQ-00001`, `REQ-00002`, ... sequence, when a row has no Type, or when section 5 has more than one
    table numbered by Req ID. None when section 5 or its requirements table is missing: for the report
    that is reported elsewhere; for a Business Brief (`required`) it is a problem here, since the
    one-for-one comparison would otherwise be skipped.
    """
    rows = section_rows(lines, "5", body_rows, headers)
    tables = [t for t in dict.fromkeys(row.table for row in rows or [] if not row.addition)]
    if not tables:
        if required:
            # --spec promises the 1:1 mapping: a brief it can't read that from must not pass quietly.
            problems.append("{}: {}, so no section-5 requirements table (`## 5.` heading, then `| Req ID | Type | "
                            "Source id | Description |` with rows numbered REQ-00001, REQ-00002, ... in order); "
                            "the report could not be mapped to it".format(
                                name, "has no section 5" if rows is None else "section 5 has no requirements rows"))
        return None
    numbered = [t for t in tables if column(headers.get(t, []), "req id") is not None]
    if len(numbered) > 1:
        problems.append("{}: section 5 has {} tables numbered by Req ID; keep every requirement in one table, "
                        "numbered REQ-00001 upward".format(name, len(numbered)))
        return None
    # The requirements table is the one numbered by Req ID, else the first (pre-numbering) table.
    table = next((t for t in tables if column(headers.get(t, []), "req id") is not None), tables[0])
    header = headers.get(table, [])
    req, kind, source = column(header, "req id"), column(header, "type"), column(header, "source id")
    missing = [label for label, index in (("Req ID", req), ("Type", kind), ("Source id", source)) if index is None]
    if missing:
        problems.append("{}: the section-5 requirements table has no {} column; it starts `| Req ID | Type | "
                        "Source id | Description |`, numbered REQ-00001, REQ-00002, ... in order".format(
                            name, " or ".join(missing)))
        return None
    listed = []  # type: List[Tuple[int, str, str, str]]
    for row in (r for r in rows if r.table == table and not r.addition):
        number = REQ_NUMBER.format(len(listed) + 1)
        got = row.cell(req)
        where = "{}:{} (section 5)".format(name, row.line_no)
        if got != number:
            problems.append("{}: Req ID is {!r}, expected {}; number the rows REQ-00001 upward, in order, with no "
                            "gap or repeat".format(where, got, number))
        if not row.cell(kind):
            problems.append("{}: {} has no Type; say what kind of requirement it is (functional requirement, "
                            "business rule, non-functional, ...)".format(where, number))
        listed.append((row.line_no, got, re.sub(r"\s+", " ", row.cell(kind)).lower(),
                       re.sub(r"\s+", " ", row.cell(source))))
    return listed


def same_list(name: str, report: List[Tuple[int, str, str, str]], brief_name: str,
              brief: List[Tuple[int, str, str, str]]) -> List[str]:
    """The report's section-5 rows are the brief's, one for one and in the same order."""
    problems = []  # type: List[str]
    for (line, rid, kind, source), (_, b_rid, b_kind, b_source) in zip(report, brief):
        if (rid, kind, source) != (b_rid, b_kind, b_source):
            problems.append("{}:{} (section 5): row {} is {} {} ({}), but {} section 5 has {} {} ({}) there; list "
                            "the brief's rows one for one, in its order".format(
                                name, line, rid, source or "no source id", kind or "no type", rid, brief_name,
                                b_rid, b_source or "no source id", b_kind or "no type"))
            break
    if len(report) != len(brief):
        problems.append("{}: section 5 lists {} requirements but {} section 5 lists {}; the report maps the brief's "
                        "table one for one".format(name, len(report), brief_name, len(brief)))
    return problems


def checklist(name: str, lines: List[str], headers: Dict[int, List[str]], listed: Dict[str, Row],
              ticked: Dict[str, Row], spec: Set[str]) -> Tuple[List[str], Tuple[int, int]]:
    """Appendix Z closes the report, lists exactly the section-5 rows, and each answer and the totals agree.

    Also returns the requirements figure: the spec ids whose row answers Implemented Yes and Tested Yes (built and
    PASS), over every spec id. NOT OBSERVABLE (n/a), FAIL, PARTIAL, NOT TESTED and unbuilt rows stay in the count.
    The implemented card counts the same rows by Implemented Yes alone.
    """
    problems = []  # type: List[str]
    passing = {}  # type: Dict[str, Set[str]]
    if not Z_TITLE.match(last_section(lines)):
        problems.append("{}: appendix Z (the requirements checklist) must be the report's last section".format(name))
    # Spec ids missing from either side are already reported; this catches IN-nn and CAP-nn rows.
    for rid in listed:
        if rid not in ticked and rid not in spec:
            problems.append("{}:{} (section 5): {} has no appendix Z row; the checklist lists every requirement in "
                            "section 5".format(name, listed[rid].line_no, rid))
    for rid in ticked:
        if rid not in listed and rid not in spec:
            problems.append("{}:{} (appendix Z): {} has no section-5 row; the checklist only restates section 5"
                            .format(name, ticked[rid].line_no, rid))
    problems += status_pairing(name, headers, listed.values())
    counts = {"implemented": [0, 0], "tested": [0, 0]}  # type: Dict[str, List[int]]
    unreadable = set()  # type: Set[Tuple[int, str]]
    for rid, row in ticked.items():
        where = "{}:{} (appendix Z)".format(name, row.line_no)
        source = listed.get(rid)
        for answer_col, status_col, mapping, allowed in (("implemented", "status", IMPLEMENTED, "Yes, Partial or No"),
                                                         ("tested", "tested", TESTED, "Yes, Partial, No or n/a")):
            index = column(headers.get(row.table, []), answer_col)
            if index is None:
                problems.append("{}: the checklist has no {} column".format(where, answer_col.capitalize()))
                continue
            said = row.cell(index)
            answer = said.lower()
            if answer not in set(mapping.values()):
                problems.append("{}: {} {} is {!r}; answer {}".format(where, rid, answer_col, row.cell(index), allowed))
                continue
            counts[answer_col][0] += answer == "yes"
            if answer == "yes" and rid in spec:
                passing.setdefault(rid, set()).add(answer_col)
            counts[answer_col][1] += answer != "n/a"
            if not source:
                continue
            index = column(headers.get(source.table, []), status_col)
            if index is None:
                if (source.table, status_col) not in unreadable:
                    problems.append("{}:{} (section 5): the requirements table has no {} column, so the checklist "
                                    "can't be checked against it".format(name, source.line_no, status_col.capitalize()))
                unreadable.add((source.table, status_col))
                continue
            want = leading_term(source.cell(index), mapping)
            if want is None:
                problems.append("{}:{} (section 5): {} {} is {!r}, not one of: {}".format(
                    name, source.line_no, rid, status_col, source.cell(index),
                    ", ".join(sorted({k.upper() if mapping is TESTED else k.capitalize() for k in mapping}))))
            elif want != answer:
                problems.append("{}: {} {} says {} but its section-5 row says {}".format(
                    where, rid, answer_col, said, want.capitalize() if want != "n/a" else want))
    figure = (sum(1 for cols in passing.values() if cols == {"implemented", "tested"}), len(spec))
    built = (sum(1 for cols in passing.values() if "implemented" in cols), len(spec))
    problems += implemented_card(name, lines, built)
    problems += reqs_card(name, lines, figure)
    problems += card_pair(name, lines, built, figure)
    problems += gaps_card(name, lines, figure, gap_kinds(headers, listed, ticked, spec, passing))
    totals = checklist_totals(lines)
    if totals is None:
        problems.append("{}: appendix Z has no `Implemented: X of N. Tested: Y of M.` totals line".format(name))
        return problems, figure
    for key, said in (("implemented", totals[:2]), ("tested", totals[2:])):
        if tuple(said) != tuple(counts[key]):
            problems.append("{}: appendix Z says {} {} of {}, but its rows count {} of {}".format(
                name, key, said[0], said[1], *counts[key]))
    return problems, figure


def status_pairing(name: str, headers: Dict[int, List[str]], rows: Iterable[Row]) -> List[str]:
    """A section-5 row's status agrees with its Tested verdict, Additions rows included.

    `Implemented, tested` takes PASS; `Implemented, not tested` takes PARTIAL, NOT TESTED or NOT OBSERVABLE;
    `Changed` takes anything but FAIL; `Partial`, `Deferred` and `Not built` take anything but PASS.
    Otherwise the row contradicts itself, and appendix Z, which restates both halves, would count it either way.
    An addition isn't in appendix Z, but its Status and Tested columns are the same and must agree all the same.
    """
    problems = []  # type: List[str]
    statuses = {term: term for term in STATUS_VERDICTS}
    verdicts = {term: term for term in TESTED}
    for row in rows:
        rid = row.ids[0] if row.ids else row.first
        header = headers.get(row.table, [])
        status_index, tested_index = column(header, "status"), column(header, "tested")
        if status_index is None or tested_index is None:
            continue
        status = leading_term(row.cell(status_index), statuses)
        verdict = leading_term(row.cell(tested_index), verdicts)
        if status is None or verdict is None or verdict in STATUS_VERDICTS[status]:
            continue
        if verdict == "pass" and status in ("partial", "deferred", "not built"):
            fix = "only a built row (`Implemented, tested`, or `Changed`) can PASS"
        elif verdict == "pass":
            fix = "a row driven to PASS is `Implemented, tested`"
        elif verdict == "fail":
            fix = "a FAIL lands on Partial or lower"
        else:
            fix = "only a PASS row is `Implemented, tested`; make this one `Implemented, not tested`"
        problems.append("{}:{} (section 5): {} is `{}` but its Tested cell says {}; {}".format(
            name, row.line_no, rid, row.cell(status_index), verdict.upper(), fix))
    return problems


def cover_cards(lines: List[str]) -> List[Tuple[int, str]]:
    """The KPI cards the PDF puts on the cover, as `(line number, item)` with a wrapped caption joined.

    Mirrors the renderer: lists in the front matter and section 0 (up to the first other `## ` heading)
    whose every item is a `- **<number> <label>** <caption>` card, an indented non-blank line continuing
    the item above it. Any other bold-number line is body text, not a card.
    """
    front_end = next((k for k, line in enumerate(lines) if line.startswith("## ") and not SECTION_ZERO.match(line)),
                     len(lines))
    cards = []  # type: List[Tuple[int, str]]
    i = 0
    while i < front_end:
        if not LIST_ITEM.match(lines[i]) or (i and LIST_ITEM.match(lines[i - 1])):
            i += 1
            continue
        j, entries = i, []  # type: int, List[List]
        while j < front_end:
            if LIST_ITEM.match(lines[j]):
                entries.append([j + 1, lines[j].rstrip()])
            elif lines[j][:1] in (" ", "\t") and lines[j].strip():
                entries[-1][1] += " " + lines[j].strip()
            else:
                break
            j += 1
        if all(KPI_ITEM.match(text) for _, text in entries):
            cards += [(no, text) for no, text in entries]
        i = j
    return cards


def with_wrapped_lines(lines: List[str]) -> List[str]:
    """Each line with the indented lines that continue it joined on, as `cover_cards` joins a wrapped caption.

    So a card whose label wraps (`- **100% REQs implemented` / `  and tested** 5 of 5`) still reads as one.
    """
    out = []  # type: List[str]
    for k, line in enumerate(lines):
        text = line.rstrip()
        for j in range(k + 1, len(lines)):
            nxt = lines[j]
            if nxt[:1] not in (" ", "\t") or not nxt.strip() or ANY_ITEM.match(nxt):
                break
            text += " " + nxt.strip()
        out.append(text)
    return out


def cards_of_kind(name: str, lines: List[str], pattern, kind: str, plural: str) -> Tuple[List[str], List]:
    """The one cover card `pattern` matches, as `[(line number, match)]`, and the problems when it isn't one.

    A matching line the PDF doesn't put on the cover (after the front matter, or in a list that isn't all
    cards) is reported too: it would read as a card in the markdown and as body text in the PDF.
    """
    problems = []  # type: List[str]
    cover = [(no, pattern.match(text)) for no, text in cover_cards(lines)]
    found = [(no, m) for no, m in cover if m]
    on_cover = {no for no, _ in found}
    for no, line in enumerate(with_wrapped_lines(lines), 1):
        if pattern.match(line) and no not in on_cover:
            problems.append("{}:{}: this {} is not on the cover: the PDF renders only the bold-number lists before "
                            "the first section after section 0 as cards; move it there".format(name, no, kind))
    if not found:
        problems.append("{}: the report has no {} on the cover".format(name, kind))
    elif len(found) > 1:
        problems.append("{}: the report has {} {} on the cover (lines {}); keep one".format(
            name, len(found), plural, ", ".join(str(no) for no, _ in found)))
    return problems, found


def card_number(text: str) -> int:
    """A card's count as a number: `2,222` is 2222."""
    return int(text.replace(",", ""))


def figure_card(name: str, no: int, label: str, shown_pct: str, caption: str, figure: Tuple[int, int],
                what: str) -> List[str]:
    """A requirements card's `P%` and `X of N` agree with `figure`; `what` names what its rows count."""
    done, total = figure
    exact = 100.0 * done / total if total else 0.0
    problems = []  # type: List[str]
    count = CARD_COUNT.search(visible(caption))
    if not count:
        problems.append("{}:{}: the {} card gives no `X of N` count; show `{} of {} expected spec ids`".format(
            name, no, label, done, total))
    # The card may round down (66% for 66.25%), never up: 95% for 189 of 199 would show a gate pass.
    if (count and (card_number(count.group(1)), card_number(count.group(2))) != figure) or \
            not 0 <= exact - float(shown_pct) < 1:
        problems.append("{}:{}: the {} card says {}{}, but appendix Z's spec-id rows count {} of {} {} ({:g}%)".format(
            name, no, label, shown_pct + "%", " ({} of {})".format(*count.groups()) if count else "",
            done, total, what, figure_pct(done, total)))
    return problems


def reqs_card(name: str, lines: List[str], figure: Tuple[int, int]) -> List[str]:
    """The page-1 `**P% REQs validated** X of N` card shows the requirements figure, when there is one."""
    problems, found = cards_of_kind(name, lines, REQS_CARD, "`{}` card".format(REQS_LABEL),
                                    "`{}` cards".format(REQS_LABEL))
    for no, m in found:
        if m.group(2).lower() != "validated":
            problems.append("{}:{}: the requirements card is labelled `REQs implemented and tested`; it shows the "
                            "requirements validated by a passing check, so label it `{}` and put the `{}` card "
                            "directly to its left".format(name, no, REQS_LABEL, IMPLEMENTED_LABEL))
        problems += figure_card(name, no, REQS_LABEL, m.group(1), m.group(3), figure, "implemented and tested")
    return problems


def implemented_card(name: str, lines: List[str], built: Tuple[int, int]) -> List[str]:
    """The page-1 `**P% REQs implemented** X of N` card shows the spec ids built, tested or not, when there is one."""
    problems, found = cards_of_kind(name, lines, IMPLEMENTED_CARD, "`{}` card".format(IMPLEMENTED_LABEL),
                                    "`{}` cards".format(IMPLEMENTED_LABEL))
    for no, m in found:
        problems += figure_card(name, no, IMPLEMENTED_LABEL, m.group(1), m.group(2), built, "implemented")
    return problems


def card_pair(name: str, lines: List[str], built: Tuple[int, int], figure: Tuple[int, int]) -> List[str]:
    """The implemented card is the first card and the validated card sits directly to its right, the second.

    When the two counts differ, the first paragraph after the last cover card (and its wrapped caption)
    is the note on why (`**Why implemented and validated can differ:** ...`): some built requirements can
    only be checked after steps a build can't take, and the failing and untested ones are in the Gaps card.
    """
    cover = cover_cards(lines)
    first = [k for k, (_, text) in enumerate(cover) if IMPLEMENTED_CARD.match(text)]
    second = [k for k, (_, text) in enumerate(cover) if REQS_CARD.match(text)]
    if len(first) != 1 or len(second) != 1:
        return []  # a missing or doubled card is already reported
    problems = []  # type: List[str]
    if first[0] != 0 or second[0] != 1:
        problems.append("{}:{}: the `{}` card is the first card and the `{}` card the second, directly to its "
                        "right".format(name, cover[first[0]][0], IMPLEMENTED_LABEL, REQS_LABEL))
    if built[0] == figure[0]:
        return problems
    last = cover[-1][0]  # the last cover card, 1-based: the note goes under the whole card list
    if not validation_note_follows(lines, last):
        problems.append("{}:{}: {} of {} spec ids are implemented but not validated; put the note on why right under "
                        "the card list, starting `{}` (some requirements can only be checked once roles are created "
                        "and assigned, or after a step in the ODC Portal; failing and untested ones are listed in "
                        "the Gaps card)".format(name, last, built[0] - figure[0], built[1], VALIDATION_NOTE_LEAD))
    return problems


def validation_note_follows(lines: List[str], last: int) -> bool:
    """The first paragraph after the card at 1-based line `last` and its wrapped caption is the note on why.

    Nothing may come between: the first nonblank line is the note's, bullet or not, indented or not (up to
    three spaces, as markdown reads a paragraph). Its lines up to the next blank one are read as one, so a
    note whose text breaks right after its bold lead still counts.
    """
    k = last  # 0-based index of the line after the card
    while k < len(lines) and lines[k][:1] in (" ", "\t") and lines[k].strip() and not ANY_ITEM.match(lines[k]):
        k += 1  # the card's wrapped caption
    while k < len(lines) and not lines[k].strip():
        k += 1
    if k == len(lines) or "\t" in lines[k][:len(lines[k]) - len(lines[k].lstrip())] or \
            len(lines[k]) - len(lines[k].lstrip()) > 3:
        return False
    paragraph = []  # type: List[str]
    while k < len(lines) and lines[k].strip():
        paragraph.append(lines[k].strip())
        k += 1
    return bool(VALIDATION_NOTE.match(" ".join(paragraph)))


def gap_kinds(headers: Dict[int, List[str]], listed: Dict[str, Row], ticked: Dict[str, Row], spec: Set[str],
              passing: Dict[str, Set[str]]) -> Dict[str, int]:
    """Each spec id that is not implemented and tested, by kind: the Gaps card's parts.

    not built: Implemented No (Not built, Deferred). Of the built rest, by the section-5 tested verdict:
    failing (FAIL or PARTIAL, or a Partial row whatever its verdict), not observable, untested (NOT TESTED).
    Without a readable section-5 verdict, appendix Z's answer decides (n/a is not observable, No is untested).
    """
    kinds = dict.fromkeys(GAP_KINDS, 0)
    verdicts = {term: term for term in TESTED}
    for rid in spec:
        row = ticked.get(rid)
        if row is None or passing.get(rid) == {"implemented", "tested"}:
            continue
        index = column(headers.get(row.table, []), "implemented")
        implemented = row.cell(index).lower() if index is not None else ""
        if implemented == "no":
            kinds["not built"] += 1
            continue
        source = listed.get(rid)
        index = column(headers.get(source.table, []), "tested") if source else None
        verdict = leading_term(source.cell(index), verdicts) if source and index is not None else None
        if verdict is None:
            index = column(headers.get(row.table, []), "tested")
            answer = row.cell(index).lower() if index is not None else ""
            verdict = {"n/a": "not observable", "partial": "partial", "no": "not tested"}.get(answer, "pass")
        if implemented == "partial" or verdict in ("fail", "partial", "pass"):
            kinds["failing"] += 1
        elif verdict == "not observable":
            kinds["not observable"] += 1
        else:
            kinds["untested"] += 1
    return kinds


def gaps_card(name: str, lines: List[str], figure: Tuple[int, int], kinds: Dict[str, int]) -> List[str]:
    """The page-1 `**G Open**` card shows N - X, split into the kinds `gap_kinds` counts, when there is one."""
    done, total = figure
    problems, found = cards_of_kind(name, lines, GAPS_CARD, "Gaps card (`**G Open**`)", "Gaps cards")
    for no, m in found:
        shown = dict.fromkeys(GAP_KINDS, 0)
        named = set()  # type: Set[str]
        caption = re.sub(r"^[\u00b7:\-\u2013\u2014]\s*", "", visible(m.group(2))).strip().rstrip(".")
        for part in (p for p in GAP_SEPARATOR.split(caption) if p.strip()):
            match = GAP_PART.fullmatch(part.strip())
            if not match:
                problems.append("{}:{}: the Gaps card's caption carries {!r}, which isn't one of its parts; list only "
                                "`N not built · N failing · N not observable · N untested`".format(name, no, part.strip()))
                continue
            kind = match.group(2).lower()
            if kind in named:
                problems.append("{}:{}: the Gaps card names {} twice".format(name, no, kind))
            named.add(kind)
            shown[kind] += card_number(match.group(1))
        said = ", ".join("{} {}".format(shown[k], k) for k in GAP_KINDS if shown[k])
        if card_number(m.group(1)) != total - done:
            problems.append("{}:{}: the Gaps card says {} open, but appendix Z's spec-id rows leave {} of {} not "
                            "implemented and tested".format(name, no, m.group(1), total - done, total))
        if sum(shown.values()) != card_number(m.group(1)):
            problems.append("{}:{}: the Gaps card's parts ({}) don't add up to its {} open".format(
                name, no, said or "none", m.group(1)))
        if shown != kinds:
            problems.append("{}:{}: the Gaps card says {}, but the spec-id rows count {}".format(
                name, no, said or "no parts", ", ".join("{} {}".format(kinds[k], k) for k in GAP_KINDS if kinds[k])
                or "none"))
    return problems


def checklist_totals(lines: List[str]) -> Optional[Tuple[int, int, int, int]]:
    """Appendix Z's `Implemented: X of N. Tested: Y of M.` totals, or None when the line is missing."""
    prose, inside = [], False  # type: List[str], bool
    for line in lines:
        h = HEADING.match(line)
        if h and len(h.group(1)) <= 2:
            inside = bool(Z_TITLE.match(h.group(2)))
        elif inside and not PIPE.search(line):
            prose.append(line)
    m = TOTALS.search(visible(" ".join(prose)))
    if not m:
        return None
    implemented, listed, tested, driven = map(int, m.groups())
    return implemented, listed, tested, driven


def implemented_and_tested_figure(requirements: Path, report: Path, specs: Iterable[Path] = (),
                                  business_specs: Iterable[Path] = ()) -> Tuple[Optional[Tuple[int, int]], List[str]]:
    """The report's requirements figure `(X, N)`, and the FAIL lines.

    X counts the spec ids (requirements.json plus the ids `business_specs` number) whose
    appendix-Z row answers Implemented Yes AND Tested Yes (built, and its tested verdict is
    PASS), and N is every expected spec id: NOT OBSERVABLE, FAIL, PARTIAL, NOT TESTED, Not built
    and Deferred rows stay in N as not passing. Report-local `IN-nn` / `CAP-nn` rows don't
    count. It is the page-1 "REQs validated" card and the number the workflow's
    validator gate reads
    from the intermediate Implementation Report. It is only returned for a report that passes
    `check`, which proves every spec id has exactly one appendix-Z row agreeing with section 5.
    A report that fails returns `(None, problems)`.
    """
    problems, _, figure = _check(requirements, report, list(specs), list(business_specs), client_text=False)
    if problems:
        return None, problems
    return figure, []


# A section-5 Tested verdict and the pack verdicts that contradict it: PASS needs every tagged
# test to have run and passed. Anything else is the reporter's judgement (a Flaky run read as
# PARTIAL, a Blocked one as NOT OBSERVABLE).
CONTRADICTS = {"pass": {"Pass (partial)", "Fail", "Flaky", "Blocked", "Not covered"}, "fail": {"Pass", "Pass (partial)"}}


def matrix_check(path: Path, expected: List[str], packed: List[str], parent_of: Dict[str, str],
                 listed: Dict[str, "Row"], headers: Dict[int, List[str]], name: str,
                 lines: Optional[List[str]] = None) -> List[str]:
    """The pack's matrix lists the requirements.json entries (`packed`) once each, and section 5 links and agrees.

    `expected` adds the ids only a Business Spec numbers: a matrix row for one is fine, a missing one is not
    reported, since the pack can't have it. Each row also cites the test ids that prove it, and `lines` (the
    report, fences blanked) cites no test id the run doesn't have.
    """
    try:
        data = json.loads(read(path))
    except ValueError as exc:
        raise ValueError("{}: can't be read as the pack's summary.json ({})".format(path.name, exc))
    rows = data.get("requirements") if isinstance(data, dict) else None
    if not isinstance(rows, list) or not all(isinstance(r, dict) and isinstance(r.get("id"), str) for r in rows):
        raise ValueError("{}: has no `requirements` list with an `id` on each, so it isn't the pack's "
                         "summary.json".format(path.name))
    if data.get("subset"):
        raise ValueError("{}: is a subset run ({}); pass the full run's evidence/summary.json".format(
            path.name, ", ".join(map(str, data["subset"]))))
    problems = []  # type: List[str]
    verdicts = {}  # type: Dict[str, str]
    proven_by = {}  # type: Dict[str, List[str]]
    # A test tagged with two requirements sits under both rows: count it once (its report link is Playwright's id).
    tests = list({(t.get("report") or "", t.get("title") or "", t.get("file") or "", t.get("id") or ""): t
                  for t in [t for row in rows for t in (row.get("tests") or []) if isinstance(t, dict)]
                  + [t for t in (data.get("other") or []) if isinstance(t, dict)]}.values())
    unnamed = [t for t in tests if not TEST_ID.match(str(t.get("id") or ""))]
    if unnamed:
        problems.append("{}: {} of {} tests in the run have no test id (`{}`); give each test testId('TEST-nnn'), "
                        "check the pack with check_pack.py and run it again".format(
                            path.name, len(unnamed), len(tests), unnamed[0].get("title", "untitled")))
    run_ids = {str(t["id"]) for t in tests if t not in unnamed}
    for row in rows:
        rid = parent_of.get(row["id"], row["id"])
        proven_by.setdefault(rid, [])
        for t in row.get("tests") or []:
            if isinstance(t, dict) and str(t.get("id") or "") in run_ids and t["id"] not in proven_by[rid]:
                proven_by[rid].append(t["id"])
        if rid not in expected:
            problems.append("{}: the matrix has a row for {}, which is not in the spec".format(path.name, row["id"]))
        elif rid in verdicts:
            problems.append("{}: the matrix has two rows for {}".format(path.name, rid))
        verdicts.setdefault(rid, str(row.get("verdict", "")))
    missing = [rid for rid in packed if rid not in verdicts]
    if missing:
        problems.append("{}: {} of {} spec ids have no matrix row: {}; rebuild the pack from the same "
                        "requirements.json".format(path.name, len(missing), len(packed), ", ".join(missing[:20])))
    terms = {term: term for term in TESTED}
    for rid, row in listed.items():
        if rid not in verdicts:
            continue
        where = "{}:{} (section 5)".format(name, row.line_no)
        # The anchor ends where the id does: `#req-RULE-12` is not a link to RULE-1's row.
        if not re.search(r"traceability-matrix\.html#req-" + re.escape(rid) + RIGHT, "|".join(row.cells)):
            problems.append("{}: {} doesn't link its evidence; cite its matrix row "
                            "(traceability-matrix.html#req-{})".format(where, rid, rid))
        index = column(headers.get(row.table, []), "tested")
        said = leading_term(row.cell(index), terms) if index is not None else None
        if said in CONTRADICTS and verdicts[rid] in CONTRADICTS[said]:
            problems.append("{}: {} is {} here, but the Test Evidence Pack's run says {}".format(
                where, rid, said.upper(), verdicts[rid]))
        # The tests that prove it, by the ids the matrix and the HTML report show them under.
        cited = list(dict.fromkeys(m.group(0) for m in TEST_TOKEN.finditer(" ".join(visible(c) for c in row.cells))
                                   if TEST_ID.match(m.group(0))))
        for tid in cited:
            if tid in run_ids and tid not in proven_by.get(rid, []):
                problems.append("{}: cites {} for {}, but the run doesn't tag {} with {}".format(
                    where, tid, rid, tid, rid))
        missing = [tid for tid in proven_by.get(rid, []) if tid not in cited]
        if missing:
            problems.append("{}: {} doesn't cite {}, the test{} the Test Evidence Pack's run proves it with; name "
                            "each test id beside its evidence".format(
                                where, rid, ", ".join(missing), "" if len(missing) == 1 else "s"))
    by_number = {int(tid.split("-", 1)[1]): tid for tid in run_ids}
    for no, line in enumerate(lines or [], 1):
        # As a reader sees it: `TEST\-099` renders as TEST-099, so it is checked as one.
        for m in TEST_TOKEN.finditer(visible(line)):
            token = m.group(0)
            if TEST_ID.match(token):
                if token not in run_ids:
                    problems.append("{}:{}: cites test {}, which isn't in the Test Evidence Pack's run".format(
                        name, no, token))
            elif m.group(1) == "TEST" or m.group(2) not in ("", " "):
                # In the TEST- family but not a test id: whatever its number, no run can have it.
                if int(m.group(3)) in by_number:
                    problems.append("{}:{}: respells test id {} as {}".format(
                        name, no, by_number[int(m.group(3))], token))
                else:
                    problems.append("{}:{}: cites {}, which is not a test id (TEST- and three or more digits) "
                                    "and isn't in the Test Evidence Pack's run".format(name, no, token))
    return problems


# --- The report states only the current revision ---------------------------------------------------------------
# The report describes the app at ONE revision, so another revision's number is history the client didn't ask for:
# `since revision 97`, `revisions 98 to 107: ...`, `(rev 22)`, `(recheck r52)`, `Assumption (rev 97)`.
REVISION_NUMBER = re.compile(
    r"\b(revisions?|rev)\b\.?\s*#?\s*([0-9]{1,5})"
    r"(?:\s*(to|through|-|–|—|and|&)\s*((?:revisions?|rev)\b\.?\s*#?\s*)?([0-9]{1,5}))?", re.I)
# A second number is a revision only in a range (`97 to 107`), after a plural label (`revisions 98 and 99`) or with
# its own label (`revision 98 and revision 99`): in `revision 107 and 31 browser tests` it is just a number.
RANGE_WORDS = ("to", "through", "-", "–", "—")
# A bare `r52` tag. A file name (`App-r107-report.md`) is an address and is blanked before this runs.
REVISION_TAG = re.compile(r"(?<![\w])r([0-9]{1,5})(?![\w])")
# Wording that is revision history whatever the number: a delta (`since revision`) or a per-revision column
# (`Changed in rev`).
HISTORY_PHRASES = re.compile(
    r"\bsince\s+(?:the\s+)?(?:last\s+|previous\s+|earlier\s+)?(?:revisions?|rev|publish)\b"
    r"|\bchanged\s+in\s+rev", re.I)
# `loop 2` and `since the last report` are history only in a sentence about the build (`the gate passed on loop 2`);
# `loop 2 of the conveyor` or `since the last report from the warehouse` is the business talking.
BUILD_PHRASES = re.compile(r"\bloop\s+[0-9]+\b|\bsince\s+(?:the\s+)?(?:last|previous|earlier)\s+report\b", re.I)
BUILD_CONTEXT = re.compile(r"\b(?:validator|gate|gates|build|builds|building|built|rebuild|rebuilding|rebuilt|"
                           r"publish|published|publishes|publishing|publication|report|reports)\b", re.I)
SENTENCE_END = re.compile(r"[.!?](?=\s|$)")
# The report's own revision, from its name (`<AppName>-r<revision>-report.md`, `-r<revision>-at-expiry-report.md`).
OWN_REVISION = re.compile(r"-r([0-9]{1,5})(?=[-.])")
# Whose revision a number is depends on the word right before it. A business record has revisions of its own
# (`drawing revision 4`, `Form 22, revision 3`, `ORD100 rev 3`, `ISO 9001 revision 2015`, `Tariff code r22`): a noun,
# a number or a code names the thing revised. The app's revision follows a function word or a word about the build
# (`since revision 97`, `published in ODC revision 97`, `REQ-002 was PASS revision 97`, `(rev 22)`), the start of a
# sentence, a requirement id, or the app's own name. A history word (`previously`, `bugfix`) and an app UI element
# (`the Orders screen revision 98`) make it the app's too; a record that has a screen (`Document Revision 2 screen`)
# is still the record's. A code span (`` `revision 4` ``) is always the business's own.
APP_WORDS = frozenset("""
    a an the this that these those its it our their and or but nor so as at by for from in into of off on onto over
    per since than then through till to until up upon via when where while with within without after before during
    is are was were be been being has have had do does did not no now still also only just yet ago
    latest current previous prior earlier last next new old first final same each every
    app apps application applications build builds built rebuild rebuilt publish published publishing deploy deployed
    release released tenant environment development dev test testing staging production prod odc outsystems mentor
    run runs ran rerun tested passed passing failed failing pass fail partial verdict checked scored covers covered
    fixed changed added removed recheck rechecked validated validator gate loop report reports reported version
    previously formerly originally initially once bugfix hotfix fix fixes patch patched regression rollback
    screen screens page pages dialog popup block blocks widget menu button module feature
    uat qa sit dev prod stg stage preprod sandbox ci cd e2e smoke
    """.split())
# An all-capitals word before a revision is a business term's own (`CAE revision 2`) only when the spec uses it:
# its requirement texts or the report's appendix A, which quotes it. Any other (`UAT`, `QA`) is about the build.
ACRONYM = re.compile(r"\b[A-Z]{2,}\b")
CODE_SPAN = re.compile(r"`[^`\n]*`")
ESCAPE = ("; if it is the business's own wording (a drawing's or a document's revision), name the thing it belongs to "
          "or write it as a code span (`revision 4`)")
# Revision history goes in only when the user asked for it: this marker, and then only under a heading that says
# `Revision history`.
HISTORY_MARKER = re.compile(r"<!--\s*revision-history\s*:\s*requested[^>]*-->", re.I)
HISTORY_HEADING = re.compile(r"\brevision\s+history\b", re.I)
HISTORY_MARKER_TEXT = "<!-- revision-history: requested by the user -->"
# The intermediate report's title names the validator loop it was written for (reporter.md); the final drops it.
INTERMEDIATE_TITLE = re.compile(r"\(\s*intermediate\s*,\s*validator\s+loop\s+[0-9]+\s*\)", re.I)


def blank_comments(lines: List[str]) -> List[str]:
    """The lines with every HTML comment blanked, line breaks kept: a comment renders as nothing, so it can
    neither explain an open id nor carry a revision the reader would see."""
    text = re.sub(r"<!--.*?-->", lambda m: re.sub(r"[^\n]", " ", m.group(0)), "\n".join(lines), flags=re.S)
    return text.split("\n")


# A revision used as a label (`Revision 107: the approval screen was fixed.`, `- r52 — re-driven`) is an evidence
# prefix from a changelog, even with the report's own number: it opens a paragraph, a list item, a heading or a
# table cell. Mid-sentence current-state wording (`Tested on revision 107: 97 of 97 pass`) is not a label. The words
# match in any case; the bare tag only as lowercase `rN`, like REVISION_TAG: `R12` and `R3` are requirement ids.
REVISION_LABEL = re.compile(
    r"^\s*(?:#{1,6}\s+)?(?:(?:[-*+]|[0-9]+[.)])\s+)?(?:\*\*|__|\*|_)?\s*"
    r"((?:(?i:revisions?|rev\b\.?)|r(?=[0-9]))\s*#?\s*[0-9]{1,5}(?:\s*(?i:to|-|–|—)\s*[0-9]{1,5})?)"
    r"\s*(?:\*\*|__|\*|_)?\s*(?::|\s[–—-]\s|[–—]\s)")

# `revision #97` and `rev. #97` name revision 97: the `#` would otherwise read as an in-page anchor and vanish.
REVISION_HASH = re.compile(r"\b(revisions?|rev)\b(\.?\s*)#(?=[0-9])", re.I)


def revision_numbers(m) -> List[int]:
    """The revisions a REVISION_NUMBER match names: its first number, and the second only when it is a revision."""
    label, first, joint, label2, second = m.groups()
    numbers = [int(first)]
    if second and (label2 or label.lower() == "revisions" or (joint or "").lower() in RANGE_WORDS):
        numbers.append(int(second))
    return numbers


def revision_text(m) -> str:
    """The words of a REVISION_NUMBER match that name revisions: `revision 107`, not `revision 107 and 31`."""
    label, first, joint, label2, second = m.groups()
    if len(revision_numbers(m)) == 1:
        return "{} {}".format(label, first)
    return m.group(0).strip()


def paragraphs(lines: List[str]) -> List[Tuple[List[int], str]]:
    """The report as Markdown reads it: each paragraph or list item joined across its soft-wrapped lines.

    Returns `(line numbers, text)`; a heading and a table row stand alone, and a blank line, a heading, a table
    row or a new list item ends the block. Each line's text is joined with one space.
    """
    blocks = []  # type: List[Tuple[List[int], str]]
    current = None  # type: Optional[Tuple[List[int], List[str]]]
    for no, line in enumerate(lines, 1):
        alone = bool(HEADING.match(line)) or bool(PIPE.search(line))
        if not line.strip() or alone or ANY_ITEM.match(line):
            if current:
                blocks.append((current[0], " ".join(current[1])))
            current = None
            if alone:
                blocks.append(([no], line))
                continue
            if not line.strip():
                continue
        if current is None:
            current = ([], [])
        current[0].append(no)
        current[1].append(line.strip())
    if current:
        blocks.append((current[0], " ".join(current[1])))
    return blocks


def current_revisions(lines: List[str]) -> Dict[str, int]:
    """Each app's current revision, as the cover tables state it: app name (lower case) -> revision.

    A multi-app report names every built app's revision in the front matter and section 0 (the meta table, the
    Implemented architecture's apps table): a table row there whose first cell names the app and whose other
    cells state exactly one revision (`| OrdersData | OrdersData, revision 12 | ...`).
    """
    front_end = next((k for k, line in enumerate(lines) if line.startswith("## ") and not SECTION_ZERO.match(line)),
                     len(lines))
    body_rows, _, _ = table_rows(lines[:front_end])
    found = {}  # type: Dict[str, int]
    for no in body_rows:
        row = cells(lines[no - 1])
        app = visible(row[0]).strip() if row else ""
        numbers = {n for c in row[1:] for m in REVISION_NUMBER.finditer(visible(REVISION_HASH.sub(r"\1\2", c)))
                   for n in revision_numbers(m)}
        if app and len(numbers) == 1 and re.match(r"^[A-Za-z][\w .-]*$", app):
            found.setdefault(app.lower(), numbers.pop())
    return found


def names_the_app(before: str, app_names: Iterable[str], spec_acronyms: Iterable[str] = ()) -> bool:
    """Whether the text right before `revision N` / `rN` makes it the app's revision, not a business record's.

    The app's: nothing before it, an opening bracket or sentence punctuation, a word in APP_WORDS, a requirement or
    test id (`REQ-002`), an app's name, or an all-capitals word the spec doesn't use (`UAT`). A business record's:
    any other word, a number, a code, or an acronym from the spec (`CAE`).
    """
    tail = before.rstrip()
    if not tail or tail[-1] in "([{.:;!?|-*>\u2013\u2014":
        return True
    word = re.search(r"([\w.\-]+)[,]?$", tail)
    if word is None:
        return True
    token = word.group(1).strip(".-")
    if not token:
        return True
    if token.lower() in APP_WORDS or token.lower() in app_names:
        return True
    if re.fullmatch(r"[A-Z]{2,}", token):
        return token not in spec_acronyms
    return bool(find_ids(token)) and token.isupper() and "-" in token


def revision_history(name: str, report_name: str, lines: List[str], raw: str,
                     allowed: Iterable[int] = (), spec_text: str = "") -> List[str]:
    """Places that cite a revision other than the report's own, or word the report as a changelog.

    The report's own revision is the one in its file name (else the first one it states), plus any in `allowed`
    (the revision the Test Evidence Pack's run tested). In a multi-app report, another app's current revision
    passes when the app's name comes right before it (`OrdersData revision 12`) and a cover table states that
    revision for that app; an earlier revision of any app still fails. Appendix A quotes the spec verbatim and
    isn't read. With the opt-in marker, a section headed `Revision history` may cite any revision; without it,
    that section is flagged too. Paragraphs are read whole, so a soft-wrapped `(rev` / `22)` is still seen.
    """
    opted_in = bool(HISTORY_MARKER.search(raw))
    own = set(int(r) for r in allowed)
    named = OWN_REVISION.search(report_name)
    if named:
        own.add(int(named.group(1)))
    apps = current_revisions(lines)
    quoted, inside_a = [], False  # type: List[str], bool
    for line in lines:
        heading = HEADING.match(line)
        if heading and len(heading.group(1)) <= 2:
            inside_a = bool(re.match(r"^(?:appendix\s+)?A(?:[.):]|\s|$)", heading.group(2), re.I))
        elif inside_a:
            quoted.append(line)
    spec_acronyms = set(ACRONYM.findall(spec_text + "\n" + "\n".join(quoted)))
    app_names = set(apps) | {re.split(r"-r[0-9]", report_name)[0].lower()}
    body_rows, table_headers, _ = table_rows(lines)
    section = ""
    app_before = re.compile(r"(?:^|[^\w])(" + "|".join(re.escape(a) for a in sorted(apps, key=len, reverse=True))
                            + r")(?:'s|’s)?[\s,:(|]*(?:(?:is\s+)?(?:at|on)\s+)?$", re.I) if apps else None
    problems = []  # type: List[str]
    inferred = None  # type: Optional[int]
    history_level = 0  # the level of an open `Revision history` heading, 0 when none is open
    in_appendix_a = False
    for numbers_of, block in paragraphs(lines):
        h = HEADING.match(block)
        no = numbers_of[0]
        if h:
            level, title = len(h.group(1)), h.group(2)
            if history_level and level <= history_level:
                history_level = 0
            if level <= 2:
                in_appendix_a = bool(re.match(r"^(?:appendix\s+)?A(?:[.):]|\s|$)", title, re.I))
                section = re.sub(r"^(?:appendix\s+|section\s+)", "", title.strip(), flags=re.I)[:1].upper()
            if HISTORY_HEADING.search(title):
                if opted_in:
                    history_level = level
                    continue
                problems.append("{}:{}: a `Revision history` section; the report describes only its own revision, "
                                "so leave history out unless the user asked for it (then add `{}`)".format(
                                    name, no, HISTORY_MARKER_TEXT))
                continue
        if history_level or in_appendix_a:
            continue
        # Each line keeps its place in the joined text, so a match maps back to the line it starts on.
        pieces = []  # type: List[str]
        for n in numbers_of:
            line = REVISION_HASH.sub(r"\1\2", CODE_SPAN.sub(" ", lines[n - 1]))
            if h and len(h.group(1)) == 1:
                line = INTERMEDIATE_TITLE.sub(" ", line)
            # A table row reads cell by cell, so a label and its value (`| Build revision | 97 |`) read as one.
            if not h and PIPE.search(line):
                row = cells(line)
                if n in body_rows and section in ("5", "Z"):
                    # Section 5's and appendix Z's Description cells repeat the spec, as appendix A does.
                    index = column(table_headers.get(body_rows[n], []), "description")
                    if index is not None and index < len(row):
                        row[index] = ""
                pieces.append(" ".join(visible(c) for c in row))
            else:
                pieces.append(visible(line.strip()))
        starts, offset = [], 0  # type: List[int], int
        for piece in pieces:
            starts.append(offset)
            offset += len(piece) + 1
        text = " ".join(pieces)

        def at(pos: int, starts: List[int] = starts, numbers_of: List[int] = numbers_of) -> int:
            line_no = numbers_of[0]
            for k, start in enumerate(starts):
                if pos >= start:
                    line_no = numbers_of[k]
            return line_no

        starts_of = [REVISION_HASH.sub(r"\1\2", CODE_SPAN.sub(" ", lines[numbers_of[0] - 1]))]
        if not h and PIPE.search(starts_of[0]):
            starts_of = [REVISION_HASH.sub(r"\1\2", c) for c in cells(starts_of[0])]
        for start in starts_of:
            label = REVISION_LABEL.match(re.sub(r"<!--.*?-->", " ", start))
            if label:
                problems.append("{}:{}: {!r} labels a line with a revision, as a changelog does; say what is true of "
                                "the app now".format(name, numbers_of[0], label.group(1)))
        for m in HISTORY_PHRASES.finditer(text):
            problems.append("{}:{}: {!r} is revision history; describe the app as it stands at this revision".format(
                name, at(m.start()), m.group(0)))
        for m in BUILD_PHRASES.finditer(text):
            # Only the sentence the phrase sits in: a build word elsewhere in the paragraph says nothing about it.
            ends = [e.end() for e in SENTENCE_END.finditer(text, 0, m.start())]
            after = SENTENCE_END.search(text, m.end())
            sentence = text[ends[-1] if ends else 0:after.end() if after else len(text)]
            local = m.start() - (ends[-1] if ends else 0)
            if BUILD_CONTEXT.search(sentence[:local] + " " + sentence[local + len(m.group(0)):]):
                problems.append("{}:{}: {!r} is build history; describe the app as it stands at this revision{}"
                                .format(name, at(m.start()), m.group(0), ESCAPE))
        found = sorted([(m.start(), "number", m) for m in REVISION_NUMBER.finditer(text)] +
                       [(m.start(), "tag", m) for m in REVISION_TAG.finditer(text)], key=lambda f: f[0])
        for pos, kind, m in found:
            before = text[:pos]
            if not names_the_app(before, app_names, spec_acronyms):
                continue  # a business record's own revision (`drawing revision 4`, `Tariff code r22`)
            if kind == "tag":
                numbers = [int(m.group(1))]
            else:
                numbers = revision_numbers(m)
                qualified = app_before.search(before) if app_before else None
                if qualified and len(numbers) == 1 and apps[qualified.group(1).lower()] == numbers[0]:
                    continue  # another built app's current revision, as the cover states it
            if inferred is None and not named:
                inferred = numbers[0]  # no revision in the name: the first one the report states is its own
                own.add(inferred)
            if kind == "tag":
                if numbers[0] not in own:
                    problems.append("{}:{}: {!r} tags another revision; the report states only its current "
                                    "revision{}".format(name, at(pos), m.group(0), ESCAPE))
            elif any(n not in own for n in numbers) or len(numbers) > 1:
                problems.append("{}:{}: {!r} cites a revision other than the report's own ({}); the report states "
                                "only its current revision{}{}".format(
                                    name, at(pos), revision_text(m), ", ".join(map(str, sorted(own))) or "none",
                                    "" if not apps else " and each app's current one, named after the app", ESCAPE))
    return problems


# --- Every open requirement is explained -----------------------------------------------------------------------
# Section 0's `### What is missing and why`: one item per reason, `- **<what> (<n>, <ids>):** <why>`, listing every
# spec id that is not implemented and validated exactly once.
MISSING_HEADING = re.compile(r"^what(?:\s+is|'s|’s)\s+missing\s+and\s+why\b", re.I)
MISSING_HEADING_TEXT = "### What is missing and why"
GROUP_LEAD = re.compile(r"^\s*[-*+]\s+\*\*(.+?)\*\*\s*:?\s*(.*)$")
GROUP_COUNT = re.compile(r"\(\s*([0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)\b")


def open_ids(headers: Dict[int, List[str]], ticked: Dict[str, Row], spec: Iterable[str]) -> List[str]:
    """The spec ids whose appendix-Z row doesn't answer Implemented Yes and Tested Yes, in spec order."""
    out = []  # type: List[str]
    for rid in spec:
        row = ticked.get(rid)
        if row is None:
            continue
        header = headers.get(row.table, [])
        answers = [row.cell(column(header, key)).lower() for key in ("implemented", "tested")]
        if answers != ["yes", "yes"]:
            out.append(rid)
    return out


def missing_groups(lines: List[str]) -> Tuple[Optional[int], List[Tuple[int, str]], List[int]]:
    """Section 0's `### What is missing and why` line, its top-level list items with their continuation lines,
    and the lines of any such heading elsewhere (another level, or outside section 0), which don't count."""
    start = None  # type: Optional[int]
    misplaced = []  # type: List[int]
    groups = []  # type: List[Tuple[int, str]]
    in_zero, listing = False, False
    for no, line in enumerate(lines, 1):
        h = HEADING.match(line)
        if h:
            level = len(h.group(1))
            if level <= 2:
                in_zero = bool(SECTION_ZERO.match(line))
            if level <= 3:
                listing = False  # a sibling or a parent heading ends the list
            if MISSING_HEADING.match(re.sub(r"^[\d.\s*_`]+", "", h.group(2))):
                if start is None and level == 3 and in_zero:
                    start, listing = no, True
                else:
                    misplaced.append(no)
            continue
        if not listing or not line.strip():
            continue
        if ANY_ITEM.match(line) and len(line) - len(line.lstrip()) < 2:
            groups.append((no, line.strip()))
        elif groups and (line[:1] in (" ", "\t") or not ANY_ITEM.match(line)):
            groups[-1] = (groups[-1][0], groups[-1][1] + " " + line.strip())
    return start, groups, misplaced


def missing_and_why(name: str, lines: List[str], unexplained: List[str], spelled, parent_of: Dict[str, str],
                    known: Iterable[str] = ()) -> List[str]:
    """Each open spec id sits in exactly one reason group under `What is missing and why`, and each group says why.

    Every id a group cites counts, a spec id that passes or an id the spec doesn't have included: the group may
    cite only open spec ids, and its count is over everything it cites.
    """
    start, groups, misplaced = missing_groups(lines)
    problems = ["{}:{}: `What is missing and why` belongs under section 0 as a `###` heading (`{}`), so the cover "
                "explains the open ids".format(name, no, MISSING_HEADING_TEXT) for no in misplaced]
    if not unexplained and start is None:
        return problems
    if start is None:
        shown = ", ".join(unexplained[:20]) + (" and {} more".format(len(unexplained) - 20)
                                               if len(unexplained) > 20 else "")
        return problems + ["{}: {} spec ids are not implemented and validated ({}), but section 0 has no `{}` list; "
                           "group them by reason, `- **<what> (<n>, <ids>):** <why, in plain words>`".format(
                               name, len(unexplained), shown, MISSING_HEADING_TEXT)]
    open_set = set(unexplained)
    # An id-shaped token cites an id when its prefix is one the spec uses, a known family, or IN (report-local):
    # `REQ-999` or `IN-04` is cited, `UTF-8` or `ISO-8601` is just text.
    prefixes = set(FAMILIES) | {"IN"} | {key[0] for rid in known for _, key in find_ids(rid)}
    placed = {}  # type: Dict[str, int]
    for no, item in groups:
        where = "{}:{} (what is missing and why)".format(name, no)
        m = GROUP_LEAD.match(item)
        if not m:
            problems.append("{}: write each group as `- **<what> (<n>, <ids>):** <why>`".format(where))
            continue
        lead, why = m.group(1), m.group(2)
        text = ADDRESS.sub(" ", plain(item))
        cited = spelled.findall(text) + [token for token, key in find_ids(spelled.sub(" ", text))
                                         if key[0] in prefixes]
        ids = list(dict.fromkeys(parent_of.get(t, t) for t in cited))
        if not ids:
            problems.append("{}: the group names no spec id; list the ids it explains".format(where))
        for rid in ids:
            if rid not in open_set:
                problems.append("{}: {} is not an open spec id; list only the spec ids that are not implemented and "
                                "validated".format(where, rid) if rid not in known else
                                "{}: {} is implemented and validated; list only the open ids".format(where, rid))
            elif rid in placed:
                problems.append("{}: {} is already explained at line {}; each open id sits in one group".format(
                    where, rid, placed[rid]))
            else:
                placed[rid] = no
        count = GROUP_COUNT.search(plain(lead))
        if count is None:
            problems.append("{}: the group's bold lead has no `(<n>, ...)` count".format(where))
        elif int(count.group(1).replace(",", "")) != len(ids):
            problems.append("{}: the group says {} but lists {} id{}".format(
                where, count.group(1), len(ids), "" if len(ids) == 1 else "s"))
        reason = re.sub(spelled, " ", plain(why))
        if not re.search(r"[A-Za-z]{2,}", reason):
            problems.append("{}: the group has no reason; say in plain words why these ids are open".format(where))
    left = [rid for rid in unexplained if rid not in placed]
    if left:
        shown = ", ".join(left[:20]) + (" and {} more".format(len(left) - 20) if len(left) > 20 else "")
        problems.append("{}:{}: {} open spec id{} in no reason group: {}".format(
            name, start, len(left), " is" if len(left) == 1 else "s are", shown))
    return problems

def leading_term(cell: str, vocabulary: Dict[str, str]) -> Optional[str]:
    """The mapped value of the vocabulary term a cell starts with; a reason may follow it (`PARTIAL (one region)`)."""
    text = re.sub(r"\s+", " ", cell.lower()).strip()
    for term in sorted(vocabulary, key=len, reverse=True):
        if text == term or (text.startswith(term) and not text[len(term)].isalnum()):
            return vocabulary[term]
    return None


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("requirements", type=Path, help="the extraction's requirements.json")
    parser.add_argument("report", type=Path, help="the Implementation Report markdown")
    parser.add_argument("--spec", type=Path, action="append", default=[],
                        help="a Business Brief: the report's section 5 maps its numbered section 5 one for one, "
                             "and the report may cite its re-derived CAP-nn ids")
    parser.add_argument("--business-spec", type=Path, action="append", default=[],
                        help="the extractor's Business Spec; ids its section-5 table numbers are spec ids too")
    parser.add_argument("--matrix", type=Path,
                        help="the Test Evidence Pack's evidence/summary.json; section 5 must link and agree with it")
    parser.add_argument("--figure", action="store_true",
                        help="also print the report's requirements figure: spec ids implemented and tested (PASS), "
                             "over every expected spec id")
    args = parser.parse_args(argv)
    problems, summary = check(args.requirements, args.report, args.spec, args.business_spec, args.matrix)
    for p in problems:
        print("FAIL " + p)
    if problems:
        if summary:  # empty when an input file itself couldn't be read
            print("{} mismatch(es) between the spec and the report".format(len(problems)))
        return 1
    print("OK " + summary)
    if args.figure:
        figure, _ = implemented_and_tested_figure(args.requirements, args.report, args.spec, args.business_spec)
        if figure is not None:
            print("REQS IMPLEMENTED AND TESTED {} of {} ({:g}%)".format(figure[0], figure[1], figure_pct(*figure)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
