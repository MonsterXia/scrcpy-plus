// SPDX-License-Identifier: MIT
import { BuildMode } from 'licia:build-mode'
import isFn = require('./isFn')
import isObj = require('./isObj')

const nativeGetPrototype = Object.getPrototypeOf as typeof Object.getPrototypeOf | undefined
const baseConstructor = {}.constructor as ObjectConstructor

function getProto(obj: any): any {
  if (!isObj(obj)) return undefined
  if (nativeGetPrototype && !BuildMode.Fallback) return nativeGetPrototype(obj)

  const inherited = obj.__proto__
  if (inherited === null || inherited) return inherited
  if (isFn(obj.constructor)) return obj.constructor.prototype
  if (obj instanceof baseConstructor) return baseConstructor.prototype
}

export = getProto
