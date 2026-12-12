const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const childProcess = require('node:child_process')

const mac = 'aarch64-apple-darwin'
const win = 'x86_64-pc-windows-msvc'
const vendor = 'vendor/ios-usb-stream'
const crate = 'native/ios-usb-stream'
const pins = JSON.parse(fs.readFileSync(vendor + '/manifest.json'))
const lock = fs.readFileSync(crate + '/Cargo.lock', 'utf8')

// Both targets produce these normal/build edges. byteorder occurs twice.
// Mock just Cargo so the package tests also run on Node-only CI workers.
async function fixture(t, localLicense = 'MIT') {
  const { iosUsbStreamNotices } = await import('../script/ios-usb-stream-notices.mjs')
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stream-notices-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.cpSync(vendor, path.join(root, vendor), { recursive: true })
  fs.mkdirSync(path.join(root, crate), { recursive: true })
  const write = (file, bytes) => fs.writeFileSync(path.join(root, file), bytes)
  write(crate + '/Cargo.lock', lock.replace(/\r?\n/g, '\r\n'))
  const order = ['smoltcp', 'bitflags', 'byteorder', 'cfg-if', 'heapless', 'hash32',
    'byteorder', 'stable_deref_trait', 'managed']
  const rows = order.map(name => {
    const pin = pins[name]
    return name + ' v' + pin.version + '|' + pin.license + '|' + pin.repository
  })
  const targets = []
  t.mock.method(childProcess, 'execFileSync', (cmd, args, options) => {
    assert.equal(cmd, 'cargo')
    assert.equal(args[0], 'tree')
    assert.ok(args.includes('--locked'))
    assert.equal(args[args.indexOf('--edges') + 1], 'normal,build')
    assert.equal(args[args.indexOf('--format') + 1], '{p}|{l}|{r}')
    assert.equal(args[args.indexOf('--prefix') + 1], 'none')
    assert.equal(path.resolve(options.cwd, args[args.indexOf('--manifest-path') + 1]),
      path.join(root, crate, 'Cargo.toml'))
    targets.push(args[args.indexOf('--target') + 1])
    return ['scrcpy-plus-ios-usb-stream v0.1.0 (' + root + ')|' + localLicense + '|', ...rows, ''].join('\r\n')
  })
  return { generate: target => iosUsbStreamNotices(target, root), write, rows, targets, root }
}

test('USB stream notices reject an unexpected local license', async t => {
  const { generate } = await fixture(t, 'AGPL-3.0')
  await assert.rejects(generate(mac), /USB stream root package and license/)
})

test('USB stream notices identify the local crate and eight third-party production crates', async t => {
  const { generate, targets, root } = await fixture(t)
  for (const target of [mac, win]) {
    const text = await generate(target)
    const heading = '\nscrcpy-plus-ios-usb-stream 0.1.0 — MIT\n\nRust USB stream dependencies (' + target + ')\n'
    assert.ok(text.startsWith(heading))
    assert.ok(text.endsWith('\n'))
    assert.ok(!text.includes(root))
    assert.doesNotMatch(text, /ios-usb-stream-probe|defmt|unicode-ident|proc-macro2|thiserror/)
    const sections = text.slice(heading.length).split(/\n(?=[\w-]+ \d+\.\d+\.\d+ — )/).slice(1)
    assert.equal(sections.length, 8)
    for (const [name, pin] of Object.entries(pins)) {
      const section = sections.find(s => s.startsWith(name + ' ' + pin.version + ' — ' + pin.license + '\n'))
      assert.ok(section, name)
      for (const value of [pin.repository, pin.checksum, pin.revision]) assert.ok(section.includes(value), name)
      for (const file of Object.keys(pin.files)) {
        assert.ok(section.includes(fs.readFileSync(vendor + '/' + file, 'utf8')), file)
      }
    }
  }
  assert.deepEqual(targets, [mac, win])
  await assert.rejects(generate('unknown'), /target/)
  assert.equal(targets.length, 2)
})

test('USB stream notices reject target graph changes and lock checksums from a different crate', async t => {
  const { generate, rows, write } = await fixture(t)
  rows.push('defmt v1.2.0|MIT|https://example.invalid')
  await assert.rejects(generate(mac), /defmt/)
  rows.pop()
  const removed = rows.pop()
  await assert.rejects(generate(win), /managed/)
  rows.push(removed.replace('0BSD', 'MIT'))
  await assert.rejects(generate(win), /managed/)
  rows[rows.length - 1] = removed
  const swapped = lock.replace(pins.managed.checksum, 'temporary')
    .replace(pins.smoltcp.checksum, pins.managed.checksum).replace('temporary', pins.smoltcp.checksum)
  write(crate + '/Cargo.lock', swapped)
  await assert.rejects(generate(mac), /managed|smoltcp/)
})

test('USB stream notices reject lost mappings and altered or missing materials on subsequent calls', async t => {
  const { generate, root, write } = await fixture(t)
  await generate(mac)
  const file = vendor + '/byteorder-UNLICENSE'
  write(file, 'incorrect body')
  await assert.rejects(generate(mac), /byteorder-UNLICENSE/)
  fs.unlinkSync(path.join(root, file))
  await assert.rejects(generate(win), /byteorder-UNLICENSE/)
  write(file, fs.readFileSync(file))
  const altered = structuredClone(pins)
  delete altered.byteorder.files['byteorder-UNLICENSE']
  write(vendor + '/manifest.json', JSON.stringify(altered, null, 2) + '\n')
  await assert.rejects(generate(mac), /manifest/)
})
