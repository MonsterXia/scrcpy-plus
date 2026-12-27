// SPDX-License-Identifier: MIT
/// <reference lib="es2015.promise" />
function sleep(timeout: number): Promise<void> {
  return new Promise<void>(resolve => { setTimeout(resolve, timeout) })
}

export = sleep
