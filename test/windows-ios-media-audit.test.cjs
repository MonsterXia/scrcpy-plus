const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { test } = require('node:test')

test('Windows frozen tree audit handles the generated manifest with empty directory entries', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'plus-ios-media-audit-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const fixture = String.raw`
import hashlib
import importlib.util
import json
from pathlib import Path
import sys
from types import SimpleNamespace

sys.dont_write_bytecode = True
class PE:
    def __init__(self, path, fast_load):
        assert path.endswith("ios-device.exe")
    def __enter__(self):
        return self
    def parse_data_directories(self, directories):
        assert directories == [0, 1]
    def __exit__(self, *exc):
        pass
sys.modules["pefile"] = SimpleNamespace(
    PE=PE, DIRECTORY_ENTRY={"IMAGE_DIRECTORY_ENTRY_IMPORT": 0, "IMAGE_DIRECTORY_ENTRY_DELAY_IMPORT": 1})
sys.modules["PyInstaller.archive.readers"] = SimpleNamespace(
    CArchiveReader=lambda name: SimpleNamespace(
        open_embedded_archive=lambda name: SimpleNamespace(toc={})))
spec = importlib.util.spec_from_file_location("audit_windows", sys.argv[2])
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

test = Path(sys.argv[1])
root = test / "installed"
helpers = root / "resources/ios-provisioning"
empty = helpers / "device/_internal/empty"
empty.mkdir(parents=True)
payload = b"synthetic Windows helper"
(helpers / "device/ios-device.exe").write_bytes(payload)
(helpers / "manifest.json").write_text(json.dumps({"files": [
    {"file": "device/ios-device.exe", "sha256": hashlib.sha256(payload).hexdigest()},
    {"file": "device/_internal/empty", "type": "directory"},
]}), encoding="utf-8")
result = mod.audit(root, test / "inventory.tsv")
assert result["helperPEs"] == 1
assert result["files"] == 2
try:
    (helpers / "device/unlisted.txt").write_text("unexpected", encoding="utf-8")
    mod.audit(root, test / "inventory.tsv")
except ValueError as error:
    assert "Unlisted or modified helper file" in str(error)
else:
    raise AssertionError("Accepted an unlisted file")
`
  const result = spawnSync(process.platform === 'win32' ? 'python' : 'python3', [
    '-c', fixture, root, path.resolve(__dirname, '../script/audit-windows-ios-media.py'),
  ], { encoding: 'utf8', timeout: 10_000 })
  assert.equal(result.status, 0, result.stderr || result.error?.message)
})
