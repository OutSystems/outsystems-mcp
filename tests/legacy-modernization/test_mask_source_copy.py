"""The script that masks a staging copy before the upload, on made-up COBOL, Java and .NET trees."""

import codecs
import hashlib
import importlib.util
import json
import os
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path
from xml.etree import ElementTree

import pytest

_PLUGIN = Path(__file__).resolve().parents[2] / "legacy-modernization"
_SCRIPT = _PLUGIN / "skills/legacy-requirements-extraction/scripts/mask_source_copy.py"
_DOCS = (
    _PLUGIN / "commands/extract-requirements.md",
    _PLUGIN / "skills/legacy-requirements-extraction/SKILL.md",
)

# The app generator ships the same script and instruction and pins the same two
# digests: a change here needs the same change there.
_SCRIPT_SHA256 = "5b23a779c0935bccc0e59cf40d540e6ecdf0b7a492045f0dcfd10eb377df89c7"
_INSTRUCTION_SHA256 = "f6272c3e64abdf28cb10c8f9f779093f8c767497240b7b25156af45e1296187e"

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


def _staged(tmp_path: Path, files: dict) -> tuple:
    original, copy = tmp_path / "original", tmp_path / "copy"
    _write(original, files)
    shutil.copytree(original, copy)
    return original, copy


@pytest.mark.parametrize("value", [_FAKE_1, "q" * 9, "8" * 9, "Zz 9 9#9", '"' + "Zz" + " 99" * 2 + '"'])
@pytest.mark.parametrize("name, setting", [
    ("app.properties", "db.password="),
    ("application.yaml", "  - password: "),
    ("prod.env", "AWS_SECRET_ACCESS_KEY="),
    ("app.ini", "api.key = "),
    (".my.cnf", "password="),
    ("prod.tfvars", "db_password = "),
    ("Makefile", "DB_PASSWORD := "),
    ("Dockerfile.prod", "ENV DB_PASSWORD "),
    (".npmrc", "//registry.example.invalid/:_authToken="),
    (".npmrc", "//registry.example.invalid/:_auth="),
])
def test_a_setting_in_a_configuration_file_is_masked(name, setting, value, tmp_path):
    original, copy = _staged(tmp_path, {name: ("utf-8", setting + value + "\n")})

    assert _run("mask", copy, "--original", original, "--pick", name) == 0

    result = (copy / name).read_text(encoding="utf-8")
    assert result.startswith(setting)
    assert value.strip('"') not in result


@pytest.mark.parametrize("value", [_FAKE_1, '"' + "Zz" + " 99" * 2 + '"'])
@pytest.mark.parametrize("name, setting", [
    ("Dockerfile", "ENV DB_PASSWORD="),
    ("app.dockerfile", "ENV MODE=1 API_TOKEN="),
    ("Containerfile", "RUN DB_PASSWORD="),
])
def test_an_assignment_in_a_dockerfile_is_masked(name, setting, value, tmp_path):
    original, copy = _staged(tmp_path, {name: ("utf-8", setting + value + "\n")})

    assert _run("mask", copy, "--original", original, "--pick", name) == 0

    result = (copy / name).read_text(encoding="utf-8")
    assert result.startswith(setting)
    assert value.strip('"') not in result


def test_code_labels_placeholders_and_limits_are_not_reported(tmp_path, capsys):
    _write(tmp_path, {
        "Login.java": ("utf-8", "password = request;\n"),
        "messages.properties": ("utf-8", "password.label=Password\ntoken.ttl.seconds=3600\n"
                                "db.password=${DB_PASSWORD}\ndb.token=$(read-it)\n"),
        "app.yaml": ("utf-8", "password: |\nsecret: !vault ref\ntoken: null\npassword: <change-me>\n"),
    })

    assert _run("scan", tmp_path) == 0

    assert "match:" not in capsys.readouterr().out


@pytest.mark.parametrize("encoding", [EBCDIC, "utf-8", "utf-8-sig", "latin-1"])
def test_a_file_with_few_spaces_is_read_in_its_own_encoding(encoding, tmp_path, capsys):
    _write(tmp_path, {"list.txt": (encoding, "é\nu@b.co\nb@c.de\n")})

    assert _run("scan", tmp_path) == 0

    assert capsys.readouterr().out.count("match: list.txt:") == 2


