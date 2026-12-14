# Figure Check

A retail pipeline you can break, and a checker that finds where. Real Statistics Canada rows go through five stages (release, series, seasonal adjustment, period, units) into a report cell. Flip a stage, pick a scenario or type over the cell; the checker is given only the cell and the label it claims, tests every known cause against one rule, and names the stage. When no single known cause fits, as with most stacked errors, it says "unexplained" instead of guessing. The same checker is a live, read-only MCP server you can add to Claude Code, and the page sends each retail check to it and logs the call.

It started from one question: a business user's workbook says Canadian retail sales were $81.0 billion in September 2026, Statistics Canada says $75.3 billion. The gap is $5.7 billion, exactly September's e-commerce sales, added on top of a total that already contains them. Claude profiles the sheet and proposes a mapping, plain code decides what matches, and every number traces back to the CSV line it came from, plus the sentence in The Daily where a release prints it.

## The page

- **The pipeline** (first screen). Each stage reads the real rows it points at from the bundled table (`lib/lab.ts`). The checker is `explainDifference` in `lib/retail.ts`, the code behind the MCP tool, run in the browser. It receives `checkArgs()`: the value and the claimed geography, series, adjustment and month. The tests hold it to naming each single planted stage from that alone, for several provinces and months (`tests/lab.test.ts`). A planted error that changes nothing at the precision written is reported as a match: Northwest Territories' first print agrees with today's table within rounding.
- **Check a number you have.** Type a figure the way people write it ("$75.3 billion", "75311.4 million", "75,311,406") and what it claims to be. A unit word sets a tolerance of half its last digit. The page then fetches the same vector from Statistics Canada's Web Data Service, from your browser, and says whether it still matches the pinned table or has been revised since. A second tab takes any StatCan vector id (for example `v41690973`, the CPI) and checks a number against its live values with the same rule (`lib/statcan.ts`): the value, up to 3 periods either side, and, for series in thousands or more, the number written in another unit. When two causes fit equally well, or the digits you wrote leave room for more than one, it says the cause is not settled.
- **For agents.** The install line for Claude Code and Cursor with a copy button, a log of the real MCP calls the page made, a form to call either tool, and a recorded Claude Code session.
- **The workbook, Claude's profile and extraction, the August revision, tests and contract**: the reconciliation the demo was first built around, lower on the page.

Built by Abdallah Safi for an application to Nexaminds (AI-Native Data Engineer). Nexaminds did not ask for it and is not involved.

## Why

The posting asks for:

- "ensuring data reconciles with trusted figures and differences in definitions or timing are identified early"
- to "investigate undocumented assumptions"
- to "profile unfamiliar data sources, propose schema mappings, generate automated tests, and maintain living documentation"
- to "extract structured data from documents ... including validating the results"
- "traceability from consumption back to the original source"
- "tools for AI agents"

Each step of the page answers one of those lines: profile and mapping, reconcile, extraction check, the August revision, tests and contract, and an MCP endpoint for agents.

## What is real and what is mock

- **Real:** Statistics Canada table 20-10-0056-01 (monthly retail trade sales by province and territory), kept as a 990-row subset from 2024-01 to 2026-09, and two releases of The Daily (2026-11-20 for September, 2026-10-23 for August). Retrieved 2026-12-11; URLs, times and sha256 hashes are in `data/sources/retrieval.json`.
- **Mock:** the business user's workbook (`data/mock_workbook.*`). It is built from the real table and then broken on purpose with four kinds of error: e-commerce added to the total, seasonally adjusted and unadjusted months mixed, one sheet in dollars instead of thousands, and one province with a stale month. Every record has `mock: true` and the page labels it mock. `data/SOURCES.md` lists every planted error.
- **Claude's output:** `claude-sonnet-5-5` through the Claude Code CLI, run beforehand on 2026-12-11. Saved verbatim with its prompts in `data/ai/`. The page shows it with the checks plain code ran on it. It is scored only on what its prompt did not give away: the contract in the prompt says e-commerce is inside the total and must never be added to it, so its catch of the double count (8 cells) is shown as guided and not scored. Of the other 9 wrong cells it found 5 (the dollars sheet and May's total) and missed 4 (July's total, both unadjusted e-commerce cells and Quebec's stale value), with no false alarms and one wrong conclusion. It read the unit of all 3 checkable sheets right (the Summary sheet holds only formulas). Its time convention calls months before August final, which is wrong (they are subject to revision); the contract in its prompt said the same at the time, my error since fixed, so that item is shown as wrong but not scored. The site never calls a model.
- **Recorded MCP session:** `data/ai/mcp-session.json` is a real Claude Code CLI session (same model, 2026-12-11) answering four business-user questions through this repo's MCP tools, including a pasted first-published August figure.

