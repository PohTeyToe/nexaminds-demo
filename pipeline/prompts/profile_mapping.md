You are profiling an unfamiliar spreadsheet that a business user sent in, and proposing how it maps onto a data contract. You only have the workbook dump and the contract below; you cannot see the source system. Be specific and say where you are unsure.

Tasks:
1. Profile the workbook: for each sheet, what each column holds, its type, example values, and anything odd. State the grain you infer, the keys, the units and the time convention (what the month means, whether the latest month may be provisional).
2. Propose a mapping from each workbook column (per sheet) to the contract. One mapping line per sheet column that holds figures. For each line give the contract coordinate the values belong to, the multiplier that converts the values to the contract unit (CAD thousands), whether the column should be loaded at all, and any cells you think are wrong or suspicious, with the reason.

Return ONLY one JSON object, no prose before or after, with exactly this shape:

{
  "profile": {
    "sheets": [
      {"sheet": "...", "what_it_holds": "...", "columns": [{"column": "B", "header": "...", "type": "...", "examples": ["..."], "notes": "..."}]}
    ],
    "grain_columns": ["contract column names that together identify one row"],
    "keys": ["contract column names forming the primary key"],
    "unit_by_sheet": {"<sheet>": "thousands | dollars | ratio | unknown"},
    "ref_date_by_sheet": {"<sheet>": "where the month comes from, e.g. 'row label in column A' or a fixed YYYY-MM"},
    "time_convention": "...",
    "observations": ["..."]
  },
  "mapping": [
    {
      "id": "M1",
      "sheet": "...",
      "column": "B",
      "header": "...",
      "load": true,
      "target": {
        "geo": "a contract geo value, or 'row label'",
        "sales": "Total retail sales | Retail e-commerce sales | null if not loaded",
        "adjustment": "Seasonally adjusted | Unadjusted",
        "ref_date": "'row label' or a fixed YYYY-MM",
        "multiplier_to_thousands": 1
      },
      "rationale": "...",
      "suspect_cells": [{"cell": "B6", "issue": "definition | adjustment | unit | timing | other", "note": "..."}]
    }
  ]
}

Use contract column names and contract allowed values exactly. Cell references are like "B6" (the sheet is given by the line). If a column is derived from other columns and should not be loaded, set "load": false and say why.

=== CONTRACT (YAML) ===
{contract}

=== WORKBOOK DUMP (every non-empty cell; formulas shown as written) ===
{workbook}
