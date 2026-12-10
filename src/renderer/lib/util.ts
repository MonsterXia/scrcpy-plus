// SPDX-License-Identifier: MIT
import { t } from 'common/util'
import type { IAppDeviceScope } from 'common/types'
import { isObservable, toJS } from 'mobx'
import { notify } from 'share/renderer/lib/util'

function packageExtension(connectKey: string) {
  return connectKey.startsWith('android:') ? 'apk' : 'hap'
}

function choosePackageFiles(connectKey: string) {
  const extension = packageExtension(connectKey)
  return main.showOpenDialog({
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: t(extension === 'apk' ? 'apkFile' : 'hapFile'), extensions: [extension] }],
  })
}

const notificationEntities: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#x27;',
  '`': '&#x60;',
}

function escapeNotification(text: string) {
  // Luna interprets notification strings as HTML.
  return text.replace(/[&<>"'`]/g, (character) => notificationEntities[character])
}

export async function installDroppedBundles(connectKey: string | undefined, files: Iterable<File>, scope?: IAppDeviceScope) {
  if (!connectKey) {
    notify(t('installDropNoDevice'), { icon: 'error' })
    return false
  }

  const extension = packageExtension(connectKey)
  const suffix = `.${extension}`
  const paths: string[] = []
  let readFailed = false
  for (const file of files) {
    try {
      const path = preload.getPathForFile(file)
      if (path.toLowerCase().endsWith(suffix)) paths.push(path)
    } catch {
      readFailed = true
    }
  }

  if (readFailed) {
    notify(t('installDropReadFailed'), { icon: 'error' })
  } else if (paths.length === 0) {
    notify(t(extension === 'apk' ? 'apkDropUnsupported' : 'installDropUnsupported'), { icon: 'error' })
  }
  return paths.length > 0 ? installBundles(connectKey, paths, scope) : false
}

export async function setMainStore(name: string, value: unknown) {
  const snapshot = isObservable(value) ? toJS(value) : value
  await main.setMainStore(name, snapshot)
}

export async function installBundles(connectKey: string, packagePaths?: string[], scope?: IAppDeviceScope) {
  let paths = packagePaths
  if (!paths) {
    try { paths = (await choosePackageFiles(connectKey)).filePaths }
    catch { notify(t('installBundleErr'), { icon: 'error' }); return false }
  }
  if (!paths?.length) return false

  let installed = 0
  for (const path of paths) {
    notify(escapeNotification(t('bundleInstalling', { path })), { icon: 'info' })
    try {
      if (scope) await main.installBundle(connectKey, path, scope)
      else await main.installBundle(connectKey, path)
      installed++
      notify(escapeNotification(t('bundleInstalled', { path })), { icon: 'success' })
    } catch {
      notify(t('installBundleErr'), { icon: 'error' })
    }
  }

  return installed > 0
}
