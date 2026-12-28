"""Run with: python3 -m unittest discover -s scripts -p 'test_*.py'"""

import contextlib
import importlib.util
import io
import json
import tempfile
import unittest
from pathlib import Path

_SCRIPT = (Path(__file__).resolve().parents[2]
           / "legacy-modernization/skills/outsystems-handover-docs/scripts/check_readable_names.py")
_spec = importlib.util.spec_from_file_location("check_readable_names", _SCRIPT)
check_readable_names = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(check_readable_names)

NAMES = {
    "CUSTMAST": "Customer master",
    "CUSTMAST.CUSNO": "Customer number",
    "ORDENTD": "Order entry",
    "frmOrderList": "Order list",
    "Contact": "Contact person",
    "PDF": "Printed form",
    "STATUS": "Status",
    "ORDHDR": "Order header (inferred)",
    "ACCT_CURR": "Current balance",
}

GOOD = """# Order Entry — Implementation Report

## 3. Data model

The **Customer master** (CUSTMAST) holds one row per customer, keyed by its Customer number (`CUSNO`).
Each Order header (inferred) belongs to one customer. A PDF copy is kept, with its Contact and STATUS.

| Entity | Legacy code | Description |
|---|---|---|
| Customer master | `CUSTMAST` | Who buys |
| Order header (inferred) | ORDHDR | One order |

> Source: CUSTMAST.dds:12

```mermaid
flowchart TB
  CUSTMAST["Customer master"] --> ORDHDR["Order header (inferred)"]
```

```text
CUSTMAST ORDENTD frmOrderList
```

<!-- CUSTMAST is the master file -->

## 4. Screens

The [Order entry](screens/ORDENTD.png) screen (`ORDENTD`) and the Order list (frmOrderList, ORDENTD).

## A. Traceability

| Spec id | Spec text | Built as |
|---|---|---|
| REQ-001 | CUSTMAST holds customers; ORDENTD enters orders | Customer master |

ORDENTD and CUSTMAST, as the spec words them.

## B. Loading real data

Load the Customer master first.
"""


def _quiet_main(argv):
    with contextlib.redirect_stdout(io.StringIO()):
        return check_readable_names.main(argv)