def test_bytes_that_fit_no_encoding_for_certain_are_not_checked(tmp_path, capsys):
    (tmp_path / "odd.txt").write_bytes(bytes(range(0x80, 0xC0)) + b"\nx")

    assert _run("scan", tmp_path) == 0

    assert "not checked (link, binary, too large, unreadable or unknown encoding): odd.txt" in capsys.readouterr().out


def test_a_file_that_cannot_be_opened_is_not_checked(tmp_path, capsys, monkeypatch):
    _write(tmp_path, {"locked.txt": ("utf-8", "a\n")})

    def deny(_: Path) -> bytes:
        raise PermissionError(13, "Permission denied")

    monkeypatch.setattr(Path, "read_bytes", deny)

    assert _run("scan", tmp_path) == 0

    assert "unreadable or unknown encoding): locked.txt" in capsys.readouterr().out


@pytest.mark.skipif(os.name != "posix" or os.geteuid() == 0, reason="needs a user that permissions apply to")
def test_a_folder_that_cannot_be_listed_is_refused(tmp_path):
    folder = tmp_path / "locked"
    folder.mkdir()
    folder.chmod(0)
    try:
        assert _run("scan", tmp_path) == 2
    finally:
        folder.chmod(0o700)


def test_a_password_that_holds_an_email_goes_entirely(tmp_path):
    content = 'password="' + "user@example.org:" + _FAKE_1 + '!"\n'
    original, copy = _staged(tmp_path, {"a.txt": ("utf-8", content)})

    assert _run("mask", copy, "--original", original, "--pick", "a.txt") == 0

    result = (copy / "a.txt").read_text(encoding="utf-8")
    assert _FAKE_1 not in result
    assert "user@" not in result


def test_a_value_that_cannot_be_changed_is_refused(tmp_path):
    original, copy = _staged(tmp_path, {"a.txt": ("utf-8", 'password="' + "!" * 4 + '"\n')})

    assert _run("mask", copy, "--original", original, "--pick", "a.txt") == 2

    assert _digests(copy) == _digests(original)


def test_a_secret_in_a_file_name_is_not_printed(tmp_path, capsys):
    _write(tmp_path, {"api_key=" + _FAKE_3 + ".key": ("utf-8", "a\n")})

    assert _run("scan", tmp_path) == 0

    assert _FAKE_3 not in capsys.readouterr().out


@pytest.mark.parametrize("name", [
    ".npmrc", ".pypirc", ".netrc", "_netrc", ".htpasswd", ".pgpass", ".git-credentials", ".dockercfg", "credentials",
])
def test_a_credential_file_is_named_as_one(name, tmp_path, capsys):
    _write(tmp_path, {name: ("utf-8", "machine example.invalid\n")})

    assert _run("scan", tmp_path) == 0

    assert f"credential file: {name}" in capsys.readouterr().out


def test_a_link_is_listed_as_not_checked(tmp_path, capsys):
    _write(tmp_path, {"real/a.txt": ("utf-8", "a\n")})
    copy = tmp_path / "copy"
    copy.mkdir()
    (copy / "file-link").symlink_to(tmp_path / "real" / "a.txt")
    (copy / "folder-link").symlink_to(tmp_path / "real")

    assert _run("scan", copy) == 0

    out = capsys.readouterr().out
    assert "unknown encoding): file-link" in out
    assert "unknown encoding): folder-link" in out


@pytest.mark.parametrize("name", [
    "prod-api-key-" + _FAKE_1 + ".key",
    "password-" + "q" * 9 + ".txt",
    "token_" + _FAKE_1 + "/a.cbl",
    "x" * 14 + "7" * 8 + ".txt",
])
def test_a_name_that_may_hold_a_secret_is_replaced_by_its_place(name, tmp_path, capsys):
    original, copy = _staged(tmp_path, {name: ("utf-8", "x@example.org\n")})

    assert _run("scan", copy) == 0
    out = capsys.readouterr().out
    assert name.split("/")[0].split(".")[0] not in out
    assert "match: file#1:1:1 email" in out

    assert _run("mask", copy, "--original", original, "--pick", "file#1:1:1") == 0

    assert name.split("/")[0].split(".")[0] not in capsys.readouterr().out
    assert "x@example.org" not in (copy / name).read_text(encoding="utf-8")


