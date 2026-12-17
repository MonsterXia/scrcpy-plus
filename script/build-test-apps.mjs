// SPDX-License-Identifier: MIT
// Python's standard library handles ZIP permissions and binary plists on all hosts.
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const build = fileURLToPath(new URL('../test/device-apps/build.py', import.meta.url))
const launcher = process.env.PYTHON
  ? [[process.env.PYTHON]]
  : process.platform === 'win32'
    ? [['py', '-3'], ['python']]
    : [['python3']]

for (const [program, ...args] of launcher) {
  const child = spawnSync(program, [...args, '-I', '-B', build, ...process.argv.slice(2)], {
    stdio: 'inherit',
  })
  if (child.error?.code === 'ENOENT') continue
  if (child.error) throw child.error
  process.exit(child.status ?? 1)
}
throw Error('Set PYTHON to a Python 3.9+ executable')
