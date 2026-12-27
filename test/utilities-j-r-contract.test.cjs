const assert = require('node:assert/strict')
const path = require('node:path')
const { test } = require('node:test')
const ts = require('typescript')
const packageDir = process.env.UTILITIES_TEST_PACKAGE || path.dirname(require.resolve('@scrcpy-plus/utilities/JsonTransformer'))
const load = name => require(path.join(packageDir, name))

test('JsonTransformer and LinkedList declarations match their supported operations', () => {
  const filename = path.resolve(packageDir, 'contract-probe.ts')
  const input = String.raw`
import JsonTransformer = require('./JsonTransformer')
import LinkedList = require('./LinkedList')
const empty = new JsonTransformer()
const data = empty.set([1, 2]).map((number: number) => number * 2)
  .filter((number: number) => number > 1)
  .compute((items: number[]) => items.join(':'))
data.set('some.key', 1)
const list = new LinkedList()
function remove(node: LinkedList.Node) {
  list.rmNode(node)
  list.delNode(node)
}
const emptyHead: LinkedList.Node | null = list.head
if (emptyHead) remove(emptyHead)
`
  const options = { noEmit: true, strict: true, skipLibCheck: true, types: [],
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.Node16 }
  const host = ts.createCompilerHost(options)
  const readFile = host.readFile
  host.readFile = name => path.resolve(name) === filename ? input : readFile(name)
  const diagnostics = ts.getPreEmitDiagnostics(ts.createProgram([filename], options, host))
  assert.deepEqual(diagnostics.map(item => ts.flattenDiagnosticMessageText(item.messageText, '\n')), [])
})

test('LinkedList rejects a detached node while retaining the declared removal alias', () => {
  const LinkedList = load('LinkedList')
  const list = new LinkedList()
  list.push('keep')
  list.push('discard')
  const removed = list.tail
  assert.equal(list.pop(), 'discard')
  assert.throws(() => list.rmNode(removed), /does not belong/)
  assert.deepEqual(list.toArr(), ['keep'])
  list.delNode(list.head)
  assert.deepEqual(list.toArr(), [])
  assert.equal(list.size, 0)
})

test('normalization, queries and memoization treat special literal names as data', () => {
  const parsed = load('query').parse('constructor=first&constructor=second&__proto__=literal')
  assert.equal(Object.getPrototypeOf(parsed), Object.prototype)
  assert.deepEqual(parsed.constructor, ['first', 'second'])
  assert.equal(Object.hasOwn(parsed, '__proto__'), true)
  assert.equal(parsed.__proto__, 'literal')
  assert.equal(load('normalizeHeader')('constructor'), 'Constructor')

  let calls = 0
  const memo = load('memoize')(() => ({ call: ++calls }))
  const first = memo('__proto__')
  assert.equal(first.call, 1)
  assert.equal(memo('__proto__'), first)
  assert.equal(calls, 1)
})

test('Utilities Promise.all counts a custom thenable at most once', async () => {
  const PromiseCompat = load('Promise')
  let finish
  const second = new PromiseCompat(resolve => { finish = resolve })
  const values = [
    { then(resolve) { resolve('first'); resolve('extra') } },
    second,
  ]
  let resolved = false
  const combined = PromiseCompat.all(values).then(items => { resolved = true; return items })
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(resolved, false)
  finish('second')
  assert.deepEqual(await combined, ['first', 'second'])
})

test('mutual Utilities Promise adoption stays pending and leaves independent promises usable', async () => {
  const PromiseCompat = load('Promise')
  let resolveFirst, resolveSecond
  const first = new PromiseCompat(resolve => { resolveFirst = resolve })
  const second = new PromiseCompat(resolve => { resolveSecond = resolve })
  resolveFirst(second)
  resolveSecond(first)
  let settled = 0
  const mark = () => { settled++ }
  first.then(mark, mark)
  second.then(mark, mark)
  assert.equal(await PromiseCompat.resolve('independent'), 'independent')
  assert.equal(settled, 0)
})
