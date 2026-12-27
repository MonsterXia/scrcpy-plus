// SPDX-License-Identifier: MIT
import { t } from 'common/util'
import type { AppOperationScope, MirrorApkBatchId, MirrorApkInstallResult } from 'common/types'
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
    return await installPackages(paths, android ? 'android' : 'harmony', path => main.installBundle(connectKey, path, installScope))
  } catch {
    notify(t('installBundleErr'), { icon: 'error' })
    return false
  } finally {
    if (batch !== undefined) await main.endAndroidInstall(batch).catch(() => {})
  }
}

export async function installDroppedApks(files: File[]) {
  let batch: MirrorApkBatchId | 'connection-changed'
  try {
    batch = await main.beginMirrorApkBatch()
  } catch {
    notify(t('installBundleErr'), { icon: 'error' })
    return false
  }
  if (batch === 'connection-changed') {
    notify(t('apkMirrorChanged'), { icon: 'error' })
    return false
  }
  const id = batch
  try {
    return await installPackages(files, 'android-mirror', file => {
      const path = preload.getPathForFile(file)
      if (!path) throw Error('Missing local file')
      return main.installMirrorApk(id, path)
    })
  } finally {
    // A closed mirror document has already retired its batches.
    await main.endMirrorApkBatch(id).catch(() => {})
  }
}

async function installPackages<T extends string | File>(
  files: T[], destination: 'android' | 'harmony' | 'android-mirror', install: (file: T) => Promise<MirrorApkInstallResult>,
) {
  const name = (file: T) => typeof file === 'string' ? file : file.name
  let installed = 0
  for (const [index, file] of files.entries()) {
    const path = name(file)
    notify(escapeNotification(t('bundleInstalling', { path })), { icon: 'info' })
    try {
      const result = await install(file)
      if (result === 'connection-changed') {
        notify(t(destination === 'android-mirror' ? 'apkMirrorChanged' : 'targetNotConnected'), { icon: 'error' })
        break
      }
      if (result === 'unconfirmed-after-disconnect') {
        notify(escapeNotification(t('apkInstallUnconfirmed', { name: path })), { icon: 'error' })
        break
      }
      if (result === 'user-changed') {
        const skipped = files.slice(index).map(name).join(', ')
        notify(escapeNotification(t('apkUserChanged', { path: skipped })), { icon: 'error' })
        break
      }
      installed++
      notify(escapeNotification(t('bundleInstalled', { path })), { icon: 'success' })
      if (result === 'installed-before-disconnect') {
        if (index + 1 < files.length) notify(t('apkMirrorChanged'), { icon: 'error' })
        break
      }
    } catch {
      notify(destination === 'harmony' ? t('installBundleErr') : escapeNotification(t('apkInstallFailed', { name: path })), { icon: 'error' })
    }
  }

  return installed > 0
}
