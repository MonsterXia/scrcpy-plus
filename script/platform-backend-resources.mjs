import fs from 'node:fs/promises'
import path from 'node:path'
import { createHash } from 'node:crypto'

const members = ['scrcpy-server', 'SOURCE.json', 'LICENSE']
const manifestName = 'platform-backends.json'

async function readFile(file) {
  if (!(await fs.lstat(file)).isFile()) throw new Error('Expected regular platform resource: ' + file)
  return fs.readFile(file)
}

async function readAndroid(root, workspace, exact) {
  const directory = path.join(root, 'android')
  if (!(await fs.lstat(root)).isDirectory() || !(await fs.lstat(directory)).isDirectory())
    throw new Error('Invalid Android resource directory')
  if (exact) {
    const names = await fs.readdir(directory)
    const spellings = (await fs.readdir(root)).filter(name => name.toLowerCase() === 'android')
    if (spellings.length !== 1 || spellings[0] !== 'android' ||
        names.length !== members.length || names.some(name => !members.includes(name)))
      throw new Error('Unexpected staged Android members')
  }
  const bytes = await readFile(path.join(root, manifestName))
  const manifest = JSON.parse(bytes)
  if (manifest.android?.version !== '3.3.3' || Object.keys(manifest).length !== 1)
    throw new Error('Unexpected platform backend manifest')
  const files = new Map()
  for (const name of members) {
    const content = await readFile(path.join(directory, name))
    if (name === 'scrcpy-server') {
      if (content.length !== manifest.android.size || createHash('sha256').update(content).digest('hex') !== manifest.android.sha256)
        throw new Error('Platform backend integrity failed: android')
    } else if (!content.equals(await readFile(path.join(workspace, 'vendor/scrcpy-server', name)))) {
      throw new Error('Android resource differs from source: ' + name)
    }
    files.set(name, content)
  }
  return { manifest, bytes, files }
}

export async function validatePlatformBackends(root, workspace = process.cwd()) {
  return (await readAndroid(root, workspace, true)).manifest
}

export async function stagePlatformBackends(source, output, workspace = process.cwd()) {
  // Ignore unrelated cache entries. Only the verified bytes enter the fresh stage.
  const { bytes, files } = await readAndroid(source, workspace, false)
  if (!(await fs.lstat(output)).isDirectory() || await fs.realpath(output) !== path.resolve(output))
    throw new Error('Android staging root must not be redirected')
  const directory = path.join(output, 'android')
  await fs.rm(directory, { recursive: true, force: true })
  await fs.mkdir(directory)
  for (const [name, content] of files) await fs.writeFile(path.join(directory, name), content, { flag: 'wx' })
  const manifest = path.join(output, manifestName)
  await fs.rm(manifest, { force: true })
  await fs.writeFile(manifest, bytes, { flag: 'wx' })
  await validatePlatformBackends(output, workspace)
}
