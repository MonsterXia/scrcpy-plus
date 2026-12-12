"""Reconcile the review ledger with the original Git blobs, independent of checkout state."""

import csv
import hashlib
import io
import subprocess
import zipfile
from collections import Counter
from pathlib import Path

BASE = "40db0801dbe9a272e2d4781a046d5daa8f7ef62b"
HERE = Path(__file__).resolve().parent


def snapshot():
    listing = subprocess.check_output(
        ["git", "ls-tree", "--full-tree", "-rz", BASE], cwd=HERE
    )
    with subprocess.Popen(
        ["git", "cat-file", "--batch"],
        cwd=HERE,
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
    ) as reader:
        for line in listing.rstrip(b"\0").split(b"\0"):
            header, name = line.split(b"\t", 1)
            oid = header.split()[2]
            reader.stdin.write(oid + b"\n")
            reader.stdin.flush()
            sha, kind, size = reader.stdout.readline().split()
            data = reader.stdout.read(int(size))
            if sha != oid or kind != b"blob" or reader.stdout.read(1) != b"\n":
                raise RuntimeError("Unexpected Git object")
            path = name.decode()
            yield path, data
            if path.endswith(".zip"):
                with zipfile.ZipFile(io.BytesIO(data)) as archive:
                    for item in archive.infolist():
                        if not item.is_dir():
                            yield path + "!/" + item.filename, archive.read(item)
        reader.stdin.close()
        if reader.wait():
            raise RuntimeError("Git blob reader failed")


def main():
    with (HERE / "coverage.tsv").open(encoding="utf-8", newline="") as file:
        rows = list(csv.DictReader(file, delimiter="\t"))
    pending = {r["path"]: r["sha256"] for r in rows}
    if len(pending) != len(rows):
        raise ValueError("Duplicate ledger entry")
    counts = Counter()
    for name, data in snapshot():
        if pending.pop(name, None) != hashlib.sha256(data).hexdigest():
            raise ValueError("Missing entry or digest mismatch: " + name)
        counts["members" if "!/" in name else "git"] += 1
    if pending:
        raise ValueError("Extra ledger entry: " + next(iter(pending)))
    print(BASE, dict(counts), "all digests match")
    print(dict(sorted(Counter(r["batch"] for r in rows).items())))


if __name__ == "__main__":
    main()
