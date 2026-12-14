You are writing automated data tests for a retail sales dataset described by the contract below. Tests will run in DuckDB against two tables:

- `dataset`: the data under test. It has the contract columns, but a dataset loaded from a spreadsheet may lack the source columns (vector, coordinate, status, release_status, csv_line). It may also have an extra `figure_id` column.
- `trusted`: the official Statistics Canada table with every contract column, already validated.

Each test is one DuckDB SQL query that returns the FAILING rows of `dataset` (zero rows means the test passes). Propose 6 to 10 tests that would catch real problems in business-user spreadsheets built from this table: wrong definitions, mixed seasonal adjustment, wrong units, stale or missing months, duplicates, bad labels. Mix tests that need only `dataset` with tests that compare to `trusted`. Do not use exact-equality comparisons that would flag the trusted table against itself.

Return ONLY one JSON object, no prose before or after:

{
  "tests": [
    {"name": "snake_case_name", "description": "one sentence: what it catches and why it matters", "catches": "the kind of error", "sql": "SELECT ... FROM dataset ..."}
  ]
}

=== CONTRACT (YAML; columns, grain, units and time) ===
{contract}

=== A SAMPLE OF `dataset` AS LOADED FROM A WORKBOOK (CSV) ===
{sample}
