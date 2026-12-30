// SPDX-License-Identifier: MIT
import { deviceFileHomes } from './deviceFiles'

export function mirrorMediaDirectory(platform: 'android' | 'harmony') {
  return platform === 'android' ? deviceFileHomes.android + '/Download' : deviceFileHomes.harmony
}

// Classify by filename, never the renderer's MIME hint. The queue also checks
// the native file type and identity before transferring any bytes.
export function isMirrorMedia(name: string) {
  return /\.(?:avif|bmp|gif|heic|heif|jpe?g|png|tiff?|webp|3gp|avi|m4v|mkv|mov|mp4|mpe?g|webm)$/i.test(name)
}
