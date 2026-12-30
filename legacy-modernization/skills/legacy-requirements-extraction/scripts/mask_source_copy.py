#!/usr/bin/env python3
"""Find personal values and secrets in a staging copy of a source tree, and replace them in place.

    mask_source_copy.py scan <copy>
    mask_source_copy.py mask <copy> --original <source> [--pick ID]... [--span FILE:LINE:FIRST-LAST]...

A replacement keeps the byte length, the lines and the encoding of the file. No command
prints a value: output names only files, lines, columns and kinds. Standard library only,
Python 3.8+. Exit code 2 means nothing was changed, unless the message says otherwise.
"""

from __future__ import annotations

import argparse
import bisect
import codecs
import hashlib
import hmac
import itertools
import os
import re
import shutil
import string
import sys
import tempfile
from pathlib import Path
from typing import Callable, Dict, List, NamedTuple, Optional, Tuple

DATA_SUFFIXES = frozenset(
    ".bak .csv .dat .dmp .dump .hprof .jks .json .jsonl .key .keystore .log .ndjson .p12 .pem .pfx"
    " .prn .psv .tsv .unl .xls .xlsx".split()
)
CONFIG_SUFFIXES = (".cfg", ".cnf", ".conf", ".env", ".ini", ".properties", ".sh", ".tfvars", ".toml", ".yaml", ".yml")
# Stores of credentials: no extraction needs one, so they are named to be left out.
CREDENTIAL_NAMES = frozenset(
    ".boto .dockercfg .git-credentials .htpasswd .netrc .npmrc .pgpass .pypirc .s3cfg _netrc credentials id_dsa"
    " id_ecdsa id_ed25519 id_rsa".split()
)
SHELL_NAMES = frozenset(".bash_profile .bashrc .envrc .profile .zshrc".split())
CONFIG_NAMES = CREDENTIAL_NAMES | SHELL_NAMES | {"makefile"}
# A bigger file is reported as not checked: dumps and logs can be far larger than memory.
MAX_BYTES = 20_000_000
_SECRET_NAME = r"(?:password|passwd|pwd|secret|token|api[_-]?key)"
# A setting or instruction name that ends in a secret word.
_SETTING_NAME = (r"(?:password|passwd|pwd|secret|token|api[_.-]?key|secret[_.-]?access[_.-]?key|(?<![A-Za-z])_auth)"
                 r"\d{0,4}")
# In a file name: one of these words, and then one of them followed by what could be its value.
_SECRET_WORD = re.compile(r"passw|pwd|secret|token|api[_.-]?key|credential", re.IGNORECASE)
_WORD_AND_VALUE = re.compile(
    r"(?:passw(?:or)?d|passwd|pwd|secret|token|api[_.-]?key|credential)s?[_=: -]+[^._ -]{4,}", re.IGNORECASE
)
_SOURCE_SUFFIXES = frozenset(
    ".ascx .aspx .bas .c .cbl .cls .cob .cpy .cs .cshtml .frm .htm .html .java .jcl .js .jsp .pas .pl1 .py .rpg"
    " .rpgle .sql .ts .vb .xml".split()
)
# Letters and digits mixed: short next to a secret word, long anywhere.
_MIXED = r"(?<![A-Za-z0-9])(?=[A-Za-z]*\d)(?=\d*[A-Za-z])[A-Za-z0-9]{%d,}"
# Changing a character of one of these can leave XML, JSON or a URL that no longer parses.
_ESCAPE = re.compile(r"&(?:#\d+|#[xX][0-9A-Fa-f]+|[A-Za-z][A-Za-z0-9]*);|\\(?:u[0-9A-Fa-f]{4}|x[0-9A-Fa-f]{2}|.)"
                     r"|%[0-9A-Fa-f]{2}")
# A setting that only points elsewhere holds no secret.
_PLACEHOLDER = re.compile(
    r"(?:\$\{[^}:]*\}|\$\(.*\)|\$\w+|\{\{.*\}\}|\{cipher\}.*|<.*>|%\w+%|!(?:vault|secret|env)\b.*"
    r"|true|false|null|none|[|>][0-9+-]*)$",
    re.IGNORECASE,
)


class Refused(Exception):
    pass


