"""Freeze the paired USB and local image services on CPython 3.13."""
import sys
from pathlib import Path
from runpy import run_path

from PyInstaller.utils.hooks import copy_metadata

helper = Path(SPECPATH)
policy = run_path(str(helper / 'notices.py'))
policy['audit_imports'](helper)

# Keep the three audited network roots visible in all evidence layers.
# certifi CA data and cryptography metadata come from the pinned hooks.
data = [pair for name in sorted(policy['NETWORK']) for pair in copy_metadata(name)]
# pmd_net_addr optionally imports Click. The helper never runs an upstream
# CLI, a Python REPL or a compiler in the frozen process.
analysis = Analysis(['device.py'], datas=data, excludes=[
    'click', 'readline', 'sitecustomize', 'setuptools', '_distutils_hack',
])
archive = PYZ(analysis.pure)
options = [('O', None, 'OPTION')] * sys.flags.optimize
exe = EXE(archive, analysis.scripts, options, exclude_binaries=True, name='ios-device', upx=True, console=True)
COLLECT(exe, analysis.binaries, analysis.datas, name='ios-device', upx=True)
policy['audit'](Path(DISTPATH) / 'ios-device')
