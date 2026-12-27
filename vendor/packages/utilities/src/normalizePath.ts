// SPDX-License-Identifier: MIT
function normalizePath(path: string): string {
  return path.replace(/[/\\]+/g, '/')
}

export = normalizePath
