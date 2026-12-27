// SPDX-License-Identifier: MIT
import { copyFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import ExecCommand, { requireOutput } from '../ExecCommand'

export class InstallCommand extends ExecCommand<void> {
  async execute(hap: string, beforeDispatch?: () => void): Promise<void> {
    const source = resolve(hap)
    const install = (file: string) => requireOutput(this, ['install', '-r', file], 'install bundle successfully', undefined, beforeDispatch)
    const extension = source.slice(-4)
    if (extension.toLowerCase() !== '.hap' || extension === '.hap') return install(source)

    // The native tool selects packages by their case-sensitive suffix.
    const directory = await mkdtemp(join(tmpdir(), 'hdcClient-install-'))
    try {
      const packageFile = join(directory, 'package.hap')
      await copyFile(source, packageFile)
      await install(packageFile)
    } finally {
      try {
        await rm(directory, { recursive: true, force: true })
      } catch (error) {
        console.warn('Failed to remove temporary installation package', error)
      }
    }
  }
}

export class UninstallCommand extends ExecCommand<void> {
  execute(bundleName: string, beforeDispatch?: () => void): Promise<void> {
    return requireOutput(this, ['uninstall', bundleName], 'uninstall bundle successfully', 'Uninstall bundle failed', beforeDispatch)
  }
}
