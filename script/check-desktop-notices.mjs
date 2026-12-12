// SPDX-License-Identifier: MIT
import path from 'node:path'
import { checkDesktopNotices } from './lib/desktop-notice-check.mjs'

const [resources, target, stage = 'dist', mode] = process.argv.slice(2)
if (!resources || !target) throw new Error('Usage: node script/check-desktop-notices.mjs <resources> <target> [stage] [--isolated]')
console.log(await checkDesktopNotices({
  root: process.cwd(), stage: path.resolve(stage), resources: path.resolve(resources), target, isolated: mode === '--isolated',
}))
