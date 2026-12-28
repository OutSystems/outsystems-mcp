"""The script that masks a staging copy before the upload, on made-up COBOL, Java and .NET trees."""

import codecs
import hashlib
import importlib.util
import os
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

import pytest

_PLUGIN = Path(__file__).resolve().parents[2] / "legacy-modernization"
_SCRIPT = _PLUGIN / "skills/legacy-requirements-extraction/scripts/mask_source_copy.py"
_DOCS = (
    _PLUGIN / "commands/extract-requirements.md",
    _PLUGIN / "skills/legacy-requirements-extraction/SKILL.md",
)

# The app generator ships the same script and instruction and pins the same two
# digests: a change here needs the same change there.
_SCRIPT_SHA256 = "0972e182b6f166e3d15ee58a1a17e2b480654c46a4b7cb8f25c1af39a63c68fb"
_INSTRUCTION_SHA256 = "084185002a3e4705826d90f9cbdcc6f763d6db0d43b9f27db6e87fe6d317c491"

_spec = importlib.util.spec_from_file_location("mask_source_copy", _SCRIPT)
assert _spec and _spec.loader
mask_source_copy = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(mask_source_copy)

# Assembled here so that no file holds a literal a secret scanner would report. All are made up.
_FAKE_1 = "Zz" + "9" * 6
_FAKE_2 = "Yy" + "8" * 9
_FAKE_3 = "Xx" + "7" * 10
_FAKE_4 = "Ww" + "6" * 10
_FAKE_5 = "Vv" + "5" * 6
_FAKE_6 = "Uu" + "4" * 10

EBCDIC = "cp037"
UTF16 = "utf-16"

# Each stack: files as (encoding, content), the data files to leave out, the
# matches to pick, the spans for names, the planted values, and the traps.
COBOL = {
    "files": {
        "copy/CUSTREC.cpy": (EBCDIC, "      * OWNER JANE SAMPLE jane.sample@example.org\n"
                             "       01  CUST-STATUS        PIC X.\n"
                             "           88  STATUS-ACTIVE  VALUE 'A'.\n"
                             "           88  STATUS-CLOSED  VALUE 'C'.\n"),
        "src/CUSTUPD.cbl": ("utf-8", "       01  WS-CREDIT-LIMIT    PIC 9(7) VALUE 5000000.\n"
                            "       01  WS-DB-PASSWORD     PIC X(8) VALUE '" + _FAKE_1 + "'.\n"
                            "           DISPLAY 'ENTER CUSTOMER EMAIL'.\n"
                            "           DISPLAY 'FORMAT: user@company.tld'.\n"
                            "           MOVE '4111111111111111' TO TEST-CARD.\n"),
        "sql/status_codes.sql": ("utf-8", "INSERT INTO STATUS_CODE VALUES ('A', 'Active');\n"
                                 "INSERT INTO STATUS_CODE VALUES ('C', 'Closed');\n"),
        "data/customers.dat": ("utf-8", "0001 JOHN PLACEHOLDER john.placeholder@example.org\n"),
        "run.log": ("utf-8", "login john.placeholder@example.org\n"),
        ".env": ("utf-8", "DB_PASSWORD=" + _FAKE_2 + "\n"),
    },
    "drop": ["data/customers.dat", "run.log", ".env"],
    "pick": ["copy/CUSTREC.cpy:1", "src/CUSTUPD.cbl:2", "src/CUSTUPD.cbl:5"],
    "span": [("copy/CUSTREC.cpy", 1, "JANE SAMPLE")],
    "planted": ["JANE SAMPLE", "jane.sample@example.org", _FAKE_1, "4111111111111111",
                "john.placeholder@example.org", _FAKE_2],
    "traps": ["5000000", "VALUE 'A'", "VALUE 'C'", "ENTER CUSTOMER EMAIL", "user@company.tld",
              "('A', 'Active')"],
}