def test_an_ordinary_source_name_is_still_printed(tmp_path, capsys):
    _write(tmp_path, {"TokenService.java": ("utf-8", "// x@example.org\n"),
                      "PASSWORD-CHECK.cbl": ("utf-8", "a\n")})
    (tmp_path / "PASSWORD-CHECK.cbl").write_text("* x@example.org\n", encoding="utf-8")

    assert _run("scan", tmp_path) == 0

    out = capsys.readouterr().out
    assert "match: TokenService.java:1:" in out
    assert "match: PASSWORD-CHECK.cbl:1:" in out


@pytest.mark.parametrize("name, content", [
    ("app.xml", '<db password="' + "A&amp;" + _FAKE_1 + '" />\n'),
    ("app.json", '{"password": "' + "\\" + "u0041" + _FAKE_1 + '"}\n'),
])
def test_a_value_with_an_escape_sequence_is_refused(name, content, tmp_path):
    original, copy = _staged(tmp_path, {name: ("utf-8", content)})
    inside = content.index("\\" if "\\" in content else "&") + 2

    assert _run("mask", copy, "--original", original, "--pick", name) == 2
    assert _run("mask", copy, "--original", original, "--span", f"{name}:1:{inside}-{inside + 1}") == 2

    assert _digests(copy) == _digests(original)


def test_masked_xml_and_json_still_parse(tmp_path):
    original, copy = _staged(tmp_path, {
        "app.xml": ("utf-8", '<db mail="x@example.org" password="' + _FAKE_1 + '" />\n'),
        "app.json": ("utf-8", '{"mail": "x@example.org", "password": "' + _FAKE_1 + '"}\n'),
    })

    assert _run("mask", copy, "--original", original, "--pick", "app.xml", "--pick", "app.json") == 0

    assert ElementTree.parse(copy / "app.xml").getroot().get("password") != _FAKE_1
    assert json.loads((copy / "app.json").read_text(encoding="utf-8"))["password"] != _FAKE_1


@pytest.mark.parametrize("failing, said", [((2,), "every file is as it was"), ((2, 3), "delete the copy")])
def test_a_failed_write_is_undone_or_reported(failing, said, tmp_path, capsys, monkeypatch):
    original, copy = _staged(tmp_path, {name: ("utf-8", "x@example.org\n") for name in ("a.txt", "b.txt")})
    replace, calls = os.replace, []

    def flaky(source: str, target: str) -> None:
        calls.append(target)
        if len(calls) in failing:
            raise OSError(28, "No space left on device")
        replace(source, target)

    monkeypatch.setattr(os, "replace", flaky)

    assert _run("mask", copy, "--original", original, "--pick", "a.txt", "--pick", "b.txt") == 2

    assert said in capsys.readouterr().err
    assert sorted(path.name for path in copy.iterdir()) == ["a.txt", "b.txt"]
    if len(failing) == 1:
        assert _digests(copy) == _digests(original)


def test_a_file_too_large_to_read_is_not_checked_or_edited(tmp_path, capsys, monkeypatch):
    original, copy = _staged(tmp_path, {"bulk.dmp": ("utf-8", "x@example.org\n")})
    monkeypatch.setattr(mask_source_copy, "MAX_BYTES", 5)

    assert _run("scan", copy) == 0
    assert "unreadable or unknown encoding): bulk.dmp" in capsys.readouterr().out
    assert _run("mask", copy, "--original", original, "--pick", "bulk.dmp") == 2

    assert _digests(copy) == _digests(original)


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
    "setting-gap": "password=a" + " " * 200_000 + "b",
    "setting-name": "password." * 20_000,
    "docker-space": "ENV " + "password " * 20_000,
    "docker-name": "ENV " + "a " * 100_000,
    "npmrc": "//" + ":" * 200_000,
    "url-password": "://a:" * 40_000,
    "local-phone": "(212) 555 " * 20_000,
}


@pytest.mark.parametrize("line", _LONG_LINES.values(), ids=_LONG_LINES)
def test_a_very_long_line_is_scanned_in_time(line, tmp_path):
    _write(tmp_path, {name: ("utf-8", line + "\n") for name in ("long.properties", "Dockerfile")})

    # A separate process, so a pattern that hangs fails here instead of stalling the run.
    subprocess.run([sys.executable, str(_SCRIPT), "scan", str(tmp_path)], check=True, capture_output=True, timeout=30)


