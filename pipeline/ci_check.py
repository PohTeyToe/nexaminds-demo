"""CI check on a clean checkout: re-run the generated data tests on the committed
Delta table, the mock workbook and the seeded faults, and require the outcomes to
equal the committed data/test_results.json exactly. The trusted table must pass
all of them. Exit 0 only if both hold.

    python ci_check.py
"""
import json
import sys

from figcheck import ai_checks, contract, paths


def main() -> int:
    committed = json.loads((paths.DATA / "test_results.json").read_text("utf-8"))
    fresh = contract.run_tests(paths.GENERATED / "test_data_contract.py")
    summary = ai_checks.summarize_results(fresh)
    problems = []
    if summary["trusted"]["failed"] or summary["trusted"]["skipped"]:
        problems.append(f"trusted table: {summary['trusted']}")
    if fresh["results"] != committed["results"]:
        diff = [f"{t}[{d}]" for t, r in fresh["results"].items() for d, v in r.items()
                if committed["results"].get(t, {}).get(d) != v]
        problems.append(f"outcomes differ from data/test_results.json: {', '.join(diff[:10])}")
    print(f"{summary['tests']} generated tests; trusted {summary['trusted']}; "
          f"workbook fails {len(summary['workbook_failed_tests'])} tests; "
          f"seeded faults caught {summary['mutants_caught']} of {summary['mutants_total']}")
    print("(pytest's failures above are on the workbook and the seeded faults: they are the catches)")
    for p in problems:
        print("PROBLEM:", p)
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
