// SPDX-License-Identifier: MIT
import { execFileSync } from 'node:child_process'
import { lstatSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const crate = 'native/ios-usb-stream'
const manifest = `${crate}/Cargo.toml`

// Relative to the repository root, for the provisioning cache fingerprint.
export const usbStreamBuildInputs = Object.freeze([
  'script/build-ios-usb-stream.mjs',
  manifest,
  `${crate}/Cargo.lock`,
  `${crate}/ios_usb_stream.h`,
  `${crate}/src/lib.rs`,
  `${crate}/src/ffi.rs`,
  `${crate}/src/frames.rs`,
])

export function buildUsbStream() {
  const host = `${process.platform}-${process.arch}`
  const target = {
    'darwin-arm64': 'aarch64-apple-darwin',
    'win32-x64': 'x86_64-pc-windows-msvc',
  }[host]
  if (!target) throw new Error(`Unsupported iOS USB stream build host: ${host}`)
  const windows = process.platform === 'win32'
  const filename = windows ? 'ios_usb_stream.dll' : 'libios_usb_stream.dylib'

  // Link the MSVC runtime statically, or give the Mach-O a relocatable ID
  // instead of embedding the builder's target directory.
  const link = windows
    ? '-Ctarget-feature=+crt-static'
    : `-Clink-arg=-Wl,-install_name,@rpath/${filename}`
  const flags = process.env.CARGO_ENCODED_RUSTFLAGS ?? process.env.RUSTFLAGS?.trim().split(/\s+/).join('\x1f')
  const output = execFileSync('cargo', [
    'build', '--locked', '--release', '--lib', '--target', target,
    '--manifest-path', manifest, '--message-format=json-render-diagnostics',
  ], {
    cwd: root,
    env: {
      ...process.env,
      CARGO_ENCODED_RUSTFLAGS: [flags, '-Cprefer-dynamic=no', link].filter(Boolean).join('\x1f'),
    },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  })

  // Cargo reports the actual destination even on a warm build, including
  // CARGO_TARGET_DIR and target-dir overrides from .cargo/config.toml.
  const files = []
  for (const line of output.trim().split(/\r?\n/)) {
    if (!line) continue
    const message = JSON.parse(line)
    if (message.reason !== 'compiler-artifact' || message.target.name !== 'ios_usb_stream' ||
        !message.target.crate_types.includes('cdylib') ||
        path.relative(path.join(root, manifest), message.manifest_path) !== '') continue
    files.push(...message.filenames.filter(file => path.basename(file) === filename))
  }
  if (files.length !== 1 || !path.isAbsolute(files[0])) {
    throw new Error(`Expected one Cargo artifact for ${filename}`)
  }
  const stat = lstatSync(files[0])
  if (!stat.isFile() || !stat.size) throw new Error(`Invalid USB stream library: ${files[0]}`)
  return files[0]
}
