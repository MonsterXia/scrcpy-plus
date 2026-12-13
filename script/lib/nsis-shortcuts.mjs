// SPDX-License-Identifier: MIT
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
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
  const extraction = await readFile(path.join(upstream, 'include/extractAppPackage.nsh'), 'utf8')
  const calls = extraction.match(/^ *Nsis7z::Extract\b/gm) ?? []
  if (calls.length !== 2) throw new Error('Review the locked NSIS extraction paths')
  const patched = extraction.replace(/^( *)Nsis7z::Extract ("\$\{FILE\}")/gm, (_line, indent, file) =>
    ['ClearErrors', 'scrcpy7z::Extract ' + file, '${If} ${Errors}', '  SetErrorLevel 1',
      '  Abort "$(decompressionFailed)"', '${EndIf}'].map(line => indent + line).join('\n'))
  if (/^ *Nsis7z::Extract\b/m.test(patched)) throw new Error('Unrecognized NSIS extraction command')
  await writeFile(path.join(output, 'extractAppPackage.nsh'), patched)
  const include = path.join(output, 'scrcpy-shortcuts.nsh')
  await cp(fileURLToPath(new URL('../nsis/shortcuts.nsh', import.meta.url)), include)
  await cp(fileURLToPath(new URL('../nsis/installer-helpers.nsh', import.meta.url)), path.join(output, 'installer-helpers.nsh'))
  return include
}
export function buildNsisExtractor(templates) {
  const rebuild = fileURLToPath(new URL('../../vendor/nsis/rebuild-nsis7z.py', import.meta.url))
  execFileSync('python', [rebuild, path.join(templates, 'plugins/scrcpy7z.dll')], { stdio: 'inherit' })
}

// Verify the bytes makensis selected before recording this build's reference digest.
export async function verifyNsisInstaller(installer, templates) {
  const plugin = await readFile(path.join(templates, 'plugins/scrcpy7z.dll'))
  const hash = createHash('sha256').update(plugin).digest('hex')
  const audit = fileURLToPath(new URL('../check-nsis-package.py', import.meta.url))
  execFileSync('python', [audit, installer, '--nsis7z-sha256', hash], { stdio: 'inherit' })
  await writeFile(installer + '.nsis7z.sha256', hash + '\n')
}
