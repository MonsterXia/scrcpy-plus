// SPDX-License-Identifier: MIT
/* module
 * callMode: legacy
 */
import define = require('./define')
import has = require('./has')
import map = require('./map')
import toArr = require('./toArr')
import type types = require('./types')

interface ModuleRecord { requires: any[]; body: types.AnyFn }
const modules = (define as typeof define & { _modules: Record<string, any> })._modules
const loaded: Record<string, boolean> = {}

function load(name: string): any {
  if (has(loaded, name)) return modules[name]
  const requires = (modules[name] as ModuleRecord).requires
  const body = (modules[name] as ModuleRecord).body
  // The registered dependency array is populated in place. A falsy export
  // leaves the definition object in the table, but still marks it as loaded.
  for (let index = 0, count = requires.length; index < count; index++) {
    requires[index] = load(requires[index])
  }
  const result = body.apply(null, requires)
  if (result) modules[name] = result
  loaded[name] = true
  return modules[name]
}

function use(requires: string[], method: types.AnyFn): void
function use(method: types.AnyFn): void
function use(requires: string[] | types.AnyFn, method?: types.AnyFn): void {
  const run = method == null ? requires as types.AnyFn : method
  const dependencies = method == null ? [] : toArr(requires as string[])
  const resolved = map(dependencies, load)
  run.apply(null, resolved)
}

export = use
