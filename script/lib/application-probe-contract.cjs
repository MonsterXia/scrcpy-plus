const dictionaries = [
  { ...require('../../src/share/common/langs/en-US.json'), ...require('../../src/common/langs/en-US.json') },
  { ...require('../../src/share/common/langs/zh-CN.json'), ...require('../../src/common/langs/zh-CN.json') },
]

const confirmationActions = ['stop', 'cleanCache', 'cleanData', 'uninstall']

// The current workspace exposes a semantic refresh button. The fallback is
// explicitly for the old installed 1.0.4 toolbar, including while disabled.
function applicationToolbarDropSelector(currentWorkspace) {
  return currentWorkspace
    ? '[data-application] button[data-action="refresh"]'
    : '.panel-toolbar'
}

function findConfirmationAction(template, action) {
  if (!confirmationActions.includes(action)) throw Error(`Unknown confirmation action: ${action}`)
  const labels = dictionaries.map(dictionary => dictionary[action])
  const item = template?.find(item => item.type !== 'separator' && labels.includes(item.label))
  if (!item?.click) throw Error(`Missing menu action: ${action}`)
  return item
}

// Pin every read and optional sample cleanup to the connection observed at
// startup. Only the old 1.0.4 preload lacks getDevices and returns plain lists.
async function harmonyApplications(page, expectedKey) {
  const { targets, legacy } = await page.evaluate(async () => {
    if (!main.getDevices) return { targets: await main.getTargets(), legacy: true }
    const { targets } = await main.getDevices()
    return { targets: targets.filter(target => target.platform === 'harmony'), legacy: false }
  })
  const [target] = targets
  if (targets.length !== 1 || !target?.key || (expectedKey !== undefined && target.key !== expectedKey))
    throw Error('Connect exactly one authorized Harmony device')
  const { key, connectionGeneration } = target
  if (!legacy && (target.state !== 'ready' || !Number.isSafeInteger(connectionGeneration) || connectionGeneration < 1))
    throw Error('Harmony connection unavailable')
  const scope = { platform: 'harmony', connectionGeneration }
  const args = value => legacy ? [key, value] : [key, value, scope]
  return {
    target, key,
    async list(system) {
      const result = await page.evaluate(args => main.getBundles(...args), args(system))
      if (!legacy && (result?.scope?.platform !== 'harmony' || result.scope.connectionGeneration !== connectionGeneration))
        throw Error('Harmony application list changed connection')
      const names = legacy ? result : result.names
      if (!Array.isArray(names)) throw Error('Invalid Harmony application list')
      return names
    },
    info(names) {
      return page.evaluate(args => main.getBundleInfos(...args), args(names))
    },
    uninstallSample(name) {
      return page.evaluate(args => main.uninstallBundle(...args), args(name))
    },
  }
}

module.exports = { applicationToolbarDropSelector, confirmationActions, findConfirmationAction, harmonyApplications }
