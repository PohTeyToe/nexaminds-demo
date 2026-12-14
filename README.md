# Figure Check

An independent retail demo by Abdallah Safi for the AI-Native Data Engineer role at Nexaminds.

[Visit the demo](https://nexaminds-demo.vercel.app) · [Read the pipeline notes](pipeline/README.md) · [Inspect the data](data/SOURCES.md)

## Claude missed Quebec’s $137.9M error. Code caught it.

In a [recorded review of a mock workbook](data/ai/profile_mapping_verdicts.json), Claude found five of the nine errors its prompt left undisclosed. The [reconciliation results](data/reconciliation.json) show all 17 wrong cells, including those four misses and eight double counts the prompt warned about. This comparison measures one review of this workbook.

On load the scanner stops at **4 · Period**. The mock sheet's Quebec cell for September 2026 contains August's 16,293,287 instead of 16,431,182. Both figures are in CAD thousands. The $137,895,000 shortfall was one of the four errors Claude missed.

Click **2 · Series** for a different result. Adding 5,682,489 in e-commerce to the Canadian total of 75,311,406 counts online sales twice and turns $75.3B into $81.0B. The [recorded prompt](data/ai/profile_mapping.json) explained that online sales were included. Claude caught this one with that hint.

Type over the report or change the place or month. Entering `16,293,287` with Canada selected still identifies Quebec's August row. For unexplained amounts the checker shows the dollar gap and its percentage of the official figure.

## Why the EverestLabs switch is here

[Nexaminds’ case study](https://nexaminds.ai/blog/building-a-claude-integrated-mcp-server-for-industrial-operations) describes how Claude answers operators’ questions with specialized tools. The retail demo applies that design with two read-only tools. Code calculates the answers. Nexaminds reports about 60% less time to get answers for common operational questions at EverestLabs. The bars illustrate that published ratio. This demo measures no plant performance.

The question about lost material, the weekly change in bottle and can volume, and the upstream cause come from [the public Navigator example](https://everestlabs.ai/products/navigator). The illustration and paraphrased answer are a walkthrough. This app has no plant connection or customer data. Neither company commissioned it.

## Try it

- Click any of the five stations to change the report. **Edit stages** lets you combine errors. **Show calculations** opens the evidence. The checker receives just the amount and its claimed place, month, metric, adjustment and unit.
- In **Your number**, enter a figure with a unit or use the series scale. For retail, `75 311 406` means CAD thousands. A dollar sign, C$, CAD or “dollars” alone means single dollars. You can specify thousands, millions or billions. Both forms and MCP reject incompatible units and values beyond ±1,000,000,000,000 published units after conversion.
- Try `C$75.3B` for Canada in September 2026. It agrees at the precision written. The extra digit in `$75.30B` makes that a **rounded publication** result, $11,406,000 below the table. For Newfoundland and Labrador, `1.10B` agrees because the $4,173,000 difference falls within the $5,000,000 allowed by the last written digit. The printed figure never widens or narrows that range. Only the exact table value gets an exact match.
- The browser checks the pinned data and sends the retail claim to the site’s MCP server. Only the vector ID and period count go to Statistics Canada. **Other live series** uses the same retail evidence when the live table, vector, calendar, units, period and value agree with the snapshot. For a revision or another series, it checks the live observations alone.
- Select a workbook cell to inspect the Delta rows, DuckDB query, CSV lines and published text where available. In Evidence, compare Claude’s profile with the checks, page through the extractions, switch release dates and inspect each seeded fault.
- Review the recorded conversation, send either tool a new request or connect a client. Identical requests share one call within a page session. The call log keeps the latest 30 calls.

## Real, mock and recorded

The pinned source is [Statistics Canada table 20-10-0056-01](data/statcan_subset.csv), with 990 rows for January 2024 through September 2026. The Daily releases of [October 23](https://www150.statcan.gc.ca/n1/daily-quotidien/261023/dq261023a-eng.htm) and [November 20](https://www150.statcan.gc.ca/n1/daily-quotidien/261120/dq261120a-eng.htm) document published figures and revisions. The pinned release is November 20, 2026. No month is final.

The workbook is a mock. Four planted problems affect 17 of 30 cells. The scenarios also include a real first-print revision and combinations of simulated errors. Claude Code ran offline during preparation. Saved prompts, replies and verdicts live in [data/ai](data/ai). No model runs during a visit.

Claude raised no false alarms in the recorded review. The separate generated data tests caught 16 of 17 seeded faults. A small digit swap slipped through their tolerance.

## Build and test

Use Node 24. The committed data is sufficient for the site and endpoint.

```sh
npm ci
npm test
npm run typecheck
npm run build
npm run preview
```

Open http://localhost:5000. Use `npm run dev` for development. Both Vite modes mount the same MCP handler as Vercel. The deployment uses Vite’s static `dist/` output and one existing function at `api/mcp.ts` with the `/mcp` rewrite. It needs no keys.

After building, run `npx playwright install chromium` once and `npm run test:browser` to test the evidence links on desktop and phone.

For the pipeline, use Python 3.11 with pandas, DuckDB and the open-source deltalake package. It runs locally without Databricks, Spark, Unity Catalog, Delta Sharing or Azure.

```sh
cd pipeline
python3.11 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python ci_check.py
python -m pytest tests -q
```

The first command after installation compares the generated test run with the saved results. Expected failures on deliberately damaged inputs are detections. The trusted data must pass every generated test. Run `python run.py` only to rebuild the artifacts from cached inputs.

## Connect a client

```sh
claude mcp add --transport http figure-check http://localhost:5000/mcp
```

Live calls read the bundled November 20, 2026 snapshot. The read-only tools are `get_retail_figure` and `explain_difference`. There is no SQL tool. The first returns the metric, definition, release status and source. The second compares the claim to each candidate using exact decimal arithmetic. For example, pass `"$75,311,406,000"` or `75311406` for the same September total. Send the amount as a string to preserve trailing zeros and long decimals. The response returns `claimed.value`, signed `difference_thousands` and each candidate’s absolute `difference` as decimal strings. A copy of a rounded release outside the input’s own precision returns `chip: "rounded publication"` and `fit: "published only"`. Ties and alternative explanations stay visible. The interface checks that the server identified the same claim, source row and conclusion before reporting agreement.

For a standalone process, `npm run mcp` uses port 5001. For a deployed client, use the site’s HTTPS origin followed by `/mcp`. The recorded session can be regenerated with `npm run record-session` using a configured Claude Code account.

## Attribution

Adapted from Statistics Canada, Table 20-10-0056-01 Monthly retail trade sales by province and territory, data for 2024-01 to 2026-09 as released 2026-11-20. This does not constitute an endorsement by Statistics Canada of this product.

[Statistics Canada Open Licence](https://www.statcan.gc.ca/en/reference/licence)
