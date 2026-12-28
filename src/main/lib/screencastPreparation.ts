import { app } from 'electron'
import { deviceEvents } from './hdc'
import { getMainStore, getMirrorPreferenceStore, getScreencastStore } from './store'
import { prepareTarget, cancelCapturePreparation, shutdownCaptures } from './hdc/uitest'
import { CaptureWarmup } from './hdc/captureWarmup'

export function init(preferredScale: (key: string) => number | undefined) {
  const store = getMainStore()
  const screencast = getScreencastStore()
  const online = new Set<string>()
  const warmup = new CaptureWarmup({
    prepare: prepareTarget,
    cancel: cancelCapturePreparation,
    onError: () => console.error('Screencast preparation failed; foreground capture may retry'),
  })
  const select = () => {
    const target = store.get('target')
    const key = !target?.platform || target.platform === 'harmony' ? target?.key : undefined
    const selected = typeof key === 'string' && key.length <= 1024 ? key : undefined
    warmup.select(selected, (selected ? preferredScale(selected) : undefined) ?? screencast.get('scale'))
  }
  store.on('change', (name) => { if (name === 'target') select() })
  screencast.on('change', (name) => { if (name === 'scale') select() })
  getMirrorPreferenceStore().on('change', name => { if (name.startsWith('harmony/')) select() })
  const update = () => {
    select()
    warmup.setTargets([...online])
  }
  deviceEvents.on('targets', (keys: string[]) => {
    online.clear()
    for (const key of keys) online.add(key)
    update()
  })
  deviceEvents.on('add', (key: string) => { online.add(key); update() })
  deviceEvents.on('remove', (key: string) => { online.delete(key); update() })
  select()

  let shuttingDown = false
  let cleaned = false
  // Run before the optional HDC shutdown listener. Keep the transport alive
  // until queued preparation and cleanup finish, including a late upload.
  app.prependListener('before-quit', (event) => {
    if (cleaned) return
    event.preventDefault()
    if (shuttingDown) return
    shuttingDown = true
    const timeout = Promise.withResolvers<undefined>()
    const deadline = setTimeout(() => timeout.resolve(undefined), 10000)
    // Cancel preparation and detach active frame routes immediately, even if
    // a different device is still blocked in control initialization.
    void Promise.race([Promise.allSettled([warmup.dispose(), shutdownCaptures()]), timeout.promise]).then(results => {
      if (!results) {
        console.error('Capture shutdown timed out; HDC cleanup is unconfirmed')
      } else if (results.some(result => result.status === 'rejected')) {
        console.error('Capture cleanup failed during shutdown; device state is unconfirmed')
      }
    }).finally(() => {
      clearTimeout(deadline)
      // Re-enter the normal quit flow so independent owners can finish.
      cleaned = true
      app.quit()
    })
  })
}
