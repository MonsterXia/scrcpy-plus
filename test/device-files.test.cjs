// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')
const { test } = require('node:test')
const { execFile } = require('node:child_process')
const { promisify } = require('node:util')
const shell = promisify(execFile)
const { buildSync } = require('esbuild')

const code = buildSync({
  entryPoints: ['src/main/lib/devices/deviceFileOperations.ts'],
  bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent',
}).outputFiles[0].text
const compiled = { exports: {} }
new Function('module', 'exports', 'require', code)(compiled, compiled.exports, require)
const { validateDeviceFileRequest, downloadDeviceFile, uploadDeviceFile, mutateDeviceFile } = compiled.exports

test('file requests stay inside the named folder and reject unsupported operations', () => {
  const list = { op: 'list', path: '/' }
  assert.deepEqual(validateDeviceFileRequest(list), list)
  const rename = { op: 'rename', path: '/storage/中文 folder', name: "O'Neil.txt", newName: '-leading.txt' }
  assert.deepEqual(validateDeviceFileRequest(rename), rename)
  for (const directory of ['relative', '/a/../b', '/a//b', '/a/.', '/a\0b', '/a\n']) {
    assert.throws(() => validateDeviceFileRequest({ ...list, path: directory }), { code: 'invalid' })
  }
  for (const name of ['', '.', '..', 'nested/a', '\r', '字'.repeat(86)]) {
    assert.throws(() => validateDeviceFileRequest({ op: 'delete', path: '/', name }), { code: 'invalid' })
  }
  assert.throws(() => validateDeviceFileRequest({ op: 'shell', path: '/' }), { code: 'invalid' })
})

test('generated mutations quote shell metacharacters and distinguish nonempty folders', async () => {
  let command
  const backend = {
    async shell(source) {
      command = source
      return 'SCRCPY_FILES:notEmpty'
    },
  }
  await assert.rejects(mutateDeviceFile(backend, { op: 'delete', path: '/docs', name: "O'Neil; $(text)" }), { code: 'notEmpty' })
  assert.ok(command.includes(`'/docs/O'"'"'Neil; $(text)'`))
  assert.match(command, /\brmdir\b/)
  assert.doesNotMatch(command, /\brm -r/)
})

test('downloads verify completed bytes before publishing and never replace an existing host file', async t => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'scrcpy-file-test-'))
  t.after(() => fs.rm(folder, { recursive: true, force: true }))
  const destination = path.join(folder, 'output')
  const signal = new AbortController().signal
  const backend = {
    signal,
    shell: async () => 'SCRCPY_FILES:4',
    receive: async (_remote, local) => fs.writeFile(local, 'partial'),
  }
  await assert.rejects(downloadDeviceFile(backend, '/source', destination), { code: 'incomplete' })
  assert.deepEqual(await fs.readdir(folder), [])

  backend.receive = async (_remote, local) => {
    await fs.writeFile(local, 'done')
    await fs.writeFile(destination, 'existing')
  }
  await assert.rejects(downloadDeviceFile(backend, '/source', destination), { code: 'exists' })
  assert.equal(await fs.readFile(destination, 'utf8'), 'existing')
  assert.deepEqual(await fs.readdir(folder), ['output'])

  await fs.unlink(destination)
  backend.receive = async (_remote, local) => fs.writeFile(local, 'done')
  await downloadDeviceFile(backend, '/source', destination)
  assert.equal(await fs.readFile(destination, 'utf8'), 'done')
})

test('a truncated or cancelled upload cleans only the current stage and never renames it', async t => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'scrcpy-file-test-'))
  t.after(() => fs.rm(folder, { recursive: true, force: true }))
  const source = path.join(folder, "中文 O'Neil")
  await fs.writeFile(source, 'test')
  for (const cancel of [false, true]) {
    const controller = new AbortController()
    const calls = []
    const backend = {
      signal: controller.signal,
      async shell(command) {
        calls.push(command)
        return command.includes('stat -c') ? 'SCRCPY_FILES:3' : 'SCRCPY_FILES:ok'
      },
      async send(input, remote) {
        assert.equal(input, source)
        assert.match(remote, /^\/docs\/\.scrcpy-plus-[a-f0-9-]+\/upload$/)
        if (cancel) controller.abort()
      },
    }
    await assert.rejects(uploadDeviceFile(backend, '/docs', source), cancel ? { name: 'AbortError' } : { code: 'incomplete' })
    assert.equal(calls.some(command => command.includes('publish')), false)
    assert.match(calls.at(-1), /^rm -f '\/docs\/\.scrcpy-plus-[a-f0-9-]+\/upload'; rmdir /)
  }
})


