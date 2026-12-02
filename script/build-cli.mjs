import { cliZodFormats } from './lib/cli-zod-formats.mjs'
import { build, version as esbuildVersion } from 'esbuild'
import * as fs from 'node:fs/promises'
import * as path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const { values } = parseArgs({ options: {
  out: { type: 'string' },
  'metafile-dir': { type: 'string' },
} })
const directory = path.resolve(values.out ?? path.join(root, 'dist', 'cli'))
const audit = values['metafile-dir']
await fs.mkdir(directory, { recursive: true })
if (audit) await fs.mkdir(audit, { recursive: true })

const pkg = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8'))
const notices = new Map()
for (const [entry, output] of [['src/cli/index.ts', 'index.cjs'], ['src/mcp/index.ts', 'mcp.cjs']]) {
  const { metafile } = await build({
    absWorkingDir: root, entryPoints: [entry], plugins: [cliZodFormats], bundle: true, platform: 'node',
    target: 'node22', format: 'cjs', outfile: path.join(directory, output),
    banner: { js: '#!/usr/bin/env node' }, metafile: true,
  })
  if (audit) await fs.writeFile(path.join(audit, output + '.json'), JSON.stringify(metafile, null, 2) + '\n')
  await fs.chmod(path.join(directory, output), 0o755)
  const [bundle] = Object.values(metafile.outputs)
  if (output === 'mcp.cjs') {
    const replacement = 'src/mcp/base64-format.mjs'
    if (!bundle.inputs[replacement]?.bytesInOutput) throw new Error('Missing CLI format replacement: ' + replacement)
    notices.set(replacement, replacement + '\n' + await fs.readFile(path.join(root, 'LICENSES/MIT.txt'), 'utf8'))
  }
  for (const [input, { bytesInOutput }] of Object.entries(bundle.inputs)) {
    if (!bytesInOutput) continue
    const match = input.match(/^((?:.*\/)?node_modules\/((?:@[^/]+\/)?[^/]+))\//)
    if (!match || notices.has(match[1])) continue
    const [, location, name] = match
    if (!['@modelcontextprotocol/server', '@modelcontextprotocol/core', 'zod'].includes(name))
      throw new Error('Review third-party notices for new CLI bundle dependency: ' + name)
    const base = path.resolve(root, location)
    const dependency = JSON.parse(await fs.readFile(path.join(base, 'package.json'), 'utf8'))
    let notice = name + ' ' + dependency.version + '\n' + await fs.readFile(path.join(base, 'LICENSE'), 'utf8')
    if (name !== '@modelcontextprotocol/core') {
      // These published modules contain code with its own source and attribution.
      const prefix = name === 'zod' ? 'zod' : 'mcp-server'
      const nested = prefix + '-' + dependency.version + '.txt'
      notice += '\n' + await fs.readFile(path.join(root, 'vendor', 'cli-notices', nested), 'utf8')
    }
    notices.set(location, notice)
  }
}
// esbuild emits its own module interop helpers into both Node executables.
notices.set('esbuild', 'esbuild ' + esbuildVersion + '\n' +
  await fs.readFile(path.join(root, 'node_modules/esbuild/LICENSE.md'), 'utf8'))
await fs.writeFile(path.join(directory, 'THIRD_PARTY_LICENSES.txt'), [...notices.values()].join('\n'))
await fs.copyFile(path.join(root, 'LICENSE'), path.join(directory, 'LICENSE'))
const skill = 'skills/scrcpy-plus-automation'
await fs.cp(path.join(root, '.agents', skill), path.join(directory, skill), { recursive: true })
await fs.writeFile(path.join(directory, 'package.json'), JSON.stringify({
  name: 'scrcpy-plus-cli', version: pkg.version, description: 'Local automation client for Scrcpy Plus',
  license: pkg.license, engines: pkg.engines, bin: { 'scrcpy-plus': 'index.cjs', 'scrcpy-plus-mcp': 'mcp.cjs' },
  files: ['index.cjs', 'mcp.cjs', skill, 'LICENSE', 'THIRD_PARTY_LICENSES.txt'],
}, null, 2) + '\n')
