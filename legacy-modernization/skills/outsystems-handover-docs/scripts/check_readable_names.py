#!/usr/bin/env python3
"""The client documents name each element as the spec does, and carry no extraction internals.

When the extraction states a readable name for an element, its spec collection's
`manifest.json` (and each `domains/*/manifest.json`) carries it in `readable_names`:
legacy code -> the name the specs show (`CUSTMAST` -> `Customer master`), an
attribute keyed `ENTITY.ATTRIBUTE`, a name the extraction worked out marked
` (inferred)`. The Implementation Report and the Business Brief name each element
by that name. Its legacy code appears only as a source reference:

* in a code span (`` `CUSTMAST` ``) or a fenced block that isn't a diagram;
* cited in brackets after the name: `Customer master (CUSTMAST)`;
* in a code column (`Code`, `Legacy code`, `Source`, `Source id`, ...);
* in the traceability appendix (a heading that says "Traceability"), or on a
  `> Source:` line.

Anything else is a code shown as a name, and fails. Only the exact codes the map
lists count, and only ones that read as codes: a token with no lowercase letter
(`CUSTMAST`, `ACCT-CURR-BAL`) or an identifier (`frmOrderList`, `Order_Item`).
A plain word (`Contact`) and a common acronym (`PDF`, `VAT`) never count. An
element the map doesn't list has no readable name in the source, so it is shown
by its code (say so in a plain note) and is not counted. A diagram's drawn labels
are read; its node ids and arrows are not.

The extraction's own internals never reach a client document either, and fail
anywhere: `(key declared, label conventional)`, `(indicator *IN03)`, a `ref X`
note segment, a raw `len N[, dec N]` size, and a `key=value; key=value`
declaration record in a table cell.

The rules match the extractor's readability gate; the codes come from the
manifest rather than its parsed model, so an element the manifest doesn't name is
not measured here.

Usage:

    python3 check_readable_names.py <manifest.json or spec folder> <report.md> [<brief.md> ...] [--json]

Prints `OK ...` and exits 0 when nothing is found, `FAIL <file>:<line> ...` per
finding and exits 1 otherwise. A manifest with no `readable_names` (an older
extraction, or a source that names nothing) prints `SKIP ...` and exits 0.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Dict, Iterable, List, Optional, Tuple

INFERRED_MARK = " (inferred)"
SAMPLES = 10

# Column headers whose cells are a source reference (the extractor's list, plus the report's own).
CODE_COLUMNS = frozenset(
    {
        "code", "legacy", "legacy code", "legacy id", "legacy key", "legacy name", "name in the source",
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
_SEPARATOR_RE = re.compile(r"^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)*\|?\s*$")
_CODE_SPAN_RE = re.compile(r"(`+)(.+?)\1")
_COMMENT_RE = re.compile(r"<!--.*?-->")
_LINK_TARGET_RE = re.compile(r"\]\([^)]*\)")
_SOURCE_LINE_RE = re.compile(r"^\s*>\s*Source:")
# A citation after a name: "Customer master (CUSTMAST)", "Order (ORDHDR, ORDLIN)".
_CITATION_RE = re.compile(r"(?<=[\w\)\]*_'\"])\s*\(([^()]*)\)")
# A citation a diagram draws after a name, as a class member does: "+Text Account number [ACNO]".
_DIAGRAM_CITATION_RE = re.compile(r"(?<=[\w\)\]])(\s+)[\[(]([^\[\]()\"]*)[\])]")
# What a mermaid diagram draws: quoted labels, and bracketed node text.
_DIAGRAM_LABEL_RE = re.compile(r"\"([^\"]*)\"|\[([^\[\]\"]*)\]|\(([^()\"]*)\)|\{([^{}\"]*)\}|\|([^|\"]*)\|")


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


def load_names(source: Path) -> Tuple[Dict[str, str], List[str]]:
    """Code -> shown name, from the manifest (or the spec folder's manifest and each domain's)."""

    root = source if source.is_dir() else source.parent
    manifests = [source] if source.is_file() else [root / "manifest.json"]
    manifests += sorted(root.glob("domains/*/manifest.json"))
    names: Dict[str, str] = {}
    read: List[str] = []
    for path in manifests:
        if not path.is_file():
            continue
        data = json.loads(path.read_text(encoding="utf-8"))
        read.append(str(path))
        for key, shown in (data.get("readable_names") or {}).items():
            names.setdefault(str(key), str(shown))
    return names, read


def codes_of(names: Dict[str, str]) -> Dict[str, str]:
    """Each token a report could show as a name -> the name it should show instead.

    An attribute `ENTITY.ATTRIBUTE` is shown either way, so both the pair and the attribute code count.
    """

    codes: Dict[str, str] = {}
    for key, shown in names.items():
        if shown.strip() in ("", key):
            continue
        candidates = [key]
        if "." in key:
            candidates.append(key.split(".", 1)[1])
        for code in candidates:
            if is_code(code) and code.casefold() != shown.replace(INFERRED_MARK, "").strip().casefold():
                codes.setdefault(code, shown)
    return codes


def _cells(line: str) -> List[str]:
    body = line.strip()
    if body.startswith("|"):
        body = body[1:]
    if body.endswith("|") and not body.endswith("\\|"):
        body = body[:-1]
    return [c.strip() for c in re.split(r"(?<!\\)\|", body)]


def _plain(text: str) -> str:
    """A header as the column lists compare it: no markup, no bracketed qualifier ("Spec text (verbatim)")."""

    return re.sub(r"\s*\([^()]*\)", "", re.sub(r"[*_`]", "", text)).strip().casefold()


def _only_codes(inner: str, codes: Dict[str, str]) -> bool:
    parts = [t.strip(" `") for t in re.split(r"[,/;]|\band\b", inner) if t.strip(" `")]
    return bool(parts) and all(t in codes or not _LETTER_RE.search(t) for t in parts)


def _strip_citations(text: str, codes: Dict[str, str]) -> str:
    """Blank a bracketed citation of codes that follows a name; a bracket of anything else stays."""

    def repl(m: "re.Match[str]") -> str:
        return " " * len(m.group(0)) if _only_codes(m.group(1), codes) else m.group(0)

    return _CITATION_RE.sub(repl, text)


def _find_codes(text: str, codes: Dict[str, str]) -> List[str]:
    found = []
    for m in _TOKEN_RE.finditer(text):
        token = m.group(0).rstrip(".-")
        if token in codes:
            found.append(token)
        elif "." in token:
            # `ORDHDR.ORDNO` when only the parts are named.
            found += [part for part in token.split(".") if part in codes]
    return found


class Finding:
    def __init__(self, kind: str, file: str, line: int, text: str, detail: str) -> None:
        self.kind, self.file, self.line, self.text, self.detail = kind, file, line, text, detail

    def __str__(self) -> str:
        return "{}:{} {}: {} in: {}".format(self.file, self.line, self.kind, self.detail, self.text.strip()[:160])


def check_text(text: str, codes: Dict[str, str], name: str = "report.md") -> List[Finding]:
    findings: List[Finding] = []
    fence: Optional[str] = None
    fence_lang = ""
    exempt_level: Optional[int] = None  # inside the traceability appendix, until a heading this level or higher
    header: Optional[List[str]] = None
    text = _COMMENT_RE.sub(lambda m: re.sub(r"[^\n]", " ", m.group(0)), text)
    for number, raw in enumerate(text.splitlines(), 1):
        opened = _FENCE_RE.match(raw)
        if fence is not None:
            if opened and opened.group(1)[0] == fence[0] and len(opened.group(1)) >= len(fence) and not opened.group(2):
                fence = None
                continue
            if fence_lang == "mermaid" and exempt_level is None:
                cited = _DIAGRAM_CITATION_RE.sub(
                    lambda m: m.group(0) if not _only_codes(m.group(2), codes) else " " * len(m.group(0)), raw
                )
                drawn = " ".join(g for m in _DIAGRAM_LABEL_RE.finditer(cited) for g in m.groups() if g)
                # A class member's own text is drawn too: "+Text CUSNO".
                if re.match(r"^\s*[+\-#~]", cited):
                    drawn += " " + _DIAGRAM_LABEL_RE.sub(" ", cited)
                drawn = _strip_citations(_CODE_SPAN_RE.sub(" ", drawn), codes)
                for code in _find_codes(drawn, codes):
                    findings.append(Finding("code_as_name", name, number, raw, "`{}` drawn as a name; the spec calls it \"{}\"".format(code, codes[code])))
            continue
        if opened:
            fence, fence_lang = opened.group(1), opened.group(2).lower()
            continue

        for kind, pattern in INTERNALS.items():
            if pattern.search(raw):
                findings.append(Finding("internal", name, number, raw, kind))

        heading = _HEADING_RE.match(raw)
        if heading:
            level = len(heading.group(1))
            header = None
            if exempt_level is not None and level <= exempt_level:
                exempt_level = None
            if exempt_level is None and "traceability" in heading.group(2).casefold():
                exempt_level = level
                continue
        stripped = raw.strip()
        parts = [raw]
        if stripped.startswith("|"):
            if _SEPARATOR_RE.match(stripped):
                continue
            cells = _cells(stripped)
            if header is None:
                header = [_plain(c) for c in cells]
                parts = cells
            else:
                parts = [c for i, c in enumerate(cells) if i >= len(header) or header[i] not in CODE_COLUMNS]
                for i, cell in enumerate(cells):
                    column = header[i] if i < len(header) else ""
                    plain = _CODE_SPAN_RE.sub(" ", cell)
                    if column.startswith("note") and (_WHOLE_RECORD_RE.match(plain) or _RECORD_RUN_RE.search(plain)):
                        findings.append(Finding("internal", name, number, raw, "declaration_record"))
        elif not heading:
            header = None
        if exempt_level is not None or _SOURCE_LINE_RE.match(raw):
            continue

        for part in parts:
            if re.fullmatch(r"\s*`[^`]+`\s*", part) and stripped.startswith("|"):
                # A cell that is nothing but a code span names the element by its code.
                inner = part.strip().strip("`")
                if inner in codes:
                    findings.append(Finding("code_as_name", name, number, raw, "`{}` names the row; the spec calls it \"{}\"".format(inner, codes[inner])))
                continue
            plain = _LINK_TARGET_RE.sub("]", part)
            plain = _strip_citations(_CODE_SPAN_RE.sub(lambda m: " " * len(m.group(0)), plain), codes)
            for code in _find_codes(plain, codes):
                findings.append(Finding("code_as_name", name, number, raw, "`{}` shown as a name; the spec calls it \"{}\"".format(code, codes[code])))
        if heading:
            inner = heading.group(2).strip()
            # A heading that is only a code span names the element by its code as well.
            if re.fullmatch(r"`[^`]+`", inner) and inner.strip("`") in codes:
                code = inner.strip("`")
                findings.append(Finding("code_as_name", name, number, raw, "`{}` heads the section; the spec calls it \"{}\"".format(code, codes[code])))
    return findings


def check(source: Path, documents: Iterable[Path]) -> Tuple[Optional[List[Finding]], str]:
    """The findings in `documents` (None when the manifest names nothing), and a summary line."""

    names, read = load_names(source)
    if not read:
        return [], "no manifest.json at {}".format(source)
    codes = codes_of(names)
    if not codes:
        return None, "no readable_names in {}".format(", ".join(read))
    findings: List[Finding] = []
    docs = list(documents)
    for doc in docs:
        findings += check_text(doc.read_text(encoding="utf-8"), codes, doc.name)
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
        }, indent=2))
        return 1 if findings else 0
    if findings is None:
        print("SKIP " + summary)
        return 0
    for f in findings[:SAMPLES * 5]:
        print("FAIL " + str(f))
    if findings:
        if len(findings) > SAMPLES * 5:
            print("…and {} more".format(len(findings) - SAMPLES * 5))
        print(summary)
        return 1
    print("OK " + summary)
    return 0


if __name__ == "__main__":
    sys.exit(main())
