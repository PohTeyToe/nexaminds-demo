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

## Round 2 (2026-12-11)

Findings judged by the lead from a Codex read, a hiring-manager read and a browser pass. All fixed; one item kept out of Claude's score, with the reason below.

### Tool logic

- **D1. explain_difference with a tolerance gave false answers.** Hits were ranked by chip before difference, so a near "match" beat an exact cause, and the rounded-figure sentence never checked the printed precision. Now a cause that fits exactly always wins. Only when none does is the tolerance used, and the answer starts "Not an exact match", names how far off it is and counts the other causes inside the same tolerance. A figure The Daily printed counts within a tolerance only inside half its last digit. The output has a new `exact` field. The three repros, run against the served endpoint:
  - 75,340,101, Canada, tolerance 50,000: was "match"; now definition difference, "This is the unadjusted figure".
  - 74,567,000, 2026-08, tolerance 200,000: was "The Daily's rounded figure"; now timing difference, first published 2026-10-23, revised since by +$147.5 million.
  - 75,000,000, tolerance 1,000,000: was "agrees at $75.3 billion precision"; now "Not an exact match: it is $311.4 million from Statistics Canada's figure ... 3 other causes are also inside that tolerance".
  Tests: one vitest case per repro, plus a rounded print within its half unit.
- **D2. Extraction ignored units.** 75.3 with its unit changed to percent passed. The check now requires the unit to fit the measure and the number to appear in the sentence written in that unit ("$75.3 billion", "0.8%"). All 85 saved extractions still pass the text checks. Test: `test_extraction_check_validates_the_unit_with_the_number`.
- **D3. MCP details.** CORS now advertises `POST, OPTIONS`, matching the 405 on GET. `initialize` says `tools.listChanged: false`. An empty month means the documented default, 2026-09. Postal codes work everywhere a geography does ("ON", "QC", "BC"). "2026-13" says it is not a real month. Tests in both vitest files.

### Page

- **D4.** On a phone, every tap on a cell brings the trace up, including the first tap on the already selected `Summary!B5`.
- **D5.** Trace citations printed before a revision carry the same note the tool gives ("Printed before a revision: $74.6 billion then, $74.7 billion at that precision in the 2026-11-20 table."). The pipeline writes the note once into `printed_figures.json` and the traces; the tool reads it from there, and a vitest case checks every trace note equals the tool's. A note shared by the sentence and the headline box shows once. The trace leads with a citation that still agrees, when there is one.
- **D6.** The August revision is +$147.5 million everywhere (74,714,475 minus 74,567,000 thousand): ledger, headline.json, tool text, README, SOURCES. Claude's recorded answer ("about $147 million") stays verbatim.
- **D7.** Extraction tally: 20 revised since, plus 2 "differ, likely revised (no first-release table to confirm)", instead of 22 revised.
- **D8.** The try-it form strips separators before checking, so "," and ", ," are refused instead of sent as zero.
- **D9.** Claude's time convention ("earlier months as final") is graded wrong: earlier months are subject to revision. **Not added to the score**, because the contract in its prompt said "final for older months" (our error, fixed in round 1), so this item was given to it like grain and keys, which are also unscored. Score unchanged: 5 of 9 wrong cells found, 4 missed, 0 false alarms, 3 of 3 checkable sheets. Test extended.
- **D10.** The guided double-count count left the score row (it stays in the cell list as "Guided ... flagged"). "Sheet units right" reads "checkable sheets, unit right".
- **D11.** Dates no longer go stale after 2026-12-18: "as of the 2026-11-20 release; next release scheduled 2026-12-18" and "the 2026-11-20 table" replace "today's table" and "will be revised on 2026-12-18" in the page, the tool text, the server instructions, the extraction reasons, headline.json, README and SOURCES. The recorded session keeps its original wording.
- **D12.** The first screen's pre-revision line became the retail translation, as something to add: fiscal 4-4-5 periods and sales gross of returns. Section 3 says the same and that this build does not have them yet. "Nexaminds didn't ask for this" left the first screen; the footer says "Nexaminds did not ask for it and is not involved."
- **D13.** The Databricks and Azure line adds, as a plan, a SQL warehouse with read-only grants for the MCP tools and Delta Sharing for another tenant. Still one line.
- **D14.** Plain sentences: the kept Claude test reason ("Kept: no contract rule catches this seeded fault, and it does: Canada e-commerce September 2026 with two digits swapped ..."), the trace's cause ("It equals total plus e-commerce, both seasonally adjusted, to the thousand."), the candidates table ("Cause tried"), the engine ("DuckDB over the Delta table, read through deltalake and Arrow"), and the revision ledger ("74,714 million (exact: 74,714,475 thousand)").
- **D15.** Collapsible headers are at least 24px tall. The step nav fades the edge that has more steps and marks the current section.

### Numbers that changed

- Revision display: +$147 million to +$147.5 million.
- Extraction tally: "22 revised since" to 20 revised since plus 2 differ, likely revised.
- Claude's score row: drops "8 of 8 double-count cells (guided)"; the rest is unchanged.
- Pipeline tests 29 to 31; site tests 54 to 63.

### Checks after the fixes

Pipeline tests 31 passed. Site tests 63 passed. `ci_check.py`: trusted table 40 of 40, workbook fails 7 tests, seeded faults caught 16 of 17, outcomes equal the committed results. Build clean. Served with `vite preview` and clicked at 1440x900 and 390x844: first tap on `Summary!B5` on a phone (trace scrolled to the top), `Canada!B9` citations and notes, profile time row, extraction tally, revision ledger, kept test, the nav at section 6, and the form with ",", ", ,", 74,567,000 for 2026-08 and an empty month. The three tolerance repros by curl. No console errors. Screenshots: `_review_screenshots/fix-r2-*.png`.
