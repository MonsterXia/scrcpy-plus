// SPDX-License-Identifier: MIT
import { useEffect, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import type { ReportAction, ReportDetails, ReportPreview } from 'common/problemReport'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import ScreenshotEditor from './ScreenshotEditor'
import ReportSteps, { describeStep } from './ReportSteps'
import MirrorDraft from './MirrorDraft'
import ReportLogs, { type LogSelection } from './ReportLogs'
import ReportClip, { seconds } from './ReportClip'
import { frameEnd, trimRewind, type RewindClip } from '../lib/rewindBuffer'
import IssueTemplates from './IssueTemplates'
import Style from './ProblemReport.module.scss'

interface Props {
  capture: () => HTMLCanvasElement | undefined
  dismiss: () => void
  restoreFocus: () => void
  rewind?: { token: string; clip: RewindClip }
  rewindFailed: boolean
  discardRewind: () => void
}

export default observer(function ProblemReport({ capture, dismiss, restoreFocus, rewind, rewindFailed, discardRewind }: Props) {
  const [stamp] = useState(() => new Date().toISOString())
  const [details, setDetails] = useState<ReportDetails>()
  const [removed, setRemoved] = useState<string[]>([])
  const [description, setDescription] = useState('')
  const [editing, setEditing] = useState(false)
  const [annotated, setAnnotated] = useState(false)
  const [image, setImage] = useState<string>()
  const [unavailable, setUnavailable] = useState(false)
  const [steps, setSteps] = useState<ReportAction[]>([])
  const [logs, setLogs] = useState<LogSelection>()
  const [selection, select] = useState({ first: 0, last: (rewind?.clip.frames.length ?? 1) - 1, attached: false })
  const attachment = selection.attached && rewind
  const [status, setStatus] = useState<'idle' | 'saving' | 'failed' | 'saved' | 'expired'>('idle')
  const saving = status === 'saving'
  useEffect(() => {
    let current = true
    let stopped = false
    const off = main.on('reportRecordingStopped', () => {
      stopped = true
      setDetails(old => old && { ...old, history: undefined })
      setSteps([])
    })
    main.reportDetails().then(data => {
      if (!current) return
      setDetails(stopped ? { ...data, history: undefined } : data)
      if (!stopped && data.history) setSteps(data.history.steps)
    },
      () => { if (current) setDetails({ client: '', disconnected: true }) })
    return () => { current = false; off() }
  }, [])

  const fields = [
    ['time', t('reportTime'), stamp],
    ['client', t('reportClient'), details?.client],
    ['os', t('plusOsVersion'), details?.os],
    ['model', t('model'), details?.model],
    ['application', t('reportApp'), details?.application],
    ['version', t('reportVersion'), details?.version],
  ] as const
  const missing = !details ? t('reportReading') :
    details.disconnected ? t('reportDisconnected') : t('reportMissing')
  const logStatus = {
    reportLogsEmpty: t('reportLogsEmpty'), reportLogsLarge: t('reportLogsLarge'),
    reportLogsUnavailable: t('reportLogsUnavailable'), reportReading: t('reportReading'),
  }
  const environment = fields.filter(([key]) => !removed.includes(key))
    .map(([, label, value]) => label + ' · ' + (value || missing))
  const text = [
    t('reportTitle'),
    ...environment,
    '', t('reportSteps'), description, '',
    steps.length ? [t('reportActions'), t('reportStepScope'), ...steps.map(describeStep)].join('\n')
      : t(details?.history ? 'reportNoActions' : 'reportNotRecording'), '',
    logs?.missing ? logStatus[logs.missing] : logs ? t('reportLogSection') + '\n' + logs.text : t('reportNoLogs'), '',
    image ? t(annotated ? 'markApplied' : 'screenshot') : t(unavailable ? 'reportNoFrame' : 'reportNoImage'),
    ...attachment ? [t('rewindIncluded', { duration: seconds(frameEnd(attachment.clip, selection.last)
      - attachment.clip.frames[selection.first].ms) })] : [],
  ].join('\n')
  const preview: ReportPreview = { text, screenshot: image, logToken: logs?.token,
    actionToken: steps.length ? details?.history?.token : undefined }

  function selectImage() {
    try {
      const canvas = capture()
      const url = canvas?.toDataURL('image/png')
      if (url?.startsWith('data:image/png;base64,')) {
        setAnnotated(false)
        setImage(url)
        setUnavailable(false)
        return
      }
    } catch { /* A retired frame cannot be included. */ }
    setUnavailable(true)
  }
  async function save() {
    setStatus('saving')
    try {
      if (attachment) {
        const { webm } = trimRewind(attachment.clip, selection.first, selection.last)
        preview.rewind = { token: attachment.token, webm }
      }
      const result = await main.saveProblemReport(preview)
      setStatus(result === 'expired' ? 'expired' : result ? 'saved' : 'idle')
    } catch {
      setStatus('failed')
    }
  }

  const report = <Dialog suspended={editing} title={t('reportTitle')} size="compact" onDismiss={saving ? undefined : dismiss}
    restoreFocus={restoreFocus}
    footer={<DialogFooter>
      <button type="button" data-tone="primary" disabled={!details || saving || logs?.missing === 'reportReading'} onClick={save}>{t('reportSave')}</button>
      <button type="button" disabled={saving} onClick={dismiss}>{t('close')}</button>
    </DialogFooter>}>
    <fieldset className={Style.report} disabled={saving} onChange={() => setStatus('idle')}>
      <p>{t('reportPrivacy')}</p>
      <label>{t('reportSteps')}
        <textarea rows={3} maxLength={16000} value={description} onChange={e => setDescription(e.currentTarget.value)} />
      </label>
      <details>
        <summary>{t('reportFields')}</summary>
        {fields.map(([key, label]) => <label key={key}>
          <input type="checkbox" checked={!removed.includes(key)} onChange={e => setRemoved(
            e.currentTarget.checked ? removed.filter(k => k !== key) : [...removed, key]
          )} />{label}
        </label>)}
      </details>
      <button type="button" onClick={() => {
        setStatus('idle')
        if (image) setImage(undefined)
        else selectImage()
      }}>{t(image ? 'reportRemoveImage' : 'reportAddImage')}</button>
      {image && <button type="button" onClick={() => setEditing(true)}>{t('markTitle')}</button>}
      {rewindFailed && <p role="alert">{t('rewindUnavailable')}</p>}
      {rewind && <ReportClip clip={rewind.clip} selection={selection} change={select}
        discard={() => { setStatus('idle'); discardRewind() }} />}
      {details?.history?.steps.length ? <ReportSteps history={details.history} onChange={setSteps} /> : null}
      {details?.history && steps.length > 0 && <MirrorDraft history={details.history} steps={steps} />}
      <ReportLogs device={details?.model || t('reportCurrentPane')} onChange={setLogs} />
      <h3>{t('reportPreview')}</h3>
      <pre>{text}</pre>
      {image && <img src={image} alt={t('screenshot')} />}
      <IssueTemplates disabled={!details || logs?.missing === 'reportReading'} source={{
        steps: [description, ...steps.map(describeStep)].filter(Boolean).join('\n'),
        environment, hasLogs: !!logs?.token, editedImage: !!image && annotated, hasRewind: !!attachment,
      }} />
      {status === 'expired' && <p role="alert">{t('reportExpired')}</p>}
      {status === 'failed' && <p role="alert">{t('reportFailed')}</p>}
      {status === 'saved' && <p role="status">{t('reportSaved')}</p>}
    </fieldset>
  </Dialog>

  return <>
    {report}
    {editing && image && <ScreenshotEditor source={image} dismiss={() => setEditing(false)} apply={png => {
      setImage(png)
      setAnnotated(true)
      setEditing(false)
      setStatus('idle')
    }} />}
  </>
})
