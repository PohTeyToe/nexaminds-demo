"""Run the three Claude steps through the Claude Code CLI (non-interactive) and
save each output verbatim with its prompt, model and date.

Only runs with `python run.py --ai`. The normal run reuses the saved outputs,
so the page never depends on a live model call. The CLI runs from an empty
temp folder with no tools and no MCP servers, so the only input it sees is the
prompt below."""
from __future__ import annotations

import json
import re
import subprocess
import tempfile
from datetime import datetime, timezone

import yaml
from openpyxl import load_workbook

from . import paths

MODEL = "claude-sonnet-5-5"
PROMPTS = paths.PIPELINE / "prompts"


def contract_without_checks() -> str:
    c = yaml.safe_load(paths.CONTRACT.read_text("utf-8"))
    c.pop("checks", None)
    return yaml.safe_dump(c, sort_keys=False, allow_unicode=True, width=120)


def workbook_dump(xlsx) -> str:
    """Every non-empty cell, formulas as written. The MOCK banner (row 1) and
    the Mock column are left out so Claude is not told errors were planted."""
    wb = load_workbook(xlsx)
    out = []
    for ws in wb.worksheets:
        out.append(f"--- sheet {ws.title} ---")
        mock_cols = {c.column_letter for c in ws[4] if c.value == "Mock"}
        for row in ws.iter_rows(min_row=2):
            cells = [f"{c.coordinate}={c.value!r}" for c in row
                     if c.value is not None and c.column_letter not in mock_cols]
            if cells:
                out.append(" | ".join(cells))
    return "\n".join(out)


def _fill(template: str, **parts: str) -> str:
    for k, v in parts.items():
        template = template.replace("{" + k + "}", v)
    return template


def build_prompts() -> dict[str, dict]:
    contract = contract_without_checks()
    import pandas as pd
    wb_csv = pd.read_csv(paths.DATA / "workbook_as_declared.csv").drop(columns=["mock"]).to_csv(index=False)
    rel = {d: (paths.SOURCES / f"{r['slug']}.txt").read_text("utf-8") for d, r in paths.RELEASES.items()}
    return {
        "profile_mapping": {
            "inputs": ["pipeline/contract/retail_sales.yaml (checks section removed)",
                       "data/mock_workbook.xlsx (cell dump without the MOCK banner and Mock column)"],
            "prompt": _fill((PROMPTS / "profile_mapping.md").read_text("utf-8"),
                            contract=contract, workbook=workbook_dump(paths.DATA / "mock_workbook.xlsx")),
        },
        "proposed_tests": {
            "inputs": ["pipeline/contract/retail_sales.yaml (checks section removed)",
                       "data/workbook_as_declared.csv (figure_id, contract columns; mock column removed)"],
            "prompt": _fill((PROMPTS / "propose_tests.md").read_text("utf-8"), contract=contract, sample=wb_csv),
        },
        "extraction": {
            "inputs": [f"data/sources/{r['slug']}.txt" for r in paths.RELEASES.values()],
            "prompt": _fill((PROMPTS / "extract_daily.md").read_text("utf-8"),
                            release_1=rel["2026-11-20"], release_2=rel["2026-10-23"]),
        },
    }


def _cli_version() -> str:
    return subprocess.run(["claude", "--version"], capture_output=True, text=True, check=True).stdout.strip()


def parse_json(text: str) -> dict:
    t = text.strip()
    fence = re.search(r"```(?:json)?\s*(.*?)```", t, re.S)
    if fence:
        t = fence.group(1)
    start, end = t.find("{"), t.rfind("}")
    return json.loads(t[start:end + 1])


def call_claude(prompt: str) -> dict:
    cmd = ["claude", "-p", "--model", MODEL, "--output-format", "json", "--tools", "",
           "--strict-mcp-config", "--no-session-persistence"]
    with tempfile.TemporaryDirectory(prefix="figcheck-ai-") as cwd:
        p = subprocess.run(cmd, input=prompt, capture_output=True, text=True, encoding="utf-8",
                           cwd=cwd, timeout=900)
    if p.returncode != 0:
        raise RuntimeError(f"claude CLI exited {p.returncode}: {p.stderr[-500:]}")
    env = json.loads(p.stdout)
    if env.get("is_error"):
        raise RuntimeError(f"claude CLI error: {env.get('result', '')[:500]}")
    return env


def run_step(name: str, spec: dict) -> dict:
    started = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    env = call_claude(spec["prompt"])
    raw = env["result"]
    record = {
        "step": name,
        "model_requested": MODEL,
        "models_reported_by_cli": sorted(env.get("modelUsage", {}).keys()),
        "cli": f"Claude Code CLI {_cli_version()}",
        "cli_command": "claude -p --model " + MODEL + " --output-format json --tools \"\" --strict-mcp-config --no-session-persistence  (prompt on stdin, run from an empty temp folder)",
        "run_utc": started,
        "duration_ms": env.get("duration_ms"),
        "inputs": spec["inputs"],
        "prompt": spec["prompt"],
        "raw_output": raw,
        "parsed": parse_json(raw),
    }
    (paths.AI / f"{name}.json").write_text(json.dumps(record, indent=2, ensure_ascii=False) + "\n", "utf-8")
    return record


def run_all(steps=("profile_mapping", "proposed_tests", "extraction")) -> dict:
    specs = build_prompts()
    return {s: run_step(s, specs[s]) for s in steps}


def load_saved(name: str) -> dict:
    return json.loads((paths.AI / f"{name}.json").read_text("utf-8"))
