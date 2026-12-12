import { AutomationFault } from '../../../common/automation/protocol'
import type { InputBackend } from '../input'
type TouchOperation = (x: number, y: number, onDispatch: () => void) => Promise<void>
interface TouchLease {
  touch?: { x: number; y: number }
  driver: { touchDown: TouchOperation; touchMove: TouchOperation; touchUp: TouchOperation }
}
type HarmonyCommands = Pick<InputBackend, 'text' | 'key'> & { size?(): Promise<{ width: number; height: number }> }
export function harmonyInput(lease: TouchLease, size: { width: number; height: number }, send: HarmonyCommands, expected?: {width:number;height:number}): InputBackend {
  if (![size.width,size.height].every(n => Number.isInteger(n) && n > 0 && n <= 16384)) throw new AutomationFault('UNAVAILABLE', 'Device display dimensions are unavailable')
  // Capture may be scaled, so compare aspect ratios with two source pixels
  // of rounding tolerance rather than requiring physical dimensions to match.
  if (expected && (Math.sign(size.width-size.height)!==Math.sign(expected.width-expected.height) || Math.abs(size.width*expected.height-size.height*expected.width)>2*Math.max(size.width,size.height))) throw new AutomationFault('UNAVAILABLE','Display geometry changed; capture a new frame')
  return {
    reportsDispatch: true,
    async touch(action,x,y,signal,onDispatch) {
      signal.throwIfAborted()
      if (action === 'up' && !lease.touch) return
      if (action !== 'up' && expected && send.size) {
        const current=await send.size()
        signal.throwIfAborted()
        if (current.width!==size.width || current.height!==size.height) throw new AutomationFault('UNAVAILABLE','Display geometry changed; capture a new frame')
      }
      const point = { x: Math.min(size.width-1,Math.round(x*size.width)), y: Math.min(size.height-1,Math.round(y*size.height)) }
      // UiDriver may have to open its control connection before writing.
      await lease.driver[action === 'down' ? 'touchDown' : action === 'move' ? 'touchMove' : 'touchUp'](point.x,point.y, () => {
        signal.throwIfAborted()
        onDispatch?.()
        if (action === 'down' || lease.touch) lease.touch = point
      })
      if (action === 'up') lease.touch = undefined
    },
    // Harmony has no wheel primitive in this driver. The runtime explicitly
    // translates scroll to a bounded swipe before calling executeInput.
    async scroll() { throw new AutomationFault('UNSUPPORTED', 'Use the Harmony scroll gesture adapter') },
    text: send.text, key: send.key,
  }
}
