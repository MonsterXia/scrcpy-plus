// SPDX-License-Identifier: MIT
import { resolve } from 'node:path'
import ExecCommand, { requireOutput } from '../ExecCommand'

export class FileSendCommand extends ExecCommand<void> {
  async execute(local: string, remote: string): Promise<void> {
    return requireOutput(this, ['file', 'send', resolve(local), remote], 'finish', 'Send file failed')
  }
}

export class FileRecvCommand extends ExecCommand<void> {
  async execute(remote: string, local: string): Promise<void> {
    return requireOutput(this, ['file', 'recv', remote, resolve(local)], 'finish', 'Recv file failed')
  }
}
