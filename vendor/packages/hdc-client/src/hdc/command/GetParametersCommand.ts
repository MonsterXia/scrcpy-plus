// SPDX-License-Identifier: MIT
import type { Parameters } from '../../types'
import Command from '../Command'
import { openShell } from './ShellCommand'

export default class GetParametersCommand extends Command<Parameters> {
  async execute(): Promise<Parameters> {
    const channel = await openShell(this, 'param get')
    const response = (await channel.readAll()).toString('utf8')
    const values: Parameters = {}
    // The library accepts a multiline key before the first literal " = ".
    for (const [, key, value] of response.matchAll(/^\s*([\s\S]*?) = (.*)$/gm)) {
      values[key] = value
    }
    return values
  }
}
