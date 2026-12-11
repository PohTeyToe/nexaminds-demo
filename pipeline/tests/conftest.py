"""Pipeline tests read the outputs of the last `python run.py` and call the
pipeline's functions directly. run.py runs them at the end of every build.

On a clean checkout (CI) there is no download cache, so the original CSV is
extracted from the pinned StatCan zip in data/sources/, after checking its
sha256 against retrieval.json."""
import json
import sys
from pathlib import Path

import pytest

PIPELINE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PIPELINE))

from figcheck import paths, sources  # noqa: E402


@pytest.fixture(scope="session", autouse=True)
def original_csv():
    """The original 20100056.csv, extracted from the pinned zip (the same code the
    build uses), after checking the zip's sha256 against retrieval.json."""
    expected = json.loads((paths.SOURCES / "retrieval.json").read_text("utf-8"))["statcan_20100056_zip"]["sha256"]
    return sources.ensure_extracted(expected)


def _load(rel: str):
    return json.loads((paths.DATA / rel).read_text("utf-8"))


@pytest.fixture(scope="session")
def out():
    """Every JSON output, by file name."""
    names = ["statcan_subset.json", "delta_commit.json", "trusted_figures.json", "revision.json",
             "mock_workbook.json", "reconciliation.json", "test_results.json", "contract_docs.json",
             "headline.json", "ai/profile_mapping_verdicts.json", "ai/proposed_tests_verdicts.json",
             "ai/extraction_verdicts.json"]
    return {n: _load(n) for n in names}


@pytest.fixture(scope="session")
def table():
    from figcheck import delta_store
    return delta_store.read().sort_values("csv_line").reset_index(drop=True)
