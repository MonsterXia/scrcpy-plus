import { createHash } from 'node:crypto'
import { copyFile, lstat, mkdir, readFile, realpath, unlink } from 'node:fs/promises'
import path from 'node:path'

export const runtimeMaterials = ['SOURCES.md', 'COPYING.LGPLv2.1', 'link_with_loader_path.patch', 'patch-notices.txt', 'rebuild-ffmpeg.sh']
export const d3dCompilerSha256 = 'f5c95e919b4ffa1ac71049cd45b9f986d2965e6888395ca2806337985334fa56'

// electron-builder's private extraction only. Never edit the Electron cache,
// the development runtime or a Windows system directory.
export async function excludeStagedD3DCompiler({ appOutDir, outDir, arch }, expectedSha256) {
  const { Arch } = await import('electron-builder')
  if (arch !== Arch.x64 || path.relative(outDir, appOutDir) !== 'win-unpacked' ||
      !(await lstat(outDir)).isDirectory() || !(await lstat(appOutDir)).isDirectory() ||
      path.relative(await realpath(outDir), await realpath(appOutDir)) !== 'win-unpacked') {
    throw new Error('Expected an unredirected Windows x64 extraction in win-unpacked')
  }
  const file = path.join(appOutDir, 'd3dcompiler_47.dll')
  const info = await lstat(file)
  if (!info.isFile() || info.nlink !== 1 ||
      createHash('sha256').update(await readFile(file)).digest('hex') !== expectedSha256) {
    throw new Error('Unexpected Electron x64 d3dcompiler_47.dll. Review the runtime before packaging.')
  }
  await unlink(file)
}

export async function retainElectronNotices(context) {
  const { electronPlatformName, appOutDir, packager } = context
  if (!['darwin', 'win32'].includes(electronPlatformName)) return
  const framework = packager.info.framework
  if (framework.version !== '45.0.0') throw new Error('Review vendor/electron-runtime for Electron ' + framework.version)
  const isMac = electronPlatformName === 'darwin'
  if (!isMac) await excludeStagedD3DCompiler(context, d3dCompilerSha256)
  const resources = isMac ? path.join(appOutDir, framework.distMacOsAppName, 'Contents', 'Resources') : path.join(appOutDir, 'resources')
  if (isMac) {
    // electron-builder removes both ZIP-root notices when renaming the macOS bundle.
    await copyFile(path.join(appOutDir, 'LICENSE'), path.join(resources, 'LICENSE.electron.txt'))
    await copyFile(path.join(appOutDir, 'LICENSES.chromium.html'), path.join(resources, 'LICENSES.chromium.html'))
  }
  const destination = path.join(resources, 'electron-runtime')
  await mkdir(destination, { recursive: true })
  for (const file of runtimeMaterials) {
    await copyFile(new URL('../../vendor/electron-runtime/' + file, import.meta.url), path.join(destination, file))
  }
}
