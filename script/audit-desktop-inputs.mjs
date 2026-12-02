// Join the two historical trees to the three production builds. Run after build:vendor.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as sass from 'sass'
import { build } from 'vite'

const output = '.superpowers/desktop-inputs'
const relative = id => path.relative('.', id).split(path.sep).join('/')
const gitFiles = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trimEnd().split('\n')
const sources = new Map()
function list(files, origin) {
  for (const file of files) {
    if (!sources.has(file)) sources.set(file, { origin, outputs: new Set(), resolved: new Set() })
  }
}

list(gitFiles('ls-tree', '-r', '--name-only', '2b1439f', 'src', 'index.html', 'package.json')
  .filter(file => file !== 'src/share' && file !== 'src/renderer/icon'), 'Echo')
list(gitFiles('ls-tree', '-r', '--name-only', '3d0720b', 'src/share'), 'electron-share')
list(gitFiles('ls-files', 'src/share'), 'later shared path')
// Known moves, line matches and replacement modules enumerated in the migration records.
list([
  'src/main/lib/hdc/onlineBundleInfo.ts', 'src/main/lib/hdc/processList.ts', 'src/main/lib/hdc/bundleList.ts',
  'src/renderer/assets/default-icon.svg', 'src/renderer/main/components/application/ApplicationActions.tsx',
  'src/renderer/main/lib/screenshotPng.ts',
  'src/renderer/main/store/panelPreferences.ts', 'src/renderer/screencast/lib/pointerPosition.ts',
  'src/renderer/native-mirror/App.tsx', 'src/renderer/native-mirror/Toolbar.tsx',
  'src/renderer/screencast/components/ToolbarToggle.tsx',
  ...['Workspace.tsx', 'Workspace.module.scss', 'DeviceSwitcher.tsx', 'Panel.tsx', 'Panel.module.scss']
    .map(name => 'src/renderer/main/components/workspace/' + name),
  ...['SettingsContent.tsx', 'SettingsContent.module.scss'].map(name => 'src/renderer/main/components/settings/' + name),
], 'follow-up path')

// File overlap is a navigation aid. The component record describes which behavior each PR covers.
const componentMerges = {
  95: 'd1e93b0', 115: '8e48309', 118: 'd4b4be2', 119: 'bd33814', 120: '60dea04', 122: '64cfdda',
  127: '6299559', 128: '2a964a9', 129: '2bc299b', 130: 'edf077d', 131: '3d39ac6', 132: 'd3a43b9',
  133: '10a2fb8', 134: '93d0797', 135: '9cb8605', 136: 'ae55c78', 137: 'a9d4d7e', 138: '5173f34',
  139: 'e895698', 140: '42cdccd', 142: '45b1141', 145: '8e4b259',
}
const touchedBy = new Map()
for (const [pr, merge] of Object.entries(componentMerges)) {
  for (const file of gitFiles('diff', '--name-only', '--no-renames', merge + '^1', merge, '--', 'src', 'index.html', 'package.json')) {
    if (!touchedBy.has(file)) touchedBy.set(file, [])
    touchedBy.get(file).push('#' + pr)
  }
}

const hashes = []
const pkg = JSON.parse(await readFile('package.json', 'utf8'))
const injectedMetadata = [
  [/\bPRODUCT_NAME\b/, JSON.stringify(pkg.productName)],
  [/\bVERSION\b/, JSON.stringify(pkg.version)],
]
for (const [target, configFile] of [['main', 'vite.main.ts'], ['preload', 'vite.preload.ts'], ['renderer', 'vite.config.ts']]) {
  const bundle = await build({ configFile, logLevel: 'warn', plugins: [{
    name: 'observe-desktop-inputs',
    generateBundle() {
      for (const id of this.getModuleIds()) {
        if (path.isAbsolute(id)) sources.get(relative(id))?.resolved.add(target)
      }
    },
  }] })
  for (const entry of [bundle].flat().flatMap(result => result.output)) {
    const file = `dist/${target}/${entry.fileName}`
    const bytes = await readFile(file)
    hashes.push(createHash('sha256').update(bytes).digest('hex') + '  ' + file)
    if (entry.type === 'asset') {
      if (file === 'dist/renderer/index.html') sources.get('index.html').outputs.add(file)
      if (entry.name === 'default-icon.svg' && bytes.equals(await readFile('src/renderer/assets/default-icon.svg'))) {
        sources.get('src/renderer/assets/default-icon.svg').outputs.add(file)
      }
      continue
    }
    for (const [id, module] of Object.entries(entry.modules)) {
      if (!path.isAbsolute(id)) continue
      const source = relative(id)
      const row = sources.get(source)
      if (row && module.renderedLength > 0) row.outputs.add(file)
      // Vite also reads package.json in its config and inlines these values before Rollup.
      if (target === 'renderer' && module.code && /^src\/.*\.tsx?$/.test(source)) {
        const input = await readFile(id, 'utf8')
        if (injectedMetadata.some(([name, literal]) => name.test(input) && module.code.includes(literal))) {
          sources.get('package.json').outputs.add(file)
        }
      }
      if (!/\.(scss|css)$/.test(source) || !source.startsWith('src/')) continue
      const styles = [source]
      if (source.endsWith('.scss')) {
        // Rollup sees the stylesheet entry. Sass exposes its transitive @use inputs separately.
        const { loadedUrls } = sass.compile(id, { logger: sass.Logger.silent })
        styles.push(...loadedUrls.filter(url => url.protocol === 'file:').map(url => relative(fileURLToPath(url))))
      }
      for (const style of styles) {
        for (const css of entry.viteMetadata.importedCss) sources.get(style)?.outputs.add('dist/renderer/' + css)
      }
    }
  }
}

const baseline = '87e36e54'
const baselinePaths = new Set(gitFiles('ls-tree', '-r', '--name-only', baseline, 'src', 'index.html', 'package.json'))
const rows = ['source\torigin\tboundary lines at #152\tcomponent PRs touching path\tproduction outputs']
for (const file of [...sources.keys()].sort()) {
  const { origin, outputs, resolved } = sources.get(file)
  let boundary = 'n/a'
  if (baselinePaths.has(file) && /\.(ts|tsx|css|scss|json|html)$/.test(file)) {
    const start = file.startsWith('src/share/') ? '3d0720b' : '2b1439f'
    const blame = execFileSync('git', ['blame', '-w', '-M', '-C', '-C', '--line-porcelain', start + '..' + baseline, '--', file],
      { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 })
    boundary = String((blame.match(new RegExp('^' + start + '[0-9a-f]+ [0-9]+ ', 'gm')) || []).length)
  }
  let result = 'outside these three build graphs'
  if (!existsSync(file)) result = 'removed'
  if (resolved.size) result = 'resolved by ' + [...resolved].join(', ') + '; no separate payload'
  if (outputs.size) result = [...outputs].sort().join(', ')
  rows.push([file, origin, boundary, touchedBy.get(file)?.join(', ') || '-', result].join('\t'))
}
await mkdir(output, { recursive: true })
await writeFile(path.join(output, 'sources.tsv'), rows.join('\n') + '\n')
await writeFile(path.join(output, 'sha256.txt'), hashes.sort().join('\n') + '\n')
console.log(`${sources.size} source paths, ${hashes.length} output files in ${output}`)
