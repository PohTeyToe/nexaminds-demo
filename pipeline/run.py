"""Rebuild every data file the page needs, in order. One command:

    .venv/Scripts/python run.py            # reuse cached downloads and saved Claude outputs
    .venv/Scripts/python run.py --refresh  # download the sources again first
    .venv/Scripts/python run.py --ai       # also re-run the three Claude CLI steps
    .venv/Scripts/python run.py --accept-new-release YYYY-MM-DD  # take StatCan's changed zip as that release

The build runs in a copy of ../data and generated/ (cache/staging). Only when it
passes are the files it added or changed copied back; otherwise both are left as
they were."""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys
import xml.etree.ElementTree as ET

from figcheck import (ai_checks, ai_steps, contract, daily_refs, datasets, delta_store, headline,
                      paths, reconcile, sources, subset, trusted, workbook)


def dump(name: str, obj) -> None:
    def default(o):
        if hasattr(o, "item"):
            return o.item()
        raise TypeError(type(o))
    (paths.DATA / name).write_text(json.dumps(obj, indent=2, ensure_ascii=False, default=default) + "\n", "utf-8")


def test_env() -> dict:
    """The environment for the pipeline tests: pointed at the data and generated tests being built."""
    return {**os.environ, paths.DATA_ENV: str(paths.DATA), paths.GENERATED_ENV: str(paths.GENERATED)}


def pipeline_tests() -> dict:
    """Run tests/ (the pipeline's own tests) in a separate process and summarize."""
    xml = paths.CACHE / "pipeline_tests.xml"
    p = subprocess.run([sys.executable, "-m", "pytest", "tests", "-q", "-p", "no:cacheprovider", f"--junitxml={xml}"],
                       cwd=paths.PIPELINE, capture_output=True, text=True, env=test_env())
    cases = []
    for tc in ET.parse(xml).getroot().iter("testcase"):
        outcome = "failed" if tc.find("failure") is not None or tc.find("error") is not None else (
            "skipped" if tc.find("skipped") is not None else "passed")
        cases.append({"test": tc.get("name"), "outcome": outcome, "seconds": float(tc.get("time", 0))})
    count = {k: sum(c["outcome"] == k for c in cases) for k in ("passed", "failed", "skipped")}
    return {"command": "python -m pytest tests", "exit_code": p.returncode, "counts": count, "tests": cases}


def _hashes(root) -> dict:
    return {f.relative_to(root).as_posix(): hashlib.sha256(f.read_bytes()).hexdigest()
            for f in root.rglob("*") if f.is_file()}


def stage():
    """Copy data/ and generated/ to cache/staging/data and cache/staging/generated and
    point the pipeline at the copies. Returns the staging folder and the hash of each
    file in it before the build."""
    staging = paths.CACHE / "staging"
    if staging.exists():
        shutil.rmtree(staging)
    shutil.copytree(paths.DATA, staging / "data")
    shutil.copytree(paths.GENERATED, staging / "generated", ignore=shutil.ignore_patterns("__pycache__"))
    paths.use_dirs(staging / "data", staging / "generated")
    return staging, _hashes(staging)


def publish(staging, before: dict, dest: dict) -> list[str]:
    """Copy back each file the build added or changed: staging/data/... into dest["data"]
    and staging/generated/... into dest["generated"]. Files it did not touch are left
    alone, so an edit made meanwhile is kept."""
    changed = sorted(rel for rel, h in _hashes(staging).items()
                     if before.get(rel) != h and "__pycache__" not in rel)
    for rel in changed:
        top, rest = rel.split("/", 1)
        target = dest[top] / rest
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(staging / rel, target)
    return changed


