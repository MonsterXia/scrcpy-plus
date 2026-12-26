import type { NativeMirrorInput } from '../../../common/types'
import type { InputBackend } from '../input'
const keys: Record<string, number> = { home: 3, back: 4, enter: 66, backspace: 67, tab: 61, up: 19, down: 20, left: 21, right: 22, power: 26, 'volume-up': 24, 'volume-down': 25 }
export function androidInput(send: (input: NativeMirrorInput, signal: AbortSignal, onDispatch?: () => void) => Promise<void>, preferDirectText = false): InputBackend {
  const dispatch = (input: NativeMirrorInput, signal: AbortSignal, onDispatch?: () => void) => {
    signal.throwIfAborted()
    return send(input, signal, onDispatch)
  }
  return {
    reportsDispatch: true,
    touch: (action,x,y,signal,onDispatch) => dispatch({ type: 'touch', action,x,y }, signal,onDispatch),
    scroll: (x,y,dx,dy,signal,onDispatch) => dispatch({ type: 'scroll', x,y,dx,dy }, signal,onDispatch),
    text: (text,signal,onDispatch) => dispatch({ type: 'text', text, ...(preferDirectText ? { androidDirect: true } : {}) }, signal,onDispatch),
    key: (key,signal,onDispatch) => dispatch({ type: 'key', keyCode: keys[key] }, signal,onDispatch),
  }
}
