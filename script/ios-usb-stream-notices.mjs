import childProcess from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'

const registry = 'registry+https://github.com/rust-lang/crates.io-index'
const manifestSha256 = '91b5d600bf238df30bc965886c5848821afe46902444995d67bdfc735906ed83'
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')

// The lock also contains inactive optional dependencies. Only the target's
// normal/build graph describes the third-party crates used by this cdylib.
export async function iosUsbStreamNotices(target, root = process.cwd()) {
  if (!['aarch64-apple-darwin', 'x86_64-pc-windows-msvc'].includes(target)) {
    throw Error(`Unsupported USB stream target: ${target}`)
  }
  const crate = 'native/ios-usb-stream'
  const vendor = path.join(root, 'vendor/ios-usb-stream')
  const manifest = await fs.readFile(path.join(vendor, 'manifest.json'))
  // Pin the assignments too, so deleting just one of a crate's notices fails.
  if (sha256(manifest) !== manifestSha256) throw Error('Review USB stream notice manifest')
  const lock = await fs.readFile(path.join(root, crate, 'Cargo.lock'), 'utf8')
  const headers = new Set(lock.replaceAll('\r\n', '\n').split(/^\[\[package\]\]\n/m)
    .slice(1).map(entry => entry.split('\n', 4).join('\n')))
  const tree = childProcess.execFileSync('cargo', [
    'tree', '--locked', '--manifest-path', crate + '/Cargo.toml', '--target', target,
    '--edges', 'normal,build', '--color', 'never', '--prefix', 'none', '--no-dedupe',
    '--format', '{p}|{l}|{r}',
  ], { cwd: root, encoding: 'utf8' })
  const [local, ...rows] = tree.trimEnd().split(/\r?\n/)
  const own = /^scrcpy-plus-ios-usb-stream v(\d+\.\d+\.\d+) \(.+\)\|MIT\|$/.exec(local)
  if (!own) throw Error('Review USB stream root package and license')
  const dependencies = new Set(rows)
  let text = `\nscrcpy-plus-ios-usb-stream ${own[1]} — MIT\n`
  text += `\nRust USB stream dependencies (${target})\n`
  for (const [name, pin] of Object.entries(JSON.parse(manifest))) {
    const header = `name = "${name}"\nversion = "${pin.version}"\nsource = "${registry}"\nchecksum = "${pin.checksum}"`
    if (!headers.has(header) || !dependencies.delete(`${name} v${pin.version}|${pin.license}|${pin.repository}`)) {
      throw Error(`Review USB stream lock and target dependency: ${name}`)
    }
    text += `\n${name} ${pin.version} — ${pin.license}\n${pin.repository}\n`
    text += `Upstream revision: ${pin.revision}\nCrates.io archive SHA-256: ${pin.checksum}\n`
    for (const [file, digest] of Object.entries(pin.files)) {
      const source = path.join(vendor, file)
      if (!(await fs.lstat(source)).isFile()) throw Error(`Invalid USB stream notice: ${file}`)
      const bytes = await fs.readFile(source)
      if (sha256(bytes) !== digest) throw Error(`USB stream notice checksum mismatch: ${file}`)
      text += bytes.toString('utf8') + '\n'
    }
  }
  if (dependencies.size) throw Error('Missing USB stream notices: ' + [...dependencies].join(', '))
  return text
}
