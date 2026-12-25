"""Numeric rules reject non-finite values; a refresh never swaps the pinned
StatCan zip on its own; run.py writes data/ only after the build passes.
Everything runs in tmp_path with the network replaced."""
import hashlib
import io
import json
import zipfile

import pandas as pd
import pytest

import run
from figcheck import checks, contract, paths, sources


# ---------- numeric rules ----------

BAD = ["inf", "Infinity", "-inf", "nan", float("inf"), float("-inf")]


@pytest.mark.parametrize("bad", BAD, ids=repr)
@pytest.mark.parametrize("rule", [
    lambda df: checks.required(df, "value", numeric=True),
    lambda df: checks.min_value(df, "value", 0),
    lambda df: checks.integer(df, "value"),
], ids=["required", "min_value", "integer"])
def test_numeric_rules_reject_non_finite(rule, bad):
    df = pd.DataFrame({"value": [5, bad, "12"]}, dtype=object)
    assert list(rule(df).index) == [1]


def test_numeric_rules_pass_finite_numbers():
    df = pd.DataFrame({"value": [0, 7, "75311406", 3.0, "-0"]}, dtype=object)
    assert checks.required(df, "value", numeric=True).empty
    assert checks.min_value(df, "value", 0).empty
    assert checks.integer(df, "value").empty
    assert list(checks.integer(pd.DataFrame({"value": [1.5]}), "value").index) == [0]


# ---------- refresh ----------

def _zip(text: str) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        for n in sources.CSV_NAMES:
            z.writestr(n, text)
    return buf.getvalue()


class _Resp:
    def __init__(self, content: bytes):
        self.content = content
        self.headers = {"Last-Modified": "Fri, 18 Dec 2026 13:30:00 GMT"}


@pytest.fixture
def pinned(tmp_path, monkeypatch):
    """data/sources and cache in tmp_path, a pinned zip with its manifest entry,
    and a network that serves `served["zip"]` for the zip URL."""
    monkeypatch.setattr(paths, "SOURCES", tmp_path / "data" / "sources")
    monkeypatch.setattr(paths, "CACHE", tmp_path / "cache")
    for p in ("DATA", "AI", "GENERATED", "DELTA"):
        monkeypatch.setattr(paths, p, tmp_path / p.lower())
    paths.SOURCES.mkdir(parents=True)
    old = _zip("pinned release\n")
    sources.pinned_zip().write_bytes(old)
    entry = {"url": paths.ZIP_URL, "retrieved_utc": "2026-12-11T12:18:32Z",
             "sha256": hashlib.sha256(old).hexdigest(), "bytes": len(old), "last_modified": None}
    manifest = {sources.ZIP_KEY: entry}
    for rel in paths.RELEASES.values():   # Daily pages already cached
        for key in (rel["slug"], rel["slug"] + "_table1"):
            (paths.CACHE / f"{key}.htm").parent.mkdir(parents=True, exist_ok=True)
            (paths.CACHE / f"{key}.htm").write_text("cached", "utf-8")
            manifest[key] = {"url": "u", "retrieved_utc": "2026-12-11T12:18:33Z", "sha256": "s", "bytes": 1, "last_modified": None}
    sources.manifest_path().write_text(json.dumps(manifest, indent=2) + "\n", "utf-8")
    served = {"zip": old}

    def fake_get(url):
        return _Resp(served["zip"] if url == paths.ZIP_URL else b"page")
    monkeypatch.setattr(sources, "_get", fake_get)
    return served


def _snapshot():
    return {f.name: f.read_bytes() for f in paths.SOURCES.iterdir()}


def test_refresh_keeps_an_unchanged_zip(pinned):
    before = sources.manifest_path().read_text("utf-8")
    m = sources.fetch_all(refresh=True)
    assert m[sources.ZIP_KEY] == json.loads(before)[sources.ZIP_KEY]


