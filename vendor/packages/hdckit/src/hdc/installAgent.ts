// SPDX-License-Identifier: MIT
import { createHash, randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { agentFile, inspectAgentCommand, requiresAgentUpdate } from './agentCompatibility'

type Shell = (command: string) => Promise<string>
type SendFile = (local: string, remote: string) => Promise<void>

// Read through stdin so the digest is independent of the device path.
const snapshot = `if [ -L ${agentFile} ]; then exit 1
elif [ -f ${agentFile} ]; then
  sum=$(sha256sum < ${agentFile}) && echo "\${sum%% *}"
elif [ -x /data/local/tmp ] && [ ! -e ${agentFile} ]; then echo absent
else exit 1; fi`

async function confirmed(run: Shell, command: string, stage: string) {
  if ((await run(command + ' && echo UITEST_INSTALL_OK')).trim() !== 'UITEST_INSTALL_OK') {
    throw new Error('UITest agent ' + stage + ' unconfirmed')
  }
}

export async function installAgent(local: string, version: string, run: Shell, sendFile: SendFile): Promise<void> {
  const original = (await run(snapshot)).trim()
  if (!/^(?:absent|[0-9a-f]{64})$/.test(original)) throw new Error('UITest agent snapshot unconfirmed')
  if (!requiresAgentUpdate(await run(inspectAgentCommand), version, false)) return

  const digest = createHash('sha256').update(await readFile(local)).digest('hex')
  const directory = '/data/local/tmp/.scrcpy-plus-agent-' + randomUUID()
  const staged = directory + '/agent.so'
  await confirmed(run, `umask 077 && mkdir ${directory}`, 'staging')
  let installFailed = false
  let failure: unknown
  try {
    await sendFile(local, staged)
    // Serialize the final comparison and rename across Scrcpy Plus clients.
    const lock = '/data/local/tmp/.scrcpy-plus-agent-publish'
    const publish = `mkdir ${lock} || exit 1
trap 'rmdir ${lock}' EXIT
sum=$(sha256sum < ${staged}) && [ "\${sum%% *}" = '${digest}' ] || exit 1
current=$( ${snapshot} ) && [ "$current" = '${original}' ] || exit 1
pids=$(pidof uitest 2>&1); status=$?
[ "$status" = 1 ] && [ -z "$pids" ] || exit 1
mv -f ${staged} ${agentFile}`
    await confirmed(run, publish, 'publish')
  } catch (error) {
    installFailed = true
    failure = error
  }
  try {
    await confirmed(run, `rm -f ${staged} && rmdir ${directory}`, 'cleanup')
  } catch (cleanup) {
    if (installFailed) throw new AggregateError([failure, cleanup], 'UITest agent installation and cleanup failed')
    throw cleanup
  }
  if (installFailed) throw failure
}
