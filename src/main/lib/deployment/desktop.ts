// SPDX-License-Identifier: MIT
import { BrowserWindow, dialog, type WebContents } from 'electron'
import { getCurrentDevice } from '../devices'
import { ProjectDeployment } from './deployment'
import { androidDeployment } from './android'
import { harmonyDeployment } from './harmony'
import { t } from '../../../common/util'

export function desktopDeployment(contents: WebContents) {
  return new ProjectDeployment({
    current: getCurrentDevice,
    adapters: { android: androidDeployment, harmony: harmonyDeployment },
    async choose(platform) {
      const window = BrowserWindow.fromWebContents(contents)
      if (!window || window.isDestroyed()) throw Error('Window unavailable')
      const result = await dialog.showOpenDialog(window, {
        properties: ['openFile'],
        filters: [platform === 'harmony'
          ? { name: t('deployChooseHap'), extensions: ['hap'] }
          : { name: t('deployChooseApk'), extensions: ['apk'] }],
      })
      if (!result.canceled && result.filePaths.length === 1) return result.filePaths[0]
    },
  })
}
