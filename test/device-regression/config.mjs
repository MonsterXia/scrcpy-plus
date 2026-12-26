// SPDX-License-Identifier: MIT
import { createHash } from 'node:crypto'
import { lstat, readFile } from 'node:fs/promises'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { VerificationError } from './result.mjs'
import apps from '../device-apps/apps.json' with { type: 'json' }

export const root = path.resolve(import.meta.dirname, '../..')
export const local = path.join(root, '.device-regression')
export const platforms = Object.keys(apps)

export function check(condition, reason) {
  if (!condition) throw new VerificationError(reason)
}

export function options(args) {
  const { values } = parseArgs({
    args,
    options: {
      platform: { type: 'string', multiple: true },
      config: { type: 'string' },
      list: { type: 'boolean' },
      plan: { type: 'boolean' },
      run: { type: 'boolean' },
      replug: { type: 'boolean' },
      'ios-stability': { type: 'boolean' },
      'phone-mcp': { type: 'boolean' },
      workflows: { type: 'boolean' },
      help: { type: 'boolean' },
    },
  })
  check([values.run, values.plan, values.list].filter(Boolean).length <= 1, 'Choose one mode')
  const selected = values.platform || platforms
  check(new Set(selected).size === selected.length && selected.every(p => platforms.includes(p)),
    'Select each platform at most once (android, ios, harmony)')
  check(!values.replug || (values.run && selected.includes('harmony')), '--replug requires --run and harmony')
  const iosStability = values['ios-stability']
  check(!iosStability || ((values.run || values.plan) && selected.length === 1 && selected[0] === 'ios'),
    '--ios-stability requires --platform ios and either --run or --plan')
  const phoneMcp = values['phone-mcp']
  check(!phoneMcp || ((values.run || values.plan) && selected.length === 1 && selected[0] === 'android'),
    '--phone-mcp requires --platform android and either --run or --plan')
  check(!values.workflows || ((values.run || values.plan) && !values.replug && !phoneMcp && !iosStability &&
    values.platform?.length >= 2), '--workflows requires --run or --plan and at least two explicit platforms')
  return { ...values, iosStability, phoneMcp, selected, config: path.resolve(values.config || path.join(local, 'local.json')) }
}

export function targets(config, requested) {
  const enabled = requested || Object.keys(config.devices || {})
  check(enabled.length && enabled.every(p => Object.hasOwn(apps, p)), 'Configure devices in local.json')
  const result = enabled.map(platform => {
    const key = config.devices?.[platform]
    check(typeof key === 'string' && key.length > 0 && key.length <= 1024 &&
      !key.startsWith('--') && !/[\r\n\0]/.test(key), 'Missing or invalid ' + platform + ' device key')
    const spec = apps[platform]
    const bundle = platform === 'harmony' ? config.harmonyBundle ?? spec.bundle : spec.bundle
    check(bundle === spec.bundle || (platform === 'harmony' && bundle === spec.alternateBundle),
      'Unsupported test bundle')
    return { ...spec, platform, key, bundle }
  })
  check(new Set(result.map(t => t.key)).size === result.length, 'Duplicate device key')
  return result
}

export function selectedDevice(inventory, { platform, key }) {
  check(!inventory.errors.some(e => e.platform === platform), platform + ' discovery failed')
  const matches = inventory.devices.filter(item => item.key === key)
  check(matches.length === 1 && matches[0].platform === platform && matches[0].state === 'ready' &&
    (platform === 'harmony' || matches[0].transport === 'usb'), platform + ' target unavailable or ambiguous')
  return matches[0]
}

export async function verifyPackage({ file, sha256 }) {
  check((await lstat(file)).isFile(), 'Expected a local test package')
  const bytes = await readFile(file)
  check(bytes.length && createHash('sha256').update(bytes).digest('hex') === sha256,
    'Test package changed, rebuild with npm run build:test-apps')
}

export async function loadPackages({ platform, bundle, extension }, base = local) {
  const dir = path.join(base, 'apps', platform)
  const receipt = JSON.parse(await readFile(path.join(dir, 'manifest.json'), 'utf8'))
  const expected = platform === 'ios' ? 1 : 2
  check(receipt.bundle === bundle && receipt.platform === platform && receipt.signed === true &&
    Array.isArray(receipt.packages) && receipt.packages.length === expected, 'Wrong or unsigned test package set')
  return Promise.all(receipt.packages.map(async (item, n) => {
    const version = '1.0.' + n
    const name = 'SPCheck-' + version + '.' + extension
    check(item.name === name && item.version === version, 'Unexpected test package version or path')
    const pkg = { file: path.join(dir, name), version, sha256: item.sha256 }
    await verifyPackage(pkg)
    return pkg
  }))
}
