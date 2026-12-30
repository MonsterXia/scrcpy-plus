# SPDX-License-Identifier: MIT
"""Verify the reviewed image list and both removals without restoring any image."""
import csv
import json
import re
import subprocess
from collections import Counter
from hashlib import sha256
from pathlib import Path

BASE = "f872aef9978f3f7086d2eefa9dbec2b15465a5dc"
MASTER = "script/lib/app-icon-design.mjs"
ICON_CONFIG = "build/ScrcpyPlus.icon/icon.json"
# Reviewed additions after BASE. Keep the historical inventory reproducible.
ADDITIONS = {
    "docs/scrcpy-plus/showcase/cover.png": "f4f222b6a9d70a38aac8151e82856a5df0cb2d7c",
    "docs/scrcpy-plus/showcase/walkthrough.webm": "f7a8c34063318e7783821214613bd36b5b9bb2d1",
    "docs/scrcpy-plus/showcase/en-comparison.png": "c6008c7fafccd706202930979ece83d37561faf9",
    "docs/scrcpy-plus/showcase/en-failure.png": "8106be7cbed4ddab8116cbccd4cd585f1fccf6e8",
    "docs/scrcpy-plus/showcase/en-mirrors.png": "5ff13e7f05cac03d051fa757506448b6f710e282",
    "docs/scrcpy-plus/showcase/en-reproduction.png": "acf71349a8d0d0db1999f4524c12629ffe9462ac",
    "docs/scrcpy-plus/showcase/en-running.png": "55fa279200102877599503104f21ececaa68d3b7",
    "docs/scrcpy-plus/showcase/zh-comparison.png": "9fd478896111d816bd808e0babf6af089fcabf70",
    "docs/scrcpy-plus/showcase/zh-failure.png": "a48b63c3861b53fc4d9cd32775916f437a8a1c53",
    "docs/scrcpy-plus/showcase/zh-mirrors.png": "30f14ae833e11dcb2b5c47b841369bea66c0d5c9",
    "docs/scrcpy-plus/showcase/zh-reproduction.png": "1db1f0a663668eec96884ebe32eda6e8de077c36",
    "docs/scrcpy-plus/showcase/zh-running.png": "b2b4e9352f93db4c81143829c577adafec8e720f",
    "test/device-apps/harmony/app_icon.svg": "3810a4bb47139a3a10875790096898ee22a7d87e",
    "vendor/ios-wda/scrcpy-plus-1024.png": "b1409900ea594469f70a89af633086fa2ee05d89",
}
GRAPHIC = re.compile(
    r"\.(?:png|apng|jpe?g|jfif|svgz?|gif|bmp|tiff?|webp|heic|avif|ico|icns|car|psd|ai|eps|pdf|"
    r"ttf|woff2?|otf|eot|mp4|webm|mov)$", re.I
)


def git(*args, data=None):
    return subprocess.check_output(["git", *args], input=data).decode("utf-8")


def selected(path):
    return path in (MASTER, ICON_CONFIG) or GRAPHIC.search(path)


def check():
    with Path(__file__).with_name("image-inventory.tsv").open(encoding="utf-8") as handle:
        records = list(csv.DictReader(handle, delimiter="\t"))
    reviewed = {row["path"]: row["blob"] for row in records}
    if len(reviewed) != len(records) or any(not row["category"] for row in records):
        raise ValueError("Missing category or duplicate image")
    baseline = {}
    for entry in git("ls-tree", "-rz", BASE).split("\0")[:-1]:
        meta, name = entry.split("\t", 1)
        if selected(name):
            baseline[name] = meta.split()[2]
    if reviewed != baseline:
        raise ValueError("Inventory differs from the reviewed Git tree")
    counts = Counter(row["action"] for row in records)
    if counts != {"keep": 105, "removed-earlier": 82, "remove": 131}:
        raise ValueError(counts)
    kept = Counter(row["category"] for row in records if row["action"] == "keep")
    if kept != {"master": 1, "brand": 17, "design": 26, "ui-svg": 46,
                "fixture": 2, "simulated": 9, "app-ui": 4}:
        raise ValueError(kept)
    reasons = Counter(row["category"].split("+")[0] for row in records if row["action"] == "remove")
    if reasons != {"echo-brand": 7, "echo-default": 12, "bilibili": 3, "icon-share": 105, "system": 4}:
        raise ValueError(reasons)
    for row in records:
        if row["action"] == "removed-earlier" and row["category"] != "bcadc50f":
            raise ValueError(row["path"])
        if row["action"] != "keep" and (Path(row["path"]).exists() or Path(row["path"]).is_symlink()):
            raise ValueError("Restored screenshot: " + row["path"])
    keep = {row["path"] for row in records if row["action"] == "keep"}
    if reviewed.keys() & ADDITIONS.keys():
        raise ValueError("New artwork cannot override the historical inventory")
    keep.update(ADDITIONS)
    reviewed.update(ADDITIONS)
    listed = set(git("ls-files", "-z", "--cached", "--others", "--exclude-standard").split("\0")[:-1])
    current = {p for p in listed if selected(p) and (Path(p).exists() or Path(p).is_symlink())}
    if current != keep:
        raise ValueError(f"Missing {sorted(keep - current)}, unexpected {sorted(current - keep)}")
    paths = sorted(keep)
    if any(Path(p).is_symlink() or not Path(p).is_file() for p in paths):
        raise ValueError("Expected regular files")
    ids = git("hash-object", "--stdin-paths", data=("\n".join(paths) + "\n").encode()).splitlines()
    if ids != [reviewed[p] for p in paths]:
        raise ValueError("Changed images: " + str([p for p, oid in zip(paths, ids) if reviewed[p] != oid]))
    manifest = json.loads(Path("build/mac-icon/manifest.json").read_bytes())
    if set(manifest) != {r["path"] for r in records if r["category"] == "brand"}:
        raise ValueError("Brand set changed")
    for name, digest in manifest.items():
        if sha256(Path(name).read_bytes()).hexdigest() != digest:
            raise ValueError(name)
    summary = json.loads(Path("docs/design/scrcpy-plus-icon/verification/summary.json").read_bytes())
    if sha256(Path(MASTER).read_bytes().replace(b"\r\n", b"\n")).hexdigest() != summary["sources"][MASTER]:
        raise ValueError(MASTER)
    print("Baseline", len(records), "actions", dict(counts), "brand digests", len(manifest))
    print("Kept", dict(kept), "removal reasons", dict(reasons))
    print("Reviewed additions", len(ADDITIONS), "current files", len(keep))


if __name__ == "__main__":
    check()