@pytest.mark.parametrize("value", [_FAKE_1, "q" * 9, '"' + "Zz" + " 99" * 2 + '"'])
@pytest.mark.parametrize("name", ["deploy.sh", ".envrc"])
def test_a_shell_setting_is_masked(name, value, tmp_path):
    original, copy = _staged(tmp_path, {name: ("utf-8", "export API_TOKEN=" + value + "\n")})

    assert _run("mask", copy, "--original", original, "--pick", name) == 0

    assert value.strip('"') not in (copy / name).read_text(encoding="utf-8")


@pytest.mark.parametrize("name, before", [("run.sh", "export "), (".envrc", ""), ("Dockerfile", "RUN ")])
@pytest.mark.parametrize("after", ["; exec java -jar app.jar", "&&java", " java -jar app.jar"])
def test_a_command_after_a_shell_secret_is_never_masked(name, before, after, tmp_path, capsys):
    setting = before + "API_TOKEN="
    original, copy = _staged(tmp_path, {name: ("utf-8", setting + _FAKE_1 + after + "\n")})
    refused = _run("mask", copy, "--original", original, "--pick", name)

    assert (copy / name).read_text(encoding="utf-8").endswith(after + "\n")
    if refused:
        assert "--span" in capsys.readouterr().err
        span = f"{name}:1:{len(setting) + 1}-{len(setting + _FAKE_1)}"
        assert _run("mask", copy, "--original", original, "--span", span) == 0
    assert _FAKE_1 not in (copy / name).read_text(encoding="utf-8")


@pytest.mark.parametrize("encoding, bom", [("utf-32-le", codecs.BOM_UTF32_LE), ("utf-32-be", codecs.BOM_UTF32_BE)])
def test_a_utf32_file_is_not_checked(encoding, bom, tmp_path, capsys):
    (tmp_path / "wide.txt").write_bytes(bom + "x@example.org\n".encode(encoding))

    assert _run("scan", tmp_path) == 0

    assert "unknown encoding): wide.txt" in capsys.readouterr().out


def test_a_replaced_number_never_starts_with_zero(tmp_path):
    for salt in range(200):
        assert mask_source_copy.made_up("4111111111111111", "card", "utf-8", bytes([salt]))[0] != "0"

    original, copy = _staged(tmp_path, {"a.json": ("utf-8", '{"card": 4111111111111111}\n')})
    assert _run("mask", copy, "--original", original, "--pick", "a.json") == 0
    assert json.loads((copy / "a.json").read_text(encoding="utf-8"))["card"] != 4111111111111111


def test_a_sensitive_file_name_is_reported_even_when_the_content_is_clean(tmp_path, capsys):
    _write(tmp_path, {"x@example.org.java": ("utf-8", "class Example {}\n")})

    assert _run("scan", tmp_path) == 0

    out = capsys.readouterr().out
    assert "sensitive file name: file#1" in out
    assert "1 sensitive file names" in out
    assert "x@example.org" not in out


def test_many_matches_on_a_very_long_line_are_masked_in_time(tmp_path):
    original, copy = _staged(tmp_path, {"long.txt": ("utf-8", "x@example.org " * 20_000 + "\n")})

    command = [sys.executable, str(_SCRIPT), "mask", str(copy), "--original", str(original), "--pick", "long.txt"]
    subprocess.run(command, check=True, capture_output=True, timeout=30)

    assert "x@example.org" not in (copy / "long.txt").read_text(encoding="utf-8")


@pytest.mark.parametrize(
    ("name", "before", "after"),
    [
        ("Db.cs", 'var c = "Password=', ';Server=db01;User Id=sa";'),
        ("web.config", '<add connectionString="Password=', ';Data Source=db01" />'),
        ("Db.java", 'String c = "Pwd=', ';Uid=u";'),
        ("Url.java", 'String u = "jdbc:mysql://db01/app?user=app&password=', '&ssl=true";'),
        ("Url.py", 'u = "https://h/login?pwd=', '&next=home"'),
    ],
    ids=["first-key", "web-config", "pwd-first", "query-after-ampersand", "query-first"],
)
def test_a_password_no_semicolon_precedes_is_masked_alone(name, before, after, tmp_path):
    original, copy = _staged(tmp_path, {name: ("utf-8", before + _FAKE_1 + after + "\n")})

    assert _run("mask", copy, "--original", original, "--pick", name) == 0

    result = (copy / name).read_text(encoding="utf-8")
    assert _FAKE_1 not in result
    assert result.startswith(before)
    assert result.endswith(after + "\n")


