// SPDX-License-Identifier: MIT
// vendor/manifest.json records imports verbatim. Keep the original identity
// for license checks and translate it only when looking up our private builds.
export function localPackage(source) {
  const { name: upstreamName } = source
  let folder
  if (upstreamName === 'licia') folder = 'utilities'
  else if (upstreamName === 'hdckit') folder = 'hdc-client'
  else if (upstreamName === 'luna-logcat') folder = 'ui-log-viewer'
  else if (/^luna-[a-z0-9-]+$/.test(upstreamName)) folder = 'ui-' + upstreamName.slice('luna-'.length)
  else throw new Error('Unrecognized upstream package: ' + upstreamName)

  return {
    ...source,
    upstreamName,
    name: '@scrcpy-plus/' + folder,
    folder,
    directory: 'vendor/packages/' + folder,
  }
}
