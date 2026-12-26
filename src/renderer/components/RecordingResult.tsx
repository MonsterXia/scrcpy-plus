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

export const ClosedRecordingResults = observer(function ClosedRecordingResults() {
  const [results, setResults] = useState<Finished[]>([])
  useEffect(() => main.on('androidRecordingFinished', (result: Finished) => {
    setResults(items => [...items, result].slice(-16))
  }), [])
  if (!results.length) return null
  return <RecordingResult result={results[0]} dismiss={() => setResults(items => items.slice(1))} />
})
