# Figure Check

An independent retail demo by Abdallah Safi for the AI-Native Data Engineer role at Nexaminds.

[Visit the demo](https://nexaminds-demo.vercel.app) · [Read the pipeline notes](pipeline/README.md) · [Inspect the data](data/SOURCES.md)

## Why the mock report is $5.7B too high

The opening conveyor follows online orders into a mock Canadian retail report. September sales reach $81.0B because the sheet adds $5.7B in online sales to a $75.3B total that already includes them. The checker traces the mistake to the series selection. Switch to Last month to see a stale Quebec figure, or EverestLabs to see where the idea for the tools came from.

[Nexaminds’ case study](https://nexaminds.ai/blog/building-a-claude-integrated-mcp-server-for-industrial-operations) describes how Claude answers operators’ questions with specialized tools. EverestLabs’ systems define the metrics and calculate the answers. Nexaminds reports about 60% less time to get answers for common operational questions at EverestLabs. The bars illustrate that published ratio. This demo measures no plant performance.

The question about lost material, the weekly change in bottle and can volume, and the upstream cause come from [the public Navigator example](https://everestlabs.ai/products/navigator). The illustration and paraphrased answer are a walkthrough. This app has no plant connection or customer data. Neither company commissioned it.

## Try it

- Pick a mistake, change one of the five stages, or type over the result. The checker only receives the final value and its claimed place, month, metric, adjustment and unit. It tests possible explanations against the source. Try stacking errors to see an unresolved result.
- Enter your own figure. A bare number uses the published scale, CAD thousands for retail. A dollar sign, CAD or “dollars” alone means individual dollars. You can specify thousands, millions or billions. Both forms and the MCP checker convert the amount before applying the absolute limit of 1,000,000,000,000 published units. They reject incompatible units and only explore alternative scales for bare numbers. The browser compares against the pinned table and sends the retail figure and label to this site’s read-only MCP server. Only the series ID and period count go to Statistics Canada’s Web Data Service. The separate live series form accepts a public vector ID. An unavailable or inconsistent response cannot confirm a live match.
- Select a workbook cell to inspect the Delta rows, DuckDB query, CSV lines and published text where available. In Evidence, compare Claude’s profile with the checks, page through the extractions, switch release dates and inspect each seeded fault.
- Review the recorded conversation, send either tool a new request or connect a client. Identical requests share one call within a page session. The call log keeps the latest 30 calls.

## Real, mock and recorded

The pinned source is [Statistics Canada table 20-10-0056-01](data/statcan_subset.csv), with 990 rows for January 2024 through September 2026. The Daily releases of [October 23](https://www150.statcan.gc.ca/n1/daily-quotidien/261023/dq261023a-eng.htm) and [November 20](https://www150.statcan.gc.ca/n1/daily-quotidien/261120/dq261120a-eng.htm) document published figures and revisions. The pinned release is November 20, 2026. No month is final.

The workbook is a mock. Four planted problems affect 17 of 30 cells. The scenarios also include a real first-print revision and combinations of simulated errors. Claude Code ran offline during preparation. Saved prompts, replies and verdicts live in [data/ai](data/ai). No model runs during a visit.

The prompt disclosed the rule against adding online sales twice. The score excludes those eight cells. Claude found five of the remaining nine with no false alarms. Reconciliation caught all four misses, including the old Quebec figure. The separate generated data tests caught 16 of 17 seeded faults. A small digit swap slipped through their tolerance.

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

Live calls read the bundled November 20, 2026 snapshot. The read-only tools are `get_retail_figure` and `explain_difference`. There is no SQL tool. The first returns the metric, definition, release status and source. The second compares the claim to each candidate using exact decimal arithmetic. For example, pass `"$75,311,406,000"` or `75311406` for the same September total. Exact matches outrank rounding and tolerance fits. Ties and alternative explanations stay visible. The interface checks that the server identified the same claim, source row and conclusion before reporting agreement.

For a standalone process, `npm run mcp` uses port 5001. For a deployed client, use the site’s HTTPS origin followed by `/mcp`. The recorded session can be regenerated with `npm run record-session` using a configured Claude Code account.

## Attribution

Adapted from Statistics Canada, Table 20-10-0056-01 Monthly retail trade sales by province and territory, data for 2024-01 to 2026-09 as released 2026-11-20. This does not constitute an endorsement by Statistics Canada of this product.

[Statistics Canada Open Licence](https://www.statcan.gc.ca/en/reference/licence)
