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
const resolving: string[] = []

function load(name: string): any {
  if (has(loaded, name)) return modules[name]
  const requires = (modules[name] as ModuleRecord).requires
  const body = (modules[name] as ModuleRecord).body
  // The registered dependency array is populated in place. A falsy export
  // leaves the definition object in the table, but still marks it as loaded.
  if (resolving.indexOf(name) !== -1) throw new Error('Circular module dependency: ' + name)
  resolving.push(name)
  const names = requires.slice()
  try {
    for (let index = 0, count = requires.length; index < count; index++) {
      requires[index] = load(names[index])
    }
    const result = body.apply(null, requires)
    if (result) modules[name] = result
    loaded[name] = true
    return modules[name]
  } catch (error) {
    for (let index = 0; index < names.length; index++) requires[index] = names[index]
    throw error
  } finally {
    resolving.pop()
  }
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
