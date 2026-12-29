// SPDX-License-Identifier: MIT
import { useState } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import { desktopAccess, parseStep, type WorkflowStep } from 'common/automation/workflow'
import Style from './AutomationPanel.module.scss'

export interface RecordedAssertion {
  step: WorkflowStep
  text: string
  delayMs: number
  id: string
}

export const RecordedAssertionRow = observer(function RecordedAssertionRow({ item, after, full, decide }: {
  item: RecordedAssertion
  after: number
  full: boolean
  decide: (assertion?: WorkflowStep) => void
}) {
  const [text, setText] = useState(item.text)
  const [invalid, setInvalid] = useState(false)
  function accept() {
    try {
      // Use only the proposed settling time, never copy fields from the tap.
      decide(parseStep({ action: 'assert_text', text: text.trim(), delayMs: item.delayMs }, desktopAccess))
    } catch {
      setInvalid(true)
    }
  }
  return (
    <section className={Style.suggestion} data-assertion-after={after}>
      <label className={Style.assertionText}>
        {t('flowAssertionAfter', { index: after })}
        <input data-flow="suggestion-text" value={text} maxLength={255} autoComplete="off"
          spellCheck={false} onChange={event => { setInvalid(false); setText(event.currentTarget.value) }} />
      </label>
      <div className={Style.bar}>
        <span data-flow="assertion-delay">{t('flowDelay', { ms: item.delayMs })}</span>
        <button type="button" data-action="flow-accept-assertion" onClick={accept} disabled={full || !text.trim()}>
          {t('flowAcceptAssertion')}
        </button>
        <button type="button" data-action="flow-reject-assertion" onClick={() => decide()}>
          {t('flowRejectAssertion')}
        </button>
      </div>
      {invalid && <p role="alert">{t('flowInvalidStep')}</p>}
    </section>
  )
})
