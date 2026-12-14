Extract the headline retail figures from the two Statistics Canada releases below into structured JSON. Include every figure in the indicator boxes and every retail sales or e-commerce figure stated in the text (levels, monthly percent changes, shares, quarterly changes, the advance estimate, core retail and volume figures). Copy the source sentence exactly as written in the release.

Rules:
- One entry per number.
- `value` is a number. Changes are signed: a decrease of 0.2% is -0.2.
- `geo` is the full geography name (e.g. "Canada", "Quebec", "Northwest Territories").
- `ref_month` is YYYY-MM for the month the figure describes. For a quarter, use the last month of the quarter and say so in `notes`.
- `adjustment` is "Seasonally adjusted" or "Unadjusted" as the release states or implies; note the basis in `notes` if it is only implied.

Return ONLY one JSON object, no prose before or after:

{
  "figures": [
    {
      "release_date": "YYYY-MM-DD",
      "ref_month": "YYYY-MM",
      "geo": "...",
      "series": "total_retail_sales | retail_ecommerce_sales | core_retail_sales | retail_sales_volume | advance_estimate | other",
      "measure": "level | monthly_pct_change | quarterly_pct_change | share_of_total_pct",
      "adjustment": "Seasonally adjusted | Unadjusted",
      "value": 0.0,
      "unit": "CAD billions | percent",
      "source_location": "indicator box | text",
      "source_sentence": "exact text",
      "notes": ""
    }
  ]
}

=== RELEASE 1 ===
{release_1}

=== RELEASE 2 ===
{release_2}
