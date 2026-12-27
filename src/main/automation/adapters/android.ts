import type { NativeMirrorInput } from '../../../common/types'
import { AutomationFault } from '../../../common/automation/protocol'
import { AndroidConnectionChanged } from '../../lib/devices/androidTarget'
import type { InputBackend } from '../input'
const keys: Record<string, number> = { home: 3, back: 4, enter: 66, backspace: 67, tab: 61, up: 19, down: 20, left: 21, right: 22, power: 26, 'volume-up': 24, 'volume-down': 25 }
// A disconnect or diagnostic can revoke an attachment before the workspace
// refreshes. Keep that distinct from a transient input or app failure.
export function androidTargetError(error: unknown) {
  return error instanceof AndroidConnectionChanged ? new AutomationFault('NOT_FOUND', error.message) : error
}
export function androidInput(send: (input: NativeMirrorInput, signal: AbortSignal, onDispatch?: () => void) => Promise<void>, preferDirectText = false): InputBackend {
  const dispatch = async (input: NativeMirrorInput, signal: AbortSignal, onDispatch?: () => void) => {
    signal.throwIfAborted()
    try { await send(input, signal, onDispatch) }
    catch (error) { throw androidTargetError(error) }
  }
  return {
    reportsDispatch: true,
    touch: (action,x,y,signal,onDispatch) => dispatch({ type: 'touch', action,x,y }, signal,onDispatch),
    scroll: (x,y,dx,dy,signal,onDispatch) => dispatch({ type: 'scroll', x,y,dx,dy }, signal,onDispatch),
    text: (text,signal,onDispatch) => dispatch({ type: 'text', text, ...(preferDirectText ? { androidDirect: true } : {}) }, signal,onDispatch),
    key: (key,signal,onDispatch) => dispatch({ type: 'key', keyCode: keys[key] }, signal,onDispatch),
  }
}
