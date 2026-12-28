// SPDX-License-Identifier: MIT
import { BrowserWindow, dialog, type WebContents } from 'electron'
import { getCurrentDevice } from '../devices'
import { ProjectDeployment } from './deployment'
import { androidDeployment } from './android'
import { t } from '../../../common/util'

export function desktopDeployment(contents: WebContents) {
  return new ProjectDeployment({
    current: getCurrentDevice,
    adapters: { android: androidDeployment },
    async choose() {
      const window = BrowserWindow.fromWebContents(contents)
      if (!window || window.isDestroyed()) throw Error('Window unavailable')
      const result = await dialog.showOpenDialog(window, {
        properties: ['openFile'],
        filters: [{ name: t('deployChooseApk'), extensions: ['apk'] }],
      })
      if (!result.canceled && result.filePaths.length === 1) return result.filePaths[0]
    },
  })
}