def test_an_ampersand_in_a_connection_string_password_is_masked_with_it(tmp_path):
    original, copy = _staged(tmp_path, {"Db.cs": ("utf-8", 'c = "Password=' + _FAKE_1 + "&" + _FAKE_2 + '!;"\n')})

    assert _run("mask", copy, "--original", original, "--pick", "Db.cs") == 0

    result = (copy / "Db.cs").read_text(encoding="utf-8")
    assert _FAKE_1 not in result
    assert _FAKE_2 not in result


@pytest.mark.parametrize("url", ["mongodb://root:{}@h:27017", "amqp://app:{}@localhost/q", "postgres://a:{}@db/x"])
def test_a_password_in_a_connection_url_is_masked_alone(url, tmp_path):
    content = 'uri = "' + url.format(_FAKE_1) + '"\n'
    original, copy = _staged(tmp_path, {"a.py": ("utf-8", content)})

    assert _run("mask", copy, "--original", original, "--pick", "a.py") == 0

    result = (copy / "a.py").read_text(encoding="utf-8")
    assert _FAKE_1 not in result
    assert result.startswith(content[: content.index(_FAKE_1)])
    assert result.endswith(content[content.index(_FAKE_1) + len(_FAKE_1) :])


@pytest.mark.parametrize("number", ["555-867-5309", "(21) 123-4567", "555.010.0199", "(212)555-0123"])
def test_a_phone_number_without_a_country_code_is_masked(number, tmp_path, capsys):
    original, copy = _staged(tmp_path, {"a.txt": ("utf-8", "call " + number + " now\n")})

    assert _run("scan", copy) == 0
    assert "match: a.txt:1:6 phone" in capsys.readouterr().out
    assert _run("mask", copy, "--original", original, "--pick", "a.txt") == 0

    assert number not in (copy / "a.txt").read_text(encoding="utf-8")


@pytest.mark.parametrize(
    "line",
    [
        "05 WS-AMOUNT PIC +99999999.99.",
        "05 WS-RATE PIC +000000000.00.",
        "STEP01  005 000 1058",
        "555 010 1234",
    ],
    ids=["edited-picture", "picture-of-zeros", "number-columns", "digit-groups-with-spaces"],
)
def test_code_that_looks_like_a_phone_number_is_not_reported(line, tmp_path, capsys):
    _write(tmp_path, {"a.cbl": ("utf-8", line + "\n")})

    assert _run("scan", tmp_path) == 0

    assert "match:" not in capsys.readouterr().out


def test_a_url_without_a_password_is_not_reported(tmp_path, capsys):
    _write(tmp_path, {"a.py": ("utf-8", '"redis://u:${REDIS_PW}@cache:6379" "http://h:8080/a@b" 2026-12-29 1-2-3\n')})

    assert _run("scan", tmp_path) == 0

    assert "match:" not in capsys.readouterr().out


def _instruction(path: Path) -> str:
    text = path.read_text(encoding="utf-8")
    start = text.index("   - **Take real data out of the copy.**")
    return text[start : text.index("   - When the session takes presigned uploads", start)]


def test_the_command_and_the_skill_give_the_same_instruction():
    command, skill = (_instruction(path) for path in _DOCS)

    assert command == skill
    assert hashlib.sha256(command.encode("utf-8")).hexdigest() == _INSTRUCTION_SHA256


@pytest.mark.parametrize("doc", _DOCS, ids=["command", "skill"])
def test_the_fallback_search_finds_the_script(doc):
    assert "under the parent of the folder that holds these instructions" in " ".join(_instruction(doc).split())
    assert _SCRIPT in doc.parent.parent.rglob(_SCRIPT.name)


def test_the_script_is_the_pinned_copy():
    assert hashlib.sha256(_SCRIPT.read_bytes()).hexdigest() == _SCRIPT_SHA256
