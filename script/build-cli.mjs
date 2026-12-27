import { cliZodFormats } from './lib/cli-zod-formats.mjs'
import { createHash } from 'node:crypto'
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

const manifest = path.join(root, 'package.json')
const { version } = JSON.parse(await fs.readFile(manifest, 'utf8'))
// Only the release version is shared with the desktop manifest.
const cliVersion = {
  name: 'cli-version',
  setup(build) {
    build.onLoad({ filter: /[/\\]package\.json$/ }, ({ path }) => {
      if (path === manifest) return { contents: JSON.stringify({ version }), loader: 'json' }
    })
  },
}
// _shims is SDK-internal. Review every consumer and the nested notices
// before enabling the tools-only replacement for another SDK release.
const sdkPackage = JSON.parse(await fs.readFile(path.join(root, 'node_modules/@modelcontextprotocol/server/package.json'), 'utf8'))
const shim = await fs.readFile(fileURLToPath(import.meta.resolve('@modelcontextprotocol/server/_shims')))
if (sdkPackage.version !== '2.4.0' || createHash('sha256').update(shim).digest('hex') !==
    '374289ae3f0d17734a08aa9ea60730a0b023d1430eab01cb057b04a7d5a83881') {
  throw new Error('Review the MCP tools-only shim and bundled notices for this SDK')
}
const toolsShim = 'src/mcp/tools-only-shim.mjs'
const requiredMcpInputs = [
  'src/common/automation/wireReader.ts', 'src/common/hostFilePublish.ts',
  'src/mcp/base64-format.mjs', 'src/mcp/iso-formats.mjs', toolsShim,
]
// Scrcpy Plus inputs without file-level markers. See docs/maintenance/cli-mcp-migration.md.
const reviewedSources = new Set([
  'src/automation/client.ts', 'src/cli/files.ts', 'src/cli/index.ts', 'src/cli/output.ts',
  'src/automation/profile.ts', 'src/automation/start.ts', 'src/common/automation/descriptions.json',
  'src/common/automation/protocol.ts', 'src/automation/discovery.ts', 'src/mcp/index.ts',
])
const localInputs = new Set()
const notices = new Map()
for (const [entry, output] of [['src/cli/index.ts', 'index.cjs'], ['src/mcp/index.ts', 'mcp.cjs']]) {
  const { metafile } = await build({
    absWorkingDir: root, entryPoints: [entry], plugins: [cliZodFormats, cliVersion], bundle: true, platform: 'node',
    alias: entry === 'src/mcp/index.ts' ? { '@modelcontextprotocol/server/_shims': path.join(root, toolsShim) } : {},
    target: 'node22', format: 'cjs', outfile: path.join(directory, output),
    banner: { js: '#!/usr/bin/env node' }, metafile: true,
  })
  if (audit) await fs.writeFile(path.join(audit, output + '.json'), JSON.stringify(metafile, null, 2) + '\n')
  await fs.chmod(path.join(directory, output), 0o755)
  const [bundle] = Object.values(metafile.outputs)
  if (output === 'mcp.cjs') {
    for (const input of requiredMcpInputs) {
      if (!(bundle.inputs[input]?.bytesInOutput > 0)) throw new Error('Missing standalone MCP input: ' + input)
    }
    if (Object.keys(metafile.inputs).some(input => /\/(?:ajv|cfWorker)Provider-/.test(input))) {
      throw new Error('Review third-party notices for the bundled MCP schema validator')
    }
  }
  for (const [input, { bytesInOutput }] of Object.entries(bundle.inputs)) {
    if (!(bytesInOutput > 0)) continue
    const match = input.match(/^((?:.*\/)?node_modules\/((?:@[^/]+\/)?[^/]+))\//)
    if (!match) {
      if (input !== 'package.json') localInputs.add(input)
      continue
    }
    if (notices.has(match[1])) continue
    const [, location, name] = match
    if (!['@modelcontextprotocol/server', '@modelcontextprotocol/core', 'zod', '@xmldom/xmldom', 'pngjs'].includes(name))
      throw new Error('Review third-party notices for new CLI bundle dependency: ' + name)
    const base = path.resolve(root, location)
    const dependency = JSON.parse(await fs.readFile(path.join(base, 'package.json'), 'utf8'))
    let notice = name + ' ' + dependency.version + '\n' + await fs.readFile(path.join(base, 'LICENSE'), 'utf8')
    if (name === '@modelcontextprotocol/server' || name === 'zod') {
      // These published modules contain code with its own source and attribution.
      const prefix = name === 'zod' ? 'zod' : 'mcp-server'
      const nested = prefix + '-' + dependency.version + '.txt'
      notice += '\n' + await fs.readFile(path.join(root, 'vendor', 'cli-notices', nested), 'utf8')
    }
    notices.set(location, notice)
  }
}
// Keep the local section first, independent of entry order and shared imports.
const mitInputs = [...localInputs].sort()
for (const input of mitInputs) {
  const source = await fs.readFile(path.join(root, input), 'utf8')
  const marked = /^\/\/ SPDX-License-Identifier: MIT\r?$/m.test(source)
  if (!marked && requiredMcpInputs.includes(input)) throw new Error('Missing standalone MCP MIT marker: ' + input)
  if ((!marked && !reviewedSources.has(input)) || /SPDX-License-Identifier:(?! MIT\r?$)/m.test(source))
    throw new Error('Review standalone CLI license: ' + input)
}
const license = await fs.readFile(path.join(root, 'LICENSES/MIT.txt'), 'utf8')
const localNotice = mitInputs.join('\n') + '\n' + license
// esbuild emits its own module interop helpers into both Node executables.
notices.set('esbuild', 'esbuild ' + esbuildVersion + '\n' +
  await fs.readFile(path.join(root, 'node_modules/esbuild/LICENSE.md'), 'utf8'))
await fs.writeFile(path.join(directory, 'THIRD_PARTY_LICENSES.txt'), [localNotice, ...notices.values()].join('\n'))
await fs.writeFile(path.join(directory, 'LICENSE'), license)
const skill = 'skills/scrcpy-plus-automation'
const skillsDirectory = path.join(directory, 'skills')
await fs.mkdir(skillsDirectory, { recursive: true })
if (!(await fs.lstat(skillsDirectory)).isDirectory()) throw new Error('CLI skills output must be a directory')
const skillOutput = path.join(directory, skill)
await fs.rm(skillOutput, { recursive: true, force: true })
await fs.cp(path.join(root, '.agents', skill), skillOutput, { recursive: true })
await fs.writeFile(path.join(directory, 'package.json'), JSON.stringify({
  name: 'scrcpy-plus-cli', version, description: 'Local automation client for Scrcpy Plus',
  license: 'MIT', engines: { node: '>=22.12.0' }, bin: { 'scrcpy-plus': 'index.cjs', 'scrcpy-plus-mcp': 'mcp.cjs' },
  files: ['index.cjs', 'mcp.cjs', skill, 'LICENSE', 'THIRD_PARTY_LICENSES.txt'],
}, null, 2) + '\n')
