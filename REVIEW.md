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

## Round 3 (2026-12-11): redesign of the cause engine

Browser QA and the hiring-manager read said ship. Codex said fix. The code behind `explain_difference` and `get_retail_figure` had now produced bugs in three straight rounds (round 2: tolerance ranking, rounded-figure precision; round 3: rounding read as a revision, a decimal difference shown as "$0.0 million", inputs in millions or billions not recognised). So it was redesigned instead of patched.

### Round 3 findings

- **E1. Rounding called a revision.** Northwest Territories August, first published at 86 million and now 86,119 thousand, was "revised since by +0.1 million". A 119 thousand gap is inside the half million the first value is rounded to.
- **E2. Differences formatted as $0.** 75,311,406.1 against 75,311,406 said "$0.0 million"; it is $100.
- **E3. The rounded August headline gave a different revision.** 74,600,000 for 2026-08 said +$114.5 million (against 74,600,000). "$74.6 billion" is The Daily's rounding of its own Table 1 value, 74,567 million, so the revision is +$147.5 million, as everywhere else.
- **E4. 75.3 and 75311**, the September figure as The Daily prints it in billions and millions, came back unexplained.
- **E5. Codex: numeric checks passed inf and "Infinity"** (`checks.py`).
- **E6. Codex: `run.py --refresh` downloaded StatCan's mutable latest zip, still attributed it to the 2026-11-20 release, and overwrote outputs before validation could fail.**
- **E7. Codex: the desktop trace kept its scroll position** when another cell was picked.
- **E8. QA and hiring manager:** the August revision table hid its revision column at 390px; the trace's "What the code tried" table wrapped one word per line on a phone; Canada!C9 said "Printed before a revision" while the extraction section said "likely revised"; "$" missing in "+147.5 million"; the trace's "Claims" fields in a different order per cell; Back on desktop landed mid-scroll; the "For a retailer's own books..." paragraph on the first screen; "our contract"; the section 4 label; the first-screen badge; the tool's next-release note; the localhost line.

### The redesign

One candidate table and one rule, the same in `lib/causes.ts` + `lib/retail.ts` (the tools) and `pipeline/figcheck/reconcile.py` (the DuckDB reconciliation).

- **Candidate:** a cause, its chip, the value it would give in exact thousands, the precision that value is known to, how it reads the quoted number (as thousands, dollars, millions or billions) and its source (a CSV line or The Daily). The table holds Statistics Canada's figure, the other adjustment, total plus e-commerce (both adjustments), months up to 3 either way, every figure The Daily printed for the coordinate, and the number read as dollars, millions or billions.
- **Precision:** 0 for a table value. A number read as millions or billions is good to half its last typed digit (75.3 read as billions: $50.0 million). A printed figure: half its last digit for the one value a release gives that we know no better (a revised first-published Table 1 cell, 74,567 million: $0.5 million; August e-commerce, printed only as "$5.6 billion": $50.0 million); 0 for a print the table or a finer print in the same release pins down, so it explains only an exact copy of itself. Without that, any typo within half a million of a Table 1 cell would have been called a match: Ontario's 28,717,773 against "28,718 million" is the case, and it stays unexplained.
- **Rule:** a candidate fits when |number - candidate| <= its precision + the caller's tolerance. An exact fit (precision 0, difference 0) beats a fit within precision, which beats a fit that needs the tolerance; then the smallest difference wins; candidates at the same difference are ties and are reported. Ties of the same figure printed twice (Northwest Territories' 86 million in both releases) are listed but do not make the answer "not settled".
- **Revisions:** `daily_refs.annotate` decides once, for the page, the reconciliation and the tools. A release's value for a figure is its most precise print. A revision is claimed only when the table differs from that value by more than its half unit; otherwise it is "the same within rounding". It writes each print's hypothesis, chip, precision, revision, citation note and explaining sentence into `printed_figures.json`; the tools read them from there.
- **Output:** `explain_difference` now returns `fit`, `precision_thousands`, `caveat`, `ties` and `also_fit`, every candidate with its precision, source and fit, and the sentence states the precision. `get_retail_figure`'s `first_published` has `revised` and a nullable `revision_millions`. Differences are said exactly (`moneyDiff` / `money_diff`): "$100", "$4,000", "$147.5 million (147,475 thousand)", never "$0" for a real difference.

