"""Download the public sources once, pin when and what was retrieved, and turn
The Daily's HTML into clean text with numbered sentences."""
from __future__ import annotations

import hashlib
import json
import os
import re
import zipfile
from datetime import datetime, timezone

import requests
from bs4 import BeautifulSoup

from . import paths

UA = {"User-Agent": "figure-check-demo/1.0 (public data reconciliation demo)"}
ZIP_KEY = "statcan_20100056_zip"
ZIP_NAME = "20100056-eng.zip"
CSV_NAMES = ("20100056.csv", "20100056_MetaData.csv")
NEW_RELEASE_STEPS = ("add the release to RELEASES in pipeline/figcheck/paths.py (slug, ref_month, the url of "
                     "The Daily article and of its Table 1) and move END in pipeline/figcheck/subset.py to its "
                     "reference month")


class RefreshRefused(Exception):
    """A refresh brought a StatCan zip the outputs could not truthfully attribute
    to a release on file. Nothing under data/ was changed."""


def manifest_path():
    return paths.SOURCES / "retrieval.json"


def pinned_zip():
    """The StatCan zip the data is built from. It lives in data/sources (committed),
    so a clean checkout and a local build read the same file."""
    return paths.SOURCES / ZIP_NAME


def _now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _sha256(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


def _get(url: str) -> requests.Response:
    r = requests.get(url, headers=UA, timeout=60)
    r.raise_for_status()
    return r


def _entry(url: str, r: requests.Response) -> dict:
    return {"url": url, "retrieved_utc": _now(), "sha256": _sha256(r.content), "bytes": len(r.content),
            "last_modified": r.headers.get("Last-Modified")}


def _check_release(release: str) -> None:
    """The build attributes the CSV to the latest release on file
    (daily_refs.pinned_release), so only that release can be accepted."""
    latest = max(paths.RELEASES)
    if release not in paths.RELEASES:
        raise RefreshRefused(f"--accept-new-release {release}: that release is not on file, so the outputs would still "
                             f"attribute the CSV to {latest}. First {NEW_RELEASE_STEPS}, then run again.")
    if release != latest:
        raise RefreshRefused(f"--accept-new-release {release}: the outputs attribute the CSV to the latest release on "
                             f"file, {latest}. Pass that date, or {NEW_RELEASE_STEPS}.")


def _refresh_zip(manifest: dict, accept_release: str | None) -> None:
    """Download the StatCan zip StatCan serves today (it always holds the latest
    data) and keep it only if it is the pinned file or the user accepted the
    release it belongs to. The download stays in memory until it is accepted."""
    r = _get(paths.ZIP_URL)
    new, pinned = _sha256(r.content), manifest.get(ZIP_KEY, {}).get("sha256")
    if new == pinned and pinned_zip().exists():
        return
    if accept_release is None:
        raise RefreshRefused(
            f"StatCan's {ZIP_NAME} has changed: downloaded sha256 {new} (Last-Modified {r.headers.get('Last-Modified')}), "
            f"pinned sha256 {pinned}. The outputs attribute the pinned file to the {max(paths.RELEASES)} release, so "
            f"the download was dropped and nothing under data/ changed. To build from the new file, {NEW_RELEASE_STEPS}, "
            f"then run: python run.py --refresh --accept-new-release YYYY-MM-DD")
    part = pinned_zip().with_name(ZIP_NAME + ".part")
    part.write_bytes(r.content)
    os.replace(part, pinned_zip())
    manifest[ZIP_KEY] = {**_entry(paths.ZIP_URL, r), "release_date": accept_release}


def fetch_all(refresh: bool = False, accept_release: str | None = None) -> dict:
    """Fetch the StatCan zip and the four Daily pages unless already cached.
    Returns the retrieval manifest (URL, UTC time, sha256, Last-Modified).

    A refresh never swaps the pinned zip for a different one on its own: the
    zip URL always serves StatCan's latest data, so a changed file raises
    RefreshRefused unless accept_release names the release it belongs to (the
    latest in paths.RELEASES), which is then recorded with its hash and time."""
    paths.ensure_dirs()
    if accept_release is not None:
        _check_release(accept_release)
    refresh = refresh or accept_release is not None
    manifest = json.loads(manifest_path().read_text("utf-8")) if manifest_path().exists() else {}
    if refresh or ZIP_KEY not in manifest or not pinned_zip().exists():
        _refresh_zip(manifest, accept_release)

    for rel in paths.RELEASES.values():
        for key, url in ((rel["slug"], rel["url"]), (rel["slug"] + "_table1", rel["table1_url"])):
            dest = paths.CACHE / f"{key}.htm"
            if dest.exists() and key in manifest and not refresh:
                continue
            r = _get(url)
            dest.write_bytes(r.content)
            manifest[key] = _entry(url, r)
    manifest_path().write_text(json.dumps(manifest, indent=2) + "\n", "utf-8")
    ensure_extracted(manifest[ZIP_KEY]["sha256"])
    return manifest


def ensure_extracted(expected_sha256: str | None = None):
    """Extract the CSVs from the pinned zip, again whenever the zip changes.

    The extract folder keeps the sha256 of the zip it came from; a refresh that
    brings a new zip re-extracts instead of pairing the new hash with old CSVs.
    With expected_sha256 (from retrieval.json) a zip that differs is refused."""
    sha = _sha256(pinned_zip().read_bytes())
    if expected_sha256 and sha != expected_sha256:
        raise ValueError(f"{pinned_zip().name} sha256 {sha} differs from retrieval.json {expected_sha256}")
    out = paths.CACHE / "extract"
    marker = out / "source.sha256"
    current = marker.exists() and marker.read_text("utf-8").strip() == sha and all((out / n).exists() for n in CSV_NAMES)
    if not current:
        out.mkdir(parents=True, exist_ok=True)
        with zipfile.ZipFile(pinned_zip()) as z:
            for name in CSV_NAMES:
                z.extract(name, out)
        marker.write_text(sha + "\n", "utf-8")
    return out / CSV_NAMES[0]


def csv_path():
    return paths.CACHE / "extract" / "20100056.csv"


# ---------- The Daily: HTML -> clean text ----------

_WS = re.compile(r"\s+")
_SENT = re.compile(r"(?<=[.!?])\s+(?=[A-Z(])")


def _clean(s: str) -> str:
    return _WS.sub(" ", s.replace("\xa0", " ")).strip()


def parse_daily(html: str) -> dict:
    soup = BeautifulSoup(html, "html.parser")
    title = _clean(soup.find("h1").get_text(""))
    released = re.search(r"Released:\s*(\d{4}-\d{2}-\d{2})", _clean(soup.get_text(" "))).group(1)

    boxes = []
    for box in soup.select("div.indicator-box > div.indicator-box"):
        head = _clean(box.select_one(".sd-indicator-heading").get_text(""))
        geo = _clean(head.split("\u2014")[-1])
        boxes.append({
            "id": f"B{len(boxes) + 1}",
            "geo_label": geo,
            "value": _clean(box.select_one(".sd-indicator-value").get_text("")),
            "ref_period": _clean(box.select_one(".sd-indicator-refper").get_text("")),
            "monthly_change": _clean(box.select_one(".sd-indicator-growth").get_text("")),
        })

    # Body: headings and paragraphs between the indicator boxes and "Note to readers".
    body, started = [], False
    for el in soup.find("main").find_all(["h2", "h3", "p"]):
        text = _clean(el.get_text(""))
        if not text or (el.get("class") and any(c.startswith("sd-indicator") for c in el["class"])):
            continue
        if text.startswith("Retail sales increased") or text.startswith("Retail sales decreased"):
            started = True
        if not started:
            continue
        if text.startswith("Date modified") or text == "Contact information":
            break
        body.append({"kind": el.name, "text": text})

    sentences, p_no = [], 0
    for block in body:
        if block["kind"] != "p":
            continue
        p_no += 1
        for s_no, s in enumerate(_SENT.split(block["text"]), start=1):
            sentences.append({"id": f"P{p_no}.S{s_no}", "text": s})
    return {"title": title, "released": released, "indicator_boxes": boxes, "body": body, "sentences": sentences}


def parse_table1(html: str) -> dict:
    soup = BeautifulSoup(html, "html.parser")
    t = soup.find("table")
    caption = _clean(t.find("caption").get_text(" ")).replace(" \u2014 ", ", ") if t.find("caption") else ""
    rows = [[_clean(c.get_text(" ")) for c in tr.find_all(["th", "td"])] for tr in t.find_all("tr")]
    header, units, data = rows[0], rows[1], rows[2:]
    return {"caption": caption, "columns": header, "units": units, "rows": data}


def daily_text(doc: dict, url: str, retrieved: str) -> str:
    lines = [
        f"Title: {doc['title']}",
        f"Publisher: Statistics Canada, The Daily",
        f"Released: {doc['released']}",
        f"URL: {url}",
        f"Retrieved (UTC): {retrieved}",
        "",
        "Indicator boxes (as shown at the top of the release):",
    ]
    for b in doc["indicator_boxes"]:
        lines.append(f"- Retail sales, {b['geo_label']}: {b['value']}, {b['ref_period']}, {b['monthly_change']} (monthly change)")
    lines.append("")
    for block in doc["body"]:
        lines.append(("## " + block["text"]) if block["kind"] != "p" else block["text"])
        lines.append("")
    return "\n".join(lines).rstrip() + "\n"


def build_daily_outputs(manifest: dict) -> dict:
    """Write clean text, sentence JSON and Table 1 JSON for both releases."""
    out = {}
    for date, rel in paths.RELEASES.items():
        slug = rel["slug"]
        html = (paths.CACHE / f"{slug}.htm").read_text("utf-8")
        doc = parse_daily(html)
        assert doc["released"] == date, (doc["released"], date)
        t1 = parse_table1((paths.CACHE / f"{slug}_table1.htm").read_text("utf-8"))
        retrieved = manifest[slug]["retrieved_utc"]
        (paths.SOURCES / f"{slug}.txt").write_text(daily_text(doc, rel["url"], retrieved), "utf-8")
        payload = {
            "release_date": date, "ref_month": rel["ref_month"], "url": rel["url"],
            "retrieved_utc": retrieved, **doc,
            "table1": {"url": rel["table1_url"], "retrieved_utc": manifest[slug + "_table1"]["retrieved_utc"], **t1},
        }
        (paths.SOURCES / f"{slug}.json").write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", "utf-8")
        out[date] = payload
    return out
