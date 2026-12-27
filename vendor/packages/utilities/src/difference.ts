// SPDX-License-Identifier: MIT
import contain = require('./contain')
import filter = require('./filter')
import flatten = require('./flatten')
import restArgs = require('./restArgs')

const difference: (arr: any[], ...args: any[]) => any[] = restArgs((source: any[], exclusions: any[]) => {
  const excluded = flatten(exclusions)
  return filter(source, value => !contain(excluded, value))
})

export = difference
