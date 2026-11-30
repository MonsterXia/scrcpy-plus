import type { Adb } from '@yume-chan/adb'

// A transport can outlive many requests, inspectors and port mappings. Keep
// a single promise reaction per transport and allow owners to unsubscribe.
const disconnectObservers = new WeakMap<Adb, Set<() => void>>()

export function onAndroidDisconnect(adb: Adb, callback: () => void) {
  let observers = disconnectObservers.get(adb)
  if (!observers) {
    observers = new Set()
    disconnectObservers.set(adb, observers)
    const notify = () => {
      disconnectObservers.delete(adb)
      for (const observer of observers!) observer()
      observers!.clear()
    }
    void adb.disconnected.then(notify, notify)
  }
  observers.add(callback)
  return () => observers.delete(callback)
}
