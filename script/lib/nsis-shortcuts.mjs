// SPDX-License-Identifier: MIT
import { cp, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export async function prepareShortcutTemplates(output) {
  const upstream = fileURLToPath(new URL('./templates/nsis/', import.meta.resolve('app-builder-lib/package.json')))
  // makensis normally resolves imports in electron-builder's templates directory.
  // Use a private copy so concurrent packages and the npm installation stay independent.
  await cp(upstream, output, { recursive: true })
  for (const [file, destination] of [
    ['include/installer.nsh', 'installer.nsh'],
    ['uninstaller.nsh', 'uninstaller.nsh'],
  ]) {
    const script = await readFile(path.join(upstream, file), 'utf8')
    const updated = script.replace(/^(\s*)WinShell::(SetLnkAUMI|UninstShortcut|UninstAppUserModelId)\b/gm,
      '$1!insertmacro Scrcpy$2')
    if (script === updated || updated.includes('WinShell::')) {
      throw new Error(`Review WinShell calls in the locked app-builder-lib ${file}`)
    }
    // installSection.nsh includes "installer.nsh". makensis checks cwd first.
    await writeFile(path.join(output, destination), updated)
  }
  const include = path.join(output, 'scrcpy-shortcuts.nsh')
  await cp(fileURLToPath(new URL('../nsis/shortcuts.nsh', import.meta.url)), include)
  return include
}
