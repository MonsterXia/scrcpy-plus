// SPDX-License-Identifier: MIT
import { buildIosCargoArtifact } from './lib/ios-cargo.mjs'

const crate = 'native/ios-usb-stream'
const manifest = `${crate}/Cargo.toml`

// Relative to the repository root, for the provisioning cache fingerprint.
export const usbStreamBuildInputs = Object.freeze([
  'script/build-ios-usb-stream.mjs',
  'script/lib/ios-cargo.mjs',
  manifest,
  `${crate}/Cargo.lock`,
  `${crate}/ios_usb_stream.h`,
  `${crate}/src/lib.rs`,
  `${crate}/src/ffi.rs`,
  `${crate}/src/frames.rs`,
])

export function buildUsbStream() {
  const windows = process.platform === 'win32'
  const filename = windows ? 'ios_usb_stream.dll' : 'libios_usb_stream.dylib'

  // Link the MSVC runtime statically, or give the Mach-O a relocatable ID
  // instead of embedding the builder's target directory.
  const link = windows
    ? '-Ctarget-feature=+crt-static'
    : `-Clink-arg=-Wl,-install_name,@rpath/${filename}`
  const flags = process.env.CARGO_ENCODED_RUSTFLAGS ?? process.env.RUSTFLAGS?.trim().split(/\s+/).join('\x1f')
  return buildIosCargoArtifact({
    manifest, name: 'ios_usb_stream', kind: 'cdylib', filename,
    env: {
      ...process.env,
      CARGO_ENCODED_RUSTFLAGS: [flags, '-Cprefer-dynamic=no', link].filter(Boolean).join('\x1f'),
    },
  })
}