def _luhn(value: str) -> bool:
    digits = [int(c) for c in value if c.isdigit()]
    total = sum(digits[-1::-2]) + sum(sum(divmod(2 * d, 10)) for d in digits[-2::-2])
    return total % 10 == 0


def _iban(value: str) -> bool:
    compact = value.replace(" ", "")
    return int("".join(str(int(c, 36)) for c in compact[4:] + compact[:4])) % 97 == 1


def _phone(value: str) -> bool:
    digits = [c for c in value if c.isdigit()]
    # All one digit is a picture, such as COBOL's +99999999.99.
    return 8 <= len(digits) <= 15 and len(set(digits)) > 1


def _email(value: str) -> bool:
    # An all-z top-level domain is this script's own replacement.
    return set(value.rsplit(".", 1)[1].lower()) != {"z"}


def _setting(value: str) -> bool:
    return len(value) >= 4 and not _PLACEHOLDER.match(value)


def _quoted_setting(value: str) -> bool:
    return _setting(value.strip("\"'"))


def _any(value: str) -> bool:
    return True


class Rule(NamedTuple):
    kind: str
    pattern: "re.Pattern[str]"
    accepts: Callable[[str], bool]


# The rest of a line as a value, quoted or not.
_REST = r"[\"']?(?P<value>[^\s\"'](?:[^\r\n]*?[^\s\"'])??)[\"']?[ \t\r]*$"

# Only for configuration files: in code the right-hand side is an expression.
CONFIG_RULE = Rule(
    "secret",
    re.compile(
        r"^[ \t]*(?:-[ \t]+)?(?:export[ \t]+)?(?://[^\s=]{0,200}:)?[\"']?[\w.-]{0,60}?" + _SETTING_NAME
        + r"[\"']?[ \t]*(?::=|[=:])[ \t]*" + _REST,
        re.IGNORECASE,
    ),
    _setting,
)
# A Dockerfile also sets NAME=value in the middle of a line, and "ENV NAME value".
DOCKER_RULES = (
    Rule(
        "secret",
        re.compile(_SETTING_NAME + r"=(?P<value>\"[^\"\r\n]*\"|'[^'\r\n]*'|[^\s\"']+)", re.IGNORECASE),
        _quoted_setting,
    ),
    Rule(
        "secret",
        re.compile(r"^[ \t]*(?:ENV|ARG)[ \t]+[\w.-]{0,60}?" + _SETTING_NAME + r"[ \t]+(?!=)" + _REST, re.IGNORECASE),
        _setting,
    ),
)

# Order decides which kind wins when two matches overlap. Secrets come first: one can
# hold an email or a number, and has to go whole.
RULES = (
    Rule(
        "secret",
        re.compile(
            _SECRET_NAME + r"[\w-]{0,40}[\"']?[^=:\"'\n]{0,30}?(?:=|:|\bVALUE\b)\s*[\"'](?P<value>[^\"'\s]{4,})[\"']",
            re.IGNORECASE,
        ),
        _any,
    ),
    # In a connection string "&" can be part of the password; in a URL's query it ends it.
    Rule("secret", re.compile(r"(?:;\s*|[\"'])(?:password|pwd)=(?P<value>[^;\"'\s]+)", re.IGNORECASE), _any),
    Rule("secret", re.compile(r"[?&](?:password|pwd)=(?P<value>[^&;\"'\s]+)", re.IGNORECASE), _any),
    Rule("secret", re.compile(r"://[^\s:/@\"']{1,100}:(?P<value>[^\s@/\"']{4,200})@"), _setting),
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
    # Spaces alone also separate columns of numbers, so they count only after brackets.
    Rule("phone", re.compile(r"(?<![\w.-])(?:\(\d{2,4}\)[ .-]?\d{3,4}[ .-]|\d{3}[.-]\d{3,4}[.-])\d{4}(?![\w-])",
                             re.ASCII), _phone),
    Rule("phone", re.compile(r"(?<![\w+])\+\d{1,3}(?:[ .-]?\(?\d{1,4}\)?){2,5}(?!\w)", re.ASCII), _phone),
)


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


