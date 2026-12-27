// SPDX-License-Identifier: MIT
import type { Terminal } from '@xterm/xterm'
import type { ShellSessionId } from 'common/types'

type SessionHandle = ShellSessionId | ''

export type SessionStatus = 'idle' | 'loading' | 'ready' | 'ended' | 'error'
interface Bindings {
  device?: string
  android: boolean
  current: () => boolean
  fit: () => void
  status: (status: SessionStatus) => void
  publish: (id: SessionHandle) => void
}

async function release(id: SessionHandle) {
  if (!id) return
  try {
    await main.killShell(id)
  } catch {
    // Disconnection may already have released the handle.
  }
}

export function bindDeviceSession(term: Terminal, binding: Bindings) {
  let open = true
  let handle: SessionHandle = ''
  let attempt = 0
  const attached = () => open && binding.current()
  const owns = (id: SessionHandle): id is ShellSessionId => !!id && attached() && handle === id
  const publish = (id: SessionHandle) => {
    handle = id
    binding.publish(id)
  }
  async function write(id: SessionHandle, data: string | Uint8Array) {
    if (!owns(id)) return
    try {
      await main.writeShell(id, data)
    } catch {
      if (owns(id)) binding.status('error')
    }
  }

  const offData = main.on('shellData', (id, chunk) => {
    if (owns(id)) term.write(chunk)
  })
  const offEnd = main.on('shellEnded', id => {
    if (owns(id)) {
      publish('')
      binding.status('ended')
    }
  })
  const input = term.onData(text => write(handle, text))
  const binary = binding.android && term.onBinary(bytes =>
    write(handle, Uint8Array.from(bytes, c => c.charCodeAt(0))))
  const resize = binding.android && term.onResize(({ rows, cols }) => {
    const id = handle
    if (owns(id)) void main.resizeAndroidShell(id, rows, cols).catch(() => {
      if (owns(id)) binding.status('error')
    })
  })

  async function start() {
    if (!binding.device || !attached()) return
    const version = ++attempt
    const old = handle
    publish('')
    void release(old)
    binding.status('loading')
    term.reset()
    let id: SessionHandle = ''
    let adopted = false
    try {
      id = await main.createShell(binding.device)
      if (!attached() || version !== attempt) {
        await release(id)
        return
      }
      binding.fit()
      publish(id)
      adopted = true
      if (binding.android) {
        await main.resizeAndroidShell(id, term.rows, term.cols)
        if (!owns(id)) return
      }
      binding.status('ready')
      // Both backends wait for the receiver before forwarding a prompt or EOF.
      await main.activateShell(id)
    } catch {
      if (id && !adopted) void release(id)
      if (attached() && version === attempt && (!adopted || owns(id))) {
        if (adopted) {
          publish('')
          void release(id)
        }
        binding.status('error')
      }
    }
  }

  return {
    start, owns, write,
    get id() { return handle },
    dispose() {
      open = false
      offEnd()
      offData()
      input.dispose()
      if (binary) binary.dispose()
      if (resize) resize.dispose()
      void release(handle)
      handle = ''
    },
  }
}
