// SPDX-License-Identifier: MIT
import { ipcRenderer } from 'electron'

// Promise-returning handlers can have overloads or a generic result tied to their input.
type Request<Handler> = Handler extends (...args: any[]) => Promise<any>
  ? Handler
  : Handler extends (...args: infer Args) => infer Result
    ? (...args: Args) => Promise<Result>
    : never

/** Bind one main-process channel while keeping its parameter and result types. */
export function invoke<Handler extends (...args: any[]) => any = (...args: any[]) => void>(
  channel: string,
): Request<Handler> {
  return ((...args: any[]) => ipcRenderer.invoke(channel, ...args)) as Request<Handler>
}
