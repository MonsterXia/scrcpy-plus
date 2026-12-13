import { copyFile, mkdir } from 'node:fs/promises'
import path from 'node:path'

export const runtimeMaterials = ['SOURCES.md', 'COPYING.LGPLv2.1', 'link_with_loader_path.patch', 'patch-notices.txt', 'rebuild-ffmpeg.sh']

export async function retainElectronNotices({ electronPlatformName, appOutDir, packager }) {
  if (!['darwin', 'win32'].includes(electronPlatformName)) return
  const framework = packager.info.framework
  if (framework.version !== '45.0.0') throw new Error('Review vendor/electron-runtime for Electron ' + framework.version)
  const isMac = electronPlatformName === 'darwin'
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
