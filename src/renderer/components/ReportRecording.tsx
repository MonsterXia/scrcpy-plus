// SPDX-License-Identifier: MIT
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { observer } from 'mobx-react-lite'
import ToolbarIcon from 'share/renderer/components/ToolbarIcon'
import { t } from 'common/util'
import Style from './ProblemReport.module.scss'

export default observer(function ReportRecording({ rewinding }: { rewinding: boolean }) {
  const [host, setHost] = useState(() => document.fullscreenElement ?? document.body)
  const [enabled, setEnabled] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const update = () => setHost(document.fullscreenElement ?? document.body)
    document.addEventListener('fullscreenchange', update)
    return () => document.removeEventListener('fullscreenchange', update)
  }, [])
  useEffect(() => main.on('reportRecordingStopped', () => setEnabled(false)), [])
  async function toggle() {
    setBusy(true)
    try {
      const result = await main.setReportRecording(!enabled)
      setFailed(!result && !enabled)
      setEnabled(result)
    } catch { setFailed(true) }
    finally { setBusy(false) }
  }
  return <>
    <ToolbarIcon icon={enabled ? 'pause' : 'list'} title={t(enabled ? 'reportStop' : 'reportStart')}
      pressed={enabled} disabled={busy} onClick={toggle} />
    {failed && <span role="alert">{t('reportDisconnected')}</span>}
    {(enabled || rewinding) && createPortal(<div className={Style.indicators} data-report-recording="">
      {enabled && <span role="status">{t('reportRecording')}</span>}
      {rewinding && <span className={Style.rewinding} role="status">{t('rewindRecording')}</span>}
    </div>, host)}
  </>
})
