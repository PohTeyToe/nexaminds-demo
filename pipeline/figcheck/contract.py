"""One contract YAML -> (1) a generated pytest file of data tests and
(2) the docs JSON the page renders. Also runs the generated tests and
collects per-dataset results."""
from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest
import yaml

from . import paths

HEADER = '''"""GENERATED from contract/retail_sales.yaml by figcheck/contract.py. Do not edit;
edit the contract and run `python run.py`.

Every test runs on every dataset: `trusted` (the Delta table) must pass all of
them; `workbook_as_declared` and the `mutant_*` sets are expected to fail the
tests that catch their faults. That is the point of running them."""
import pytest

from figcheck import checks
from figcheck.datasets import load

DATASETS = {datasets!r}


@pytest.fixture(scope="module", params=DATASETS)
def ds(request):
    sets = load()
    return request.param, sets[request.param], sets["trusted"]


def _run(test, ds, fn, *args, **kwargs):
    name, df, trusted = ds
    try:
        bad = fn(df, *args, **kwargs)
    except checks.NotApplicable as e:
        pytest.skip(str(e))
    checks.record(test, name, bad)
    assert bad.empty, f"{{len(bad)}} failing rows"
'''


def load_contract(path=paths.CONTRACT) -> dict:
    return yaml.safe_load(Path(path).read_text("utf-8"))


def _resolve(contract: dict, dotted: str):
    v = contract
    for part in dotted.split("."):
        v = v[part]
    return v


def column_tests(contract: dict) -> list[dict]:
    out = []
    for col in contract["columns"]:
        n = col["name"]
        if col.get("required"):
            numeric = ", numeric=True" if col["type"] == "integer" else ""
            out.append({"test": f"test_{n}_required", "column": n, "rule": "required", "call": f'checks.required, "{n}"{numeric}'})
        if col["type"] == "integer":
            out.append({"test": f"test_{n}_is_integer", "column": n, "rule": "integer", "call": f'checks.integer, "{n}"'})
        if "allowed" in col:
            out.append({"test": f"test_{n}_allowed_values", "column": n, "rule": "allowed",
                        "call": f'checks.allowed, "{n}", {col["allowed"]!r}'})
        if "pattern" in col:
            out.append({"test": f"test_{n}_pattern", "column": n, "rule": "pattern",
                        "call": f'checks.pattern, "{n}", {col["pattern"]!r}'})
        if "min" in col:
            out.append({"test": f"test_{n}_min", "column": n, "rule": "min", "call": f'checks.min_value, "{n}", {col["min"]!r}'})
    return out


def check_tests(contract: dict) -> list[dict]:
    out = []
    for c in contract["checks"]:
        k, n = c["kind"], c["name"]
        if k == "unique":
            call = f"checks.unique, {c['columns']!r}"
        elif k == "magnitude":
            lo, hi = _resolve(contract, c["range_from"])
            call = f"checks.magnitude, {c['filter']!r}, {lo}, {hi}"
        elif k == "parts_sum_to_whole":
            call = f"checks.parts_sum_to_whole, {c['tolerance_thousands']}"
        elif k == "matches_earlier_month":
            call = f"checks.matches_earlier_month, trusted, {c['lookback_months']}"
        elif c.get("reference"):
            call = f"checks.{k}, trusted"
        else:
            call = f"checks.{k}"
        out.append({"test": f"test_{n}", "check": n, "kind": k, "reference": bool(c.get("reference")),
                    "description": c["description"], "call": call})
    return out


def claude_tests(kept: list[dict]) -> list[dict]:
    return [{"test": f"test_claude_{t['name']}", "check": t["name"], "kind": "sql", "origin": "claude",
             "description": t["description"], "sql": t["sql"], "call": f"checks.sql_failing_rows, trusted, {t['sql']!r}"}
            for t in kept]


