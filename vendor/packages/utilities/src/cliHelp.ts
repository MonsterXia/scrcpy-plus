// SPDX-License-Identifier: MIT
/* module
 * env: node browser
 * since: 1.27.0
 * callMode: legacy
 */

import ansiColor = require('./ansiColor')
import cloneDeep = require('./cloneDeep')
import each = require('./each')
import map = require('./map')
import max = require('./max')
import rpad = require('./rpad')
import strWidth = require('./strWidth')
import toArr = require('./toArr')

declare namespace cliHelp {
    interface IOption {
        name: string
        shorthand?: string
        desc: string
    }
    interface ICommand {
        name: string
        desc: string
        usage: string | string[]
        options?: IOption[]
    }
    interface IData {
        name: string
        usage: string | string[]
        commands: ICommand[]
    }
}

function cliHelp(data: cliHelp.IData | cliHelp.ICommand): string {
    const help = cloneDeep(data)
    const usage = toArr(help.usage)
    const commands = (help as cliHelp.IData).commands
    const command = help as cliHelp.ICommand
    let listing: Array<{ name: string; desc: string }>
    if (commands) {
        listing = commands
    } else {
        const options = command.options!
        each(options, option => {
            const prefix = option.shorthand ? '-' + option.shorthand + ', ' : '    '
            option.name = prefix + '--' + option.name
        })
        listing = options
    }
    const nameWidth = max.apply(null, map(listing, item => strWidth(item.name)))

    let output = 'Usage:\n\n'
    each(usage, value => { output += '  ' + ansiColor.cyan(help.name) + ' ' + display(value) + '\n' })
    output += '\n'
    // With fallback keys an absent options field reached the old template,
    // where reading the missing binding raised a ReferenceError.
    if (!commands && !('options' in command)) throw new ReferenceError('options is not defined')
    if (commands || listing) {
        output += (commands ? 'Commands:' : 'Options:') + '\n\n'
        each(listing, item => {
            output += '  ' + ansiColor.yellow(rpad(item.name, nameWidth, ' ')) + ' ' + display(item.desc) + '\n'
        })
        output += '\n'
    }
    if (commands) {
        return output + "Run '" + ansiColor.cyan(help.name + ' help <command>') + "' for more information on a specific command"
    }
    return output + 'Description:\n\n  ' + display(command.desc)
}

function display(value: unknown): string {
    return value == null ? '' : '' + value
}

export = cliHelp
