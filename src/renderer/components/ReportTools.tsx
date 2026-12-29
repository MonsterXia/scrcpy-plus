// SPDX-License-Identifier: MIT
import { useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { observer } from 'mobx-react-lite'
import ToolbarIcon from 'share/renderer/components/ToolbarIcon'
import { t } from 'common/util'
import { startRewind } from '../lib/rewindCapture'
import { releaseRewindFrame, type RewindClip } from '../lib/rewindBuffer'
import RunRewind from './RunRewind'
import ProblemReport from './ProblemReport'
import ReportRecording from './ReportRecording'

interface Props {
  source: boolean | object | undefined
  capture: () => HTMLCanvasElement | undefined
  collapse: () => void
  restoreFocus: () => void
}

interface Recording {
  token?: string
  retired?: string
  sampler?: ReturnType<typeof startRewind>
  clip?: RewindClip
}

export default observer(function ReportTools({ source, capture, collapse, restoreFocus }: Props) {
  const [report, setReport] = useState(false)
  const [expired, setExpired] = useState(false)
  const [state, setState] = useState<'idle' | 'starting' | 'recording' | 'failed'>('idle')
  const recording = state === 'recording'
  const active = useRef<Recording | null>(null)
  const [rewind, setRewind] = useState<{ token: string; clip: RewindClip }>()

  function discard(reason: 'manual' | 'retired' | 'remote' = 'manual') {
    const previous = active.current
    active.current = null
    if (reason !== 'manual' && previous?.clip) setExpired(true)
    previous?.sampler?.stop()
    previous?.clip?.frames.forEach(releaseRewindFrame)
    setRewind(undefined)
    setState('idle')
    if (previous && reason !== 'remote') void main.setReportRewind(false).catch(() => {})
  }

  useLayoutEffect(() => {
    const off = main.on('reportRewindStopped', (token: string) => {
      const current = active.current
      if (!current) return
      if (current.token === token) discard('remote')
      else if (!current.token) current.retired = token
    })
    const clear = () => discard('retired')
    window.addEventListener('pagehide', clear)
    return () => {
      off()
      window.removeEventListener('pagehide', clear)
      clear()
    }
  }, [source])

  async function toggle() {
    if (active.current) return discard()
    const entry: Recording = {}
    active.current = entry
    setState('starting')
    const fail = () => {
      if (active.current !== entry) return
      discard()
      setState('failed')
    }
    try {
      const token = await main.setReportRewind(true)
      if (entry !== active.current) return
      if (!token || entry.retired === token) return fail()
      entry.token = token
      setState('recording')
      entry.sampler = startRewind(capture, fail)
    } catch { fail() }
  }

  function openReport() {
    setExpired(false)
    const entry = active.current
    if (entry?.token) {
      entry.clip = entry.sampler?.freeze()
      entry.sampler = undefined
      if (entry.clip) {
        setState('idle')
        setRewind({ token: entry.token, clip: entry.clip })
      } else {
        discard()
        setState('failed')
      }
    }
    restoreFocus()
    collapse()
    setReport(true)
  }

  return <>
    {createPortal(<RunRewind active={active} source={source} />, document.body)}
    <ReportRecording rewinding={recording} />
    <ToolbarIcon icon={recording ? 'square' : 'reset'} title={t(recording ? 'rewindStop' : 'rewindStart')}
      disabled={!source || state === 'starting'} pressed={recording} onClick={toggle} />
    {state === 'failed' && !report && <span role="alert">{t('rewindUnavailable')}</span>}
    <ToolbarIcon icon="debug" title={t('reportTitle')} disabled={state === 'starting'} onClick={openReport} />
    {report && createPortal(<ProblemReport capture={capture} restoreFocus={restoreFocus}
      rewind={rewind} rewindFailed={expired || state === 'failed'} discardRewind={() => discard()}
      dismiss={() => { discard(); setReport(false) }} />, document.body)}
  </>
})
