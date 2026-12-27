// SPDX-License-Identifier: MIT
import execa = require('execa')

export default abstract class ExecCommand<T> {
  readonly #bin: string
  readonly #prefix: string[]

  constructor(connectKey: string, bin = 'hdc', server?: string) {
    this.#bin = bin
    this.#prefix = server ? ['-s', server, '-t', connectKey] : ['-t', connectKey]
  }

  abstract execute(...args: any[]): Promise<T>

  run(args: string[], options: execa.Options = {}): any {
    // Deep callers can inspect the launched argv and use the original execa handle.
    args.splice(0, 0, ...this.#prefix)
    return execa(this.#bin, args, options)
  }
}

export async function requireOutput(
  command: ExecCommand<void>, args: string[], marker: string, failure?: string, beforeDispatch?: () => void
): Promise<void> {
  beforeDispatch?.()
  const { stdout } = await command.run(args)
  if (typeof stdout !== 'string' || !stdout.includes(marker)) throw new Error(failure ?? stdout)
}