test('remote rename requests no-replace publication', async () => {
  const moves = []
  const backend = {
    async moveWithoutReplacing(source, destination) {
      moves.push([source, destination])
      throw new compiled.exports.DeviceFileFailure('exists')
    },
    async shell() { throw new Error('A shell move cannot guarantee no replacement') },
  }
  await assert.rejects(mutateDeviceFile(backend, {
    op: 'rename', path: '/docs', name: 'original', newName: 'taken',
  }), { code: 'exists' })
  assert.deepEqual(moves, [['/docs/original', '/docs/taken']])
})

test('upload cancellation still cleans a directory created before its acknowledgement', async t => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'scrcpy-file-test-'))
  t.after(() => fs.rm(folder, { recursive: true, force: true }))
  const source = path.join(folder, 'upload.txt')
  await fs.writeFile(source, 'test')
  const controller = new AbortController()
  const calls = []
  const backend = {
    signal: controller.signal,
    async shell(command) {
      calls.push(command)
      if (command.includes('mkdir')) {
        controller.abort()
        throw controller.signal.reason
      }
      return ''
    },
    async send() { assert.fail('Cancelled file must not be sent') },
  }
  await assert.rejects(uploadDeviceFile(backend, '/docs', source), { name: 'AbortError' })
  assert.match(calls.at(-1), /^rmdir '\/docs\/\.scrcpy-plus-[a-f0-9-]+'$/)
})

test('download uses an exclusive fallback on volumes without hard links', async t => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'scrcpy-file-test-'))
  t.after(() => fs.rm(folder, { recursive: true, force: true }))
  const mockFs = {
    ...fs,
    async link() { throw Object.assign(new Error('No hard links on this volume'), { code: 'ENOTSUP' }) },
  }
  const local = { exports: {} }
  new Function('module', 'exports', 'require', code)(local, local.exports, id => id === 'node:fs/promises' ? mockFs : require(id))
  const destination = path.join(folder, 'output')
  const backend = {
    signal: new AbortController().signal,
    shell: async () => 'SCRCPY_FILES:4',
    receive: async (_remote, local) => fs.writeFile(local, 'done'),
  }
  await local.exports.downloadDeviceFile(backend, '/source', destination)
  assert.equal(await fs.readFile(destination, 'utf8'), 'done')
  await assert.rejects(local.exports.downloadDeviceFile(backend, '/source', destination), { code: 'exists' })
  assert.equal(await fs.readFile(destination, 'utf8'), 'done')
  assert.deepEqual(await fs.readdir(folder), ['output'])
})

test('the exclusive device copy preserves a target that appears after the preliminary check',
  { skip: process.platform === 'win32' }, async t => {
    const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'scrcpy-file-test-'))
    t.after(() => fs.rm(folder, { recursive: true, force: true }))
    const source = path.join(folder, 'source')
    const target = path.join(folder, 'target')
    await fs.writeFile(source, 'fixture')
    const backend = compiled.exports.createDeviceFileBackend({
      signal: new AbortController().signal,
      async shell(command) {
        // Model a competing writer just before the exclusive redirection.
        const race = command
          .replaceAll('[ "$1" -ef /proc/self/fd/0 ]', '[ -f "$1" ]')
          .replace('set -C || exit 3', 'printf competing >"$2"\n    set -C || exit 3')
        return (await shell('/bin/sh', ['-c', 'ln() { return 1; }\n' + race])).stdout
      },
    })
    await assert.rejects(backend.moveWithoutReplacing(source, target, true), { code: 'exists' })
    assert.equal(await fs.readFile(target, 'utf8'), 'competing')
    assert.equal(await fs.readFile(source, 'utf8'), 'fixture')
  })

test('a same-name device rename conflict restores the original or retains a recoverable copy',
  { skip: process.platform === 'win32' }, async t => {
    const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'scrcpy-file-test-'))
    t.after(() => fs.rm(folder, { recursive: true, force: true }))
    for (const bothTaken of [false, true]) {
      const directory = path.join(folder, String(bothTaken))
      await fs.mkdir(directory)
      const source = path.join(directory, 'source')
      const target = path.join(directory, 'target')
      await fs.writeFile(source, 'fixture')
      const backend = compiled.exports.createDeviceFileBackend({
        signal: new AbortController().signal,
        async shell(command) {
          // BSD tools omit Toybox's -T. Both commands below operate on
          // explicitly named fixture files in a private test directory.
          const fixture = `
destination=$1
original=$2
both_taken=$3
mv() { shift; command mv "$@"; }
ln() {
  shift
  if [ "$2" = "$destination" ]; then
    printf competing >"$destination"
    if [ "$both_taken" = true ]; then printf recreated >"$original"; fi
    return 1
  fi
  command ln "$@"
}
`
          return (await shell('/bin/sh', ['-c', fixture + command, 'shell-fixture', target, source, String(bothTaken)])).stdout
        },
      })
      let recoveryPath
      await assert.rejects(backend.moveWithoutReplacing(source, target), error => {
        recoveryPath = error.recoveryPath
        return error.code === (bothTaken ? 'renameRecovery' : 'exists')
      })
      assert.equal(await fs.readFile(target, 'utf8'), 'competing')
      assert.equal(await fs.readFile(source, 'utf8'), bothTaken ? 'recreated' : 'fixture')
      if (bothTaken) assert.equal(await fs.readFile(recoveryPath, 'utf8'), 'fixture')
      else assert.deepEqual((await fs.readdir(directory)).sort(), ['source', 'target'])
    }
  })

