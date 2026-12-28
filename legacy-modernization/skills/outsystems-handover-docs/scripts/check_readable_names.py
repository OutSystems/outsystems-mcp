#!/usr/bin/env python3
"""The client documents name each element as the spec does, and carry no extraction internals.

When the extraction states a readable name for an element, its spec collection's
`manifest.json` (and each `domains/*/manifest.json`) carries it in `readable_names`:
legacy code -> the name the specs show (`CUSTMAST` -> `Customer master`), an
attribute keyed `ENTITY.ATTRIBUTE`, a name the extraction worked out marked
` (inferred)`. The Implementation Report and the Business Brief name each element
by that name. Its legacy code appears only as a source reference:

* in a code span (`` `CUSTMAST` ``) or a fenced block that isn't a diagram (a code
  span alone in a legacy element-name cell, `Entity` or the first column, still
  names the row by its code; in `Built as` or a description it doesn't);
* cited in brackets after the name: `Customer master (CUSTMAST, STATUS)`, any
  code-shaped token, never prose (`see CUSTMAST`);
* in a code column (`Code`, `Legacy code`, `Source`, `Source id`, ...), in a table
  with or without outer pipes;
* in the traceability appendix (a heading that says "Traceability"), or on a
  `> Source:` line.

Anything else is a code shown as a name, and fails. Only the exact codes the map
lists count, and only ones that read as codes: a token with no lowercase letter
(`CUSTMAST`, `ACCT-CURR-BAL`) or an identifier (`frmOrderList`, `Order_Item`).
A plain word (`Contact`) and a common acronym (`PDF`, `VAT`) never count. An
element the map doesn't list has no readable name in the source: show its code,
plainly; add a note that the source names it nothing only where the spec says so.
It is not counted. Underscore emphasis
(`__CUSTMAST__`) hides nothing. A code inside a URL, a path or a file name
(`src/CUSTMAST.rpg`, `ORDENTD.dds`) is a reference, and so is a code inside one of
its own readable names (`CODEX` in "CODEX report"). A code several elements share
(`NAME1` in two tables) is reported with every name the spec gives it, never one guess. A diagram draws its labels, ER attributes, class
members and message text, and every id that has no label of its own
(`CUSTMAST --> ORDHDR`); an id with one (`CUSTMAST["Customer master"]`,
`participant C as Clerk`) is not read.

The extraction's own internals never reach a client document either, and fail
anywhere, fences, diagrams and the traceability appendix included:
`(key declared, label conventional)`, `(indicator *IN03)`, a `ref X` note segment,
a raw `len N[, dec N]` size, and a `key=value` declaration record in a table cell.

The rules match the extractor's readability gate; the codes come from the
manifest rather than its parsed model, so an element the manifest doesn't name is
not measured here.

Usage:

    python3 check_readable_names.py <manifest.json or spec folder> <report.md> [<brief.md> ...] [--json]

Prints `OK ...` and exits 0 when nothing is found, `FAIL <file>:<line> ...` per
finding and exits 1 otherwise. A manifest with no `readable_names` (an older
extraction, or a source that names nothing) prints `SKIP ...` and exits 0; no
manifest at all, a manifest that isn't valid JSON, and a document that isn't
there are wrong inputs, and each fails with one `FAIL` line. The findings are for the reporter
to fix: a report that still has some is delivered with them as a warning.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Dict, Iterable, List, Optional, Tuple

INFERRED_MARK = " (inferred)"
# The most FAIL lines printed; the summary line still counts them all.
FAIL_LINES_SHOWN = 50

# Column headers whose cells are a source reference (the extractor's list, plus the report's own).
CODE_COLUMNS = frozenset(
    {
        "code", "legacy", "legacy code", "legacy id", "legacy key", "name in the source",
        "source", "source code", "source name", "source element", "source id", "source reference", "citation",
        "as the source declares it", "proven by", "declared at", "also declared at", "defined at", "defined in",
        "first proven at", "raw evidence", "spec text", "the spec's text",
    }
)
# Business words a reader knows, even when an element happens to be called that.
COMMON_TERMS = frozenset(
    {
        "AND", "API", "ATM", "CSV", "EUR", "FALSE", "FAQ", "GBP", "GPS", "GUID", "HTML", "HTTP", "HTTPS",
        "IBAN", "ISBN", "JSON", "KPI", "NOT", "NULL", "PDF", "PIN", "SKU", "SMS", "SQL", "SSN", "TRUE",
        "URL", "USD", "UTC", "UUID", "VAT", "XML", "YES", "ZIP",
    }
)

INTERNALS = {
    "label_conventional": re.compile(r"\(key declared, label conventional\)"),
    "indicator": re.compile(r"\(indicator \*IN[0-9A-Z]{2}\)"),
    "ref_note": re.compile(r"(?:^|(?<=[,;|(]))\s*ref [A-Z0-9#@$_][A-Z0-9#@$_./*]*"),
    "size_note": re.compile(r"\blen \d+(?:, dec \d+)?\b"),
}
_WHOLE_RECORD_RE = re.compile(r"^\s*\w+=[^;=]*(?:;\s*\w+=[^;=]*)*\s*$")
_RECORD_RUN_RE = re.compile(r"\b[A-Za-z_]\w*=[^;=]*;\s*[A-Za-z_]\w*=")

_TOKEN_RE = re.compile(r"[A-Za-z0-9_#@$][A-Za-z0-9_#@$.\-]*")
_CODE_SHAPE_RE = re.compile(r"[A-Z0-9_#@$][A-Z0-9_#@$.\-]*[A-Z0-9_#@$]")
_LETTER_RE = re.compile(r"[A-Za-z]")
_CAMEL_RE = re.compile(r"[a-z][A-Z]")
_IDENT_MARK_RE = re.compile(r"[0-9_#@$.\-]")
_FENCE_RE = re.compile(r"^\s{0,3}(`{3,}|~{3,})\s*([^`\s]*)")
_HEADING_RE = re.compile(r"^(#{1,6})\s+(.*?)\s*#*\s*$")
_PIPE_RE = re.compile(r"(?<!\\)\|")
_SEPARATOR_RE = re.compile(r"^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)*\|?\s*$")
_CODE_SPAN_RE = re.compile(r"(`+)(.+?)\1")
_COMMENT_RE = re.compile(r"<!--.*?-->", re.S)
_LINK_TARGET_RE = re.compile(r"\]\([^)]*\)")
_SOURCE_LINE_RE = re.compile(r"^\s*>\s*Source:")
# Underscore emphasis that opens and closes at a word's edge; an underscore inside an id (`ACCT_CURR`) stays.
_UNDERSCORE_EMPHASIS_RE = re.compile(r"(?<!\w)(__?)(?=\S)(.+?)(?<=\S)\1(?!\w)")
# A citation after a name: "Customer master (CUSTMAST)", "Order (ORDHDR, ORDLIN)".
_CITATION_RE = re.compile(r"(?<=[\w\)\]*_'\"])\s*\(([^()]*)\)")
# A citation a diagram draws after a name, as a class member does: "+Text Account number [ACNO]".
_DIAGRAM_CITATION_RE = re.compile(r"(?<=[\w\)\]])(\s+)[\[(]([^\[\]()\"]*)[\])]")
# What a mermaid diagram draws as a label: quoted text, and bracketed node or edge text.
_DIAGRAM_LABEL_RE = re.compile(r"\"([^\"]*)\"|\[([^\[\]\"]*)\]|\(([^()\"]*)\)|\{([^{}\"]*)\}|\|([^|\"]*)\|")
# A diagram line that draws nothing: a directive or a comment.
_DIAGRAM_DIRECTIVE_RE = re.compile(
    r"^\s*(?:%%|classDef\b|style\b|linkStyle\b|click\b|cssClass\b|direction\b|accTitle\b|accDescr\b)"
)
# An id the diagram draws as its own label, not as itself: a node with a shape (`n1["Order"]`, `A(Start)`),
# an aliased ER entity or class (`CUSTMAST["Customer master"]`), `state "Open" as S1`, `participant A as Buyer`.
_LABELLED_ID_RE = re.compile(r"([A-Za-z0-9_#@$][\w#@$.\-]*)(?=\[|\(|\{|>)")
_ALIASED_ID_RE = re.compile(
    r"^\s*(?:state\s+\"[^\"]*\"\s+as\s+([\w#@$.\-]+)|(?:participant|actor)\s+([\w#@$.\-]+)\s+as\s)"
)
# Columns whose cell names a legacy element: a cell holding only a code span there names it by its code.
NAME_COLUMNS = frozenset(
    {
        "entity", "attribute", "field", "column", "screen", "program", "form", "view", "table", "element",
        "legacy element", "function key", "key", "name", "job", "menu", "report", "file", "record",
        # The report's data-model tables name each legacy element in these: the readable name, code cited after it.
        "legacy name", "legacy table", "legacy form", "legacy field", "legacy entity", "legacy screen",
    }
)


def _code_shaped(name: str) -> bool:
    return (
        len(name) >= 3
        and _CODE_SHAPE_RE.fullmatch(name) is not None
        and _LETTER_RE.search(name) is not None
        and name not in COMMON_TERMS
    )


def _identifier_like(name: str) -> bool:
    return (
        len(name) >= 3
        and _TOKEN_RE.fullmatch(name) is not None
        and _LETTER_RE.search(name) is not None
        and name not in COMMON_TERMS
        and (name.isupper() or _CAMEL_RE.search(name) is not None or _IDENT_MARK_RE.search(name) is not None)
    )


def is_code(name: str) -> bool:
    """A legacy name a reader sees as a code, never a plain word or a common acronym."""

    return _code_shaped(name) or _identifier_like(name)


def manifests(source: Path) -> List[Path]:
    """The manifest at `source` (a manifest.json, or a spec folder's) and each domain's beside it."""

    root = source if source.is_dir() else source.parent
    found = [source] if source.is_file() else [root / "manifest.json"]
    found += sorted(root.glob("domains/*/manifest.json"))
    return [path for path in found if path.is_file()]


class InputError(ValueError):
    """An input the check can't read: a corrupt manifest, or a document that isn't there."""


def load_names(source: Path) -> Tuple[Dict[str, str], List[str]]:
    """Code -> shown name, from the manifest (or the spec folder's manifest and each domain's).

    Raises InputError for a manifest that can't be read or isn't a JSON object.
    """

    names: Dict[str, str] = {}
    read: List[str] = []
    for path in manifests(source):
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError) as exc:
            raise InputError("{} can't be read as JSON ({})".format(path, exc)) from exc
        if not isinstance(data, dict):
            raise InputError("{} is not a JSON object".format(path))
        read.append(str(path))
        for key, shown in (data.get("readable_names") or {}).items():
            names.setdefault(str(key), str(shown))
    return names, read


class Codes(dict):  # type: ignore[type-arg]
    """Code -> what the spec calls it, as a phrase for a FAIL line; `names` holds each code's readable names."""

    def __init__(self) -> None:
        super().__init__()
        self.names: Dict[str, List[str]] = {}


def _suggestion(named: List[Tuple[str, str]]) -> str:
    """`the spec calls it "X"`, or every name when one code has several: never a single guess."""

    shown = list(dict.fromkeys(name for name, _where in named))
    if len(shown) == 1:
        return "the spec calls it \"{}\"".format(shown[0])
    options = list(dict.fromkeys(named))
    return "the spec names it " + " or ".join(
        "\"{}\"{}".format(name, " ({})".format(where) if where else "") for name, where in options
    )


def codes_of(names: Dict[str, str]) -> Codes:
    """Each token a report could show as a name -> what the spec calls it instead.

    An attribute `ENTITY.ATTRIBUTE` is shown either way, so both the pair and the attribute code count. A code
    that several elements share (`NAME1` in two tables) keeps every name it has, so the FAIL line lists them all.
    """

    named: Dict[str, List[Tuple[str, str]]] = {}
    for key, shown in names.items():
        if shown.strip() in ("", key):
            continue
        candidates = [(key, "")]
        if "." in key:
            entity, attribute = key.split(".", 1)
            candidates.append((attribute, entity))
        for code, where in candidates:
            if is_code(code):
                named.setdefault(code, []).append((shown.strip(), where))
    codes = Codes()
    for code, found in named.items():
        plain = {name.replace(INFERRED_MARK, "").strip().casefold() for name, _where in found}
        if plain == {code.casefold()}:
            continue  # its only name is the code itself ("STATUS" -> "Status")
        codes[code] = _suggestion(found)
        codes.names[code] = list(dict.fromkeys(name.replace(INFERRED_MARK, "").strip() for name, _where in found))
    return codes


def _cells(line: str) -> List[str]:
    body = line.strip()
    if body.startswith("|"):
        body = body[1:]
    if body.endswith("|") and not body.endswith("\\|"):
        body = body[:-1]
    return [c.strip() for c in _PIPE_RE.split(body)]


def _unemphasised(text: str) -> str:
    """Text without underscore emphasis (`__X__`, `_X_`); `*` never joins a token, so it needs no stripping."""

    return _UNDERSCORE_EMPHASIS_RE.sub(r"\2", text)


def _plain(text: str) -> str:
    """A header as the column lists compare it: no markup, no bracketed qualifier ("Spec text (verbatim)")."""

    return re.sub(r"\s*\([^()]*\)", "", re.sub(r"[*`]", "", _unemphasised(text))).strip().casefold()


def _is_reference(token: str, codes: Dict[str, str]) -> bool:
    """One token a citation may hold: a code the map lists, any code-shaped name, a common acronym, or a number."""

    return token in codes or is_code(token) or token in COMMON_TERMS or not _LETTER_RE.search(token)


def _only_codes(inner: str, codes: Dict[str, str]) -> bool:
    """A bracket that holds only references (`CUSTMAST, STATUS`), never prose (`see CUSTMAST`)."""

    parts = [t.strip(" `") for t in re.split(r"[,/;]|\band\b", inner) if t.strip(" `")]
    return bool(parts) and all(re.search(r"\s", t) is None and _is_reference(t, codes) for t in parts)


def _strip_citations(text: str, codes: Dict[str, str]) -> str:
    """Blank a bracketed citation of codes that follows a name; a bracket of anything else stays."""

    def repl(m: "re.Match[str]") -> str:
        return " " * len(m.group(0)) if _only_codes(m.group(1), codes) else m.group(0)

    return _CITATION_RE.sub(repl, text)


_URL_RE = re.compile(r"\b[A-Za-z][A-Za-z0-9+.\-]*://[^\s)\]>\"'`|]+|\bwww\.[^\s)\]>\"'`|]+")
# A path (`src/CUSTMAST.rpg`, `files/CUSTMAST-report.png`) or a file name (`ORDENTD.dds`): a reference.
_PATH_RE = re.compile(r"[^\s()\[\]<>\"'`|,;]*[/\\][^\s()\[\]<>\"'`|,;]*\.[A-Za-z][A-Za-z0-9]{0,5}\b")
_FILE_NAME_RE = re.compile(r"\.[a-z][a-z0-9]{0,5}$")


def _references_blanked(text: str) -> str:
    blank = lambda m: " " * len(m.group(0))  # noqa: E731
    return _PATH_RE.sub(blank, _URL_RE.sub(blank, text))


def _inside_its_name(text: str, start: int, end: int, names: Iterable[str]) -> bool:
    """The code at [start, end) is part of one of its own readable names here ("the CODEX report")."""

    folded = text.casefold()
    for name in names:
        key = name.casefold()
        if not key or key == text[start:end].casefold():
            continue
        at = folded.find(key, max(0, start - len(key)))
        while at != -1 and at <= start:
            if at + len(key) >= end:
                return True
            at = folded.find(key, at + 1)
    return False


def _find_codes(text: str, codes: Dict[str, str], skip: Iterable[str] = ()) -> List[str]:
    found = []
    skipped = set(skip)
    names = getattr(codes, "names", {})
    text = _references_blanked(_unemphasised(text))
    for m in _TOKEN_RE.finditer(text):
        token = m.group(0).rstrip(".-")
        if token in skipped or _FILE_NAME_RE.search(token):
            continue
        if token in codes:
            if not _inside_its_name(text, m.start(), m.start() + len(token), names.get(token, ())):
                found.append(token)
        elif "." in token:
            # `ORDHDR.ORDNO` when only the parts are named.
            found += [part for part in token.split(".") if part in codes and part not in skipped]
    return found


class Finding:
    def __init__(self, kind: str, file: str, line: int, text: str, detail: str) -> None:
        self.kind, self.file, self.line, self.text, self.detail = kind, file, line, text, detail

    def __str__(self) -> str:
        if self.kind == "input":
            return self.detail
        return "{}:{} {}: {} in: {}".format(self.file, self.line, self.kind, self.detail, self.text.strip()[:160])


def _fences(lines: List[str]) -> Dict[int, Tuple[str, bool]]:
    """Line index -> (fence language, is a fence delimiter) for every line inside or delimiting a fence."""

    inside: Dict[int, Tuple[str, bool]] = {}
    fence: Optional[str] = None
    lang = ""
    for i, raw in enumerate(lines):
        opened = _FENCE_RE.match(raw)
        if fence is not None:
            closes = opened and opened.group(1)[0] == fence[0] and len(opened.group(1)) >= len(fence)
            if closes and not opened.group(2):
                inside[i] = (lang, True)
                fence = None
            else:
                inside[i] = (lang, False)
        elif opened:
            fence, lang = opened.group(1), opened.group(2).lower()
            inside[i] = (lang, True)
    return inside


def _tables(lines: List[str], fenced: Dict[int, Tuple[str, bool]]) -> Dict[int, Tuple[int, List[str]]]:
    """Line index -> (row number, the table's header) for every table line, with or without outer pipes.

    A table starts at a line with an unescaped pipe followed by a separator row, and runs until a line
    without one, as the id checker reads tables. The header is row 0, the separator row -1.
    """

    rows: Dict[int, Tuple[int, List[str]]] = {}
    i = 0
    while i < len(lines):
        if (
            i + 1 < len(lines)
            and i not in fenced
            and i + 1 not in fenced
            and _PIPE_RE.search(lines[i])
            and not _HEADING_RE.match(lines[i])
            and _PIPE_RE.search(lines[i + 1])
            and _SEPARATOR_RE.match(lines[i + 1].strip())
        ):
            header = [_plain(c) for c in _cells(lines[i])]
            rows[i] = (0, header)
            rows[i + 1] = (-1, header)
            j, n = i + 2, 1
            while j < len(lines) and j not in fenced and _PIPE_RE.search(lines[j]) and not _HEADING_RE.match(lines[j]):
                rows[j] = (n, header)
                j, n = j + 1, n + 1
            i = j
            continue
        i += 1
    return rows


def _diagram_findings(block: List[Tuple[int, str]], codes: Dict[str, str], name: str) -> List[Finding]:
    """The codes a mermaid diagram draws as names: in its labels, and as an id with no label of its own."""

    labelled = set()
    for _number, raw in block:
        labelled.update(i for i in _LABELLED_ID_RE.findall(raw) if not i.endswith("-"))
        aliased = _ALIASED_ID_RE.match(raw)
        if aliased:
            labelled.add(aliased.group(1) or aliased.group(2))
    findings: List[Finding] = []
    for number, raw in block:
        if _DIAGRAM_DIRECTIVE_RE.match(raw):
            continue
        cited = _DIAGRAM_CITATION_RE.sub(
            lambda m: m.group(0) if not _only_codes(m.group(2), codes) else " " * len(m.group(0)), raw
        )
        cited = _CODE_SPAN_RE.sub(lambda m: " " * len(m.group(0)), cited)
        drawn = " ".join(g for m in _DIAGRAM_LABEL_RE.finditer(cited) for g in m.groups() if g)
        found = _find_codes(_strip_citations(drawn, codes), codes)
        # Outside its labels a line holds ids, keywords, ER attributes, class members and message text:
        # each is drawn as written, except an id the diagram gives a label of its own.
        found += _find_codes(_DIAGRAM_LABEL_RE.sub(" ", cited), codes, skip=labelled)
        for code in found:
            detail = "`{}` drawn as a name; {}".format(code, codes[code])
            findings.append(Finding("code_as_name", name, number, raw, detail))
    return findings


def _declaration_record(cell: str, column: str) -> bool:
    """A `key=value` declaration record: a whole cell anywhere, or a run of them in a Notes cell (code spans too)."""

    text = cell.replace("`", "")
    return bool(_WHOLE_RECORD_RE.match(text)) or (column.startswith("note") and _RECORD_RUN_RE.search(text) is not None)


def check_text(text: str, codes: Dict[str, str], name: str = "report.md") -> List[Finding]:
    findings: List[Finding] = []
    text = _COMMENT_RE.sub(lambda m: re.sub(r"[^\n]", " ", m.group(0)), text)
    lines = text.splitlines()
    fenced = _fences(lines)
    tables = _tables(lines, fenced)
    exempt_level: Optional[int] = None  # inside the traceability appendix, until a heading this level or higher
    diagram: List[Tuple[int, str]] = []
    for i, raw in enumerate(lines):
        number = i + 1
        # Extraction internals fail anywhere: in a fence, a diagram and the traceability appendix too.
        if not (i in fenced and fenced[i][1]):
            for kind, pattern in INTERNALS.items():
                if pattern.search(raw):
                    findings.append(Finding("internal", name, number, raw, kind))

        if i in fenced:
            lang, delimiter = fenced[i]
            if lang == "mermaid":
                if not delimiter:
                    diagram.append((number, raw))
                elif diagram:
                    if exempt_level is None:
                        findings += _diagram_findings(diagram, codes, name)
                    diagram = []
            continue

        heading = _HEADING_RE.match(raw)
        if heading:
            level = len(heading.group(1))
            if exempt_level is not None and level <= exempt_level:
                exempt_level = None
            if exempt_level is None and "traceability" in heading.group(2).casefold():
                exempt_level = level
                continue

        # (text, its column's header, whether it is a body cell in a legacy element-name column)
        parts: List[Tuple[str, bool]] = [(raw, False)]
        if i in tables:
            row, header = tables[i]
            if row < 0:
                continue
            parts = []
            for c, cell in enumerate(_cells(raw)):
                column = header[c] if c < len(header) else ""
                if row and _declaration_record(cell, column):
                    findings.append(Finding("internal", name, number, raw, "declaration_record"))
                if row and column in CODE_COLUMNS:
                    continue
                legacy = bool(row) and (
                    column in NAME_COLUMNS or (c == 0 and "built" not in column and column not in CODE_COLUMNS)
                )
                parts.append((cell, legacy))
        if exempt_level is not None or _SOURCE_LINE_RE.match(raw):
            continue

        for part, legacy in parts:
            if i in tables and re.fullmatch(r"\s*`[^`]+`\s*", part):
                # A legacy element's name cell that holds only a code span names the element by its code;
                # elsewhere (Built as, Description) a code span is a reference or a built name.
                inner = part.strip().strip("`")
                if legacy and inner in codes:
                    detail = "`{}` names the row; {}".format(inner, codes[inner])
                    findings.append(Finding("code_as_name", name, number, raw, detail))
                continue
            plain = _LINK_TARGET_RE.sub("]", part)
            plain = _strip_citations(_CODE_SPAN_RE.sub(lambda m: " " * len(m.group(0)), _unemphasised(plain)), codes)
            for code in _find_codes(plain, codes):
                detail = "`{}` shown as a name; {}".format(code, codes[code])
                findings.append(Finding("code_as_name", name, number, raw, detail))
        if heading:
            inner = _unemphasised(heading.group(2).strip())
            # A heading that is only a code span names the element by its code as well.
            if re.fullmatch(r"`[^`]+`", inner) and inner.strip("`") in codes:
                code = inner.strip("`")
                detail = "`{}` heads the section; {}".format(code, codes[code])
                findings.append(Finding("code_as_name", name, number, raw, detail))
    return findings


def check(source: Path, documents: Iterable[Path]) -> Tuple[Optional[List[Finding]], str]:
    """The findings in `documents` (None when the manifest names nothing), and a summary line.

    No manifest at `source` is an input failure, never a pass: a wrong spec folder must not print OK.
    """

    try:
        names, read = load_names(source)
    except InputError as exc:
        return [Finding("input", str(source), 0, "", str(exc))], str(exc)
    if not read:
        why = "no manifest.json at {} (pass the spec collection's folder or its manifest.json)".format(source)
        return [Finding("input", str(source), 0, "", why)], why
    docs = list(documents)
    missing = [Finding("input", str(doc), 0, "", "{} does not exist".format(doc)) for doc in docs if not doc.exists()]
    if missing:
        return missing, "{} document(s) not found".format(len(missing))
    codes = codes_of(names)
    if not codes:
        return None, "no readable_names in {}".format(", ".join(read))
    findings: List[Finding] = []
    for doc in docs:
        try:
            text = doc.read_text(encoding="utf-8")
        except FileNotFoundError:
            findings.append(Finding("input", str(doc), 0, "", "{} does not exist".format(doc)))
            continue
        except (OSError, ValueError) as exc:
            findings.append(Finding("input", str(doc), 0, "", "{} can't be read ({})".format(doc, exc)))
            continue
        findings += check_text(text, codes, doc.name)
    summary = "{} document(s), {} readable name(s) from {} manifest(s): {} code(s) shown as names, {} internal(s)".format(
        len(docs), len(codes), len(read),
        sum(f.kind == "code_as_name" for f in findings), sum(f.kind == "internal" for f in findings),
    )
    return findings, summary


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("manifest", type=Path, help="the spec collection's manifest.json, or its folder")
    parser.add_argument("documents", type=Path, nargs="+", help="the Implementation Report (and Business Brief) markdown")
    parser.add_argument("--json", action="store_true", help="print the counts and every finding as JSON")
    args = parser.parse_args(argv)
    if not args.manifest.exists():
        print("FAIL {} does not exist".format(args.manifest))
        return 1
    findings, summary = check(args.manifest, args.documents)
    if args.json:
        print(json.dumps({
            "skipped": findings is None,
            "summary": summary,
            "code_as_name": [str(f) for f in findings or [] if f.kind == "code_as_name"],
            "internals": [str(f) for f in findings or [] if f.kind == "internal"],
            "input_errors": [str(f) for f in findings or [] if f.kind == "input"],
        }, indent=2))
        return 1 if findings else 0
    if findings is None:
        print("SKIP " + summary)
        return 0
    for f in findings[:FAIL_LINES_SHOWN]:
        print("FAIL " + str(f))
    if findings:
        if len(findings) > FAIL_LINES_SHOWN:
            print("…and {} more".format(len(findings) - FAIL_LINES_SHOWN))
        print(summary)
        return 1
    print("OK " + summary)
    return 0


if __name__ == "__main__":
    sys.exit(main())
