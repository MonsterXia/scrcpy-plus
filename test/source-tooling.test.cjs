// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const path = require('node:path')
const test = require('node:test')

const root = path.resolve(__dirname, '..')

test('the app TS project resolves both Vite aliases and includes its consumers', () => {
  const ts = require('typescript')
  const project = ts.getParsedCommandLineOfConfigFile(path.join(root, 'tsconfig.json'), {}, ts.sys)
  assert.deepEqual(project.errors, [])
  const includedFiles = new Set(project.fileNames.map(file => path.normalize(file)))
  for (const file of ['src/main/index.ts', 'src/preload/index.ts', 'src/renderer/main.tsx']) {
    assert.ok(includedFiles.has(path.join(root, file)), file)
  }
  const entry = path.join(root, 'src/renderer/main.tsx')
  for (const id of ['common/util', 'share/common/log']) {
    const { resolvedModule } = ts.resolveModuleName(id, entry, project.options, ts.sys)
    assert.equal(path.resolve(resolvedModule.resolvedFileName), path.join(root, 'src', id + '.ts'))
  }
})

test('lint checks TSX and unused variables while allowing the existing type escapes', async () => {
  const { ESLint } = require('eslint')
  const eslint = new ESLint({ cwd: root })
  assert.ok(await eslint.isPathIgnored('src/common/wire.d.ts'))
  const [result] = await eslint.lintText([
    '// @ts-ignore',
    'const unused: any = process.env.TITLE',
    'export default <main />',
  ].join('\n'), { filePath: 'src/renderer/example.tsx' })
  assert.deepEqual(result.messages.map(message => message.ruleId), ['@typescript-eslint/no-unused-vars'])
})

test('format uses the same root style for desktop source and build scripts', async () => {
  const prettier = require('prettier')
  const format = async (source, file) => {
    const filepath = path.join(root, file)
    return prettier.format(source, { ...await prettier.resolveConfig(filepath), filepath })
  }
  assert.equal(await format('const title="测试";', 'script/example.mjs'), "const title = '测试'\n")
  assert.equal(await format('.app{font-family:"Open Sans",sans-serif;}', 'src/renderer/example.scss'),
    ".app {\n  font-family: 'Open Sans', sans-serif;\n}\n")
  const words = ['scrcpy', 'several long strings which require one more line', 'example more than eighty columns']
  assert.equal(await format('const words=' + JSON.stringify(words), 'src/main/example.ts'),
    "const words = [\n" + words.map(word => `  '${word}',\n`).join('') + ']\n')
})
