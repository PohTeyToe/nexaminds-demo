"""Every path the pipeline reads or writes, in one place."""
import os
from pathlib import Path

PIPELINE = Path(__file__).resolve().parents[1]
DEMO = PIPELINE.parent

# run.py builds into a staging copy of data/ and generated/ and publishes them
# only once the build passes; these variables point the pipeline tests it runs
# at that copy.
DATA_ENV = "FIGCHECK_DATA"
GENERATED_ENV = "FIGCHECK_GENERATED"


def use_dirs(data: Path, generated: Path) -> None:
    """Point DATA (and the paths under it) and GENERATED, the generated tests, at these folders."""
    global DATA, AI, SOURCES, DELTA, GENERATED
    DATA = Path(data)
    AI = DATA / "ai"
    SOURCES = DATA / "sources"
    DELTA = DATA / "delta" / "statcan_20100056_retail_subset"
    GENERATED = Path(generated)


use_dirs(os.environ.get(DATA_ENV) or DEMO / "data", os.environ.get(GENERATED_ENV) or PIPELINE / "generated")

CACHE = PIPELINE / "cache"          # raw downloads, git-ignored
CONTRACT = PIPELINE / "contract" / "retail_sales.yaml"

ZIP_URL = "https://www150.statcan.gc.ca/n1/tbl/csv/20100056-eng.zip"
TABLE_URL = "https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=2010005601"
LICENCE_URL = "https://www.statcan.gc.ca/en/reference/licence"

# The two releases of The Daily the demo reconciles against.
RELEASES = {
    "2026-11-20": {
        "slug": "daily_2026-11-20_retail_september",
        "ref_month": "2026-09",
        "url": "https://www150.statcan.gc.ca/n1/daily-quotidien/261120/dq261120a-eng.htm",
        "table1_url": "https://www150.statcan.gc.ca/n1/daily-quotidien/261120/t001a-eng.htm",
    },
    "2026-10-23": {
        "slug": "daily_2026-10-23_retail_august",
        "ref_month": "2026-08",
        "url": "https://www150.statcan.gc.ca/n1/daily-quotidien/261023/dq261023a-eng.htm",
        "table1_url": "https://www150.statcan.gc.ca/n1/daily-quotidien/261023/t001a-eng.htm",
    },
}


def ensure_dirs() -> None:
    for p in (DATA, AI, SOURCES, CACHE, GENERATED, DELTA.parent):
        p.mkdir(parents=True, exist_ok=True)