def _guess(body: bytes) -> Optional[str]:
    """The encoding of a file without a byte order mark, or None when the bytes don't settle it."""
    try:
        body.decode("utf-8")
        return "utf-8"
    except UnicodeDecodeError:
        pass
    high = len(body.translate(None, bytes(range(128))))
    letters = len(body) - len(body.translate(None, string.ascii_letters.encode("ascii")))
    # EBCDIC has its letters and digits above 0x7F, and no ASCII space or line feed.
    if b" " not in body and b"\n" not in body and high >= letters:
        return "cp037"
    # latin-1 round-trips every byte, whatever the single-byte code page is.
    return "latin-1" if letters > high else None


def read_text(data: bytes) -> Optional[Text]:
    """Decode so that encoding the result gives the same bytes back, or None for a file it can't."""
    # The UTF-32 LE mark starts with the UTF-16 LE one.
    if data.startswith(codecs.BOM_UTF32_LE):
        return None
    bom = next((b for b in (codecs.BOM_UTF8, codecs.BOM_UTF16_LE, codecs.BOM_UTF16_BE) if data.startswith(b)), b"")
    body = data[len(bom):]
    encoding: Optional[str]
    if bom == codecs.BOM_UTF16_LE:
        encoding = "utf-16-le"
    elif bom == codecs.BOM_UTF16_BE:
        encoding = "utf-16-be"
    elif b"\x00" in body:
        return None
    elif bom:
        encoding = "utf-8"
    else:
        encoding = _guess(body)
    if encoding is None:
        return None
    try:
        text = body.decode(encoding)
    except UnicodeDecodeError:
        return None
    if text.encode(encoding) != body:
        return None
    breaks = "(\n|\x85)" if encoding == "cp037" else "(\n)"
    return Text(encoding, bom, re.split(breaks, text))


def _load(file: Path) -> Optional[Text]:
    return None if file.stat().st_size > MAX_BYTES else read_text(file.read_bytes())


def _stop(error: OSError) -> None:
    raise error


def files_in(copy: Path) -> List[Tuple[str, Path]]:
    """Everything in the copy that isn't a real folder, links included."""
    found = []
    # A folder that can't be listed would otherwise be skipped without a word.
    for folder, folders, names in os.walk(copy, onerror=_stop):
        for name in names + [f for f in folders if os.path.islink(os.path.join(folder, f))]:
            path = Path(folder, name)
            found.append((path.relative_to(copy).as_posix(), path))
    return sorted(found)


def _is_file(path: Path) -> bool:
    return path.is_file() and not path.is_symlink()


def _name(path: str) -> str:
    return path.rsplit("/", 1)[-1].lower()


def is_data_file(path: str) -> bool:
    name = _name(path)
    return (Path(name).suffix in DATA_SUFFIXES or name in CREDENTIAL_NAMES or name.endswith(".env")
            or name.startswith(".env."))


def _is_dockerfile(name: str) -> bool:
    return name.startswith(("dockerfile", "containerfile")) or name.endswith(".dockerfile")


def _rules_for(path: str) -> Tuple[Rule, ...]:
    name = _name(path)
    if _is_dockerfile(name):
        return DOCKER_RULES + RULES
    config = name in CONFIG_NAMES or name.endswith(CONFIG_SUFFIXES) or name.startswith(".env.")
    return (CONFIG_RULE,) + RULES if config else RULES


def hits_in(path: str, text: Text) -> List[Hit]:
    hits: List[Hit] = []
    rules = _rules_for(path)
    for number, line in enumerate(text.parts[::2], 1):
        taken: List[Tuple[int, int]] = []
        for rule in rules:
            for match in rule.pattern.finditer(line):
                group = "value" if "value" in rule.pattern.groupindex else 0
                start, end = match.span(group)
                at = bisect.bisect(taken, (start, end))
                free = (at == 0 or taken[at - 1][1] <= start) and (at == len(taken) or end <= taken[at][0])
                if free and rule.accepts(match.group(group)):
                    taken.insert(at, (start, end))
                    hits.append(Hit(path, number, start + 1, end, rule.kind))
    return sorted(hits)


def _runs_as_shell(path: str, line: str) -> bool:
    name = _name(path)
    if name.endswith(".sh") or name in SHELL_NAMES:
        return True
    return _is_dockerfile(name) and line.lstrip().upper().startswith("RUN ")


