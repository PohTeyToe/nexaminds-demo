# Figure Check pipeline

Builds every data file the page reads, under `../data/`. Python with pandas, DuckDB and the open-source `deltalake` package (delta-rs). No Databricks, Spark, Unity Catalog or Azure.

## Run it

One command rebuilds everything, runs the generated data tests and then the pipeline's own tests:

```
uv venv .venv --python 3.11
uv pip install --python .venv/Scripts/python.exe -r requirements.txt
.venv/Scripts/python.exe run.py
```

On Linux or macOS use `.venv/bin/python`. It prints `OK` and exits 0 when the trusted table passes every data test, every trusted figure equals The Daily, and the pipeline tests pass.

Options:

- `--refresh` downloads the Statistics Canada table and The Daily pages again. Without it the cached copies in `cache/` are reused, so the build is repeatable. The zip URL always serves StatCan's latest data, so a zip whose sha256 differs from the pinned one is refused: the run stops, names both hashes, and changes nothing.
- `--accept-new-release YYYY-MM-DD` takes that changed zip as the named release of The Daily, which must be the latest in `RELEASES` (`figcheck/paths.py`; add a new release there and move `END` in `figcheck/subset.py` first). It replaces the zip and records its sha256, retrieval time and `release_date` in `../data/sources/retrieval.json`. Implies `--refresh`.

The build runs in a copy of `../data/` and `generated/` (`cache/staging/data/` and `cache/staging/generated/`), and the pipeline tests it runs read that copy. Only when it passes are the files it added or changed copied back; a failed or refused run leaves `../data/` and `generated/` as they were.
- `--ai` re-runs the three Claude steps through the Claude Code CLI (`claude -p --model claude-sonnet-5-5`). Without it the saved outputs in `../data/ai/` are reused and checked again. The page never calls a model.

Pipeline tests alone: `.venv/Scripts/python.exe -m pytest tests` (needs one `run.py` first).

## What each step does

| Step | Code | Writes |
| --- | --- | --- |
| Download the table zip and two releases of The Daily, pin time and sha256 | `figcheck/sources.py` | `data/sources/` |
| Keep the subset (Canada, provinces, territories; total and e-commerce; both adjustments; 2024-01 to 2026-09) with the original CSV line, VECTOR and COORDINATE, and the release status from the release's own p and r flags | `figcheck/subset.py` | `data/statcan_subset.csv`, `.json` |
| Store it as a Delta table; a new version only when the rows change (source sha256 and a hash of the rows are kept in the commit) | `figcheck/delta_store.py` | `data/delta/`, `data/delta_commit.json` |
| Every figure The Daily prints, keyed to its row with its precision | `figcheck/daily_refs.py` | `data/printed_figures.json` |
| Trusted figures checked against The Daily; August first published (the column flagged p) vs the 2026-11-20 table | `figcheck/trusted.py` | `data/trusted_figures.json`, `data/revision.json` |
| Build the mock workbook with four planted errors | `figcheck/workbook.py` | `data/mock_workbook.xlsx`, `.csv`, `.json`, `data/workbook_as_declared.csv` |
| Reconcile each workbook figure with one DuckDB query; code picks the chip | `figcheck/reconcile.py` | `data/reconciliation.json` |
| Claude steps (only with `--ai`) | `figcheck/ai_steps.py`, `prompts/` | `data/ai/<step>.json` |
| Check Claude's output with plain code | `figcheck/ai_checks.py` | `data/ai/<step>_verdicts.json` |
| Contract YAML to generated tests and docs; run the tests | `contract/retail_sales.yaml`, `figcheck/contract.py`, `figcheck/checks.py`, `figcheck/datasets.py` | `generated/test_data_contract.py`, `data/test_results.json`, `data/contract_docs.json` |
| Every quoted number with its source | `figcheck/headline.py` | `data/headline.json` |

## The contract

`contract/retail_sales.yaml` is the one place grain, keys, units, time convention, allowed values, column descriptions and checks are written. `figcheck/contract.py` turns it into `generated/test_data_contract.py` (one pytest test per rule, never edited by hand) and into `data/contract_docs.json` for the docs page. Claude-proposed tests that plain code kept are appended to the same generated file.

The generated tests run on three kinds of data. The trusted Delta table must pass all of them. The mock workbook, read the way its labels claim, fails the tests that catch its planted errors. Seventeen seeded faults (the trusted table with one thing broken each, in `figcheck/datasets.py`) show what each test catches; Claude's proposed tests are judged on the same evidence. So `pytest generated/` reports failures on purpose: those are the catches.

## Not in git

`.venv/` and `cache/` (The Daily's HTML and the CSVs extracted from the zip) stay local; `.gitignore` here lists them. Everything under `../data/` is committed, including the StatCan zip (`../data/sources/20100056-eng.zip`). That zip is the one copy: only `--accept-new-release` replaces it, and the CSVs are extracted from it again whenever its sha256 changes, so a new download is never paired with old CSVs.

## CI on a clean checkout

There is no download cache in CI. `tests/conftest.py` extracts the original CSV from the pinned zip with the same function the build uses, after checking its sha256 against `../data/sources/retrieval.json`. `python ci_check.py` re-runs the generated data tests on the committed Delta table, the workbook and the seeded faults and requires the outcomes to equal `../data/test_results.json` (the trusted table must pass all of them). Then `python -m pytest tests` runs the pipeline tests. Both run in `../.github/workflows/ci.yml`.