def generate(contract: dict, datasets: list[str], kept_claude: list[dict]) -> Path:
    cols, chks, cl = column_tests(contract), check_tests(contract), claude_tests(kept_claude)
    parts = [HEADER.format(datasets=datasets)]
    for t in cols:
        parts.append(f'\n\ndef {t["test"]}(ds):\n    """Column {t["column"]}: {t["rule"]}."""\n'
                     f'    name, df, trusted = ds\n    _run("{t["test"]}", ds, {t["call"]})\n')
    for t in chks + cl:
        call = t["call"]
        parts.append(f'\n\ndef {t["test"]}(ds):\n    """{t["description"]}"""\n'
                     f'    name, df, trusted = ds\n    _run("{t["test"]}", ds, {call})\n')
    out = paths.GENERATED / "test_data_contract.py"
    out.write_text("".join(parts), "utf-8")
    return out


class _Collector:
    def __init__(self):
        self.reports = []

    def pytest_runtest_logreport(self, report):
        if report.when == "call" or (report.when == "setup" and report.outcome != "passed"):
            self.reports.append(report)


def run_tests(test_file: Path) -> dict:
    """Run the generated tests in-process; return outcomes per test per dataset."""
    from . import checks, datasets as ds_mod
    checks.reset()
    col = _Collector()
    if str(paths.PIPELINE) not in sys.path:
        sys.path.insert(0, str(paths.PIPELINE))
    for name, mod in list(sys.modules.items()):   # pick up a freshly generated file on a second run
        if getattr(mod, "__file__", None) and Path(mod.__file__).resolve() == test_file.resolve():
            del sys.modules[name]
    code = pytest.main(["-q", "--tb=no", "--no-header", "-p", "no:cacheprovider", "--import-mode=importlib", "--rootdir", str(paths.PIPELINE),
                        str(test_file)], plugins=[col])
    results: dict[str, dict] = {}
    for r in col.reports:
        test, ds = r.nodeid.split("::")[1].split("[")
        ds = ds.rstrip("]")
        outcome = r.outcome
        entry = {"outcome": outcome}
        if outcome == "skipped":
            entry["reason"] = r.longrepr[2] if isinstance(r.longrepr, tuple) else str(r.longrepr)
            entry["reason"] = entry["reason"].replace("Skipped: ", "")
        if outcome == "failed":
            bad = checks.RECORDED.get((test, ds))
            entry["failing"] = ds_mod.row_ids(bad, ds_mod.load()[ds]) if bad is not None else ["error: " + str(r.longrepr).splitlines()[-1]]
        results.setdefault(test, {})[ds] = entry
    return {"pytest_exit_code": int(code), "results": results}


def docs(contract: dict, test_file: Path, kept_claude: list[dict], results: dict) -> dict:
    res = results["results"]

    def caught(test):
        r = res.get(test, {})
        return {
            "trusted": r.get("trusted", {}).get("outcome"),
            "workbook_cells": r.get("workbook_as_declared", {}).get("failing", []),
            "mutants": sorted(k for k, v in r.items() if k.startswith("mutant_") and v["outcome"] == "failed"),
        }

    cols = []
    for c in contract["columns"]:
        tests = [t["test"] for t in column_tests(contract) if t["column"] == c["name"]]
        cols.append({**c, "tests": tests})
    return {
        "dataset": contract["dataset"], "title": contract["title"], "version": contract["version"],
        "source": contract["source"], "grain": contract["grain"], "keys": contract["keys"],
        "units": contract["units"], "time": contract["time"], "columns": cols,
        "checks": [{**{k: v for k, v in t.items() if k != "call"}, "caught": caught(t["test"])} for t in check_tests(contract)],
        "claude_tests_kept": [{**{k: v for k, v in t.items() if k != "call"}, "caught": caught(t["test"])} for t in claude_tests(kept_claude)],
        "contract_file": "pipeline/contract/retail_sales.yaml",
        "contract_yaml": paths.CONTRACT.read_text("utf-8"),
        "generated_tests_file": "pipeline/generated/test_data_contract.py",
    }
