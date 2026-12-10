"""Verify that the reviewed working tree and its archived members still match the ledgers."""
import csv
import hashlib
from pathlib import Path
import subprocess
import sys
import zipfile

HERE = Path(__file__).resolve().parent
ROOT = Path(subprocess.check_output(
    ["git", "-C", str(HERE), "rev-parse", "--show-toplevel"], text=True
).strip())


def ledger(name):
    with (HERE / name).open(encoding="utf-8", newline="") as stream:
        rows = list(csv.DictReader(stream, delimiter="\t"))
    indexed = {row["path"]: row["sha256"] for row in rows}
    if len(rows) != len(indexed):
        raise ValueError(f"Duplicate paths in {name}")
    return indexed


def digest(content):
    return hashlib.sha256(content).hexdigest()


def compare(name, expected, actual):
    differences = sorted(p for p in expected.keys() | actual.keys() if expected.get(p) != actual.get(p))
    for path in differences:
        print(f"{name}: {path}", file=sys.stderr)
    return len(differences)


def main():
    expected = ledger("files.tsv")
    members = ledger("archives.tsv")
    derived = {(HERE / p).relative_to(ROOT).as_posix() for p in ("files.tsv", "archives.tsv")}
    paths = subprocess.check_output(["git", "-C", str(ROOT), "ls-files", "-co", "--exclude-standard", "-z"])
    actual = {}
    archived = {}
    invalid = 0
    for name in paths.decode("utf-8").split("\0"):
        if not name or name in derived:
            continue
        path = ROOT / name
        if path.is_symlink() or not path.is_file():
            print(f"Missing or non-regular workspace file: {name}", file=sys.stderr)
            invalid += 1
            continue
        actual[name] = digest(path.read_bytes())
        if path.suffix == ".zip":
            with zipfile.ZipFile(path) as source:
                for member in source.infolist():
                    if not member.is_dir():
                        key = f"{name}!/{member.filename}"
                        if key in archived:
                            print(f"Duplicate archive member: {key}", file=sys.stderr)
                            invalid += 1
                        archived[key] = digest(source.read(member))
    changed = invalid + compare("working tree", expected, actual) + compare("archive", members, archived)
    print(f"{len(actual)} workspace files, {len(archived)} archived members, {changed} differences")
    return int(bool(changed))


if __name__ == "__main__":
    sys.exit(main())
