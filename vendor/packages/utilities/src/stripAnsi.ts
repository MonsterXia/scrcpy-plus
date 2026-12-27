// SPDX-License-Identifier: MIT
/* eslint-disable no-control-regex */
const ansi = /[\u001b\u009b][[()#;?]*(?:[0-9]{1,4}(?:;[0-9]{0,4})*)?[0-9A-ORZcf-nqry=><]/g

function stripAnsi(str: string): string {
    return str.replace(ansi, '')
}

export = stripAnsi