**Deleted:** the chip-priority ranking (`PRIORITY` in both languages), `classify`, the separate exact and near passes, `toleranceSentence`, `plainSentence`'s printed branches, `moneyShort` and `moneyHalf`, `revision_note` and `with_today`, the `exact` output field (replaced by `fit`), `all_matching_hypotheses` (replaced by `fit` and `ties`), the duplicated `money` in `retail.ts`, and the page's own "< 0.5 means within rounding" test in the revision table (it now reads `revised` from the pipeline).

### Proof

- One case per cause in both languages (12 in pytest, 16 in vitest), including the unit readings and two typos that must stay unexplained.
- For all 29 workbook level cells, vitest checks the tool builds the same candidate table as the SQL (cause, chip, value, precision, reading, source, difference, fit) and reaches the same chip, cause, fit and ties.
- Property tests: every one of the 990 table values matches itself exactly; on 400 random draws every candidate fits if and only if its difference is within its precision plus the tolerance; no sentence over 300 random near-misses shows $0; `moneyDiff`/`money_diff` never return $0 for a non-zero amount. pytest checks the rule's tiers and ties directly and the fit/precision property over a sample of rows.
- Repros, all also run by curl against the served `/mcp`:
  - 75,340,101, tolerance 50,000: the unadjusted figure, exact.
  - 74,567,000 for 2026-08, tolerance 200,000: first published, within precision, revised +$147.5 million (74,714,475 minus 74,567,000 thousand), give or take $0.5 million.
  - 75,000,000, tolerance 1,000,000: "Not an exact match", the nearest cause inside the tolerance (the August figure, $285.5 million off) and "5 other causes are also inside that tolerance, so it does not settle the cause". Round 2 named Statistics Canada's figure here only because of chip priority; the round-3 rule ranks by difference.
  - Northwest Territories August: "the same within rounding in the 2026-11-20 table (86,119 thousand)".
  - 75,311,406.1: "Differs from Statistics Canada by $100".
  - 74,600,000 for 2026-08: "The Daily's rounding of 74,567 million in the same release. Revised since by +$147.5 million".
  - 75.3 and 75311: the trusted figure written in billions and millions, with the precision in the caveat and the sentence.

### Reconciliation chips and numbers

All 30 workbook chips and causes are unchanged under the new rule (13 match, 12 definition difference, 1 timing difference, 4 unit error, 0 unexplained); every one is an exact fit. No headline number changed. Wording that changed with the facts:

- Canada!C9 (August e-commerce): "$5.6 billion" stands for $5.55 to $5.65 billion and the table has 5,692,241 thousand, so rounding alone proves the revision. The trace note now gives it (+$92.2 million, give or take $50.0 million), and the extraction tally's "2 differ, likely revised" became "2 revised, shown by rounding" (the level and the 1.1% change, which the table puts at 1.29%). I did not use the suggested "2 likely revised": the check proves them.
- The revision-by-province table says "same within rounding" from the pipeline's `revised` flag (only Northwest Territories).

### Other fixes

- E5: one `_number` helper turns non-finite values into NaN for every numeric rule. Tests for "inf", "Infinity", "-inf", "nan" and float('inf').
- E6: `--refresh` refuses a zip whose sha256 differs from the pinned one and changes nothing; `--accept-new-release YYYY-MM-DD` takes it only when that release is the latest one added to the pipeline, and records the new hash, retrieval time and release date. The build runs in a staging copy of `data/` and publishes changed files only after the trusted-table tests, The Daily checks and the pipeline tests pass. SOURCES and both READMEs say so. 28 tests.
- E7 and E8: the trace resets to its top on every new cell; the revision table and the candidates table stack into labelled blocks on a phone; the Claims line uses one field order; Back and Forward land at the section top; the retail paragraph left the first screen (it stays in section 3); "my contract", "my error"; the badge reads "PRELIMINARY (p)", and section 5's prose says preliminary too; the tool note says "next release scheduled 2026-12-18, which is expected to revise it"; the localhost line shows only on localhost or 127.0.0.1; "+$147.5 million" everywhere.
- The recorded Claude session was re-run against the final tool (same four questions, same model, recorded 2026-12-11 14:45 UTC; 4 turns, 7 tool calls). Its answers are verbatim, so its rounding ("about $147 million", "about $138 million") stays as said.