JAVA = {
    "files": {
        "src/Config.java": ("utf-8", 'class Config {\n  static final String API_KEY = "' + _FAKE_3 + '";\n'
                            "  static final int MAX_LOGIN_ATTEMPTS = 5;\n}\n"),
        "src/Notes.java": (UTF16, "// written by José Exemplo, jose.exemplo@example.org\r\nclass Notes {}\r\n"),
        "test/UserTest.java": ("utf-8", 'new User("Maria Modelo", "maria.modelo@example.org", "+1 202 555 0143");\r\n'
                               'new User("Maria Modelo", "maria.modelo@example.org", "123-45-6789");\r\n'),
        "res/messages.properties": ("latin-1", "email.invalid=Écrivez comme nom@domaine.exemple\n"
                                    "email.label=Email address\n"),
        "db/seed.sql": ("utf-8", "INSERT INTO ACCOUNT VALUES ('GB82WEST12345698765432');\n"
                        "INSERT INTO COUNTRY VALUES ('PT', 'Portugal', '+351');\n"),
        "db/backup.dmp": ("utf-8", "maria.modelo@example.org\n"),
        "logs/app.log": ("utf-8", "user maria.modelo@example.org\n"),
    },
    "drop": ["db/backup.dmp", "logs/app.log"],
    "pick": ["src/Config.java", "src/Notes.java", "test/UserTest.java", "db/seed.sql:1"],
    "span": [("src/Notes.java", 1, "José Exemplo"), ("test/UserTest.java", 1, "Maria Modelo"),
             ("test/UserTest.java", 2, "Maria Modelo")],
    "planted": [_FAKE_3, "José Exemplo", "jose.exemplo@example.org", "Maria Modelo",
                "maria.modelo@example.org", "+1 202 555 0143", "123-45-6789", "GB82WEST12345698765432"],
    "traps": ["MAX_LOGIN_ATTEMPTS = 5", "nom@domaine.exemple", "email.label=Email address",
              "('PT', 'Portugal', '+351')"],
}

DOTNET = {
    "files": {
        "App.config": ("utf-8-sig", '<add key="ApiKey" value="' + _FAKE_4 + '" />\n'
                       '<add name="Db" connectionString="Server=db;User=app;Password=' + _FAKE_5 + ';" />\n'
                       '<add key="MaxRows" value="500" />\n'),
        "Tests/CustomerTests.cs": ("utf-8", 'var c = new Customer("Rui Ficticio", "rui.ficticio@example.org", '
                                   '"5555 5555 5555 4444");\n'),
        "Forms/Main.Designer.cs": (UTF16, '// contact: ana.inventada@example.org\n'
                                   'label.Text = "Enter the order number";\n'),
        "Data/SeedData.cs": ("utf-8", 'new Status(1, "Open"); new Status(2, "Shipped");\n'),
        "Data/shop.bak": ("utf-8", "rui.ficticio@example.org\n"),
        "secrets.env": ("utf-8", "TOKEN=" + _FAKE_6 + "\n"),
    },
    "drop": ["Data/shop.bak", "secrets.env"],
    "pick": ["App.config", "Tests/CustomerTests.cs", "Forms/Main.Designer.cs:1"],
    "span": [("Tests/CustomerTests.cs", 1, "Rui Ficticio")],
    "planted": [_FAKE_4, _FAKE_5, "Rui Ficticio", "rui.ficticio@example.org",
                "5555 5555 5555 4444", "ana.inventada@example.org", _FAKE_6],
    "traps": ['value="500"', "Server=db;User=app;", "Enter the order number", 'new Status(2, "Shipped")'],
}

STACKS = {"cobol": COBOL, "java": JAVA, "dotnet": DOTNET}


def _write(root: Path, files: dict) -> None:
    for name, (encoding, content) in files.items():
        path = root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(content.encode(encoding))


def _digests(root: Path) -> dict:
    return {p.relative_to(root).as_posix(): p.read_bytes() for p in sorted(root.rglob("*")) if p.is_file()}


def _shape(data: bytes) -> tuple:
    text = mask_source_copy.read_text(data)
    assert text is not None
    return len(data), text.encoding, text.bom, len(text.parts), text.parts[1::2]


def _span(stack: dict, name: str, line: int, value: str) -> str:
    encoding, content = stack["files"][name]
    first = content.splitlines()[line - 1].index(value) + 1
    return f"{name}:{line}:{first}-{first + len(value) - 1}"


