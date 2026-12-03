// SPDX-License-Identifier: MIT
interface DaemonPreparation {
  needsAgentUpdate(running: boolean): Promise<boolean>
  canRestart(): boolean
  run(command: string): Promise<unknown>
  installAgent(): Promise<void>
}

// The caller supplies the already validated IDs from the device inventory.
// Return whether a new daemon was launched so the caller can choose its handshake policy.
export async function prepareDaemon(pids: readonly string[], ops: DaemonPreparation): Promise<boolean> {
  const running = pids.length !== 0
  const updateAgent = await ops.needsAgentUpdate(running)
  if (running) {
    if (!updateAgent) return false
    if (!ops.canRestart()) {
      throw Object.assign(new Error('Background preparation cannot replace an existing UITest daemon'), {
        code: 'UITEST_SDK_UPDATE_REQUIRED',
      })
    }
  }

  await ops.run('param set persist.ace.testmode.enabled 1')
  if (running) await ops.run(`kill -9 ${pids.join(' ')}`)
  if (updateAgent) await ops.installAgent()
  await ops.run('uitest start-daemon singleness')
  return true
}