def test_refresh_refuses_a_changed_zip_and_changes_nothing(pinned):
    before = _snapshot()
    pinned["zip"] = _zip("next release\n")
    new_sha = hashlib.sha256(pinned["zip"]).hexdigest()
    old_sha = json.loads(before["retrieval.json"])[sources.ZIP_KEY]["sha256"]
    with pytest.raises(sources.RefreshRefused) as e:
        sources.fetch_all(refresh=True)
    assert new_sha in str(e.value) and old_sha in str(e.value) and "--accept-new-release" in str(e.value)
    assert _snapshot() == before


def test_accept_new_release_replaces_the_zip_and_records_the_release(pinned):
    latest = max(paths.RELEASES)
    pinned["zip"] = _zip("next release\n")
    m = sources.fetch_all(accept_release=latest)
    z = json.loads(sources.manifest_path().read_text("utf-8"))[sources.ZIP_KEY]
    assert z == m[sources.ZIP_KEY]
    assert z["sha256"] == hashlib.sha256(pinned["zip"]).hexdigest() and z["bytes"] == len(pinned["zip"])
    assert z["release_date"] == latest and z["retrieved_utc"] != "2026-12-11T12:18:32Z"
    assert sources.pinned_zip().read_bytes() == pinned["zip"]
    assert sources.csv_path().read_text() == "next release\n"
    assert not list(paths.SOURCES.glob("*.part"))


@pytest.mark.parametrize("release", ["2026-12-18", "2026-10-23"])
def test_accept_new_release_refuses_a_release_that_is_not_the_latest_on_file(pinned, release):
    before = _snapshot()
    pinned["zip"] = _zip("next release\n")
    with pytest.raises(sources.RefreshRefused, match="RELEASES in pipeline/figcheck/paths.py"):
        sources.fetch_all(accept_release=release)
    assert _snapshot() == before


# ---------- run.py publishes data/ only after the build passes ----------

@pytest.fixture
def data(tmp_path, monkeypatch):
    """A data/ and a generated/ in tmp_path, each with an old file; returns the root."""
    d, g = tmp_path / "data", tmp_path / "generated"
    (d / "sources").mkdir(parents=True)
    g.mkdir()
    (d / "headline.json").write_text("old\n", "utf-8")
    (d / "sources" / "retrieval.json").write_text("old\n", "utf-8")
    (g / "test_data_contract.py").write_text("old\n", "utf-8")
    monkeypatch.setattr(paths, "CACHE", tmp_path / "cache")
    for p in ("DATA", "AI", "SOURCES", "DELTA", "GENERATED"):
        monkeypatch.setattr(paths, p, getattr(paths, p))
    paths.use_dirs(d, g)
    return tmp_path


def _fake_build(result):
    """Writes data the way build() does, and the generated tests with the real writer."""
    def build(args):
        (paths.DATA / "headline.json").write_text("new\n", "utf-8")
        (paths.DATA / "ai").mkdir(exist_ok=True)
        (paths.DATA / "ai" / "verdicts.json").write_text("new\n", "utf-8")
        contract.generate(contract.load_contract(), ["trusted"], [])
        if isinstance(result, Exception):
            raise result
        return result
    return build


def _tree(d):
    return {f.relative_to(d).as_posix(): f.read_text("utf-8") for f in d.rglob("*") if f.is_file()}


def _published(root):
    return {k: v for k, v in _tree(root).items() if not k.startswith("cache/")}


@pytest.mark.parametrize("result,code", [(False, 1), (sources.RefreshRefused("changed zip"), 2)])
def test_failed_or_refused_build_leaves_data_and_generated_tests_untouched(data, monkeypatch, result, code):
    before = _published(data)
    monkeypatch.setattr(run, "build", _fake_build(result))
    assert run.main([]) == code
    assert _published(data) == before
    assert (paths.DATA, paths.GENERATED) == (data / "data", data / "generated")


