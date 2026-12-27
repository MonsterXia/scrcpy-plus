// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const { test } = require('node:test')

const packageDir = resolve(process.env.UTILITIES_TEST_PACKAGE || resolve(__dirname, '../vendor/packages/utilities'))
const load = name => require(resolve(packageDir, name + '.js'))
const modules = ['cliHelp', 'parseArgs', 'ini', 'sizeof', 'splitPath', 'table', 'template', 'moment', 'toDate', 'Validator']

test('format and CLI helpers retain their deep paths and both environment exports', () => {
  for (const entry of ['node', 'browser']) {
    const index = readFileSync(resolve(packageDir, entry + '.js'), 'utf8')
    const types = readFileSync(resolve(packageDir, entry + '.d.ts'), 'utf8')
    for (const name of modules) {
      assert.ok(index.includes(`exports.${name} = require('./${name}');`), `${entry}: ${name}`)
      assert.ok(types.includes(`export import ${name} = require('./${name}');`), `${entry} types: ${name}`)
      assert.ok(load(name))
    }
  }
})

test('cliHelp preserves colors, display-width alignment, empty sections and input data', () => {
  const cliHelp = load('cliHelp')
  const cyan = value => `\x1b[36m${value}\x1b[39m`
  const yellow = value => `\x1b[33m${value}\x1b[39m`
  const options = [{ name: '标签', desc: 'wide' }, { name: 'a', shorthand: 'b', desc: 'short' }]
  const command = { name: 'run', desc: 'desc', usage: ['<x>', ''], options }
  assert.equal(cliHelp(command), [
    'Usage:', '', `  ${cyan('run')} <x>`, `  ${cyan('run')} `, '',
    'Options:', '', `  ${yellow('    --标签  ')} wide`, `  ${yellow('-b, --a   ')} short`, '',
    'Description:', '', '  desc',
  ].join('\n'))
  assert.deepEqual(options.map(option => option.name), ['标签', 'a'])
  assert.equal(cliHelp({ ...command, usage: 'cmd', options: [] }), [
    'Usage:', '', `  ${cyan('run')} cmd`, '', 'Options:', '', '', 'Description:', '', '  desc',
  ].join('\n'))
  assert.equal(cliHelp({ name: 'tool', usage: [], commands: [
    { ...command, name: '宽', desc: 'cn' }, { ...command, name: 'x', desc: 'eng' },
  ] }), [
    'Usage:', '', '', 'Commands:', '', `  ${yellow('宽 ')} cn`, `  ${yellow('x ')} eng`, '',
    `Run '${cyan('tool help <command>')}' for more information on a specific command`,
  ].join('\n'))
})

test('parseArgs retains long-flag consumption, coercion and short boolean groups', () => {
  const parseArgs = load('parseArgs')
  const options = {
    names: { port: 'number', watch: 'boolean', verbose: 'boolean', output: 'string' },
    shorthands: { port: 'p', watch: 'w', verbose: 'v', output: 'o' },
  }
  assert.deepEqual(parseArgs([
    'file', '--port', '0x10', '--watch', '--output', 'dst', '-vop', '--unknown', '--', '-', '--port', '-5',
    '--verbose', 'false',
  ], options), { remain: ['file', 'dst', '--unknown', '--', '-'], port: 16, watch: true, verbose: false })
  assert.deepEqual(parseArgs(['-vw', '--output', '', '--watch'], options), {
    remain: [''], verbose: true, watch: true,
  })
  const defaults = {}
  assert.deepEqual(parseArgs(['p', '--other', 'value', '-x'], defaults), { remain: ['p', '--other', 'value'] })
  assert.deepEqual(defaults, { names: {}, shorthands: {} })
})

test('ini retains nested sections, repeated keys, literal values and serialization order', () => {
  const ini = load('ini')
  assert.deepEqual(ini.parse([
    '# comment', 'flag', 'enabled = false', 'nullable = null', 'blank=', 'tags[]=a', 'tags=b',
    '[app.db]', 'user = alice ; literal', '[app.db]', 'port=80',
  ].join('\r\n')), {
    flag: true, enabled: false, nullable: null, blank: '', tags: ['a', 'b'],
    app: { db: { user: 'alice ; literal', port: '80' } },
  })
  assert.deepEqual(ini.parse('x=1\nx[]=2\n[]'), { x: '2', '': [true] })
  assert.equal(ini.stringify({ empty: {}, tags: ['a', 'b'], child: { ok: false }, n: null }, {
    section: 'root', whitespace: true,
  }), '[root]\ntags[] = a\ntags[] = b\nn = null\n\n[root.child]\nok = false\n')
  assert.equal(ini.stringify.length, 1)
})

