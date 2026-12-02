import { copyFile } from 'node:fs/promises'
import path from 'node:path'

export async function retainElectronNotices({ electronPlatformName, appOutDir, packager }) {
  if (electronPlatformName !== 'darwin') return

  // electron-builder removes both ZIP-root notices when renaming the macOS bundle.
  const resources = path.join(appOutDir, packager.info.framework.distMacOsAppName, 'Contents', 'Resources')
  await copyFile(path.join(appOutDir, 'LICENSE'), path.join(resources, 'LICENSE.electron.txt'))
  await copyFile(path.join(appOutDir, 'LICENSES.chromium.html'), path.join(resources, 'LICENSES.chromium.html'))
}