def test_crashed_build_leaves_data_and_generated_tests_untouched(data, monkeypatch):
    before = _published(data)
    monkeypatch.setattr(run, "build", _fake_build(RuntimeError("step 5 broke")))
    with pytest.raises(RuntimeError):
        run.main([])
    assert _published(data) == before
    assert (paths.DATA, paths.GENERATED) == (data / "data", data / "generated")


def test_passing_build_publishes_only_what_it_changed(data, monkeypatch):
    monkeypatch.setattr(run, "build", _fake_build(True))
    assert run.main([]) == 0
    tree = _published(data)
    assert tree.pop("generated/test_data_contract.py").startswith('"""GENERATED from contract/retail_sales.yaml')
    assert tree == {"data/headline.json": "new\n", "data/ai/verdicts.json": "new\n", "data/sources/retrieval.json": "old\n"}
    assert not (paths.CACHE / "staging").exists()


def test_build_stages_the_generated_tests_and_its_pytest_run_reads_them(data):
    """While the build runs, the generated tests and the data both live in the staging copy,
    and the pipeline-tests subprocess is pointed at both."""
    staging, _ = run.stage()
    try:
        assert (paths.DATA, paths.GENERATED) == (staging / "data", staging / "generated")
        assert (staging / "generated" / "test_data_contract.py").read_text("utf-8") == "old\n"
        assert run.test_env()[paths.GENERATED_ENV] == str(staging / "generated")
        assert run.test_env()[paths.DATA_ENV] == str(staging / "data")
    finally:
        paths.use_dirs(data / "data", data / "generated")


def test_decide_difference_is_exact_beyond_28_digits():
    """Codex round 5: builtin abs() on a Decimal rounds to 28 digits, which let a value just
    past the tolerance read as inside it. The difference must stay exact."""
    from figcheck import reconcile
    rows = [{"expected": "75311406", "precision": "0", "reads_input_as": "thousands"}]
    hit, _, _ = reconcile.decide("75311406.0078125000000000000000000000001", rows, tolerance="0.0078125")
    assert hit is None
    hit, _, _ = reconcile.decide("75311406.0078125", rows, tolerance="0.0078125")
    assert hit is not None and hit["fit"] == "within tolerance"


@pytest.mark.parametrize("value,expected,tolerance,cause,how", [
    (0, 112121, 0, None, None),                     # not "written in billions": the whole figure is missing
    ("0.0", 112121, 0, None, None),
    ("-0", 112121, 0, None, None),
    (0, 0, 0, "same coordinate", "exact"),          # synthetic: no row on file is zero
    (0, 7, 10, "same coordinate", "within tolerance"),
    ("0.1", 112121, 0, "billions, not thousands", "within precision"),
    (112, 112121, 0, "millions, not thousands", "within precision"),
    (112121000, 112121, 0, "dollars, not thousands", "exact"),
    ("-0.1", 112121, 0, None, None),
    ("-0.1", -112121, 0, "billions, not thousands", "within precision"),
])
def test_a_zero_carries_no_unit(value, expected, tolerance, cause, how):
    """0 read as billions is "good to" 500,000 thousand, which used to swallow a territory's whole figure."""
    from figcheck import reconcile
    rows = [{"hypothesis": "same coordinate", "chip": "match", "reads_input_as": "thousands", "expected": expected, "precision": 0},
            {"hypothesis": "dollars, not thousands", "chip": "unit error", "reads_input_as": "dollars", "expected": expected, "precision": 0}]
    rows += [{"hypothesis": f"{u}, not thousands", "chip": "unit error", "reads_input_as": u, "expected": expected,
              "precision": reconcile.reading_precision(value, u)} for u in ("millions", "billions")]
    hit, ties, fits = reconcile.decide(value, rows, tolerance)
    assert (hit and hit["hypothesis"], hit and hit["fit"], ties, len(fits)) == (cause, how, [], 1 if cause else 0)
    assert any(r["reads_input_as"] != "thousands" for r in rows) == (float(value) != 0)
