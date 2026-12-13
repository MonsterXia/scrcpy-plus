# SPDX-License-Identifier: MIT
"""Review a commit or --worktree. Matches are leads, not license decisions."""
import csv
import json
import re
import subprocess
import sys
from collections import defaultdict
from pathlib import Path

IMPORT = "3d0720b65ff2c9cfe3f507f88f0e0be1a0f021b2"
PREFIX = "src/share/"
WIDTH = 18
TOKEN = re.compile(r"""[A-Za-z_$][\w$]*|\d+(?:\.\d+)?|[^\s;'"]""")
GUTTER = re.compile(r"^[ \t]*\d+ │ [┌└│ ]*", re.MULTILINE)


def files(ref, *paths):
    if ref == "--worktree":
        listing = subprocess.check_output(
            ["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", *paths]
        )
        for name in sorted(set(listing.split(b"\0")[:-1])):
            path = Path(name.decode())
            if path.is_symlink() or (path.exists() and not path.is_file()):
                raise ValueError(f"Unreviewed worktree entry: {path}")
            if path.is_file():
                yield path.as_posix(), path.read_bytes()
        return
    listing = subprocess.check_output(["git", "ls-tree", "-rz", ref, "--", *paths])
    with subprocess.Popen(["git", "cat-file", "--batch"], stdin=subprocess.PIPE,
                          stdout=subprocess.PIPE) as git:
        for entry in listing.split(b"\0")[:-1]:
            meta, path = entry.split(b"\t", 1)
            _, kind, oid = meta.split()
            if kind != b"blob":
                raise ValueError(f"Unreviewed tree entry: {path!r}")
            git.stdin.write(oid + b"\n")
            git.stdin.flush()
            header = git.stdout.readline().split()
            if header[:2] != [oid, b"blob"]:
                raise ValueError(f"Missing {path!r}: {header!r}")
            raw = git.stdout.read(int(header[2]))
            if git.stdout.read(1) != b"\n":
                raise ValueError(f"Short read: {path!r}")
            yield path.decode(), raw


def tokens(text):
    # Historical Sass diagnostics include copies of the source with line numbers.
    lines = GUTTER.sub("", text).splitlines()
    pairs = [(token, i) for i, line in enumerate(lines, 1) for token in TOKEN.findall(line)]
    return [p[0] for p in pairs], [p[1] for p in pairs]


def fragments(snapshot, candidate):
    index = defaultdict(list)
    sources = {}
    for path, raw in snapshot.items():
        if path.endswith((".json", ".ttf")):
            continue
        source, lines = tokens(raw.decode())
        sources[path] = source, lines
        for i in range(len(source) - WIDTH + 1):
            index[tuple(source[i:i + WIDTH])].append((path, i))

    total = binary = hits = 0
    for dest, raw in candidate:
        total += 1
        try:
            text = raw.decode() if b"\0" not in raw else None
        except UnicodeDecodeError:
            text = None
        if text is None:
            binary += 1
            continue
        if dest.startswith(("src/", "test/")) and re.search(r"\bCopyButton\b", text):
            raise ValueError(f"Review retired component reference: {dest}")
        target, numbers = tokens(text)
        for j in range(len(target) - WIDTH + 1):
            for path, i in index.get(tuple(target[j:j + WIDTH]), ()):
                source, lines = sources[path]
                if i and j and source[i - 1] == target[j - 1]:
                    continue
                n = WIDTH
                while (i + n < len(source) and j + n < len(target)
                       and source[i + n] == target[j + n]):
                    n += 1
                print(f"{path}:{lines[i]}-{lines[i + n - 1]}\t"
                      f"{dest}:{numbers[j]}-{numbers[j + n - 1]}\t{n}")
                hits += 1
    print(f"Blobs {total}, text {total-binary}, binary/non-UTF8 {binary}, matches {hits}")


def check(ref):
    if ref != "--worktree":
        ref = subprocess.check_output(
            ["git", "rev-parse", "--verify", "--end-of-options", ref + "^{commit}"],
            text=True,
        ).strip()
    print("Candidate", ref)
    snapshot = {name.removeprefix(PREFIX): raw for name, raw in files(IMPORT, PREFIX)}
    current = {name.removeprefix(PREFIX): raw for name, raw in files(ref, PREFIX)}
    inventory = "docs/maintenance/evidence/electron-share.tsv"
    table = dict(files(ref, inventory)).get(inventory, b"")
    records = list(csv.DictReader(table.decode().splitlines(), delimiter="\t"))
    if len(records) != len(snapshot) or {r["path"] for r in records} != snapshot.keys():
        raise ValueError("Each imported path needs exactly one disposition")
    for r in records:
        name = r["path"]
        status = "replaced" if name in current else "removed"
        if r["status"] != status or not all((r[k] or "").strip() for k in ("consumer", "basis")):
            raise ValueError(f"Review disposition for {name}")
    for locale in ("en-US", "zh-CN"):
        path = f"common/langs/{locale}.json"
        before, after = json.loads(snapshot[path]), json.loads(current[path])
        same = {k for k in before if before[k] == after.get(k)}
        print(locale, "original", len(before), "current", len(after))
        print("Same", *sorted(same))
        print("Changed", *sorted((before.keys() & after.keys()) - same))
        print("Removed", *sorted(before.keys() - after.keys()))
        print("Added", *sorted(after.keys() - before.keys()))
    print("Imported", len(snapshot), "removed", len(snapshot.keys() - current.keys()))
    fragments(snapshot, files(ref))


if __name__ == "__main__":
    check(sys.argv[1] if len(sys.argv) > 1 else "HEAD")
