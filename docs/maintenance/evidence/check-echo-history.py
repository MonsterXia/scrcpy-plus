# SPDX-License-Identifier: MIT
"""Repeat the Echo attribution scan from echo-migration.md against the worktree."""
import collections
import concurrent.futures
import os
import re
import subprocess
from pathlib import Path

BASE = '2b1439ff9c97f7ae5e51b26fadac2ff7bfd7512b'
os.environ['GIT_NO_LAZY_FETCH'] = '1'


def git(*args):
    return subprocess.check_output(['git', *args]).decode('utf-8')


def blame(dst):
    data = git('blame', '-w', '-M', '-C', '-C', '--line-porcelain', '^' + BASE, '--', dst)
    matches = []
    for line in data.split('\n'):
        if re.match(r'^[0-9a-f]{40} ', line):
            commit, old, new, *_ = line.split()
        elif line.startswith('filename ') and commit == BASE:
            matches.append((line[9:], int(old), int(new)))
    return dst, matches


def scan():
    old = {}
    for entry in git('ls-tree', '-rz', BASE).split('\0')[:-1]:
        meta, name = entry.split('\t', 1)
        _, kind, oid = meta.split()
        if kind == 'blob':
            old[name] = oid
    current = {p for p in git('ls-files', '-z', '--cached', '--others', '--exclude-standard').split('\0')
               if p and Path(p).is_file()}
    common = sorted(old.keys() & current)
    hashes = subprocess.check_output(['git', 'hash-object', '--stdin-paths'],
                                     input=('\n'.join(common) + '\n').encode()).decode().splitlines()
    if len(hashes) != len(common):
        raise ValueError('Incomplete working tree hash list')
    unchanged = [p for p, oid in zip(common, hashes) if old[p] == oid]
    print('Echo blobs', len(old), 'unchanged', unchanged, 'modified', len(common) - len(unchanged),
          'removed', len(old) - len(common))
    files = sorted(p for p in current if ('/' not in p or p.startswith(('src/', 'script/', '.github/')))
                   and not p.startswith(('src/share/', 'src/renderer/icon/')) and p != 'package-lock.json'
                   and re.search(r'\.(tsx?|js|cjs|mjs|s?css|ya?ml|html|json|ps1|py)$', p))
    hits = collections.defaultdict(list)
    with concurrent.futures.ThreadPoolExecutor(max_workers=5) as pool:
        for dst, matches in pool.map(blame, files):
            for src, original, target in matches:
                hits[src, dst].append((original, target))
    print('Reviewed', len(files), 'paths')
    for same in (False, True):
        pairs = {k: v for k, v in hits.items() if (k[0] == k[1]) == same}
        print('Same path' if same else 'Cross path', len(pairs), 'groups', sum(map(len, pairs.values())), 'lines')
        for pair, rows in sorted(pairs.items()):
            print(*pair, rows)


if __name__ == '__main__':
    scan()
