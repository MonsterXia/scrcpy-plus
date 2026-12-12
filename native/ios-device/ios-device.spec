"""Freeze the paired USB and local image services on CPython 3.13."""
import os
import sys
from pathlib import Path
from runpy import run_path

helper = Path(SPECPATH)
policy = run_path(str(helper / 'notices.py'))
policy['audit_imports'](helper)

# usb_stream loads this binary by its exact name directly under _MEIPASS.
library = Path(os.environ.get('IOS_USB_STREAM_LIBRARY', ''))
expected = policy['usb_library_name']()
if not library.is_absolute() or library.name != expected or not library.is_file() or not library.stat().st_size:
    raise ValueError(f'IOS_USB_STREAM_LIBRARY must be an absolute path to a nonempty {expected}')

# h11 falls back to typing_extensions on older Python versions. packaging
# also references it for type checking. Neither needs it on CPython 3.13.
analysis = Analysis(['device.py'], binaries=[(str(library), '.')], excludes=[
    'typing_extensions', 'click', 'readline', 'sitecustomize', 'setuptools', '_distutils_hack',
])
archive = PYZ(analysis.pure)
options = [('O', None, 'OPTION')] * sys.flags.optimize
exe = EXE(archive, analysis.scripts, options, exclude_binaries=True, name='ios-device', upx=True, console=True)
COLLECT(exe, analysis.binaries, analysis.datas, name='ios-device', upx=True)
policy['audit'](Path(DISTPATH) / 'ios-device')