## What it runs on

- Python 3.11 with pandas, DuckDB and the open-source `deltalake` package (delta-rs), on a PC. The table is stored as a Delta table (`data/delta/`, version 0).
- A static TypeScript and React site (Vite), meant for Vercel. The checker runs in the browser on the bundled table; the only network calls are to this site's `/mcp` and to Statistics Canada's Web Data Service.
- One read-only serverless MCP endpoint at `/mcp` (`api/mcp.ts`), which reads the bundled JSON and needs no secrets.

It does not use Databricks, Spark, Unity Catalog, Delta Sharing or Azure.

## Run it

Node 24 and Python 3.11.

### The site

```
npm install
npm run dev          # http://localhost:5000, with /mcp served too
```

To serve the production build the way reviewers see it:

```
npm run build
npx vite preview --port 5000      # dist/ on http://localhost:5000, /mcp included
```

### The MCP endpoint

Both `npm run dev` and `npx vite preview` mount the same handler Vercel runs at `/mcp`. To run it on its own (no Vercel login needed):

```
npm run mcp                       # http://localhost:5001/mcp (set PORT to change it)
```

A browser GET on `/mcp` returns a short note. MCP clients use POST (Streamable HTTP, stateless). Try it with curl:

```
curl -s -X POST http://localhost:5001/mcp \
  -H "Content-Type: application/json" -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"explain_difference","arguments":{"value":80993895,"geo":"Canada","sales":"total"}}}'
```

Two tools, both read-only, no SQL from callers:

`geo` takes a full name, The Daily's abbreviation ("Que.") or a postal code ("QC"). An empty `month` means the default, 2026-09.

- `get_retail_figure(geo, sales, adjustment?, month?)` returns the value in CAD thousands with its unit, definition, seasonal adjustment, release status, quality code, vector, coordinate, CSV line, Delta version, the first-published value when it was revised (or a note on why it is not on file), and only the sentences or Table 1 cells in The Daily that print that number (or a note saying none does). The output schema makes those fields required.
- `explain_difference(value, geo, sales, adjustment?, month?, tolerance_thousands?)` builds the same candidate table as the reconciliation and applies one rule. Each candidate is a cause, the value it would give in exact thousands, and the precision that value is known to: 0 for a table value, half the last digit for a figure The Daily printed or a number written in millions or billions. The causes: Statistics Canada's figure, the other adjustment, e-commerce added to the total, an earlier or later month, every figure The Daily printed for it (a rounded headline such as 74,600,000 for "$74.6 billion", or a first-published value revised since), and the number written in dollars, millions (75311) or billions (75.3) where thousands were declared. A cause fits when the number is within its precision plus the caller's tolerance. Every comparison and difference is done in exact decimals (BigInt in TypeScript, `decimal.Decimal` in Python), and a number's precision comes from the decimals it is written with: 75311.406 read as millions is good to $500, 75311.00001 to $5. Send the value as a string ("75311.000") to keep trailing zeros. Numbers are rounded only for display, and a real difference is never shown as $0 (under a cent it reads "less than $0.01"). An exact fit beats a fit within precision, which beats one that needs the tolerance; then the smallest difference wins, and ties are reported. The answer has a chip, the fit, a precision caveat and one plain sentence. A revision is claimed only when the first-published value and the table differ by more than the first value's half unit. `explain_difference(74567000, Canada, total, month 2026-08)` and `explain_difference(74600000, ...)` both say August was first published at 74,567 million on 2026-10-23 and revised since by +$147.5 million (74,714,475 minus 74,567,000 thousand), give or take $0.5 million. Northwest Territories, first published at 86 million and now 86,119 thousand, is the same within rounding.

Release status comes from the flags the release prints on its Table 1 columns: the latest month is provisional (p, which Statistics Canada calls preliminary), the month before is revised (r), and earlier months carry no flag and are "subject to revision". No month is called final: The Daily says seasonally adjusted data remain subject to revision.

### Connect it to Claude

Claude Code:

```
claude mcp add --transport http figure-check http://localhost:5001/mcp
```

