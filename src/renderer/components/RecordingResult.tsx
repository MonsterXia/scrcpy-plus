import { observer } from 'mobx-react-lite'
import { useEffect, useState } from 'react'
import type { RecordingStatus } from 'common/androidRecording'
import { t } from 'common/util'
import Style from './RecordingResult.module.scss'

type Finished = Extract<RecordingStatus, { phase: 'finished' }>

export function recordingTime(ms: number) {
  const seconds = Math.floor(ms / 1000)
  return [Math.floor(seconds / 60), seconds % 60].map(value => String(value).padStart(2, '0')).join(':')
}

export const RecordingResult = observer(function RecordingResult({ result, dismiss }: {
  result: Finished
  dismiss: () => void
}) {
  const { reason, file, duration } = result
  const warning = reason === 'write' || reason === 'invalid'
  return <div className={Style.notice} role={warning || !file || result.audio === 'lost' || result.audio === 'silent' ? 'alert' : 'status'} data-recording="finished">
    <div>
      {reason === 'exists' ? t('androidMovieExists') : <>
        {reason === 'changed' && <p>{t('androidMovieChanged')}</p>}
        {reason === 'disconnected' && <p>{t('androidMovieLost')}</p>}
        {file && result.audio && <p>{t(result.audio === 'lost' ? 'androidMovieAudioEnded' :
          result.audio === 'silent' ? 'androidMovieSilent' : 'androidMovieSound')}</p>}
        {reason === 'write' && <p>{t('androidMovieWriteError')}</p>}
        {reason === 'invalid' && <p>{t('androidMovieInvalid')}</p>}
        <p>{file ? t(warning ? 'androidMoviePartial' : 'androidMovieSaved', {
          path: file, seconds: (duration / 1000).toFixed(1),
        }) : t('androidMovieEmpty')}</p>
      </>}
    </div>
    <button type="button" onClick={dismiss}>{t('close')}</button>
  </div>
})

// Share a single notice position when a recording and phone display both
// need attention after their original mirror has closed.
export const ClosedMirrorNotices = observer(function ClosedMirrorNotices() {
  const [results, setResults] = useState<Finished[]>([])
  const [recoveries, setRecoveries] = useState<string[]>([])
  useEffect(() => {
    const recording = main.on('androidRecordingFinished', (result: Finished) => {
      setResults(items => [...items, result].slice(-16))
    })
    const recovery = main.on('androidDisplayRecovery', (display: string) => {
      setRecoveries(items => items.includes(display) ? items : [...items, display])
    })
    return () => { recording(); recovery() }
  }, [])
  const display = recoveries[0]
  if (display !== undefined) return <div className={Style.notice} role="alert" data-display-recovery="">
    <div>
      <strong>{display}</strong>
      <p>{t('androidDisplayUnconfirmed')} {t('androidDisplayRecovery')}</p>
    </div>
    <button type="button" onClick={() => setRecoveries(items => items.slice(1))}>{t('close')}</button>
  </div>
  return results[0] ? <RecordingResult result={results[0]} dismiss={() => setResults(items => items.slice(1))} /> : null
})
