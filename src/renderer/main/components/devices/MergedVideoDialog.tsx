// SPDX-License-Identifier: MIT
import { useEffect, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import { t } from 'common/util'
import type { MirrorSession } from 'common/types'
import type { VideoColumn } from 'common/mergedVideo'
import { recordColumns } from '../../../lib/mergedVideo'
import Style from './Devices.module.scss'

type Stage = 'pick' | 'choosing' | 'recording' | 'finishing' | 'saved' | 'failed'

export default observer(function MergedVideoDialog({ sessions, close }: {
  sessions: MirrorSession[]; close(): void
}) {
  const [snapshot] = useState(sessions)
  const [columns, setColumns] = useState<(VideoColumn & { name: string })[]>([])
  const [selected, setSelected] = useState<string[]>([])
  const [stage, setStage] = useState<Stage>('pick')
  const recording = useRef<{ stop: AbortController; token: string } | undefined>(undefined)
  const chosen = columns.filter(c => selected.includes(c.id))
  const canClose = stage === 'pick' || stage === 'failed' || stage === 'saved'

  function finish() {
    if (!recording.current) return
    recording.current.stop.abort()
    setStage('finishing')
  }
  useEffect(() => {
    let live = true
    void main.syncTap({ command: 'choices' }).then(({ choices }) => {
      if (!live) return
      const available = (choices ?? []).flatMap(({ key, name }) => {
        const match = snapshot.find(s => s.deviceKey === key && s.state === 'running')
        return match ? [{ key, name, id: match.id }] : []
      })
      setColumns(available)
      if (available.length < 2) setStage('failed')
    }).catch(() => { if (live) setStage('failed') })
    const off = main.on('finishMergedVideo', finish)
    return () => {
      live = false
      off()
      const job = recording.current
      if (job) {
        recording.current = undefined
        job.stop.abort()
        void main.mergedVideo({ command: 'cancel', token: job.token }).catch(() => {})
      }
    }
  }, [snapshot])

  async function start() {
    if (recording.current) return
    const job = { stop: new AbortController(), token: crypto.randomUUID() }
    recording.current = job
    setStage('choosing')
    try {
      const saved = await recordColumns(main.mergedVideo, chosen.map(({ key, id }) => ({ key, id })),
        job.token, job.stop.signal, () => setStage('recording'), () => t('mergedVideoMissing'))
      setStage(saved ? 'saved' : 'pick')
    } catch { setStage('failed') }
    finally { recording.current = undefined }
  }

  return <Dialog title={t('mergedVideoTitle')} size="compact" onDismiss={canClose ? close : undefined}
    footer={<DialogFooter>
      {(stage === 'pick' || stage === 'choosing') && <button type="button" data-tone="primary"
        disabled={chosen.length < 2 || stage === 'choosing'} onClick={start}>{t('mergedVideoChoose')}</button>}
      {(stage === 'recording' || stage === 'finishing') && <button type="button" data-tone="primary"
        data-action="finish-video" disabled={stage === 'finishing'} onClick={finish}>
        {t(stage === 'finishing' ? 'mergedVideoFinishing' : 'mergedVideoStop')}
      </button>}
      {canClose && <button type="button" onClick={close}>{t(stage === 'pick' ? 'cancel' : 'close')}</button>}
    </DialogFooter>}>
    <div className={Style.profile}>
      {stage === 'failed' ? <p role="alert" data-video-failed>{t('mergedVideoFailed')}</p> :
        stage === 'saved' ? <p role="status" data-video-saved>{t('mergedVideoSaved')}</p> :
          stage === 'recording' || stage === 'finishing' ? <>
            <strong role="status" data-video-recording className={Style.error}>{t('mergedVideoActive')}</strong>
            {chosen.map(column => <span key={column.id}>{column.name}</span>)}
          </> : <>
            <p>{t('mergedVideoHint')}</p>
            {columns.map(({ id, name }) => <label key={id}>
              <input type="checkbox" checked={selected.includes(id)}
                disabled={stage === 'choosing' || (chosen.length === 3 && !selected.includes(id))}
                onChange={e => setSelected(e.target.checked ? [...selected, id] : selected.filter(key => key !== id))} />
              {' '}{name}
            </label>)}
          </>}
    </div>
  </Dialog>
})
