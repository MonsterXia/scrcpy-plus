import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createHash } from 'node:crypto'
import { spawn } from 'node:child_process'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const help = `Prepare the pinned Scrcpy Plus iOS WDA + ReplayKit runner (macOS/Xcode).

  npm run ios:wda -- fetch
  npm run ios:wda -- check-sockets
  npm run ios:wda -- build --unsigned
  npm run ios:wda -- run --udid <UDID> --team <TEAM_ID> [--allow-provisioning]

Options: --bundle-id <reverse.dns.WebDriverAgentRunner>, --xcode <Developer directory>
Run requires a trusted, unlocked iPhone with Developer Mode and a configured signing team.
Keep the test process running, then select the USB iPhone in Scrcpy Plus.
The script never changes xcode-select. --allow-provisioning explicitly allows Xcode to update profiles and register the selected device.
Unsigned builds verify compilation only and cannot be installed on a real iPhone.
`
export function parseOptions(args) {
  if (!args.length || args.includes('--help')) return { help: true }
  const [command, ...rest] = args
  if (!['fetch','check-sockets','build','run'].includes(command)) throw Error('Expected fetch, check-sockets, build or run')
  const options = { command }
  for (let i = 0; i < rest.length; i++) {
    const name = rest[i]
    if (['--unsigned','--allow-provisioning'].includes(name)) { options[name.slice(2)] = true; continue }
    if (!['--udid','--team','--bundle-id','--xcode'].includes(name) || !rest[i+1] || rest[i+1].startsWith('--')) throw Error('Invalid WDA preparation option')
    options[name.slice(2)] = rest[++i]
  }
  if (command === 'check-sockets') {
    if (Object.keys(options).some(key => !['command', 'xcode'].includes(key))) throw Error('Socket verification only accepts --xcode')
    return options
  }
  if (options.udid && !/^[a-fA-F0-9-]{8,64}$/.test(options.udid)) throw Error('Invalid UDID')
  if (options.team && !/^[A-Z0-9]{10}$/.test(options.team)) throw Error('Invalid Apple Team ID')
  if (options['bundle-id'] && !/^[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+\.WebDriverAgentRunner$/.test(options['bundle-id'])) throw Error('Bundle ID must end in .WebDriverAgentRunner')
  if (command === 'run' && (!options.udid || options.unsigned)) throw Error('Run requires --udid and a signed build')
  if (command !== 'fetch' && !options.unsigned && !options.team) throw Error('Provide --team for signing, or build --unsigned')
  if (options.unsigned && (options.team || options['allow-provisioning'])) throw Error('Unsigned verification cannot request signing')
  return options
}
export function buildArguments(options, source, derived) {
  const args = ['-project', path.join(source, 'WebDriverAgent.xcodeproj'), '-scheme', 'WebDriverAgentRunner',
    '-configuration', 'Debug', '-derivedDataPath', derived, '-destination',
    options.udid ? `platform=iOS,id=${options.udid}` : 'generic/platform=iOS',
    'USE_PORT=8100', 'USE_IP=127.0.0.1',
    `WDA_PRODUCT_BUNDLE_IDENTIFIER=${options['bundle-id'] || `io.scrcpyplus.${(options.team || 'unsigned').toLowerCase()}.WebDriverAgentRunner`}`]
  if (options.unsigned) args.push('CODE_SIGNING_ALLOWED=NO', 'CODE_SIGNING_REQUIRED=NO')
  else args.push(`DEVELOPMENT_TEAM=${options.team}`, 'CODE_SIGN_STYLE=Automatic')
  if (options['allow-provisioning']) {
    args.push('-allowProvisioningUpdates')
    if (options.udid) args.push('-allowProvisioningDeviceRegistration')
  }
  args.push(options.command === 'run' ? 'test' : 'build-for-testing')
  return args
}
async function run(command, args, env = process.env) {
  await new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: 'inherit', env })
    const interrupt = () => child.kill('SIGINT')
    process.once('SIGINT', interrupt)
    child.once('error', error => { process.removeListener('SIGINT', interrupt); reject(error) })
    child.once('exit', code => { process.removeListener('SIGINT', interrupt); code === 0 ? resolve() : reject(Error(`${path.basename(command)} exited with ${code}`)) })
  })
}
const archiveLimit = 128 * 1024 * 1024

