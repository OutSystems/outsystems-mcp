#!/usr/bin/env python3
"""Find personal values and secrets in a staging copy of a source tree, and replace them in place.

    mask_source_copy.py scan <copy>
    mask_source_copy.py mask <copy> --original <source> [--pick ID]... [--span FILE:LINE:FIRST-LAST]...

A replacement keeps the byte length, the lines and the encoding of the file. No command
prints a value: output names only files, lines, columns and kinds. Standard library only,
Python 3.8+. Exit code 2 means nothing was changed.
"""

from __future__ import annotations

import argparse
import bisect
import codecs
import hashlib
import hmac
import os
import re
import string
import sys
from pathlib import Path
from typing import Callable, Dict, List, NamedTuple, Optional, Tuple

DATA_SUFFIXES = frozenset(
    ".bak .csv .dat .dmp .dump .hprof .jks .json .jsonl .key .keystore .log .ndjson .p12 .pem .pfx"
    " .prn .psv .tsv .unl .xls .xlsx".split()
)
_SECRET_NAME = r"(?:password|passwd|pwd|secret|token|api[_-]?key)"


def _luhn(value: str) -> bool:
    digits = [int(c) for c in value if c.isdigit()]
    total = sum(digits[-1::-2]) + sum(sum(divmod(2 * d, 10)) for d in digits[-2::-2])
    return total % 10 == 0


def _iban(value: str) -> bool:
    compact = value.replace(" ", "")
    return int("".join(str(int(c, 36)) for c in compact[4:] + compact[:4])) % 97 == 1


def _phone(value: str) -> bool:
    return 8 <= sum(c.isdigit() for c in value) <= 15


def _email(value: str) -> bool:
    # An all-z top-level domain is this script's own replacement.
    return set(value.rsplit(".", 1)[1].lower()) != {"z"}


def _any(value: str) -> bool:
    return True


class Rule(NamedTuple):
    kind: str
    pattern: "re.Pattern[str]"
    accepts: Callable[[str], bool]


# Order decides which kind wins when two matches overlap.
RULES = (
    Rule(
        "email",
        re.compile(r"(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}"),
        _email,
    ),
    Rule(
        "iban",
        re.compile(r"(?<![A-Za-z0-9])[A-Z]{2}\d{2}(?:[A-Z0-9]{11,30}|(?: [A-Z0-9]{4}){2,7}(?: [A-Z0-9]{1,3})?)"
                   r"(?![A-Za-z0-9])", re.ASCII),
        _iban,
    ),
    Rule("card", re.compile(r"(?<![\w.])[2-6](?:[ -]?\d){12,18}(?![\w.])", re.ASCII), _luhn),
    Rule("id-number", re.compile(r"(?<![\w-])\d{3}-\d{2}-\d{4}(?![\w-])", re.ASCII), _any),
    Rule("phone", re.compile(r"(?<![\w+])\+\d{1,3}(?:[ .-]?\(?\d{1,4}\)?){2,5}(?!\w)", re.ASCII), _phone),
    Rule(
        "secret",
        re.compile(
            _SECRET_NAME + r"[\w-]{0,40}[\"']?[^=:\"'\n]{0,30}?(?:=|:|\bVALUE\b)\s*[\"'](?P<value>[^\"'\s]{4,})[\"']",
            re.IGNORECASE,
        ),
        _any,
    ),
    Rule("secret", re.compile(r";\s*(?:password|pwd)=(?P<value>[^;\"'\s]+)", re.IGNORECASE), _any),
)


class Refused(Exception):
    pass


class Text(NamedTuple):
    encoding: str
    bom: bytes
    parts: List[str]  # lines at even positions, their terminators at odd ones


class Hit(NamedTuple):
    path: str
    line: int
    first: int  # 1-based column of the first and last character
    last: int
    kind: str

    @property
    def id(self) -> str:
        return f"{self.path}:{self.line}:{self.first}"


