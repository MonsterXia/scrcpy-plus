// SPDX-License-Identifier: MIT
import { deviceFileHomes } from './deviceFiles'

export function mirrorMediaDirectory(platform: 'android' | 'harmony') {
  return platform === 'android' ? deviceFileHomes.android + '/Download' : deviceFileHomes.harmony
}

// Classify by filename, never the renderer's MIME hint. The queue also checks
// the native file type and identity before transferring any bytes.
export function isMirrorMedia(name: string) {
  return /\.(?:apng|avif|bmp|dng|gif|heic|heif|ico|jfif|jpe|jpe?g|jxl|png|svg|tiff?|webp)$/i.test(name) ||
    /\.(?:3g2|3gp|avi|flv|m2ts|m4v|mkv|mov|mp4|mpe?g|mts|ogv|webm|wmv)$/i.test(name)
}
