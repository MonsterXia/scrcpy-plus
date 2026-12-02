// SPDX-License-Identifier: MIT
import { BuildMode } from 'licia:build-mode'
import has = require('./has')

function enumerableNames(obj: any): string[] {
  const names: string[] = []
  for (const name in obj) {
    if (has(obj, name)) names.push(name)
  }
  return names
}

const keys: (obj: any) => string[] = (Object as Partial<ObjectConstructor>).keys && !BuildMode.Fallback ? Object.keys : enumerableNames

export = keys