### Dismissed

- Renaming the tools' `release_status` value "provisional" to "preliminary". The badge and the page prose now use Statistics Canada's word; the status value is part of the contract, the generated tests and the MCP schema, and changing it is a separate change with no reader-facing gain beyond what the page now says.

### Checks after the fixes

Pipeline tests 75 passed (31 before: 16 new for the rule, 28 for refresh and numeric checks). Site tests 83 passed (63 before). `ci_check.py`: trusted table 40 of 40, workbook fails 7 tests, seeded faults caught 16 of 17, outcomes equal the committed results. Fresh build. Served with `vite preview` and clicked at 1440x900 and 390x844: first screen (badge, no retail paragraph), Canada!C9 trace (scroll reset from 400 to 0 on select, revision note, Claims order, candidates with "Known to"), extraction tally, the revision section and the province table at phone width (Northwest Territories "same within rounding", revision column in view), the try-it form with 75.3 and with 74600000 for 2026-08, and Back from #tests landing at the top of #revision. Every repro above by curl against the served `/mcp`. No console errors. Screenshots: `_review_screenshots/fix-r3-*.png`.

## Round 4 (2026-12-11): exact decimal arithmetic

A Codex read of the round 3 engine. The rule stayed; the bugs were all in number handling. Both languages compared floats, inferred a number's decimals with a float tolerance and rounded differences to 6 places before comparing. The root fix: every comparison and difference is now done in exact decimals, in `lib/exact.ts` (BigInt, a count of 10^-scale units) and `pipeline/figcheck/exact.py` (`decimal.Decimal` in a context that raises instead of rounding). A number is read from its digits as written: a JS number in its shortest round-trip form, the same digits Python's `repr` and JSON print; a string keeps trailing zeros, so the MCP tool and the page's form now accept the value as a string too. Rounding happens only for display.