def _run(*args: object) -> int:
    return mask_source_copy.main([str(a) for a in args])


@pytest.mark.parametrize("stack", STACKS.values(), ids=STACKS)
def test_every_planted_value_goes_and_nothing_else_changes(stack, tmp_path, capsys):
    original, copy = tmp_path / "original", tmp_path / "copy"
    _write(original, stack["files"])
    shutil.copytree(original, copy)
    before = _digests(original)

    assert _run("scan", copy) == 0
    scanned = capsys.readouterr().out
    for name in stack["drop"]:
        assert f"data file: {name}" in scanned
        (copy / name).unlink()
    args = [a for pick in stack["pick"] for a in ("--pick", pick)]
    args += [a for span in stack["span"] for a in ("--span", _span(stack, *span))]
    assert _run("mask", copy, "--original", original, *args) == 0
    masked = capsys.readouterr().out

    # The original folder is untouched and neither command printed a value.
    assert _digests(original) == before
    for value in stack["planted"]:
        assert value not in scanned + masked

    # The same files remain, apart from the ones deliberately left out, each with
    # the same length, encoding, byte order mark and line endings.
    after = _digests(copy)
    assert set(after) == set(before) - set(stack["drop"])
    for name, data in after.items():
        assert _shape(data) == _shape(before[name]), name

    archive = tmp_path / "upload.zip"
    with zipfile.ZipFile(archive, "w") as zipped:
        for name in after:
            zipped.write(copy / name, name)
    with zipfile.ZipFile(archive) as zipped:
        shipped = {name: zipped.read(name) for name in zipped.namelist()}
    for value in stack["planted"]:
        for encoding in ("utf-8", "latin-1", "utf-16-le", "utf-16-be", EBCDIC):
            try:
                needle = value.encode(encoding)
            except UnicodeEncodeError:
                continue
            assert not any(needle in data for data in shipped.values()), (value, encoding)

    texts = [mask_source_copy.read_text(data) for data in shipped.values()]
    everything = "".join("".join(text.parts) for text in texts if text)
    for trap in stack["traps"]:
        assert trap in everything, trap
    for name, data in shipped.items():
        if not any(value in stack["files"][name][1] for value in stack["planted"]):
            assert data == before[name], name


def test_equal_values_get_equal_replacements(tmp_path):
    original, copy = tmp_path / "original", tmp_path / "copy"
    _write(original, {"a.txt": ("utf-8", "x@example.org\nx@example.org\n")})
    shutil.copytree(original, copy)

    assert _run("mask", copy, "--original", original, "--pick", "a.txt") == 0

    first, second = (copy / "a.txt").read_text(encoding="utf-8").splitlines()
    assert first == second != "x@example.org"


def test_a_second_scan_does_not_report_what_was_replaced(tmp_path, capsys):
    original, copy = tmp_path / "original", tmp_path / "copy"
    _write(original, {"a.txt": ("utf-8", "x@example.org 4111111111111111 GB82WEST12345698765432\n")})
    shutil.copytree(original, copy)
    assert _run("mask", copy, "--original", original, "--pick", "a.txt") == 0
    capsys.readouterr()

    assert _run("scan", copy) == 0

    assert "match:" not in capsys.readouterr().out


@pytest.mark.parametrize("bom", [codecs.BOM_UTF16_LE, codecs.BOM_UTF16_BE])
def test_utf16_keeps_its_byte_order(bom, tmp_path):
    encoding = "utf-16-le" if bom == codecs.BOM_UTF16_LE else "utf-16-be"
    data = bom + "// ünal@example.org Ünal\n".encode(encoding)
    original, copy = tmp_path / "original", tmp_path / "copy"
    original.mkdir()
    (original / "a.cs").write_bytes(data)
    shutil.copytree(original, copy)

    assert _run("mask", copy, "--original", original, "--span", "a.cs:1:4-24") == 0

    result = (copy / "a.cs").read_bytes()
    assert _shape(result) == _shape(data)
    assert "Ünal" not in result.decode("utf-16")


