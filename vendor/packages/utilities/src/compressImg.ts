// SPDX-License-Identifier: MIT
/* module
 * env: browser
 * callMode: legacy
 */

import createUrl = require('./createUrl')
import defaults = require('./defaults')
import isFn = require('./isFn')
import isStr = require('./isStr')
import loadImg = require('./loadImg')
import noop = require('./noop')
import type types = require('./types')

type Options = {
    maxWidth?: number
    maxHeight?: number
    width?: number
    height?: number
    mimeType?: string
    quality?: number
}
type Settings = Options & { isUrl?: boolean }
const defaultOptions = { maxWidth: Infinity, maxHeight: Infinity, quality: 0.8 }
const floor = Math.floor

function compressImg(file: File | Blob | string, cb: types.AnyFn): void
function compressImg(file: File | Blob | string, options?: Options, cb?: types.AnyFn): void
function compressImg(file: File | Blob | string, options?: Settings | types.AnyFn, cb?: types.AnyFn): void {
    if (isFn(options)) {
        cb = options as types.AnyFn
        options = {}
    }

    const done = cb || noop
    const optionsObject = (options || {}) as Settings
    const settings = defaults(optionsObject, defaultOptions)
    settings.mimeType = settings.mimeType || (file as Blob).type

    let src: string
    if (isStr(file)) {
        settings.isUrl = true
        src = file
    } else {
        src = createUrl(file)
    }

    loadImg(src, (err: unknown, img: HTMLImageElement) => {
        if (err) return done(err)
        draw(img, settings, done)
    })
}

function draw(img: HTMLImageElement, options: Settings & typeof defaultOptions, cb: types.AnyFn): void {
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')!
    let width = img.width
    let height = img.height
    const aspect = width / height
    const maxWidth = options.maxWidth
    const maxHeight = options.maxHeight

    // An explicit dimension overrides either cap; explicit width takes priority.
    if (options.width || options.height) {
        if (options.width) {
            width = options.width
            height = width / aspect
        } else if (options.height) {
            height = options.height
            width = height * aspect
        }
    } else {
        if (width > maxWidth) {
            width = maxWidth
            height = width / aspect
        }
        if (height > maxHeight) {
            height = maxHeight
            width = height * aspect
        }
    }

    width = floor(width)
    height = floor(height)
    canvas.width = width
    canvas.height = height
    ctx.drawImage(img, 0, 0, width, height)
    // Preserve the historical URL lifecycle for string sources and Blob inputs.
    if (URL && options.isUrl) URL.revokeObjectURL(img.src)

    if (canvas.toBlob) {
        try {
            canvas.toBlob(blob => { cb(null, blob) }, options.mimeType, options.quality)
        } catch (error) {
            cb(error)
        }
    } else {
        cb(new Error('Canvas toBlob is not supported'))
    }
}

export = compressImg
