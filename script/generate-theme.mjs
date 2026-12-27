// SPDX-License-Identifier: MIT
import { readFile, writeFile } from 'node:fs/promises'

const source = new URL('../src/common/theme.json', import.meta.url)
const { metrics, appearance, logTagColors, fontFamilyCode } = JSON.parse(await readFile(source, 'utf8'))
const header = '// SPDX-License-Identifier: MIT\n// Generated from src/common/theme.json by npm run gen:theme.\n'
const declarations = Object.entries(metrics).map(([name, value]) => `$${name}: ${value};`)

for (const mode of ['light', 'dark']) {
  const suffix = mode === 'dark' ? '-dark' : ''
  for (const [name, palette] of Object.entries(appearance)) {
    declarations.push(`$${name}${suffix}: ${palette[mode]};`)
  }
  for (const [family, ramp] of Object.entries(logTagColors)) {
    // The log renderer names the five visible shades 6 through 10.
    if (ramp[mode].length !== 5) throw new Error(`Expected five ${mode} shades for ${family}`)
    ramp[mode].forEach((color, index) => {
      declarations.push(`$${family}-${index + 6}${suffix}: ${color};`)
    })
  }
}

const runtime = {
  colorBgContainer: appearance['color-bg-container'].light,
  colorBgContainerDark: appearance['color-bg-container'].dark,
  colorPrimary: appearance['color-primary'].light,
  colorSuccess: appearance['color-success'].light,
  fontFamilyCode,
}
const exports = Object.entries(runtime).map(([name, value]) => `export const ${name} = ${JSON.stringify(value)}`)
await writeFile(new URL('theme.ts', source), header + exports.join('\n') + '\n')
await writeFile(new URL('../renderer/theme.scss', source), header + declarations.join('\n') + '\n')
