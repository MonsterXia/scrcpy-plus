// SPDX-License-Identifier: MIT
import { spawn } from 'node:child_process'
import { isRecord } from '../../common/automation/protocol'
import type { mcpLaunch } from './mcpConfig'

// Exercise the same stdio command a user copies. The probe only asks for
// tool definitions and the local doctor, never device discovery or input.
export function probeMcp(launch: ReturnType<typeof mcpLaunch>, instanceId: string, timeoutMs = 12000) {
  const { spec, names } = launch
  return new Promise<boolean>((resolve) => {
    const env: NodeJS.ProcessEnv = { ...process.env, ...spec.env }
    delete env.ELECTRON_NO_ASAR
    delete env.NODE_OPTIONS
    delete env.NODE_PATH
    const child = spawn(spec.command, spec.args, {
      stdio: ['pipe', 'pipe', 'ignore'],
      env,
      windowsHide: true,
    })
    let step = 1,
      buffer = '',
      size = 0
    const stop = () => {
      step = -1
      child.kill('SIGKILL')
    }
    const timer = setTimeout(stop, timeoutMs)
    const send = (method: string, params: unknown, id?: number) => {
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
    }
    child.once('close', (code) => {
      clearTimeout(timer)
      resolve(code === 0 && step === 4 && !buffer.trim())
    })
    child.on('error', stop)
    child.stdin.on('error', stop)
    child.stdout.on('error', stop)
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (part: string) => {
      size += part.length
      if (size > 1024 * 1024) return stop()
      buffer += part
      let end: number
      while ((end = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, end)
        buffer = buffer.slice(end + 1)
        try {
          const message = JSON.parse(line)
          if (
            !isRecord(message) ||
            message.jsonrpc !== '2.0' ||
            message.id !== step ||
            !isRecord(message.result)
          )
            return stop()
          const { result } = message
          if (step === 1) {
            if (
              !isRecord(result.serverInfo) ||
              result.serverInfo.name !== 'scrcpy-plus' ||
              result.protocolVersion !== '2025-11-25'
            )
              return stop()
            send('notifications/initialized', {})
            send('tools/list', {}, ++step)
          } else if (step === 2) {
            const tools = result.tools
            if (
              !Array.isArray(tools) ||
              tools.length !== names.length ||
              !names.every((name) => tools.some((tool) => tool.name === name))
            )
              return stop()
            const status = names.includes('phone_list')
              ? { name: 'phone_list', arguments: { statusOnly: true } }
              : { name: 'doctor', arguments: {} }
            send('tools/call', status, ++step)
          } else if (step === 3) {
            const body = result.structuredContent
            if (
              result.isError ||
              !isRecord(body) ||
              body.ok !== true ||
              !isRecord(body.data) ||
              body.data.instanceId !== instanceId ||
              body.data.ready !== true ||
              body.data.pid !== process.pid
            )
              return stop()
            step++
            child.stdin.end()
          } else return stop()
        } catch {
          return stop()
        }
      }
    })
    send(
      'initialize',
      {
        protocolVersion: '2025-11-25',
        capabilities: {},
        clientInfo: { name: 'scrcpy-plus-settings', version: '1' },
      },
      step,
    )
  })
}