Use the deployed URL (`https://<your-deployment>/mcp`) instead of localhost once it is on Vercel. Any client that takes a JSON config:

```json
{ "mcpServers": { "figure-check": { "type": "http", "url": "http://localhost:5001/mcp" } } }
```

In Claude.ai or Claude Desktop, add the deployed URL as a custom connector.

To record the Claude session again (uses your own Claude Code login; nothing about it is saved):

```
npm run record-session            # writes data/ai/mcp-session.json
```

### The pipeline

```
cd pipeline
uv venv .venv --python 3.11
uv pip install --python .venv/Scripts/python.exe -r requirements.txt
.venv/Scripts/python.exe run.py
```

On Linux or macOS use `.venv/bin/python`. `run.py` rebuilds everything under `data/` from cached downloads and the saved Claude outputs, runs the generated data tests and the pipeline's own tests, and prints `OK`. Outputs and the generated data tests are built in a staging copy and written to `data/` and `pipeline/generated/` only after the pipeline's tests pass. `--refresh` downloads the sources again and refuses a CSV zip whose sha256 differs from the pinned one; `--accept-new-release YYYY-MM-DD` takes a changed zip once that release is added to the pipeline, and records the new hash and release date. `--ai` re-runs the Claude steps. Details: `pipeline/README.md`.

## Tests

- `npm test` (vitest, 149 tests): the pipeline on the first screen (each single planted stage is named from the cell alone, stacked errors with no combined cause come back unexplained, blocked options settle back), the figure parser and the any-vector check (ties, daily series), plus the tool logic and data loading, including a check that `explain_difference` builds the same candidate table (cause, value, precision, source, difference, fit) and reaches the same answer and sentence as the DuckDB reconciliation for all 29 level figures in the workbook, the 28 cases in `tests/parity_cases.json` (the pipeline tests hold the reconciler to the same words), one case per cause, property tests (every one of the 990 table values matches itself exactly; a cause fits if and only if its raw difference, worked out in the test from the digits written, is within its precision plus the tolerance; no sentence shows $0 for a real difference), the review repros, and the MCP endpoint over HTTP.
- `python ci_check.py` in `pipeline/`: re-runs the 40 generated data tests on the committed Delta table, the workbook and the 17 seeded faults, and requires the outcomes to equal `data/test_results.json`. The trusted table must pass all 40.
- `python -m pytest tests` in `pipeline/`: the pipeline's own 110 tests, including the same rule over the SQL candidate table, the parity cases, the refresh refusing an unpinned CSV, and numeric checks refusing infinities.

GitHub Actions (`.github/workflows/ci.yml`) runs all three and the build on every push. It needs no network data: the source zip is pinned in `data/sources/20100056-eng.zip`, the same file a local build reads, and checked against its sha256 before use.

## Layout

```
api/mcp.ts               Vercel function: the MCP endpoint
lib/retail.ts            domain logic behind the tools (reads data/*.json)
lib/server.ts            the MCP server and its two tools
lib/lab.ts               the pipeline on the first screen
lib/statcan.ts           live calls to Statistics Canada's Web Data Service, and the any-vector check
lib/parse.ts             reads "$75.3 billion" and the like
lib/http.ts              runs the handler under plain Node (local runner, tests, Vite)
scripts/serve-mcp.ts     local runner for /mcp
scripts/record-session.ts  records a Claude Code CLI session against the tools
src/                     the page (mcpClient.ts calls /mcp and keeps the log)
tests/                   vitest
pipeline/                Python pipeline, contract, generated tests
data/                    everything the page and the tools read
```

## Data sources and licence

- Statistics Canada, Table 20-10-0056-01, Monthly retail trade sales by province and territory: https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=2010005601
- The Daily, 2026-11-20, Retail trade, September 2026: https://www150.statcan.gc.ca/n1/daily-quotidien/261120/dq261120a-eng.htm
- The Daily, 2026-10-23, Retail trade, August 2026: https://www150.statcan.gc.ca/n1/daily-quotidien/261023/dq261023a-eng.htm

Adapted from Statistics Canada, Table 20-10-0056-01 Monthly retail trade sales by province and territory, data for 2024-01 to 2026-09 as released 2026-11-20. This does not constitute an endorsement by Statistics Canada of this product.

Used under the Statistics Canada Open Licence: https://www.statcan.gc.ca/en/reference/licence . Release status is as of the 2026-11-20 release, which this repo is pinned to; next release scheduled 2026-12-18.
