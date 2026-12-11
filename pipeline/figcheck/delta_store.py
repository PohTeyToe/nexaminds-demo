"""Store the subset as a Delta table with the open-source deltalake package.

A new version is committed only when the rows change: the commit metadata keeps
the source file's sha256 and a hash of the rows written. Re-running on the same
download with the same code keeps the same version; the next StatCan release, or
a code change that alters a derived column, lands as a new version next to the
old one (time travel keeps both)."""
from __future__ import annotations

import hashlib
from datetime import datetime, timezone

import pandas as pd
import pyarrow as pa
from deltalake import CommitProperties, DeltaTable, write_deltalake

from . import paths


def _latest_meta(dt: DeltaTable) -> dict:
    return next(iter(dt.history(1)))


def rows_sha256(df: pd.DataFrame) -> str:
    return hashlib.sha256(pd.util.hash_pandas_object(df, index=False).values.tobytes()).hexdigest()


def write_if_changed(df: pd.DataFrame, source_sha256: str, source_url: str, retrieved_utc: str) -> dict:
    uri = str(paths.DELTA)
    rows = rows_sha256(df)
    if DeltaTable.is_deltatable(uri):
        dt = DeltaTable(uri)
        last = _latest_meta(dt)
        if last.get("source_sha256") == source_sha256 and last.get("rows_sha256") == rows:
            return describe(dt, written=False)
    write_deltalake(
        uri,
        pa.Table.from_pandas(df, preserve_index=False),
        mode="overwrite",
        name="statcan_20100056_retail_subset",
        description="Subset of Statistics Canada table 20-10-0056-01 (retail trade, Canada, provinces and territories, 2024-01 to 2026-09)",
        commit_properties=CommitProperties(custom_metadata={
            "source_sha256": source_sha256,
            "rows_sha256": rows,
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
            "source_sha256", "rows_sha256", "source_url", "retrieved_utc", "operationMetrics")},
        "history": [{"version": c["version"], "timestamp_utc": _iso(c["timestamp"]), "operation": c["operation"],
                     "source_sha256": c.get("source_sha256"), "retrieved_utc": c.get("retrieved_utc")}
                    for c in list(dt.history())],
        "files": sorted(u.replace("\\", "/").rsplit("/", 1)[-1] for u in dt.file_uris()),
    }


def read(version: int | None = None) -> pd.DataFrame:
    dt = DeltaTable(str(paths.DELTA), version=version)
    return dt.to_pandas(engine="datafusion")