test('sizeof visits shared objects once and retains array, string and Buffer accounting', () => {
  const sizeof = load('sizeof')
  const shared = { text: '🙂' }
  const root = { left: shared, right: shared, buffer: Buffer.alloc(3), sparse: [true, , 4] }
  root.self = root
  root.sparse.extra = 'ignored'
  assert.equal(sizeof(root), (4 + 5 + 6 + 6 + 4 + 4) * 2 + 4 + 3 + 4 + 8)
  assert.equal(sizeof([null, undefined, () => 0, new Uint8Array([1, 2])]), 20)
})

test('splitPath preserves both separators, trailing separators and dotfile rules', () => {
  const splitPath = load('splitPath')
  for (const [path, dir, name, ext] of [
    ['C:\\work/mix.tar.gz\\', 'C:\\work/', 'mix.tar.gz', '.gz'],
    ['a/.env', 'a/', '.env', ''],
    ['..env', '', '..env', '.env'],
    ['a\\..', 'a\\', '..', ''],
    ['...', '', '...', '.'],
    ['a.', '', 'a.', '.'],
    ['///', '', '', ''],
    ['\n/a\n', '\n/', 'a\n', ''],
  ]) assert.deepEqual(splitPath(path), { dir, name, ext })
})

test('table preserves border defaults, column widths, ragged rows and input data', () => {
  const table = load('table')
  const rows = [['汉', 'A'], ['xy']]
  const border = { topJoin: '-' }
  const options = { border }
  assert.equal(table(rows, options), '┌────-───┐\n│ 汉 │ A │\n├────┼───┤\n│ xy │   │\n└────┴───┘')
  assert.deepEqual(rows, [['汉', 'A'], ['xy']])
  assert.equal(options.border, border)
  assert.equal(border.topBody, '─')
  assert.deepEqual(options.columns, [
    { width: 4, paddingLeft: 1, paddingRight: 1 },
    { width: 3, paddingLeft: 1, paddingRight: 1 },
  ])
  assert.equal(table([]), '┌┐\n')
  assert.equal(table.length, 1)
  assert.throws(() => table([['x']], Object.freeze({ border: {} })), TypeError)
})

test('table.parse recognizes aligned separators and keeps spaced trailing values', () => {
  const table = load('table')
  assert.deepEqual(table.parse(table([['x', 'y'], ['a', 'b']])), [['x', 'y'], ['a', 'b']])
  const options = { border: { bodyLeft: '', bodyRight: '', bodyJoin: ' ' } }
  assert.deepEqual(table.parse(' x  y\n a  b c', options), [['x', 'y'], ['a', 'b c']])
  assert.deepEqual(table.parse('alpha', options), [[]])
  assert.throws(() => table.parse(''), TypeError)
  assert.equal(table.parse.length, 1)
})

test('fallback array and key detection remain observable through sizeof and cliHelp', () => {
  const arrayLike = { 0: 5, length: 1, [Symbol.toStringTag]: 'Array' }
  assert.equal(load('sizeof')(arrayLike), load('isArr')(arrayLike) ? 8 : 30)
  const command = { name: 'run', usage: 'cmd', desc: 'desc' }
  if (load('keys') === Object.keys) {
    assert.throws(() => load('cliHelp')(command), TypeError)
    assert.throws(() => load('cliHelp')({ ...command, options: undefined }), TypeError)
  } else {
    assert.throws(() => load('cliHelp')(command), ReferenceError)
    assert.equal(load('cliHelp')({ ...command, options: undefined }),
      'Usage:\n\n  \x1b[36mrun\x1b[39m cmd\n\nDescription:\n\n  desc')
  }
})

