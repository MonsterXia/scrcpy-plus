// SPDX-License-Identifier: MIT
const { isAbsolute } = require('node:path')

// Electron uses the switch before the application starts. Scrcpy Plus then
// uses the environment to select its stores and automation endpoint.
function desktopProbeOptions(profile, { args = [], env = process.env, ...options }) {
  if (!isAbsolute(profile)) throw new Error('An absolute probe profile is required')
  if (args.some(arg => /^--user-data-dir(?:=|$)/i.test(arg))) {
    throw new Error('Specify the probe profile only once')
  }
  const childEnv = { ...env }
  // A plain object can contain several spellings of the same Windows variable.
  for (const key of Object.keys(childEnv)) {
    if (key.toUpperCase() === 'SCRCPY_PLUS_PROFILE') delete childEnv[key]
  }
  childEnv.SCRCPY_PLUS_PROFILE = profile
  return { ...options, args: [...args, '--user-data-dir=' + profile], env: childEnv }
}

module.exports = { desktopProbeOptions }
