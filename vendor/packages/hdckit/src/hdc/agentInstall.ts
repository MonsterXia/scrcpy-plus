// SPDX-License-Identifier: MIT
import { createHash, randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { agentFile, inspectAgentCommand, requiresAgentUpdate } from './agentCompatibility'
import type Target from './Target'

type Shell = (command: string) => Promise<unknown>

async function reply(run: Shell, command: string): Promise<string> {
  const response = await run(command)
  if (typeof response !== 'string') throw new Error('UITest agent command reply unconfirmed')
  return response.trim()
}

// Read through stdin so the digest is independent of the device path.
const snapshot = `if [ -L ${agentFile} ]; then exit 1
elif [ -f ${agentFile} ]; then
  sum=$(sha256sum < ${agentFile}) && echo "\${sum%% *}"
elif [ -x /data/local/tmp ] && [ ! -e ${agentFile} ]; then echo absent
else exit 1; fi`

async function confirmed(run: Shell, command: string, stage: string) {
  if (await reply(run, command + ' && echo UITEST_INSTALL_OK') !== 'UITEST_INSTALL_OK') {
    throw new Error('UITest agent ' + stage + ' unconfirmed')
  }
}

export async function checkedAgentDigest(local: string, expectedSha256?: string): Promise<string> {
  const digest = createHash('sha256').update(await readFile(local)).digest('hex')
  if (expectedSha256 && digest !== expectedSha256) {
    throw new Error('Unexpected cached UITest agent. Run npm run init to refresh device resources.')
  }
  return digest
}

export async function replaceAgentFile(
  target: Pick<Target, 'sendFile'>,
  local: string,
  run: Shell,
  version?: string,
  write = run,
  expectedSha256?: string,
): Promise<void> {
  const original = await reply(run, snapshot)
  if (!/^(?:absent|[0-9a-f]{64})$/.test(original)) throw new Error('UITest agent snapshot unconfirmed')
  if (version !== undefined && !requiresAgentUpdate(await reply(run, inspectAgentCommand), version, false)) return

  const digest = await checkedAgentDigest(local, expectedSha256)
  const directory = '/data/local/tmp/.scrcpy-plus-agent-' + randomUUID()
  const staged = directory + '/agent.so'
  await confirmed(write, `umask 077 && mkdir ${directory}`, 'staging')
  let installFailed = false
  let failure: unknown
  try {
    await target.sendFile(local, staged)
    // Serialize the final comparison and rename across Scrcpy Plus clients.
    const lock = '/data/local/tmp/.scrcpy-plus-agent-publish'
    const publish = `mkdir ${lock} || exit 1
trap 'rmdir ${lock}' EXIT
sum=$(sha256sum < ${staged}) && [ "\${sum%% *}" = '${digest}' ] || exit 1
current=$( ${snapshot} ) && [ "$current" = '${original}' ] || exit 1
pids=$(pidof uitest 2>&1); status=$?
[ "$status" = 1 ] && [ -z "$pids" ] || exit 1
mv -f ${staged} ${agentFile}`
    await confirmed(write, publish, 'publish')
  } catch (error) {
    installFailed = true
    failure = error
  }
  try {
    // A confirmed staging directory still needs removal after cancellation.
    await confirmed(run, `rm -f ${staged} && rmdir ${directory}`, 'cleanup')
  } catch (cleanup) {
    if (installFailed) throw new AggregateError([failure, cleanup], 'UITest agent installation and cleanup failed')
    throw cleanup
  }
  if (installFailed) throw failure
}
