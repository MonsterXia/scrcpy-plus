// SPDX-License-Identifier: MIT
import type Target from './Target'

const failureReply = /\[fail\]|\[e[0-9]{6}\]|permission denied/i

export async function readDeviceCommand(target: Pick<Target, 'shell'>, command: string): Promise<string> {
  const stream = await target.shell(command)
  const bytes = await stream.readAll()
  const reply = bytes.toString('utf8')
  // This stream includes HDC diagnostics as well as command output.
  if (failureReply.test(reply)) throw new Error('UITest device command failed')
  return reply
}