def _more_than_a_value(line: str, first: int, last: int) -> bool:
    """Whether a shell would read part of the match as something other than the value."""
    value = line[first - 1:last]
    around = line[max(first - 2, 0):first - 1] + line[last:last + 1]
    quoted = around in ('""', "''") and around[0] not in value
    return not quoted and not re.fullmatch(r""""[^"]*"|'[^']*'|[^\s;&|]*""", value)


def _may_hold_a_value(path: str) -> bool:
    """Whether a path looks like it carries a secret or a personal value."""
    for part in path.split("/"):
        stem, suffix = Path(part).stem, Path(part).suffix.lower()
        if re.search(_MIXED % 20, part) or (_SECRET_WORD.search(part) and re.search(_MIXED % 6, part)):
            return True
        if suffix not in _SOURCE_SUFFIXES and _WORD_AND_VALUE.search(stem):
            return True
    return any(rule.accepts(match.group()) for rule in RULES if rule.kind != "secret"
               for match in rule.pattern.finditer(path))


def shown(path: str, place: Optional[int] = None) -> str:
    """The name to print: the path, or its place in the sorted file list when the name is sensitive."""
    if not _may_hold_a_value(path):
        return path
    return f"file#{place}" if place else "(name hidden)"


def _labels(paths: List[str]) -> Dict[str, str]:
    return {path: shown(path, place) for place, path in enumerate(paths, 1)}


def made_up(value: str, kind: str, encoding: str, salt: bytes) -> str:
    """Same length in characters and bytes, same character classes; equal values stay equal."""
    seed = hmac.new(salt, value.encode("utf-8"), hashlib.sha256).digest()
    wide = {2: "àéîõü", 3: "一二三四五", 4: "𠀀𠀁𠀂𠀃𠀄"}
    out = []
    for index, char in enumerate(value):
        pick = seed[index % len(seed)] + index
        size = len(char.encode(encoding))
        if char.isdigit() and char.isascii():
            # A new leading zero would leave a JSON number that doesn't parse.
            leads = char != "0" and not value[max(index - 1, 0):index].isdigit()
            out.append("123456789"[pick % 9] if leads else string.digits[pick % 10])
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
        result = f"{head}.{'z' * len(tld)}"
    elif kind == "iban":
        result = value[:2] + "00" + result[4:]  # check digits 00 are never valid
    elif kind == "card" and _luhn(result):
        result = result[:-1] + str((int(result[-1]) + 1) % 10)
    if result != value:
        return result
    if not any(char.isalnum() for char in value):
        raise Refused("a value has no letter or digit to change")
    return made_up(value, kind, encoding, hashlib.sha256(salt).digest())


def scan(copy: Path) -> None:
    data, matches, unchecked = [], [], []
    files = files_in(copy)
    label = _labels([path for path, _ in files])
    for path, file in files:
        if is_data_file(path):
            data.append(path)
        try:
            text = _load(file) if _is_file(file) else None
        except OSError:
            text = None
        if text is None:
            unchecked.append(path)
        else:
            matches.extend(hits_in(path, text))
    sensitive = [path for path, _ in files if _may_hold_a_value(path)]
    for path in sensitive:
        print(f"sensitive file name: {label[path]}")
    for path in data:
        print(f"{'credential' if _name(path) in CREDENTIAL_NAMES else 'data'} file: {label[path]}")
    for hit in matches:
        print(f"match: {label[hit.path]}:{hit.line}:{hit.first} {hit.kind}")
    for path in unchecked:
        print(f"not checked (link, binary, too large, unreadable or unknown encoding): {label[path]}")
    print(f"{len(data)} data files, {len(matches)} matches, {len(unchecked)} files not checked, "
          f"{len(sensitive)} sensitive file names")


def _parse_span(value: str) -> Hit:
    found = re.fullmatch(r"(.+):(\d+):(\d+)-(\d+)", value)
    if not found:
        raise Refused("--span takes FILE:LINE:FIRST-LAST")
    return Hit(found[1], int(found[2]), int(found[3]), int(found[4]), "span")


def _beside(target: Path, data: bytes) -> str:
    """Write data to a new file next to target, ready to be swapped in."""
    handle, name = tempfile.mkstemp(dir=target.parent, prefix=".mask-")
    try:
        with os.fdopen(handle, "wb") as stream:
            stream.write(data)
        shutil.copymode(target, name)
    except OSError:
        os.unlink(name)
        raise
    return name


