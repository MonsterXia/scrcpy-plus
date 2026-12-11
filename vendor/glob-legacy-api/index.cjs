// @electron/asar 3 and rimraf 2 consume the callback-based glob 7 API.
const { callbackify } = require('node:util')
const { glob, globSync, hasMagic } = require('modern-glob')

const legacyOptions = options => ({ windowsPathsNoEscape: process.platform === 'win32', ...options })
// ASAR uses discovery order when assigning file offsets in the archive.
function ordered(paths, options) {
  return options?.nosort ? paths : paths.sort((a, b) => a.localeCompare(b, 'en'))
}

const match = callbackify(async (pattern, options) =>
  ordered(await glob(pattern, legacyOptions(options)), options))

module.exports = Object.assign(match, {
  glob: match,
  sync: (pattern, options) => ordered(globSync(pattern, legacyOptions(options)), options),
  hasMagic: (pattern, options) => hasMagic(pattern, legacyOptions({ magicalBraces: true, ...options })),
})
