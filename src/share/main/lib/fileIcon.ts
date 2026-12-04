// SPDX-License-Identifier: MIT
import { app } from 'electron'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { platform } from 'node:process'
import documentIcon from '../../../renderer/icon/file.svg?raw'
import type { IpcGetFileIcon } from '../../common/types'
import log from '../../common/log'

const fallback = 'data:image/svg+xml;base64,' + Buffer.from(documentIcon).toString('base64')
const icons = new Map<string, string>()
const cacheLimit = 64
const maxExtensionLength = 32
const logger = log('fileIcon')

async function nativeIcon(extension: string) {
  const directory = await mkdtemp(join(tmpdir(), 'scrcpy-plus-icon-'))
  let dataUrl: string | undefined
  try {
    const sample = join(directory, 'sample' + extension)
    await writeFile(sample, '', { flag: 'wx', mode: 0o600 })
    const image = await app.getFileIcon(sample, {
      size: platform === 'darwin' ? 'normal' : 'large',
    })
    if (!image.isEmpty()) dataUrl = image.toDataURL()
  } finally {
    // Only the directory allocated for this call is eligible for removal.
    await rm(directory, { recursive: true, force: true, maxRetries: 3 }).catch((error: NodeJS.ErrnoException) => {
      logger.warn('Could not remove the file icon probe', error.code)
      dataUrl = undefined
    })
  }
  return dataUrl
}

export const getFileIcon: IpcGetFileIcon = async extension => {
  // Accept one or more simple suffix segments, including compound forms like .tar.gz.
  if (typeof extension !== 'string' || extension.length > maxExtensionLength ||
      /^\.[a-z0-9]+(?:[._-][a-z0-9]+)*/i.exec(extension)?.[0] !== extension) return fallback

  const cached = icons.get(extension)
  if (cached) return cached

  try {
    const icon = await nativeIcon(extension)
    if (!icon) return fallback
    if (icons.size >= cacheLimit && !icons.has(extension)) {
      const oldest = icons.keys().next()
      if (!oldest.done) icons.delete(oldest.value)
    }
    icons.set(extension, icon)
    return icon
  } catch {
    return fallback
  }
}