test('a failed exclusive device copy removes only its own incomplete destination',
  { skip: process.platform === 'win32' }, async t => {
    const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'scrcpy-file-test-'))
    t.after(() => fs.rm(folder, { recursive: true, force: true }))
    for (const scenario of ['upload', 'rename', 'replacement', 'quarantine-race', 'detached-success']) {
      const directory = path.join(folder, scenario)
      const target = path.join(directory, 'target')
      const source = path.join(directory, 'source')
      await fs.mkdir(directory)
      await fs.writeFile(source, 'original bytes')
      const backend = compiled.exports.createDeviceFileBackend({
        signal: new AbortController().signal,
        async shell(command) {
          const fixture = `
destination=$1
owned=$2
scenario=$3
mv() {
  shift
  if [ "$scenario" = quarantine-race ] && [ "$1" = "$destination" ]; then
    command rm "$destination"
    printf competing >"$destination"
  fi
  command mv "$@"
}
ln() {
  shift
  if [ "$2" = "$destination" ]; then return 1; fi
  command ln "$@"
}
cat() {
  command ln "$destination" "$owned" || return 1
  printf partial
  case "$scenario" in
    replacement|detached-success)
      command rm "$destination"
      printf competing >|"$destination"
      ;;
  esac
  [ "$scenario" = detached-success ]
}
`
          // macOS /dev/fd does not expose the original inode. The fixture
          // holds a hard link to the open output as an identity witness.
          const portable = command
            .replaceAll('[ "$1" -ef /proc/self/fd/0 ]', '[ -f "$1" ]')
            .replaceAll('"$outputFd"', '"$owned"')
            .replaceAll('[ -f /proc/self/fd/1 ]', '[ -f "$destination" ]')
          return (await shell('/bin/sh', ['-c', fixture + portable, 'shell-fixture',
            target, path.join(directory, 'open-output'), scenario])).stdout
        },
      })
      const replacement = scenario === 'replacement' || scenario === 'detached-success'
      const recovery = replacement || scenario === 'quarantine-race'
      await assert.rejects(backend.moveWithoutReplacing(source, target, scenario !== 'rename'),
        recovery ? { code: 'publishRecovery', recoveryPath: directory } : { code: 'incomplete' })
      assert.equal(await fs.readFile(source, 'utf8'), 'original bytes')
      if (replacement) assert.equal(await fs.readFile(target, 'utf8'), 'competing')
      else await assert.rejects(fs.stat(target), { code: 'ENOENT' })
      if (scenario === 'quarantine-race') assert.equal(await fs.readFile(path.join(directory, 'partial'), 'utf8'), 'competing')
    }
  })

test('upload preserves its complete staging payload when publication cleanup is uncertain', async t => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'scrcpy-file-test-'))
  t.after(() => fs.rm(folder, { recursive: true, force: true }))
  const source = path.join(folder, 'upload.txt')
  await fs.writeFile(source, 'test')
  for (const disconnected of [false, true]) {
    const calls = []
    let remote
    const backend = compiled.exports.createDeviceFileBackend({
      signal: new AbortController().signal,
      async shell(command) {
        calls.push(command)
        if (command.includes('stat -c')) return 'SCRCPY_FILES:4'
        if (command.includes('publish()')) {
          if (disconnected) throw new compiled.exports.DeviceFileFailure('unavailable')
          return 'SCRCPY_FILES:publishRecovery'
        }
        return 'SCRCPY_FILES:ok'
      },
      async send(_local, payload) { remote = payload },
    })
    await assert.rejects(uploadDeviceFile(backend, '/docs', source), error =>
      error.code === 'publishRecovery' && error.recoveryPath === path.posix.dirname(remote))
    assert.equal(calls.length, 3)
  }
})
