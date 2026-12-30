// SPDX-License-Identifier: MIT
import { BrowserWindow, dialog, type WebContents } from 'electron'
import { getCurrentDevice } from '../devices'
import type JsonFileStore from '../JsonFileStore'
import { ProjectDeployment } from './deployment'
import { androidDeployment } from './android'
import { harmonyDeployment } from './harmony'
import { iosDeployment } from './ios'
import { t } from '../../../common/util'

const adapters = { android: androidDeployment, harmony: harmonyDeployment, ios: iosDeployment }

export function desktopDeployment(contents: WebContents, packages: JsonFileStore) {
  return new ProjectDeployment({
    current: getCurrentDevice,
    packages,
    adapters,
    async choose(platform) {
      const window = BrowserWindow.fromWebContents(contents)
      if (!window || window.isDestroyed()) throw Error('Window unavailable')
      const name = { android: t('deployChooseApk'), harmony: t('deployChooseHap'), ios: t('deployChooseIpa') }[platform]
      const result = await dialog.showOpenDialog(window, {
        properties: ['openFile'],
        filters: [{ name, extensions: [adapters[platform].extension.slice(1)] }],
      })
      if (!result.canceled && result.filePaths.length === 1) return result.filePaths[0]
    },
  })
}
