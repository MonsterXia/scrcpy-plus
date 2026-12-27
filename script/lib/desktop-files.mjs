// SPDX-License-Identifier: MIT
// Shared by electron-builder and the isolated ASAR check.
export const desktopCliFiles = ['cli/index.cjs', 'cli/mcp.cjs', 'cli/THIRD_PARTY_LICENSES.txt']

export function desktopFiles(platform) {
  const usb = 'node_modules/usb'
  const binary = { darwin: 'darwin-x64+arm64', win32: 'win32-${arch}' }[platform]
  return [
    'main', 'preload', 'renderer', 'LICENSE', 'THIRD_PARTY_NOTICES.txt',
    ...desktopCliFiles,
    `!${usb}/libusb/examples/{ezusb.c,ezusb.h,fxload.c}`,
    `!${usb}/{test,libusb/tests}/**`,
    ...(binary ? [`!${usb}/prebuilds/!(${binary})/**`] : []),
  ]
}
