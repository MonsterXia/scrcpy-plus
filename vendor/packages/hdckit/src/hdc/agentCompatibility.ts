// SPDX-License-Identifier: MIT
const complete = 'UITEST_AGENT_INSPECTED'
const absent = 'UITEST_AGENT_MISSING'
const marker = 'UITEST_AGENT_LIBRARY'

const directory = '/data/local/tmp'
export const agentFile = directory + '/agent.so'
export const inspectAgentCommand = [
  `if [ -f ${agentFile} ] && [ ! -L ${agentFile} ]; then`,
  `grep -a ${marker} ${agentFile};`,
  `case $? in 0|1) echo ${complete} ;; esac;`,
  `elif [ -d ${directory} ] && [ -x ${directory} ] && [ ! -L ${agentFile} ] && [ ! -e ${agentFile} ]; then echo ${absent}; fi`,
].join(' ')

export function requiresAgentUpdate(output: string, required: string, active: boolean): boolean {
  const lines = output.trim().split(/\r?\n/)
  if (lines.length === 1 && lines[0] === absent) return true
  if (lines.pop() !== complete) throw new Error('UITest SDK inspection unconfirmed')
  const identity = lines.join('\n').trim()
  if (!identity) return true

  // The compatibility prefix, when present, describes the marker format.
  // The final version identifies the protocol spoken by the device library.
  const version = /^UITEST_AGENT_LIBRARY@v(\d+\.\d+\.\d+)(?:#(\d+\.\d+\.\d+))?$/.exec(identity)
  if (!version) throw new Error('UITest SDK version unconfirmed')
  const installed = (version[2] ?? version[1]).split('.')
  const wanted = required.split('.')
  if (installed[0] !== wanted[0] || installed[1] !== wanted[1]) {
    if (active) {
      throw new Error('An existing UITest daemon uses an incompatible protocol; close the other debugging tool before retrying')
    }
    return true
  }

  for (let i = 2; i < Math.max(installed.length, wanted.length); i++) {
    const device = Math.trunc(Number(installed[i] ?? 0))
    const local = Math.trunc(Number(wanted[i] ?? 0))
    if (device < local) return true
    if (device > local) return false
  }
  return false
}
