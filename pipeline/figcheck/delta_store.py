"""Store the subset as a Delta table with the open-source deltalake package.

A new version is committed only when the source file changes (its sha256 is
kept in the commit metadata), so re-running on the same download keeps the
same version, and the next StatCan release lands as a new version next to
the old one (time travel keeps both)."""
from __future__ import annotations

from datetime import datetime, timezone

import pandas as pd
import pyarrow as pa
from deltalake import CommitProperties, DeltaTable, write_deltalake

from . import paths


def _latest_meta(dt: DeltaTable) -> dict:
    return next(iter(dt.history(1)))


def write_if_changed(df: pd.DataFrame, source_sha256: str, source_url: str, retrieved_utc: str) -> dict:
    uri = str(paths.DELTA)
    if DeltaTable.is_deltatable(uri):
        dt = DeltaTable(uri)
        if _latest_meta(dt).get("source_sha256") == source_sha256:
            return describe(dt, written=False)
    write_deltalake(
        uri,
        pa.Table.from_pandas(df, preserve_index=False),
        mode="overwrite",
        name="statcan_20100056_retail_subset",
        description="Subset of Statistics Canada table 20-10-0056-01 (retail trade, Canada, provinces and territories, 2024-01 to 2026-09)",
        commit_properties=CommitProperties(custom_metadata={
            "source_sha256": source_sha256,
            "source_url": source_url,
            "retrieved_utc": retrieved_utc,
        }),
    )
    return describe(DeltaTable(uri), written=True)


def _iso(ms: int) -> str:
    return datetime.fromtimestamp(ms / 1000, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def describe(dt: DeltaTable, written: bool) -> dict:
    h = _latest_meta(dt)
    h["timestamp_utc"] = _iso(h["timestamp"])
    return {
        "table_uri": "data/delta/statcan_20100056_retail_subset",
        "version": dt.version(),
        "written_this_run": written,
        "row_count": len(dt.to_pandas(columns=["csv_line"], engine="datafusion")),
        "commit": {k: h.get(k) for k in (
            "version", "timestamp_utc", "operation", "operationParameters", "clientVersion",
            "source_sha256", "source_url", "retrieved_utc", "operationMetrics")},
        "history": [{"version": c["version"], "timestamp_utc": _iso(c["timestamp"]), "operation": c["operation"],
                     "source_sha256": c.get("source_sha256"), "retrieved_utc": c.get("retrieved_utc")}
                    for c in list(dt.history())],
        "files": sorted(u.replace("\\", "/").rsplit("/", 1)[-1] for u in dt.file_uris()),
    }


def read(version: int | None = None) -> pd.DataFrame:
    dt = DeltaTable(str(paths.DELTA), version=version)
    return dt.to_pandas(engine="datafusion")
