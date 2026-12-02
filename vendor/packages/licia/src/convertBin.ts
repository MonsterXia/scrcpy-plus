// SPDX-License-Identifier: MIT
/// <reference lib="es2015.promise" />
import base64 = require('./base64')
import isArrBuffer = require('./isArrBuffer')
import isStr = require('./isStr')
import objToStr = require('./objToStr')

declare const Buffer: { from(bytes: Uint8Array): any }

function convertBin(bin: convertBin.Source, type: 'Uint8Array' | 'uint8array'): Uint8Array
function convertBin(bin: convertBin.Source, type: 'Array' | 'array'): number[]
function convertBin(bin: convertBin.Source, type: 'ArrayBuffer' | 'arraybuffer'): ArrayBuffer
function convertBin(bin: convertBin.Source, type: 'base64'): string
function convertBin(bin: convertBin.Source, type: 'Blob' | 'blob'): Blob
function convertBin(bin: convertBin.Source, type: 'Buffer' | 'buffer'): any
function convertBin(bin: any, type: string): any
function convertBin(bin: any, type: string): any {
  let bytes: Uint8Array<ArrayBuffer>
  if (isStr(bin)) {
    bytes = new Uint8Array(base64.decode(bin))
  } else if (isArrBuffer(bin)) {
    bytes = new Uint8Array(new Uint8Array(bin))
  } else if (objToStr(bin) === '[object Uint8Array]' ||
    (Array.isArray ? Array.isArray(bin) : objToStr(bin) === '[object Array]')) {
    bytes = new Uint8Array(bin as ArrayLike<number>)
  } else {
    return undefined
  }

  switch (String(type).toLowerCase()) {
    case 'array': return Array.prototype.slice.call(bytes)
    case 'arraybuffer': return bytes.buffer
    case 'base64': return base64.encode(bytes)
    case 'blob': return new Blob([bytes.buffer])
    case 'buffer': return Buffer.from(bytes)
    default: return bytes
  }
}

namespace convertBin {
  export type Source = string | number[] | ArrayBuffer | ArrayBufferView | Uint8Array

  export function blobToArrBuffer(blob: Blob): Promise<ArrayBuffer> {
    return new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = event => resolve(event.target!.result as ArrayBuffer)
      reader.onerror = reject
      reader.readAsArrayBuffer(blob)
    })
  }
}

export = convertBin