def _write_all(files: Dict[str, Path], changed: Dict[str, bytes]) -> None:
    """Replace every file or none."""
    before = {path: files[path].read_bytes() for path in changed}
    waiting: Dict[str, str] = {}
    swapped: List[str] = []
    try:
        for path, data in changed.items():
            waiting[path] = _beside(files[path], data)
        for path in changed:
            os.replace(waiting[path], files[path])
            swapped.append(path)
    except OSError as error:
        stuck = []
        for path in swapped:
            try:
                waiting[path] = _beside(files[path], before[path])
                os.replace(waiting[path], files[path])
            except OSError:
                stuck.append(shown(path))
        state = f"these stayed changed, delete the copy: {', '.join(stuck)}" if stuck else "every file is as it was"
        raise Refused(f"writing failed ({error.strerror}); {state}") from error
    finally:
        for name in waiting.values():
            if os.path.exists(name):
                os.unlink(name)


def mask(copy: Path, original: Path, picks: List[str], spans: List[str]) -> None:
    root, source = copy.resolve(), original.resolve()
    if root == source or source in root.parents or root in source.parents:
        raise Refused("the copy and the original overlap: work on a separate copy")
    if not source.exists():
        raise Refused("the original doesn't exist")
    listed = files_in(root)
    label = _labels([path for path, _ in listed])
    files = {path: file for path, file in listed if _is_file(file)}
    by_place = {f"file#{place}": path for place, (path, _) in enumerate(listed, 1)}

    def named(value: str) -> str:
        """Turn a leading file#N back into the path it stands for."""
        head, colon, rest = value.partition(":")
        return by_place.get(head, head) + colon + rest

    texts: Dict[str, Text] = {}

    def text_of(path: str) -> Text:
        if path not in texts:
            if path not in files:
                raise Refused(f"no such file in the copy: {shown(path)}")
            if files[path].stat().st_nlink > 1:
                raise Refused(f"hard-linked, so editing it could change the original: {shown(path)}")
            text = _load(files[path])
            if text is None:
                raise Refused(f"too large or unsafe to edit, leave it out or unchanged: {shown(path)}")
            texts[path] = text
        return texts[path]

    chosen: List[Hit] = []
    found: Dict[str, List[Hit]] = {}
    for pick in map(named, picks):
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
    for hit in (_parse_span(named(span)) for span in spans):
        lines = text_of(hit.path).parts[::2]
        if not (1 <= hit.line <= len(lines) and 1 <= hit.first <= hit.last <= len(lines[hit.line - 1].rstrip("\r"))):
            raise Refused(f"outside the line: {shown(hit.path)}:{hit.line}:{hit.first}-{hit.last}")
        chosen.append(hit)

    salt = os.urandom(32)
    done = sorted(set(chosen))
    for (path, number), hits in itertools.groupby(done, key=lambda hit: (hit.path, hit.line)):
        parts = texts[path].parts
        line = parts[2 * (number - 1)]
        escapes = [match.span() for match in _ESCAPE.finditer(line)]
        ends = [end for _, end in escapes]
        chars = list(line)
        for hit in hits:
            at = bisect.bisect_left(ends, hit.first)
            if at < len(escapes) and escapes[at][0] < hit.last:
                raise Refused("touches an escape sequence, edit it by hand or leave the file out: "
                              f"{shown(path)}:{number}:{hit.first}")
            if hit.kind == "secret" and _runs_as_shell(path, line) and _more_than_a_value(line, hit.first, hit.last):
                raise Refused("runs past the value, mask only the value with --span or leave the file out: "
                              f"{shown(path)}:{number}:{hit.first}")
            value = "".join(chars[hit.first - 1:hit.last])
            chars[hit.first - 1:hit.last] = made_up(value, hit.kind, texts[path].encoding, salt)
        parts[2 * (number - 1)] = "".join(chars)
    changed = {path: text.bom + "".join(text.parts).encode(text.encoding) for path, text in texts.items()}
    for path, data in changed.items():
        if len(data) != files[path].stat().st_size:
            raise Refused(f"the length would change: {shown(path)}")
    _write_all(files, changed)
    for hit in done:
        print(f"changed: {label[hit.path]}:{hit.line}:{hit.first} {hit.kind}")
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
