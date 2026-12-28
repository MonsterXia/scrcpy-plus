// SPDX-License-Identifier: MIT
import { useState } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import type { ReportTrace } from 'common/problemReport'
import type { FailureApp } from 'common/automation/desktopWorkflow'
import Style from './ProblemReport.module.scss'

interface Props {
  traces: ReportTrace[]
  application?: FailureApp
  onEdit: (text: string) => void
}

type Edit = { checked: boolean; text: string }

export default observer(function ReportTraces({ traces, application, onEdit }: Props) {
  const [limit, setLimit] = useState(20)
  const [edits, setEdits] = useState<Record<number, Edit>>({})
  function change(index: number, edit: Edit) {
    const next = { ...edits, [index]: edit }
    setEdits(next)
    onEdit(Object.values(next).filter(item => item.checked && item.text.trim()).map(item => item.text).join('\n\n'))
  }
  return <div className={Style.traces}>
    <p>{application ? t('flowTraceMatch', { app: application.name, index: application.index }) : t('flowTraceUnknown')}</p>
    {application && !traces.length && <p role="status">{t('flowTraceNone')}</p>}
    {!!traces.length && <p>{t('flowTraceHelp')}</p>}
    {traces.slice(0, limit).map((trace, i) => {
      const edit = edits[i] ?? { text: trace.lines.join('\n'), checked: false }
      return <details key={i} data-trace={trace.kind}>
        <summary>
          {i + 1} · {t(trace.kind === 'crash' ? 'deviceLogCrash' : 'deviceLogStack')} · {trace.processName}
          <br />{new Date(trace.time).toISOString()}
          {edit.checked && edit.text.trim() && <strong> · {t('flowTraceSelected')}</strong>}
        </summary>
        <label>{t('reportEditLogs')}
          <textarea rows={6} value={edit.text} maxLength={2097152} onChange={event => {
            const text = event.currentTarget.value
            change(i, { text, checked: edit.checked && !!text.trim() })
          }} />
        </label>
        <label><input type="checkbox" checked={edit.checked} disabled={!edit.text.trim()}
          onChange={event => change(i, { ...edit, checked: event.currentTarget.checked })} />
          {t('flowTraceAttach', { number: i + 1 })}
        </label>
      </details>
    })}
    {traces.length > limit && <button type="button" onClick={() => setLimit(n => n + 20)}>
      {t('deviceLogMoreExceptions')}
    </button>}
  </div>
})
