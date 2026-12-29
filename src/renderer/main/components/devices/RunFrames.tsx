// SPDX-License-Identifier: MIT
import { useEffect, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import type { RewindFrameResult } from 'common/runRewind'
import type { FailureImage, WorkflowCheckpoint } from 'common/automation/desktopWorkflow'
import { t } from 'common/util'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import { missingShot } from './missingShot'
import Style from './RunFrames.module.scss'

type Shot = WorkflowCheckpoint['frames'][number]['shot']

interface Props {
  runId: number
  row: number
  index: number
  device: string
  end?: number
  groups?: WorkflowCheckpoint[]
  images?: FailureImage[]
  name: string
  requested: boolean
}

function missing(shot: Shot | undefined, requested: boolean) {
  if (!shot) return t(requested ? 'runFrameDiscarded' : 'runFrameNone')
  return missingShot(shot, true)
}

function message(result: RewindFrameResult) {
  switch (result.status) {
    case 'shown': return t('runFrameShown') + ' ' + t('runFrameDelta', { ms: result.delta })
    case 'off': return t('runFrameOff')
    case 'empty': return t('runFrameEmpty')
    case 'unknown': return t('runFrameClock')
    case 'expired': return t('runFrameLost')
    case 'outside': return t('runFrameOutside')
    case 'failed': return t('runFrameUnavailable')
  }
}

const Picture = observer(function Picture({ png, label }: { png: Uint8Array; label: string }) {
  const [url, setUrl] = useState('')
  const [broken, setBroken] = useState(false)
  useEffect(() => {
    const src = URL.createObjectURL(new Blob([new Uint8Array(png)], { type: 'image/png' }))
    setUrl(src)
    return () => URL.revokeObjectURL(src)
  }, [png])
  if (broken) return <p role="alert">{t('runFrameMissing')}</p>
  return url ? <img alt={label} src={url} onError={() => setBroken(true)} /> : null
})

const Frames = observer(function Frames({ runId, row, index, device, name, end, groups, images, requested, close }:
  Props & { close: () => void }) {
  const [pending, setPending] = useState(false)
  const [result, setResult] = useState<RewindFrameResult>()
  const opened = useRef(false)
  // Lookup is exact. No fallback to another device, step or the current screen.
  const group = groups?.find(item => item.runId === runId && item.index === index)
  const shot = group?.frames.find(frame => frame.device === device)?.shot
  const frame = shot?.status === 'captured' ? shot : undefined
  const failure = images?.find(image => image.device === device && image.index === index)
  const png = frame?.png ?? failure?.png
  const label = t(frame ? 'runFrameCheckpoint' : 'runFrameFailed')
  const time = frame?.metadata.capturedAt
  useEffect(() => () => {
    if (opened.current) void main.phoneWorkflow({ command: 'close-run-rewind', runId, row, index }).catch(() => {})
  }, [runId, row, index])
  async function seek() {
    opened.current = true
    setPending(true)
    try {
      const response = await main.phoneWorkflow({ command: 'show-run-rewind', runId, row, index })
      setResult(response.rewindFrame ?? { status: 'failed' })
    } catch {
      setResult({ status: 'failed' })
    } finally { setPending(false) }
  }
  return <Dialog title={t('runFrameTitle')} onDismiss={close} footer={<DialogFooter>
    {end !== undefined && <button type="button" data-tone="primary" data-action="run-frame-seek"
      disabled={pending} onClick={() => void seek()}>{t('runFrameJump')}</button>}
    <button type="button" data-action="run-frame-back" onClick={close}>{t('runLogBack')}</button>
  </DialogFooter>}>
    <div data-run-frame="" className={Style.preview}>
      <strong>{t('runFrameStep', { run: runId, index, device: name })}</strong>
      {png ? <>
        <span>{label} · {end !== undefined && time !== undefined && Number.isSafeInteger(time) && time > 0 ?
          t('runFrameDelta', { ms: time - end }) : t('runTimeUnknown')}</span>
        <Picture png={png} label={label} />
      </> : <span>{missing(shot, requested)}</span>}
      <p>{t(end === undefined ? 'runFrameClock' : 'runFrameHint')}</p>
      <strong role="status" data-rewind-state={result?.status}>
        {pending ? t('runFramePending') : result && message(result)}
      </strong>
    </div>
  </Dialog>
})

export const RunFrames = observer(function RunFrames(props: Props) {
  const [open, setOpen] = useState(false)
  return <>
    <button type="button" data-action="run-frames" aria-haspopup="dialog"
      onClick={() => setOpen(true)}>{t('runFrameTitle')}</button>
    {open && <Frames {...props} close={() => setOpen(false)} />}
  </>
})