class CheckReadableNamesTest(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        (self.tmp / "manifest.json").write_text(json.dumps({"readable_names": NAMES}), encoding="utf-8")

    def run_on(self, text, extra=None):
        report = self.tmp / "report.md"
        report.write_text(text, encoding="utf-8")
        return check_readable_names.check(self.tmp / "manifest.json", [report] + (extra or []))

    def kinds(self, text):
        findings, _ = self.run_on(text)
        return [(f.kind, f.line) for f in findings]

    def test_a_report_that_names_things_as_the_spec_does_passes(self):
        findings, summary = self.run_on(GOOD)
        self.assertEqual([str(f) for f in findings], [])
        self.assertIn("0 code(s) shown as names, 0 internal(s)", summary)

    def test_a_code_in_running_text_fails_and_names_the_readable_name(self):
        findings, _ = self.run_on("## 4. Screens\n\nUsers open ORDENTD to enter an order.\n")
        self.assertEqual(len(findings), 1)
        self.assertIn('"Order entry"', str(findings[0]))
        self.assertIn("report.md:3", str(findings[0]))

    def test_an_attribute_code_counts_alone_and_dotted(self):
        self.assertEqual(len(self.kinds("Search by CUSNO.\n\nOr by CUSTMAST.CUSNO.\n")), 2)

    def test_a_dotted_token_counts_the_named_part(self):
        self.assertEqual(len(self.kinds("Kept in CUSTMAST.ADDR1 for now.\n")), 1)

    def test_a_code_in_a_name_column_fails_but_not_in_a_code_column(self):
        table = "| Entity | Source |\n|---|---|\n| CUSTMAST | CUSTMAST |\n"
        self.assertEqual(self.kinds(table), [("code_as_name", 3)])

    def test_a_cell_that_is_only_a_code_span_names_the_row_by_its_code(self):
        table = "| Entity | Description |\n|---|---|\n| `CUSTMAST` | Who buys |\n"
        self.assertEqual(self.kinds(table), [("code_as_name", 3)])

    def test_a_heading_that_is_only_a_code_span_fails(self):
        self.assertEqual(self.kinds("### `ORDENTD`\n\nThe Order entry screen.\n"), [("code_as_name", 1)])

    def test_a_bracket_that_is_not_a_citation_still_fails(self):
        self.assertEqual(len(self.kinds("The screen (see ORDENTD for detail).\n")), 1)

    def test_the_traceability_appendix_ends_at_the_next_appendix(self):
        text = "## A. Traceability\n\nORDENTD\n\n## B. Loading real data\n\nLoad CUSTMAST first.\n"
        self.assertEqual(self.kinds(text), [("code_as_name", 7)])

    def test_a_diagram_label_and_an_unlabelled_id_count_but_a_labelled_id_does_not(self):
        text = '```mermaid\nflowchart TB\n  CUSTMAST["CUSTMAST"] --> ORDHDR\n  ORDENTD["Order entry"] --> CUSTMAST\n```\n'
        self.assertEqual(self.kinds(text), [("code_as_name", 3), ("code_as_name", 3)])

    def test_a_citation_may_hold_codes_the_map_skips_or_lacks(self):
        self.assertEqual(self.kinds("The Customer master (CUSTMAST, STATUS, AUDITLOG) holds customers.\n"), [])
        self.assertEqual(len(self.kinds("The Customer master (see CUSTMAST, STATUS) holds customers.\n")), 1)

    def test_internals_fail_inside_a_fence_and_a_diagram(self):
        text = "```text\nORDER NO len 8 (indicator *IN03)\n```\n\n```mermaid\nflowchart TB\n  A[\"F3 (indicator *IN03)\"]\n```\n"
        self.assertEqual(sorted(self.kinds(text)), [("internal", 2), ("internal", 2), ("internal", 7)])

    def test_er_attributes_class_declarations_and_messages_are_drawn(self):
        er = '```mermaid\nerDiagram\n  CUSTMAST["Customer master"] {\n    string CUSNO\n  }\n```\n'
        self.assertEqual(self.kinds(er), [("code_as_name", 4)])
        cls = '```mermaid\nclassDiagram\n  class ORDENTD\n  class CUSTMAST["Customer master"]\n```\n'
        self.assertEqual(self.kinds(cls), [("code_as_name", 3)])
        seq = '```mermaid\nsequenceDiagram\n  participant A as Clerk\n  A->>B: open ORDENTD\n```\n'
        self.assertEqual(self.kinds(seq), [("code_as_name", 4)])

    def test_a_table_without_outer_pipes_is_a_table(self):
        self.assertEqual(self.kinds("Entity | Source\n--- | ---\nCustomer master | CUSTMAST\n"), [])
        self.assertEqual(self.kinds("Entity | Description\n---|---\n`CUSTMAST` | Who buys\n"), [("code_as_name", 3)])

    def test_a_code_span_in_a_built_or_description_cell_is_not_a_legacy_name(self):
        table = "| Req | Built as | Description |\n|---|---|---|\n| REQ-1 | `CUSTMAST` | kept as `ORDENTD` |\n"
        self.assertEqual(self.kinds(table), [])

    def test_underscore_emphasis_does_not_hide_a_code(self):
        self.assertEqual(len(self.kinds("The __CUSTMAST__ and _ORDENTD_ files.\n")), 2)
        self.assertEqual(len(self.kinds("Kept in __ACCT_CURR__.\n")), 1)

    def test_a_declaration_record_fails_in_any_cell_and_in_a_code_span(self):
        table = "| Attribute | Size |\n|---|---|\n| Order date | `length=7; decimals=0` |\n"
        self.assertEqual(self.kinds(table), [("internal", 3)])

    def test_a_corrupt_manifest_is_a_fail_line_not_a_traceback(self):
        domain = self.tmp / "domains" / "orders"
        domain.mkdir(parents=True)
        (domain / "manifest.json").write_text("{not json", encoding="utf-8")
        findings, _ = self.run_on(GOOD)
        self.assertEqual([f.kind for f in findings], ["input"])
        self.assertIn("orders", str(findings[0]))
        self.assertEqual(_quiet_main([str(self.tmp), str(self.tmp / "report.md")]), 1)

    def test_a_missing_document_is_a_fail_line_not_a_traceback(self):
        missing = self.tmp / "no-such-report.md"
        findings, _ = check_readable_names.check(self.tmp, [missing])
        self.assertEqual([str(f) for f in findings], ["{} does not exist".format(missing)])
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            self.assertEqual(check_readable_names.main([str(self.tmp), str(missing)]), 1)
        self.assertIn("FAIL {} does not exist".format(missing), out.getvalue())

    def with_names(self, names):
        (self.tmp / "manifest.json").write_text(json.dumps({"readable_names": names}), encoding="utf-8")

    def test_a_code_two_tables_share_lists_every_name_never_one_guess(self):
        self.with_names({"CUSTMAST.NAME1": "Customer name", "SHIPTO.NAME1": "Ship-to name"})
        findings, _ = self.run_on("The ship-to NAME1 is printed.\n")
        self.assertEqual(len(findings), 1)
        self.assertNotIn("calls it", str(findings[0]))
        self.assertIn('"Customer name" (CUSTMAST) or "Ship-to name" (SHIPTO)', str(findings[0]))

    def test_a_readable_name_that_holds_its_own_code_is_not_the_code(self):
        self.with_names({"CODEX": "CODEX report"})
        self.assertEqual(self.kinds("The CODEX report tracks exports.\n"), [])
        self.assertEqual(len(self.kinds("Open CODEX to see exports.\n")), 1)

    def test_a_code_in_a_url_a_path_or_a_file_name_is_a_reference(self):
        text = (
            "See https://example.test/docs/CUSTMAST.pdf, src/CUSTMAST.rpg, ORDENTD.dds "
            "and ![shot](files/CUSTMAST-report.png) in files/CUSTMAST-report.png.\n"
        )
        self.assertEqual(self.kinds(text), [])

    def test_the_data_model_legacy_name_columns_show_the_readable_name(self):
        table = "| Legacy name | New entity |\n|---|---|\n| CUSTMAST | Customer |\n| Customer master (CUSTMAST) | Customer |\n"
        self.assertEqual(self.kinds(table), [("code_as_name", 3)])
        fields = "| Legacy form | Legacy field | New attribute |\n|---|---|---|\n| Customer master | `CUSNO` | Number |\n"
        self.assertEqual(self.kinds(fields), [("code_as_name", 3)])

    def test_json_output_lists_input_errors(self):
        missing = self.tmp / "nope.md"
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            self.assertEqual(check_readable_names.main([str(self.tmp), str(missing), "--json"]), 1)
        self.assertEqual(json.loads(out.getvalue())["input_errors"], ["{} does not exist".format(missing)])

    def test_a_folder_without_a_manifest_fails_rather_than_passing(self):
        empty = self.tmp / "nothing-here"
        empty.mkdir()
        report = self.tmp / "report.md"
        report.write_text(GOOD, encoding="utf-8")
        findings, _ = check_readable_names.check(empty, [report])
        self.assertEqual([f.kind for f in findings], ["input"])
        self.assertEqual(_quiet_main([str(empty), str(report)]), 1)

    def test_a_class_member_cites_its_code_after_its_name(self):
        text = "```mermaid\nclassDiagram\n  class Customer {\n    +Text Customer number [CUSNO]\n    +Text CUSNO\n  }\n```\n"
        self.assertEqual(self.kinds(text), [("code_as_name", 5)])

    def test_a_qualified_code_column_header_still_counts_as_a_code_column(self):
        table = "| Req | Spec text (verbatim) | Built as |\n|---|---|---|\n| REQ-1 | ORDENTD enters orders | Order entry |\n"
        self.assertEqual(self.kinds(table), [])

    def test_plain_words_acronyms_and_names_equal_to_their_code_never_count(self):
        self.assertEqual(self.kinds("Contact, PDF and STATUS are shown.\n"), [])

    def test_extraction_internals_fail_anywhere(self):
        text = (
            "## A. Traceability\n\nF3 exits (indicator *IN03) (key declared, label conventional)\n\n"
            "| Attribute | Notes |\n|---|---|\n| Customer number | ORDER NO, len 8, ref ORDREF |\n"
            "| Order date | length=7; decimals=0 |\n"
        )
        kinds = sorted(k for k, _ in self.kinds(text))
        self.assertEqual(kinds, ["internal"] * 5)

    def test_domain_manifests_add_their_names(self):
        (self.tmp / "manifest.json").write_text(json.dumps({"source": "notes"}), encoding="utf-8")
        domain = self.tmp / "domains" / "orders"
        domain.mkdir(parents=True)
        (domain / "manifest.json").write_text(json.dumps({"readable_names": {"ORDENTD": "Order entry"}}))
        findings, _ = self.run_on("Open ORDENTD.\n")
        self.assertEqual(len(findings), 1)

    def test_a_manifest_without_readable_names_skips(self):
        (self.tmp / "manifest.json").write_text(json.dumps({"source": "notes"}), encoding="utf-8")
        findings, summary = self.run_on("Open ORDENTD.\n")
        self.assertIsNone(findings)
        self.assertIn("no readable_names", summary)
        self.assertEqual(_quiet_main([str(self.tmp), str(self.tmp / "report.md")]), 0)

    def test_every_document_passed_is_read(self):
        brief = self.tmp / "brief.md"
        brief.write_text("Users open ORDENTD.\n", encoding="utf-8")
        findings, _ = self.run_on(GOOD, [brief])
        self.assertEqual([f.file for f in findings], ["brief.md"])

    def test_main_exits_one_on_a_finding_and_zero_when_clean(self):
        self.run_on("Open ORDENTD.\n")
        self.assertEqual(_quiet_main([str(self.tmp / "manifest.json"), str(self.tmp / "report.md")]), 1)
        self.run_on(GOOD)
        self.assertEqual(_quiet_main([str(self.tmp), str(self.tmp / "report.md")]), 0)


if __name__ == "__main__":
    unittest.main()
