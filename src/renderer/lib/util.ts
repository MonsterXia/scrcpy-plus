// SPDX-License-Identifier: MIT
import { t } from 'common/util'
import type { AppOperationScope, InstallResult } from 'common/types'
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

export async function installDroppedBundles(connectKey: string | undefined, files: Iterable<File>, scope?: AppOperationScope | null) {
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
  if (!paths.length) return false
  if (scope === null) {
    notify(t('installBundleErr'), { icon: 'error' })
    return false
  }
  return installBundles(connectKey, paths, scope)
}

export async function setMainStore(name: string, value: unknown) {
  const snapshot = isObservable(value) ? toJS(value) : value
  await main.setMainStore(name, snapshot)
}

export async function installBundles(connectKey: string, packagePaths?: string[], scope?: AppOperationScope) {
  const android = packageExtension(connectKey) === 'apk'
  if (packagePaths && !packagePaths.length) return false
  let batch: number | undefined
  try {
    // Catalog actions already have the transport and user that supplied the
    // list. A window drop needs its own lease until the last APK is handled.
    if (android && !scope) {
      const { batch: batchId, ...selected } = await main.beginAndroidInstall(connectKey)
      batch = batchId
      scope = selected
    }
    const installScope = scope
    if (!installScope || installScope.platform !== (android ? 'android' : 'harmony')) throw Error('Missing app installation scope')
    const paths = packagePaths ?? (await choosePackageFiles(connectKey)).filePaths
    if (!paths?.length) return false
    return await installPackages(paths, android, path => main.installBundle(connectKey, path, installScope))
  } catch {
    notify(t('installBundleErr'), { icon: 'error' })
    return false
  } finally {
    if (batch !== undefined) await main.endAndroidInstall(batch).catch(() => {})
  }
}

export async function installDroppedApks(files: File[]) {
  let user: string
  try {
    user = await main.nativeMirrorInstallUser()
  } catch {
    notify(t('installBundleErr'), { icon: 'error' })
    return false
  }
  return installPackages(files, true, file => {
    const path = preload.getPathForFile(file)
    if (!path) throw Error('Missing local file')
    return main.nativeMirrorInstallApk(path, user)
  })
}

async function installPackages<T extends string | File>(files: T[], android: boolean, install: (file: T) => Promise<InstallResult>) {
  const name = (file: T) => typeof file === 'string' ? file : file.name
  let installed = 0
  for (const [index, file] of files.entries()) {
    const path = name(file)
    notify(escapeNotification(t('bundleInstalling', { path })), { icon: 'info' })
    try {
      const result = await install(file)
      if (result === 'connection-changed') {
        notify(t('targetNotConnected'), { icon: 'error' })
        break
      }
      if (result === 'user-changed') {
        const skipped = files.slice(index).map(name).join(', ')
        notify(escapeNotification(t('apkUserChanged', { path: skipped })), { icon: 'error' })
        break
      }
      installed++
      notify(escapeNotification(t('bundleInstalled', { path })), { icon: 'success' })
    } catch {
      notify(android ? escapeNotification(t('apkInstallFailed', { name: path })) : t('installBundleErr'), { icon: 'error' })
    }
  }

  return installed > 0
}
