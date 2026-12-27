// SPDX-License-Identifier: MIT
import { useLayoutEffect, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import { copyText } from 'share/renderer/lib/clipboard'
import { issueTemplate, type IssueFormat, type ReviewedIssue } from './issueTemplate'
import Style from './ProblemReport.module.scss'

export default observer(function IssueTemplates({ source, disabled }: {
  source?: ReviewedIssue
  disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [format, setFormat] = useState<IssueFormat>('github')
  const [title, setTitle] = useState('')
  const [expected, setExpected] = useState('')
  const [actual, setActual] = useState('')
  const [result, setResult] = useState<boolean>()
  const revision = useRef(0)
  const text = open && source ? issueTemplate(format, { ...source, title, expected, actual }) : ''
  useLayoutEffect(() => {
    setResult(undefined)
    return () => { revision.current++ }
  }, [text, disabled])
  async function copy() {
    const request = ++revision.current
    const current = () => request === revision.current
    setResult(undefined)
    const copied = await copyText(text, current).catch(() => false)
    if (current()) setResult(copied)
  }

  if (!source) return null
  return <details data-issue-templates className={Style.templates} open={open}
    onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{t('reportIssueTemplates')}</summary>
    {open && <>
      <p>{t('issueTemplateHelp')}</p>
      <label>{t('issueFormat')}
        <select value={format} onChange={event => setFormat(event.target.value as IssueFormat)}>
          <option value="github">{t('issueGithub')}</option>
          <option value="jira">{t('issueJira')}</option>
          <option value="zentao">{t('issueZentao')}</option>
        </select>
      </label>
      <label>{t('issueSummary')}
        <input data-issue-field="title" value={title} maxLength={240} onChange={e => setTitle(e.target.value)} />
      </label>
      <label>{t('issueExpected')}
        <textarea data-issue-field="expected" rows={2} maxLength={16000} value={expected} onChange={e => setExpected(e.target.value)} />
      </label>
      <label>{t('issueActual')}
        <textarea data-issue-field="actual" rows={2} maxLength={16000} value={actual} onChange={e => setActual(e.target.value)} />
      </label>
      <pre data-issue-preview>{text}</pre>
      <button type="button" data-copy-issue disabled={disabled} onClick={copy}>{t('issueCopy')}</button>
      {result !== undefined && <p role={result ? 'status' : 'alert'}>
        {t(result ? 'copied' : 'issueCopyFailed')}
      </p>}
    </>}
  </details>
})