export async function cacheWdaArchive(archive, manifest, download = fetch) {
  const hash = bytes => createHash('sha256').update(bytes).digest('hex')
  try {
    if ((await fs.stat(archive)).size <= archiveLimit &&
        hash(await fs.readFile(archive)) === manifest.sha256) return
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }

  const response = await download(manifest.archive, { signal: AbortSignal.timeout(60000) })
  if (!response.ok) throw new Error(`WDA source download HTTP ${response.status}`)
  const chunks = []
  let size = 0
  if (!response.body) throw new Error('WDA source download returned no archive')
  for await (const chunk of response.body) {
    size += chunk.byteLength
    if (size > archiveLimit) throw new Error('WDA source archive exceeds size limit')
    chunks.push(chunk)
  }
  const bytes = Buffer.concat(chunks, size)
  if (hash(bytes) !== manifest.sha256) throw new Error('WDA source checksum mismatch')

  const temporary = await fs.mkdtemp(path.join(path.dirname(archive), '.wda-archive-'))
  try {
    const file = path.join(temporary, 'source.tar.gz')
    await fs.writeFile(file, bytes, { flag: 'wx' })
    await fs.rename(file, archive)
  } finally {
    await fs.rm(temporary, { recursive: true, force: true })
  }
}

export function patchSource(text, patch) {
  const hash = value => createHash('sha256').update(value).digest('hex')
  if (hash(text) === patch.patchedSha256) return text
  if (hash(text) !== patch.sha256) throw Error(`WDA source does not match pinned patch: ${patch.file}`)
  let result = text
  for (const { find, replace } of patch.edits ?? [patch]) {
    if (!find || result.split(find).length !== 2) throw Error(`WDA source does not match pinned patch: ${patch.file}`)
    result = result.replace(find, () => replace)
  }
  if (hash(result) !== patch.patchedSha256) throw Error(`WDA patched checksum mismatch: ${patch.file}`)
  return result
}