test('template compiles evaluation, interpolation, escaping and print in a shared scope', () => {
  const template = load('template')
  const helpers = { wrap: value => `[${value}]` }
  const render = template('\\\r\n\u2028<% for(var i=0;i<list.length;i++) { print(util.wrap(list[i])); } %>' +
    '<%- html %><%= nil %><%= zero %>|<% print("x", null, "y"); %>', helpers)
  assert.equal(render({ list: ['one', 'two'], html: '<&', nil: null, zero: 0 }), '\\\r\n\u2028[one][two]&lt;&amp;0|xy')
  assert.equal(helpers.escape, load('escape'))
  assert.equal(template('<%= this === globalThis %>')(), 'true')
  assert.throws(() => template('<% if ( %>'), SyntaxError)
  assert.throws(() => template('<%= unknownName %>')(), ReferenceError)
})

test('toDate preserves Date identity, local calendar parsing and invalid results', () => {
  const toDate = load('toDate')
  const date = new Date(123)
  const invalid = new Date(NaN)
  assert.equal(toDate(date), date)
  assert.equal(toDate(invalid), invalid)
  assert.equal(+toDate(new String('2024-0231')), +new Date(2024, 1, 31))
  assert.equal(+toDate('0001-01-01'), +new Date(1, 0, 1))
  assert.equal(+toDate(-1), -1)
  assert.ok(Number.isNaN(+toDate('invalid')))
  const now = Date.now()
  const defaulted = +toDate(0)
  assert.ok(defaulted >= now && defaulted <= Date.now())
})

test('moment keeps local date arithmetic, mutable setters and legacy diff rounding', () => {
  const moment = load('moment')
  const backing = new Date(2024, 0, 31, 14, 5, 6, 789)
  const value = moment(backing)
  assert.deepEqual(value.toArray(), [2024, 0, 31, 14, 5, 6, 789])
  assert.equal(value.toString(), backing.toUTCString())
  assert.equal(value.toJSON(), backing.toISOString())
  assert.equal(value.month(null), 0)
  const clone = value.clone()
  assert.equal(value.add(1, 'M'), value)
  assert.deepEqual(value.toArray(), [2024, 2, 2, 14, 5, 6, 789])
  assert.equal(+backing, +value)
  assert.ok(clone.isBefore(value))
  assert.ok(value.isAfter(clone))
  assert.equal(+clone.toDate(), +new Date(2024, 0, 31, 14, 5, 6, 789))
  assert.equal(moment('20240201').daysInMonth(), 29)
  assert.deepEqual(moment('20240201').endOf('month').toArray(), [2024, 1, 29, 23, 59, 59, 999])
  assert.equal(moment('20240115').diff('20240201', 'months', true), -17 / 31)
  assert.equal(moment('20240115').diff('20240201', 'months', false), 0)
  assert.equal(moment(-1).unix(), -1)
  assert.equal(moment('20240115').endOf('date').isValid(), false)
  assert.throws(() => moment('invalid').toISOString(), RangeError)
})

test('Validator retains rule ordering, nested lookup, replaceable plugins and callback arguments', () => {
  const Validator = load('Validator')
  const original = Validator.plugins
  const calls = []
  function rule(value, key) {
    calls.push(['rule', value, key])
    return 'overridden by plugin'
  }
  const options = { 'user.score': { required: true, check: rule }, finish: value => value === 1 }
  const validator = new Validator(options)
  try {
    Validator.plugins = { ...original }
    Validator.addPlugin('check', (value, key, config) => {
      calls.push(['plugin', value, key, config])
      return value > 0 || 'too low'
    })
    options.ignored = () => false
    assert.equal(validator.validate(null), 'user.score is required')
    assert.equal(validator.validate({ user: { score: 0 }, finish: 1 }), 'too low')
    assert.equal(validator.validate({ 'user.score': 2, user: { score: 0 }, finish: 1 }), true)
    assert.deepEqual(calls, [
      ['rule', 0, 'user.score'], ['plugin', 0, 'user.score', rule],
      ['rule', 2, 'user.score'], ['plugin', 2, 'user.score', rule],
    ])
    const regexp = new Validator({ code: { regexp: /^a/g } })
    assert.equal(regexp.validate({ code: 'a' }), true)
    assert.equal(regexp.validate({ code: 'a' }), 'code should match given regexp /^a/g')
  } finally {
    Validator.plugins = original
  }
})