def read_text(data: bytes) -> Optional[Text]:
    """Decode so that encoding the result gives the same bytes back, or None for a file it can't."""
    bom = next((b for b in (codecs.BOM_UTF8, codecs.BOM_UTF16_LE, codecs.BOM_UTF16_BE) if data.startswith(b)), b"")
    body = data[len(bom):]
    if bom == codecs.BOM_UTF16_LE:
        encoding = "utf-16-le"
    elif bom == codecs.BOM_UTF16_BE:
        encoding = "utf-16-be"
    elif b"\x00" in body:
        return None
    elif body.count(0x40) > max(body.count(0x20), len(body) // 10):
        encoding = "cp037"  # EBCDIC: 0x40 is the space
    else:
        try:
            body.decode("utf-8")
            encoding = "utf-8"
        except UnicodeDecodeError:
            encoding = "latin-1"  # every byte round-trips, whatever the single-byte code page is
    try:
        text = body.decode(encoding)
    except UnicodeDecodeError:
        return None
    if text.encode(encoding) != body:
        return None
    breaks = "(\n|\x85)" if encoding == "cp037" else "(\n)"
    return Text(encoding, bom, re.split(breaks, text))


def files_in(copy: Path) -> List[Tuple[str, Path]]:
    found = []
    for folder, _, names in os.walk(copy):
        for name in names:
            path = Path(folder, name)
            if path.is_file() and not path.is_symlink():
                found.append((path.relative_to(copy).as_posix(), path))
    return sorted(found)


def is_data_file(path: str) -> bool:
    name = path.rsplit("/", 1)[-1].lower()
    return Path(name).suffix in DATA_SUFFIXES or name == "id_rsa" or name.endswith(".env") or name.startswith(".env.")


def hits_in(path: str, text: Text) -> List[Hit]:
    hits: List[Hit] = []
    for number, line in enumerate(text.parts[::2], 1):
        taken: List[Tuple[int, int]] = []
        for rule in RULES:
            for match in rule.pattern.finditer(line):
                group = "value" if "value" in rule.pattern.groupindex else 0
                start, end = match.span(group)
                at = bisect.bisect(taken, (start, end))
                free = (at == 0 or taken[at - 1][1] <= start) and (at == len(taken) or end <= taken[at][0])
                if free and rule.accepts(match.group(group)):
                    taken.insert(at, (start, end))
                    hits.append(Hit(path, number, start + 1, end, rule.kind))
    return sorted(hits)


def shown(path: str) -> str:
    """A file name can itself hold a value."""
    for rule in RULES[:5]:
        path = rule.pattern.sub(f"<{rule.kind}>", path)
    return path


def made_up(value: str, kind: str, encoding: str, salt: bytes) -> str:
    """Same length in characters and bytes, same character classes; equal values stay equal."""
    seed = hmac.new(salt, value.encode("utf-8"), hashlib.sha256).digest()
    wide = {2: "àéîõü", 3: "一二三四五", 4: "𠀀𠀁𠀂𠀃𠀄"}
    out = []
    for index, char in enumerate(value):
        pick = seed[index % len(seed)] + index
        size = len(char.encode(encoding))
        if char.isdigit() and char.isascii():
            out.append(string.digits[pick % 10])
        elif char.isascii():
            pool = string.ascii_uppercase if char.isupper() else string.ascii_lowercase
            out.append(pool[pick % 26] if char.isalpha() else char)
        elif char.isalnum():
            pool = wide.get(size, string.ascii_lowercase) if encoding.startswith("utf") else string.ascii_lowercase
            out.append(pool[pick % len(pool)])
        else:
            out.append(char)
    result = "".join(out)
    if kind == "email":
        head, tld = result.rsplit(".", 1)
        return f"{head}.{'z' * len(tld)}"
    if kind == "iban":
        return value[:2] + "00" + result[4:]  # check digits 00 are never valid
    if kind == "card" and _luhn(result):
        return result[:-1] + str((int(result[-1]) + 1) % 10)
    return result


def scan(copy: Path) -> None:
    data, matches, unchecked = [], [], []
    for path, file in files_in(copy):
        if is_data_file(path):
            data.append(path)
        text = read_text(file.read_bytes())
        if text is None:
            unchecked.append(path)
        else:
            matches.extend(hits_in(path, text))
    for path in data:
        print(f"data file: {shown(path)}")
    for hit in matches:
        print(f"match: {shown(hit.path)}:{hit.line}:{hit.first} {hit.kind}")
    for path in unchecked:
        print(f"not checked (binary or unknown encoding): {shown(path)}")
    print(f"{len(data)} data files, {len(matches)} matches, {len(unchecked)} files not checked")


def _parse_span(value: str) -> Hit:
    found = re.fullmatch(r"(.+):(\d+):(\d+)-(\d+)", value)
    if not found:
        raise Refused("--span takes FILE:LINE:FIRST-LAST")
    return Hit(found[1], int(found[2]), int(found[3]), int(found[4]), "span")


def mask(copy: Path, original: Path, picks: List[str], spans: List[str]) -> None:
    root, source = copy.resolve(), original.resolve()
    if root == source or source in root.parents or root in source.parents:
        raise Refused("the copy and the original overlap: work on a separate copy")
    if not source.exists():
        raise Refused("the original doesn't exist")
    files = dict(files_in(root))
    texts: Dict[str, Text] = {}

    def text_of(path: str) -> Text:
        if path not in texts:
            if path not in files:
                raise Refused(f"no such file in the copy: {shown(path)}")
            if files[path].stat().st_nlink > 1:
                raise Refused(f"hard-linked, so editing it could change the original: {shown(path)}")
            text = read_text(files[path].read_bytes())
            if text is None:
                raise Refused(f"can't edit without changing its bytes, leave it out or unchanged: {shown(path)}")
            texts[path] = text
        return texts[path]

    chosen: List[Hit] = []
    found: Dict[str, List[Hit]] = {}
    for pick in picks:
        parts = pick.split(":")
        path = next((":".join(parts[:n]) for n in range(len(parts), 0, -1) if ":".join(parts[:n]) in files), None)
        if path is None:
            raise Refused(f"no such file in the copy: {shown(pick)}")
        if path not in found:
            found[path] = hits_in(path, text_of(path))
        matched = [h for h in found[path] if pick in (path, f"{path}:{h.line}", h.id)]
        if not matched:
            raise Refused(f"no match at {shown(pick)}")
        chosen.extend(matched)
    for hit in map(_parse_span, spans):
        lines = text_of(hit.path).parts[::2]
        if not (1 <= hit.line <= len(lines) and 1 <= hit.first <= hit.last <= len(lines[hit.line - 1].rstrip("\r"))):
            raise Refused(f"outside the line: {shown(hit.path)}:{hit.line}:{hit.first}-{hit.last}")
        chosen.append(hit)

    salt = os.urandom(32)
    done = sorted(set(chosen))
    for hit in done:
        parts = texts[hit.path].parts
        line = parts[2 * (hit.line - 1)]
        value = line[hit.first - 1:hit.last]
        new = made_up(value, hit.kind, texts[hit.path].encoding, salt)
        parts[2 * (hit.line - 1)] = line[:hit.first - 1] + new + line[hit.last:]
    changed = {path: text.bom + "".join(text.parts).encode(text.encoding) for path, text in texts.items()}
    for path, data in changed.items():
        if len(data) != files[path].stat().st_size:
            raise Refused(f"the length would change: {shown(path)}")
    for path, data in changed.items():
        files[path].write_bytes(data)
    for hit in done:
        print(f"changed: {shown(hit.path)}:{hit.line}:{hit.first} {hit.kind}")
    print(f"{len(done)} values changed in {len(changed)} files")


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(description="Mask a staging copy before it is uploaded.")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("scan").add_argument("copy", type=Path)
    masking = commands.add_parser("mask")
    masking.add_argument("copy", type=Path)
    masking.add_argument("--original", type=Path, required=True)
    masking.add_argument("--pick", action="append", default=[], help="FILE, FILE:LINE or FILE:LINE:COLUMN")
    masking.add_argument("--span", action="append", default=[], help="FILE:LINE:FIRST-LAST")
    args = parser.parse_args(argv)
    try:
        if not args.copy.is_dir():
            raise Refused("the copy must be a directory")
        if args.command == "scan":
            scan(args.copy)
        else:
            mask(args.copy, args.original, args.pick, args.span)
    except (Refused, OSError) as error:
        # An OSError's text holds the full path; only its reason is safe to print.
        reason = error.strerror if isinstance(error, OSError) else str(error)
        print(f"refused: {reason}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
