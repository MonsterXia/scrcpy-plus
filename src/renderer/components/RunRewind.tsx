// SPDX-License-Identifier: MIT
import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import { nearestRewind, trimRewind, type RewindClip, type RewindStill } from '../lib/rewindBuffer'
import type { startRewind } from '../lib/rewindCapture'
import Style from './RunRewind.module.scss'

interface Recording {
  token?: string
  sampler?: ReturnType<typeof startRewind>
  clip?: RewindClip
}

interface Preview { id: string; still: RewindStill }

// Display one existing packet in its own mirror document. Looking up the frame
// must not start, freeze or extend the sliding buffer, or edit a report.
export default observer(function RunRewind({ active, source }: {
  active: RefObject<Recording | null>
  source: unknown
}) {
  const [preview, setPreview] = useState<Preview>()
  const [ready, setReady] = useState(false)
  const video = useRef<HTMLVideoElement>(null)
  useLayoutEffect(() => {
    const dismiss = main.on('dismissRunRewind', (id: string) => {
      setPreview(old => old?.id === id ? undefined : old)
    })
    const show = main.on('showRunRewind', (id: string, token: string, at: number) => {
      setReady(false)
      setPreview(undefined)
      const entry = active.current
      const frame = entry?.token === token && entry ?
        (entry.clip ? nearestRewind(entry.clip, at) : entry.sampler?.at(at)) : undefined
      if (!frame || typeof frame === 'string') {
        void main.replyRunRewind(id, { status: frame ?? 'expired' }).catch(() => {})
        return
      }
      setPreview({ id, still: frame })
    })
    return () => {
      dismiss()
      show()
      setPreview(undefined)
    }
  }, [active, source])

  useLayoutEffect(() => {
    const player = video.current
    if (!preview || !player) return
    const { vp8, delta, signal } = preview.still
    let live = true
    let replied = false
    const close = (status: 'expired' | 'failed' = 'expired') => {
      if (!replied) {
        replied = true
        void main.replyRunRewind(preview.id, { status }).catch(() => {})
      }
      if (live) setPreview(old => old === preview ? undefined : old)
    }
    const expire = () => close()
    if (signal.aborted) return close()
    signal.addEventListener('abort', expire, { once: true })
    player.onerror = () => close('failed')
    player.onloadeddata = () => {
      if (!live || replied || signal.aborted) return
      replied = true
      void main.replyRunRewind(preview.id, { status: 'shown', delta }).then(ok => {
        if (ok && live && !signal.aborted) setReady(true)
        else close()
      }).catch(expire)
    }
    try {
      const { webm } = trimRewind({ frames: [{ ms: 0, vp8 }], duration: 100 }, 0, 0)
      player.src = 'data:video/webm;base64,' + webm.toBase64()
    } catch { close('failed') }
    return () => {
      live = false
      close()
      signal.removeEventListener('abort', expire)
      player.onloadeddata = null
      player.onerror = null
      player.removeAttribute('src')
      player.load()
    }
  }, [preview])
  if (!preview) return null
  const close = () => setPreview(undefined)
  return <Dialog size="compact" title={t('runFrameTitle')} onDismiss={close}
    footer={<DialogFooter><button type="button" onClick={close}>{t('close')}</button></DialogFooter>}>
    <p>{ready ? t('runFrameDelta', { ms: preview.still.delta }) : t('runFramePending')}</p>
    <video key={preview.id} ref={video} className={Style.frame} hidden={!ready} muted playsInline
      disablePictureInPicture preload="auto" aria-label={t('rewindPreview')} />
  </Dialog>
})