Each finding was reproduced by a failing test before the fix (in both languages; F5's TypeScript side already passed, the Python side failed).

- **F1. Precision inflated (blocker).** 75311.00001 for Canada total SA September was read as 0 decimals, so as millions it was good to 500 thousand and called a match. Decimals now come from the digits: 5, so 0.005 thousand, and it misses by 405.99 thousand: unexplained. "75311.000" sent as a string is good to 0.5 thousand and misses by 406.
- **F2. Rounding before comparing.** 75311406.0000001 said "Matches Statistics Canada exactly" with a nonzero difference. It is now unexplained, difference 0.0000001 thousand. A 0.0078125 difference against a 0.007812 tolerance no longer fits in Python (it rounded to 0.007812) and fits against 0.0078125 in TypeScript (it rounded to 0.007813). The property tests in both languages now work out the raw difference themselves (BigInt in vitest, `Fraction` in pytest) from the digits written, over offsets down to 0.0000001, and require fit if and only if raw difference <= precision + tolerance.
- **F3. "$0" for a real difference.** 75311406.000004 said "Differs by $0". `moneyDiff` / `money_diff` work on exact dollars: "less than $0.01" under a cent, otherwise the exact amount ("$7.8125", "$100").
- **F4. Precision said with the level formatter.** 75311.406 said "good to $0.0 million"; 75.3114 said "$0.1 million". New `moneyPrecision` / `money_precision`: "$500", "$50,000", and "$0.5 million" / "$50.0 million" where the level format is exact. Used for every precision in the caveats, sentences, first-published notes and The Daily annotations.
- **F5. Python sentences kept old assumptions.** Claiming the unadjusted September coordinate with 75311406 described the adjustment backwards, and a share 7.5e-10 off was said to match exactly while its fit was "within tolerance". There is now one sentence function per language (`sentence` in `lib/causes.ts` and `reconcile.py`) built from the claim, the fit and the cause only, with the same branches and words. `tests/parity_cases.json` holds 28 cases (every cause, the round 2 to 4 repros, both tolerance edges); vitest requires `explain_difference` and pytest requires the reconciler to give exactly its chip, cause, fit, ties and sentence. The 29 workbook-cell parity checks now compare sentences too.
- **F6. A build overwrote the generated tests before validation.** `use_data_dir()` left `GENERATED` alone, so `pipeline/generated/test_data_contract.py` was written in place even by a build that then failed (reproduced on the old code). `paths.use_dirs(data, generated)` replaces it; `run.py` stages both under `cache/staging/`, points the pipeline-tests subprocess at both (`FIGCHECK_DATA`, `FIGCHECK_GENERATED`) and copies back only after the build passes. Tests: a failed, refused or crashed build leaves both untouched; a passing build publishes the generated file; staging and the subprocess env point at the copies.

### Design calls

- The SQL now lists the candidates (value and precision) and plain code reads the quoted number in each candidate's unit and takes the difference exactly. The SQL used to do that in DOUBLE.
- A share candidate is the double a sheet computes for e / t, compared as written with the workbook's value. Against the exact ratio, `Summary!B6` (a Python float) is about 7e-18 off and would have needed a tolerance; against the double it is an exact copy. So the reconciler's 1e-9 ratio tolerance ("a ratio carries float rounding") is gone, and a tolerance in thousands is never applied to a share.
- The unexplained sentence printed double parentheses for big gaps ("by $75.2 billion (75,236,094.99999 thousand) (75,311.00001 against ...)"). It now reads "Differs from Statistics Canada by $100: 75,311,406.1 against 75,311,406 thousand. No known cause fits; ask the sheet's owner where it came from."

**Deleted:** both float `decimals()` loops, the `toFixed(6)` / `round(..., 6 or 9)` difference rounding, the reconciler's `TOLERANCE` table, the SQL `reading` CTE and its DOUBLE difference column, `plain_sentence` and `reconcile.money`, the separate `sentence` / `unexplained` / `moneyLong` in `retail.ts` (one shared `sentence` in `causes.ts` now), the float `grouped` in both languages, and `paths.use_data_dir`.

### Numbers that changed

None of the 30 chips, causes, fits or ties, and no headline number. Changed: the workbook sentences now use the one wording both languages share ("this number adds it a second time", "but it claims to be seasonally adjusted", "under the ... label", "This number is in dollars"; 16 cells); `Summary!B6`'s difference is stored unrounded (-0.00529375901322 instead of -0.0052937590132200035); headline.json's pipeline test count, 75 to 109.

### Checks after the fixes

Pipeline tests 109 passed (75 before). Site tests 117 passed (83 before). `ci_check.py`: trusted table 40 of 40, workbook fails 7 tests, seeded faults caught 16 of 17, outcomes equal the committed results. `run.py` rebuilt `data/` through staging. Fresh `npm run build`; served with `vite preview` and every repro above run by curl against `/mcp` (75311.00001; 75311406.0000001; 75311406.0078125 at tolerances 0.0078125 and 0.007812; 75311406.000004; 75311.406; 75.3114; 75311406 claimed unadjusted; "75311.000" as a string). The try-it form clicked at 390x844 in headless Chromium with each of those values plus "75,311,406": answers match the curl runs, trailing zeros typed in the form count, no horizontal overflow, no console errors.

## Round 5 (2026-12-11): input bounds and an exact absolute value

Codex verified round 4 and found two more inputs, both far outside anything a person types:

1. A 330-digit decimal string could return a zero difference, and 1e308 failed output validation, because exact results go back out as JSON numbers. Fixed by bounding the tool's input in `lib/server.ts`: a number must be finite and within a trillion thousand; a string must be plain digits, at most 24 characters, no exponent. A test sends both inputs and checks they are refused, and fails if the string bound is removed.
2. Python's builtin `abs()` on a Decimal rounds to 28 digits, so a value just past the tolerance read as inside it. Every exact difference now uses `Decimal.copy_abs()` (`reconcile.py`, `daily_refs.py`). A pytest reproduces the case.

Pipeline tests 110, vitest 118. No chip or headline number changed.
