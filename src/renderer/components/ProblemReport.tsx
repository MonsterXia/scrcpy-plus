// SPDX-License-Identifier: MIT
import { useEffect, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import type { ReportDetails, ReportPreview } from 'common/problemReport'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import Style from './ProblemReport.module.scss'

interface Props {
  capture: () => HTMLCanvasElement | undefined
  dismiss: () => void
  restoreFocus: () => void
}

export default observer(function ProblemReport({ capture, dismiss, restoreFocus }: Props) {
  const [stamp] = useState(() => new Date().toISOString())
  const [details, setDetails] = useState<ReportDetails>()
  const [removed, setRemoved] = useState<string[]>([])
  const [description, setDescription] = useState('')
  const [image, setImage] = useState<string>()
  const [unavailable, setUnavailable] = useState(false)
  const [status, setStatus] = useState<'idle' | 'saving' | 'failed' | 'saved'>('idle')
  const saving = status === 'saving'
  useEffect(() => {
    let current = true
    main.reportDetails().then(data => { if (current) setDetails(data) },
      () => { if (current) setDetails({ client: '', disconnected: true }) })
    return () => { current = false }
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
  const text = [
    t('reportTitle'),
    ...fields.filter(([key]) => !removed.includes(key)).map(([, label, value]) => label + ' · ' + (value || missing)),
    '', t('reportSteps'), description, '',
    image ? t('screenshot') : t(unavailable ? 'reportNoFrame' : 'reportNoImage'),
  ].join('\n')
  const preview: ReportPreview = image ? { text, screenshot: image } : { text }

  function selectImage() {
    try {
      const canvas = capture()
      const url = canvas?.toDataURL('image/png')
      if (url?.startsWith('data:image/png;base64,')) {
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
      setStatus(await main.saveProblemReport(preview) ? 'saved' : 'idle')
    } catch {
      setStatus('failed')
    }
  }

  return <Dialog title={t('reportTitle')} size="compact" onDismiss={saving ? undefined : dismiss}
    restoreFocus={restoreFocus}
    footer={<DialogFooter>
      <button type="button" data-tone="primary" disabled={!details || saving} onClick={save}>{t('reportSave')}</button>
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
      <h3>{t('reportPreview')}</h3>
      <pre>{text}</pre>
      {image && <img src={image} alt={t('screenshot')} />}
      {status === 'failed' && <p role="alert">{t('reportFailed')}</p>}
      {status === 'saved' && <p role="status">{t('reportSaved')}</p>}
    </fieldset>
  </Dialog>
})