def main(argv=None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--refresh", action="store_true", help="download the sources again")
    ap.add_argument("--accept-new-release", metavar="YYYY-MM-DD",
                    help="refresh, and accept a StatCan zip that differs from the pinned one as this release of "
                         "The Daily (must be the latest in figcheck/paths.py RELEASES); records its sha256, "
                         "retrieval time and release date in data/sources/retrieval.json")
    ap.add_argument("--ai", action="store_true", help="re-run the Claude CLI steps (costs a few model calls)")
    args = ap.parse_args(argv)
    paths.ensure_dirs()
    dest = {"data": paths.DATA, "generated": paths.GENERATED}
    staging, before = stage()
    try:
        ok = build(args)
    except sources.RefreshRefused as e:
        print(f"REFUSED: {e}")
        return 2
    finally:
        paths.use_dirs(dest["data"], dest["generated"])
    if not ok:
        print(f"PROBLEM: see trusted test results, trusted_figures.json or pipeline_test_results.json in {staging}. "
              "Nothing under data/ or generated/ was changed.")
        return 1
    changed = publish(staging, before, dest)
    shutil.rmtree(staging)
    print(f"OK: {len(changed)} files under data/ and generated/ added or changed")
    return 0


def build(args) -> bool:
    """Every step, writing into paths.DATA (the staging copy). True when the
    trusted table passes its data tests, every trusted figure equals The Daily
    and the pipeline tests pass."""
    print("1/9 sources")
    manifest = sources.fetch_all(refresh=args.refresh, accept_release=args.accept_new_release)
    releases_raw = sources.build_daily_outputs(manifest)

    print("2/9 subset and Delta table")
    releases = daily_refs.load_releases()
    flags = daily_refs.month_flags(releases[daily_refs.pinned_release(releases)])
    table = subset.load_subset(sources.csv_path(), flags)
    zipm = manifest["statcan_20100056_zip"]
    delta = delta_store.write_if_changed(table, zipm["sha256"], zipm["url"], zipm["retrieved_utc"])
    t = delta_store.read(delta["version"]).sort_values("csv_line").reset_index(drop=True)
    t.to_csv(paths.DATA / "statcan_subset.csv", index=False)
    dump("statcan_subset.json", {
        "source": {"table": "20-10-0056-01", "zip": zipm["url"], "retrieved_utc": zipm["retrieved_utc"],
                   "sha256": zipm["sha256"], "last_modified": zipm["last_modified"]},
        "filter": {"geo": subset.GEOS, "naics": subset.NAICS, "ref_date": [subset.START, subset.END]},
        "delta_version": delta["version"], "row_count": len(t),
        "columns": list(t.columns), "rows": t.to_dict("records"),
    })
    dump("delta_commit.json", delta)

    print("3/9 trusted figures, figures as printed in The Daily, revision check")
    printed = daily_refs.printed_figures(t, releases)
    dump("printed_figures.json", {
        "note": "Every figure the two releases on file print, keyed to its row in the table, with its precision and what it means today. "
                "explain_difference and the reconciliation read this list.",
        "pinned_release": daily_refs.pinned_release(releases), "figures": printed})
    trusted_figs = trusted.trusted_figures(t, releases, delta["version"])
    dump("trusted_figures.json", trusted_figs)
    revision = trusted.revision_check(t, releases, delta["version"])
    dump("revision.json", revision)

    print("4/9 mock workbook")
    wb = workbook.build(t)
    workbook.as_declared(wb["figures"]).to_csv(paths.DATA / "workbook_as_declared.csv", index=False)

    print("5/9 reconciliation")
    con = reconcile.connect(t, printed)
    recon = reconcile.run(con, wb["figures"], delta, sources.csv_path(), releases)
    dump("reconciliation.json", recon)

    if args.ai:
        print("6/9 Claude steps (CLI)")
        ai_steps.run_all()
    else:
        print("6/9 Claude steps: reusing saved outputs in data/ai")

    print("7/9 checking Claude's output with plain code")
    sets = datasets.load()
    mapping_v = ai_checks.check_mapping(ai_steps.load_saved("profile_mapping"), wb, recon, t)
    dump("ai/profile_mapping_verdicts.json", mapping_v)
    c = contract.load_contract()
    base_file = contract.generate(c, list(sets), [])
    base_results = contract.run_tests(base_file)
    tests_v = ai_checks.check_proposed_tests(ai_steps.load_saved("proposed_tests"), sets, base_results, recon)
    dump("ai/proposed_tests_verdicts.json", tests_v)
    extraction_v = ai_checks.check_extraction(ai_steps.load_saved("extraction"), t, releases)
    dump("ai/extraction_verdicts.json", extraction_v)

    print("8/9 contract: generated tests (with kept Claude tests) and docs")
    kept = [x for x in tests_v["tests"] if x["verdict"] == "kept"]
    test_file = contract.generate(c, list(sets), kept)
    results = contract.run_tests(test_file)
    results["mutants"] = datasets.mutant_descriptions()
    results["summary"] = ai_checks.summarize_results(results)
    dump("test_results.json", results)
    dump("contract_docs.json", contract.docs(c, test_file, kept, results))

    print("9/9 headline, then the pipeline's own tests")
    h = headline.build(trusted_figs, wb, recon, revision, mapping_v, tests_v, extraction_v, results, delta, manifest)
    dump("headline.json", h)
    pt = pipeline_tests()
    dump("pipeline_test_results.json", pt)
    h["tests"]["pipeline_tests"] = {"value": pt["counts"], "display": f"{pt['counts']['passed']} passed, {pt['counts']['failed']} failed",
                                    "source": "data/pipeline_test_results.json (python -m pytest tests)"}
    dump("headline.json", h)

    s = results["summary"]
    print(f"trusted: {s['trusted']}; workbook failures caught by: {', '.join(s['workbook_failed_tests'])}")
    print(f"pipeline tests: {pt['counts']}")
    return s["trusted"]["failed"] == 0 and trusted_figs["all_equal_daily"] and pt["exit_code"] == 0


if __name__ == "__main__":
    sys.exit(main())
