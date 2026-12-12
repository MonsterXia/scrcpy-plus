import fs from 'node:fs/promises'
import path from 'node:path'
import { createHash } from 'node:crypto'

const maxMembers = 20_000
const manifestName = 'manifest.json'
const sha256 = /^[a-f0-9]{64}$/
const streamLibraries = {
  darwin: 'device/_internal/libios_usb_stream.dylib',
  win32: 'device/_internal/ios_usb_stream.dll',
}

function inside(root, candidate) {
  const relative = path.relative(root, candidate)
  return Boolean(relative) && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative)
}

export async function readIosProvisioningMembers(directory, { verifyNative = true } = {}) {
  if (!(await fs.lstat(directory)).isDirectory()) throw new Error('iOS helper resources must be a directory')
  const root = await fs.realpath(directory)
  const files = []
  let count = 0

  async function read(relative = '') {
    const members = await fs.readdir(path.join(root, relative), { withFileTypes: true })
    if (relative && members.length === 0) files.push({ file: relative, type: 'directory' })
    for (const member of members.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)) {
      const file = relative ? relative + '/' + member.name : member.name
      const source = path.join(root, file)
      if (++count > maxMembers) throw new Error('Too many iOS helper members')
      if (file === manifestName) {
        if (!member.isFile()) throw new Error('Invalid iOS helper manifest file')
      } else if (member.isDirectory()) {
        await read(file)
      } else if (member.isSymbolicLink()) {
        const target = await fs.readlink(source)
        if (path.isAbsolute(target) || !inside(root, await fs.realpath(source))) {
          throw new Error('Invalid iOS helper link: ' + file)
        }
        // Do not follow framework aliases such as Versions/Current when walking.
        files.push({ file, type: 'symlink', target })
      } else if (member.isFile()) {
        // Signing may change frozen executables after staging. The unsigned IPA
        // must still match its digest in the installed application.
        const digest = verifyNative || file === 'WDA.ipa'
          ? createHash('sha256').update(await fs.readFile(source)).digest('hex') : undefined
        files.push({ file, sha256: digest })
      } else {
        throw new Error('Unsupported iOS helper member: ' + file)
      }
    }
  }

  await read()
  return files
}

export async function validateIosProvisioning(directory, { verifyNative = true } = {}) {
  const manifestPath = path.join(directory, manifestName)
  if (!(await fs.lstat(manifestPath)).isFile()) throw new Error('Invalid iOS helper manifest file')
  const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'))
  if (manifest.version !== 1 || manifest.platform !== process.platform || manifest.arch !== process.arch ||
      !Array.isArray(manifest.files) || manifest.files.length > maxMembers) throw new Error('iOS helper platform mismatch')

  const expected = new Map()
  for (const entry of manifest.files) {
    if (!entry || typeof entry.file !== 'string' || entry.file.includes('\\') || path.isAbsolute(entry.file) ||
        entry.file.split('/').some(part => !part || part === '.' || part === '..') || expected.has(entry.file) ||
        !(entry.type === 'directory' && entry.sha256 === undefined && entry.target === undefined ||
          entry.type === 'symlink' && entry.sha256 === undefined && typeof entry.target === 'string' ||
          entry.type === undefined && entry.target === undefined && typeof entry.sha256 === 'string' && sha256.test(entry.sha256))) {
      throw new Error('Invalid iOS helper manifest')
    }
    expected.set(entry.file, entry)
  }
  const ext = process.platform === 'win32' ? '.exe' : ''
  const streamLibrary = streamLibraries[process.platform]
  const required = ['ios-sign' + ext, 'device/ios-device' + ext, 'WDA.ipa', 'THIRD_PARTY_NOTICES.txt']
  if (streamLibrary) required.push(streamLibrary)
  for (const name of required) {
    if (!expected.get(name)?.sha256) throw new Error('iOS helper resources incomplete: ' + name)
  }

  // macOS signs the embedded Python framework after the staging manifest is
  // frozen. Only this framework's seal may be new in the installed package.
  const framework = 'device/_internal/Python.framework/Versions/3.13'
  const allowSeal = verifyNative === false && process.platform === 'darwin' && process.arch === 'arm64' &&
    expected.get(framework + '/Python')?.sha256 && expected.get(framework + '/Resources/Info.plist')?.sha256
  for (const actual of await readIosProvisioningMembers(directory, { verifyNative })) {
    const entry = expected.get(actual.file)
    if (!entry) {
      if (allowSeal && actual.file === framework + '/_CodeSignature/CodeResources' && actual.type === undefined) {
        const stat = await fs.lstat(path.join(directory, actual.file))
        if (stat.isFile() && stat.size > 0) continue
      }
      throw new Error('Unexpected iOS helper member: ' + actual.file)
    }
    if (entry.type !== actual.type || entry.target !== actual.target ||
        (actual.sha256 !== undefined && entry.sha256 !== actual.sha256)) {
      throw new Error('iOS helper integrity failed: ' + actual.file)
    }
    // Re-signing can change the digest. Always reject an empty library.
    if (actual.file === streamLibrary) {
      const stat = await fs.lstat(path.join(directory, actual.file))
      if (!stat.isFile() || stat.size === 0) throw new Error('Invalid iOS helper library: ' + actual.file)
    }
    expected.delete(actual.file)
  }
  if (expected.size) throw new Error('Missing iOS helper member: ' + expected.keys().next().value)
  return manifest
}