// Only change a fresh extraction. On reuse, reject edits instead of overwriting them.
async function prepareBranding(source, branding, fresh) {
  async function verified(file, digest) {
    const bytes = await fs.readFile(file)
    if (createHash('sha256').update(bytes).digest('hex') !== digest) {
      throw Error(`WDA branding checksum mismatch: ${path.basename(file)}`)
    }
    return bytes
  }
  const { catalog } = branding
  const icons = path.dirname(path.join(source, catalog.file))
  const icon = await verified(path.join(root, 'vendor/ios-wda', catalog.replace), catalog.iconSha256)
  for (const spec of Object.values(branding)) {
    const target = path.join(source, spec.file)
    if (fresh) await fs.writeFile(target, patchSource(await fs.readFile(target, 'utf8'), spec))
    else await verified(target, spec.patchedSha256)
  }
  if (fresh) {
    const original = path.join(icons, catalog.find)
    await verified(original, catalog.upstreamIconSha256)
    await fs.writeFile(path.join(icons, catalog.replace), icon, { flag: 'wx' })
    await fs.unlink(original)
  } else {
    await verified(path.join(icons, catalog.replace), catalog.iconSha256)
  }
  const members = await fs.readdir(icons)
  if (members.length !== 2 || !members.includes(catalog.replace)) throw Error('Unexpected WDA app icon set')
}
export async function applyOwnershipPatch(source, manifest) {
  const spec = manifest.sessionOwnershipPatch
  const target = path.join(source, spec.target)
  const patch = path.join(root, 'vendor/ios-wda', spec.file)
  const hash = bytes => createHash('sha256').update(bytes).digest('hex')
  if (hash(await fs.readFile(patch)) !== spec.sha256) throw Error('WDA ownership patch checksum mismatch')
  const current = hash(await fs.readFile(target))
  if (current === spec.patchedSha256) return
  if (current !== spec.sourceSha256) throw Error('Unexpected WDA source; refusing to patch')
  await run('patch', ['--batch', '--forward', '-p1', '-d', source, '-i', patch])
  if (hash(await fs.readFile(target)) !== spec.patchedSha256) throw Error('WDA patched source checksum mismatch')
}
async function prepareSource() {
  const manifest = JSON.parse(await fs.readFile(path.join(root, 'vendor/ios-wda/manifest.json'), 'utf8'))
  const cache = path.join(root, 'build/ios-wda')
  // A patch update can keep the upstream commit unchanged. Never patch over a
  // previous generation (or a developer's edits) just because that commit matches.
  const generation = createHash('sha256').update(JSON.stringify(manifest)).digest('hex')
  const sourceRoot = path.join(cache, 'sources', `${manifest.commit}-${generation}`)
  const source = path.join(sourceRoot, `WebDriverAgent-${manifest.commit}`)
  await fs.mkdir(cache, { recursive: true })
  const archive = path.join(cache, `${manifest.commit}.tar.gz`)
  await cacheWdaArchive(archive, manifest)
  // The hash-pinned archive contains no mutable branch lookup or install script.
  const cached = await fs.lstat(sourceRoot).catch(error => {
    if (error.code !== 'ENOENT') throw error
  })
  if (cached) {
    if (!cached.isDirectory() || !await fs.stat(path.join(source, 'WebDriverAgent.xcodeproj/project.pbxproj')).catch(() => null)) {
      throw Error('Incomplete WDA source cache; refusing to overwrite it')
    }
    await prepareBranding(source, manifest.branding, false)
  } else {
    await fs.mkdir(path.dirname(sourceRoot), { recursive: true })
    const staging = await fs.mkdtemp(path.join(cache, 'extract-'))
    try {
      await run('tar', ['-xzf', archive, '-C', staging])
      const extracted = path.join(staging, `WebDriverAgent-${manifest.commit}`)
      await fs.access(path.join(extracted, 'WebDriverAgent.xcodeproj/project.pbxproj'))
      await prepareBranding(extracted, manifest.branding, true)
      await fs.rename(staging, sourceRoot)
    } finally { await fs.rm(staging, { recursive: true, force: true }) }
  }
  const socketFile = path.join(source, manifest.localPatch.file)
  const original = await fs.readFile(socketFile, 'utf8')
  const patched = patchSource(original, manifest.localPatch)
  if (patched !== original) await fs.writeFile(socketFile, patched)
  await applyOwnershipPatch(source, manifest)
  return { source, cache }
}
async function main() {
  const options = parseOptions(process.argv.slice(2))
  if (options.help) { process.stdout.write(help); return }
  if (process.platform !== 'darwin' && options.command !== 'fetch') throw Error('WDA source builds and signing require macOS/Xcode')
  const { source, cache } = await prepareSource()
  if (options.command === 'fetch') { process.stdout.write(`${source}\n`); return }
  const developer = options.xcode || process.env.DEVELOPER_DIR || '/Applications/Xcode.app/Contents/Developer'
  await fs.access(path.join(developer, 'usr/bin/xcodebuild'))
  if (options.command === 'check-sockets') {
    const work = await fs.mkdtemp(path.join(cache, 'socket-probe-'))
    try {
      const routing = path.join(source, 'WebDriverAgentLib/Routing')
      const executable = path.join(work, 'probe')
      await run('xcrun', ['--sdk', 'macosx', 'clang', '-fobjc-arc', '-fmodules',
        '-framework', 'Foundation', '-framework', 'Network', '-I', routing,
        path.join(root, 'test/ios-wda-sockets.m'), path.join(routing, 'FBTCPSocket.m'), '-o', executable],
      { ...process.env, DEVELOPER_DIR: developer })
      await run(executable, [])
    } finally { await fs.rm(work, { recursive: true, force: true }) }
    return
  }
  await run(path.join(developer, 'usr/bin/xcodebuild'), buildArguments(options, source, path.join(cache, options.unsigned ? 'unsigned' : 'signed')), { ...process.env, DEVELOPER_DIR: developer })
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1 })
}
