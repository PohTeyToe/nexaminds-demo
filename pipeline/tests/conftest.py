"""Pipeline tests read the outputs of the last `python run.py` and call the
pipeline's functions directly. run.py runs them at the end of every build.

On a clean checkout (CI) there is no download cache, so the original CSV is
extracted from the pinned copy of the StatCan zip in data/sources/, after
checking its sha256 against retrieval.json."""
import hashlib
import json
import sys
import zipfile
from pathlib import Path

import pytest

PIPELINE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PIPELINE))

from figcheck import paths, sources  # noqa: E402

PINNED_ZIP = paths.SOURCES / "20100056-eng.zip"


def pinned_zip_sha256() -> str:
    return hashlib.sha256(PINNED_ZIP.read_bytes()).hexdigest()


@pytest.fixture(scope="session", autouse=True)
def original_csv():
    """The original 20100056.csv, from the download cache or the pinned zip."""
    csv = sources.csv_path()
    if not csv.exists():
        expected = json.loads((paths.SOURCES / "retrieval.json").read_text("utf-8"))["statcan_20100056_zip"]["sha256"]
        assert pinned_zip_sha256() == expected, "pinned zip differs from the one the data was built from"
        csv.parent.mkdir(parents=True, exist_ok=True)
        with zipfile.ZipFile(PINNED_ZIP) as z:
            z.extract("20100056.csv", csv.parent)
    return csv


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
