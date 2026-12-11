# Review log

## Round 1 (2026-12-11)

Three reads of the first build: a code read of the pipeline and tools, a read as a hiring manager, and a browser pass at desktop and phone size. Every finding below was fixed. None was dismissed.

### Data correctness

- **A1. Table 1 matched "% change" columns by date prefix.** `daily_refs.level_columns()` now keeps only columns whose unit row says "millions of dollars". Test: `test_table1_cites_level_columns_only`.
- **A2. July 2026 counted as first published, though the October release flags it r.** Only a p column counts. July now returns `first_published: null` with the reason ("the 2026-10-23 release already flags July 2026 r"). Tests: `test_only_the_p_column_counts_as_first_published` and a vitest case.
- **A3. Months were called "final" with no evidence.** The CSV's status column is blank for every row we keep, so status now comes from the Table 1 flags in the pinned release: p is provisional, r is revised, anything else is "subject to revision". Nothing is called final. The contract's allowed values, the MCP output schema, the page and the README all changed with it. Test: `test_release_status_comes_from_the_source_flags`.
- **A4. A refresh could pair a new zip hash with old extracted CSVs.** `sources.ensure_extracted()` writes the zip's sha256 next to the extracted files and re-extracts when it differs. It also refuses a zip whose hash doesn't match `retrieval.json`. The pinned zip in `data/sources/` is what CI extracts. The Delta store also writes a new version when the rows change under the same source hash, which it missed before. Tests: `test_extract_follows_the_zip` and an extra case in the Delta versioning test.
- **A5. The integer rule passed non-numeric text.** `required`, `integer` and `min_value` now fail text that isn't a number on numeric columns. Test: `test_non_numeric_text_fails_the_numeric_rules`.

### Hiring-manager read

- **B1. explain_difference missed real-world causes.** It now tries the first-published value (and says it was revised since, and by how much), The Daily's rounded figures at their printed precision ("good to $50.0 million either way"), and nearby months. Pipeline and vitest tests cover each. The first screen has one line: "Pasted the pre-revision number? The tool says it was revised and by how much."
- **B2. The first screen was busy.** The gap card is one line. Formulas and vector ids moved into the trace. $81.0B and $75.3B appear once, the posting's ask once, the stack limit once. One muted line maps the same steps to a Databricks/Azure setup as work to do, not work done.
- **B3. Claude's score counted what the prompt handed it.** The contract in the prompt says e-commerce is inside the total, so the double-count catch is marked guided and not scored. Grain and keys are marked "given in the contract; not scored". New headline: 5 of 9 wrong cells found on its own, 4 missed, 0 false alarms, sheet units 3 of 3, and 8 of 8 double-count cells flagged (guided). Test: `test_claude_is_scored_only_on_what_the_prompt_did_not_give`.
- **B4. No retail framing.** One line in section 3 names the retail versions: 4-4-5 fiscal periods against calendar months, and gross against net of returns.
- **B5. Too long.** Long tables, SQL, YAML and the session turns sit in collapsed sections. Section 6 opens with the stat row and the one miss. Visible words went from about 4,200 to 1,997.
- **B6. test_one_row_per_grain flagged correct cells without saying why.** The note now says Canada!B5, B7, B9 and B10 are right: column D also claims total retail sales for the same months, so each pair collides.
- **B7. Small fixes.** "plus 2" became "less 2" of rounding. Section 6's stat row has space above it. The sticky header is solid. Profile's right column on desktop now holds "Where it was wrong" next to the cell list.

### Browser pass

- **C1.** On phone, picking a cell scrolls the trace into view.
- **C2.** A fresh load of `/#revision` (or any section) lands on that section after the first render.
- **C3.** Tool errors read "The tool didn't answer (status N). Try again."
- **C4.** Value is required and must be a number. An empty or text value shows "Enter the value as a number in CAD thousands, for example 80993895." and makes no call.
- **C5.** All 13 caught cells are listed (found, missed, guided), and the counts agree with each other and with `headline.json`.
- **C6.** The Canada grid reflows at phone width with D10 in view. Wider grids show a scroll shadow.
- **C7.** "Start here" sits on the first phone screen, and the red workbook row is itself a button into the trace.
- **C8.** Long code blocks wrap and cap their height.
- **C9.** The Daily citations list only sentences that print the number. Unadjusted figures say The Daily prints none. August e-commerce says it was first printed only as "$5.6 billion".
- **C10.** "billions" plurals fixed. Accepted rows are no longer tinted red. The chip row no longer looks like filters. Citations have readable labels and bigger tap targets. The revision ledger stacks on phone. The Daily quote moved to the top of the trace.
- **C11.** The page already took the endpoint from its own address. Run locally, it now shows the deployed URL first and notes the local one. GitHub links kept.

### Found along the way

- The reconciler briefly picked The Daily's rounded figure as the trusted value. It now takes the trusted value only from the table itself. A new test caught it.
- The Daily sentence and headline box printing the same rounded figure produced duplicate causes. Deduplicated in SQL and in TypeScript.
- The MCP text said "First published: First published ...". Fixed.
- The recorded Claude session was re-run with a fourth question (the pre-revision August figure). 4 questions, 7 tool calls.

### Checks after the fixes

Pipeline tests 29 passed. Site tests 54 passed. `ci_check.py`: trusted table 40 of 40, workbook fails 7 tests, seeded faults caught 16 of 17, outcomes equal the committed results. Build clean. Clicked through at 1440x900 and 390x844 in a real browser: first screen, red row to trace, Canada!D10, profile, revision, tests, the try-it form (empty, text and 74567000 for 2026-08), and fresh loads of `/#revision`, `/#tests` and `/#reconcile`. No console errors.
