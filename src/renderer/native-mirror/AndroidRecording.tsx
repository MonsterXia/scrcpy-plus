import { observer } from 'mobx-react-lite'
import { createPortal } from 'react-dom'
import { useEffect, useState } from 'react'
import type { RecordingStatus } from 'common/androidRecording'
import { t } from 'common/util'
import { RecordingResult, recordingTime } from '../components/RecordingResult'
import Style from '../components/RecordingResult.module.scss'
import Toolbar from '../screencast/components/Toolbar.module.scss'

export default observer(function AndroidRecording({ connected, sound }: { connected: boolean; sound: boolean }) {
  const [status, setStatus] = useState<RecordingStatus>({ phase: 'idle' })
  const [elapsed, setElapsed] = useState(0)
  const [error, setError] = useState(false)
  useEffect(() => main.on('androidRecordingState', (next: RecordingStatus) => {
    setError(false)
    setStatus(next)
  }), [])
  useEffect(() => {
    if (status.phase !== 'recording') return
    const tick = () => setElapsed(Math.max(0, Date.now() - status.started))
    tick()
    const timer = window.setInterval(tick, 500)
    return () => window.clearInterval(timer)
  }, [status])
  const active = status.phase === 'waiting' || status.phase === 'recording'
  const idle = status.phase === 'idle' || status.phase === 'finished'
  const request = (action: 'start' | 'stop', include = false) => {
    setError(false)
    void main.androidRecording(action, include).catch(() => setError(true))
  }
  return <>
    {idle && <button className={Toolbar.retryVideo} type="button" disabled={!connected}
      onClick={() => request('start')}>{t('androidMovieStart')}</button>}
    {idle && <>
      <button className={Toolbar.retryVideo} type="button" disabled={!connected || !sound}
        onClick={() => request('start', true)}>{t('androidMovieWithSound')}</button>
      <p className={Toolbar.modeHint}>{t(sound ? 'androidMovieSource' : 'androidMovieEnable')}</p>
    </>}
    {error && <p className={Toolbar.modeHint} role="alert">{t('androidMovieUnavailable')}</p>}
    {status.phase === 'finished' && createPortal(<RecordingResult result={status}
      dismiss={() => setStatus({ phase: 'idle' })} />, document.body)}
    {!idle && createPortal(<div className={Style.notice} data-recording={status.phase}>
      <span role="status">{status.phase === 'recording' ? t('androidMovieRecording', { time: recordingTime(elapsed) }) :
        t(status.phase === 'waiting' ? 'androidMovieWaiting' : status.phase === 'choosing' ? 'androidMovieChoosing' : 'androidMovieSaving')}
        {status.audio === 'device' && <> · {t('androidMovieSound')}</>}
        {status.audio === 'lost' && <> {t('androidMovieAudioLost')}</>}
      </span>
      {active && <button type="button" onClick={() => request('stop')}>{t('stop')}</button>}
    </div>, document.body)}
  </>
})