@pytest.mark.parametrize("args", [
    ["--pick", "missing.txt"],
    ["--pick", "a.txt:2"],
    ["--pick", "a.txt:1:99"],
    ["--span", "a.txt:1:1-999"],
    ["--span", "a.txt:9:1-2"],
    ["--span", "a.txt:1"],
    ["--span", "../original/a.txt:1:1-2"],
    ["--pick", "a.txt", "--pick", "blob.bin"],
])
def test_a_bad_request_changes_nothing(args, tmp_path, capsys):
    original, copy = tmp_path / "original", tmp_path / "copy"
    _write(original, {"a.txt": ("utf-8", "x@example.org\n\n")})
    (original / "blob.bin").write_bytes(b"\x00x@example.org")
    shutil.copytree(original, copy)

    assert _run("mask", copy, "--original", original, *args) == 2

    assert _digests(copy) == _digests(original)
    assert "x@example.org" not in capsys.readouterr().err


@pytest.mark.parametrize("copy_path", ["original", "original/staged", "."])
def test_it_refuses_a_copy_that_overlaps_the_original(copy_path, tmp_path):
    original = tmp_path / "original"
    _write(original, {"a.txt": ("utf-8", "x@example.org\n"), "staged/b.txt": ("utf-8", "y\n")})
    before = _digests(original)

    assert _run("mask", tmp_path / copy_path, "--original", original, "--pick", "a.txt") == 2

    assert _digests(original) == before


def test_it_refuses_a_hard_link_and_skips_a_symlink(tmp_path, capsys):
    original, copy = tmp_path / "original", tmp_path / "copy"
    _write(original, {"a.txt": ("utf-8", "x@example.org\n")})
    copy.mkdir()
    os.link(original / "a.txt", copy / "a.txt")
    (copy / "link.txt").symlink_to(original / "a.txt")

    assert _run("mask", copy, "--original", original, "--pick", "a.txt") == 2
    assert _run("mask", copy, "--original", original, "--pick", "link.txt") == 2

    assert (original / "a.txt").read_bytes() == b"x@example.org\n"
    assert "x@example.org" not in capsys.readouterr().err


def test_a_value_in_a_file_name_is_not_printed(tmp_path, capsys):
    _write(tmp_path, {"x@example.org.csv": ("utf-8", "a\n")})

    assert _run("scan", tmp_path) == 0

    assert "x@example.org" not in capsys.readouterr().out


def test_a_missing_copy_is_refused(tmp_path):
    assert _run("scan", tmp_path / "absent") == 2


# A line that nearly matches a pattern over and over, so backtracking would show.
_LONG_LINES = {
    "email": "a." * 100_000,
    "email-domain": "a@" + "a." * 100_000,
    "iban": "GB82 " + "WEST " * 40_000,
    "card": "4 " * 100_000,
    "id-number": "123-45-" * 30_000,
    "phone": "+1 (2) " * 30_000,
    "secret-name": "password" * 25_000,
    "secret-gap": "password " + " " * 200_000,
    "secret-value": 'password="' + "a" * 200_000,
    "connection-string": ";" + " " * 200_000,
    "many-matches": "x@example.org " * 20_000,
}


@pytest.mark.parametrize("line", _LONG_LINES.values(), ids=_LONG_LINES)
def test_a_very_long_line_is_scanned_in_time(line, tmp_path):
    _write(tmp_path, {"long.txt": ("utf-8", line + "\n")})

    # A separate process, so a pattern that hangs fails here instead of stalling the run.
    subprocess.run([sys.executable, str(_SCRIPT), "scan", str(tmp_path)], check=True, capture_output=True, timeout=30)


def _instruction(path: Path) -> str:
    text = path.read_text(encoding="utf-8")
    start = text.index("   - **Take real data out of the copy.**")
    return text[start : text.index("   - When the session takes presigned uploads", start)]


def test_the_command_and_the_skill_give_the_same_instruction():
    command, skill = (_instruction(path) for path in _DOCS)

    assert command == skill
    assert hashlib.sha256(command.encode("utf-8")).hexdigest() == _INSTRUCTION_SHA256


def test_the_script_is_the_pinned_copy():
    assert hashlib.sha256(_SCRIPT.read_bytes()).hexdigest() == _SCRIPT_SHA256
