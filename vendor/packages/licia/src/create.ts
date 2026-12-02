// SPDX-License-Identifier: MIT
import { BuildMode } from 'licia:build-mode'
import isObj = require('./isObj')

const nativeCreate = Object.create as typeof Object.create | undefined

function create(proto?: object): any {
  if (!isObj(proto)) return {}
  if (nativeCreate && !BuildMode.Fallback) return nativeCreate(proto!)
  function Derived() {}
  Derived.prototype = proto
  return new (Derived as unknown as new () => object)()
}

export = create
