// SPDX-License-Identifier: MIT
import map = require('./map')
import property = require('./property')
import type types = require('./types')

function pluck<T, K extends keyof T>(list: types.List<T>, key: K): T[K][]
function pluck(object: any, key: string | string[]): any[]
function pluck(source: any, key: PropertyKey | string[]): any[] {
  // Use the existing property semantics for literal keys and mutable paths.
  return map(source, property(key as string | string[]))
}

export = pluck
