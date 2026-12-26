// SPDX-License-Identifier: MIT
import { useEffect, useState } from 'react'
import { t } from 'common/util'
import { maxSaved, type SavedWorkflow, type WorkflowCommand } from 'common/automation/desktopWorkflow'
import { parseWorkflow, type Workflow, type WorkflowStep } from 'common/automation/workflow'
import { copyText } from 'share/renderer/lib/clipboard'
import Style from './AutomationPanel.module.scss'

interface Props {
  script: Workflow
  change: (steps: WorkflowStep[]) => void
}
export function WorkflowLibrary({ script, change }: Props) {
  const [saved, setSaved] = useState<SavedWorkflow[]>([])
  const [name, setName] = useState('')
  const [pending, setPending] = useState(false)
  const [confirm, setConfirm] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const update = async (request: WorkflowCommand) => {
    setError('')
    setMessage('')
    setPending(true)
    try {
      const result = await main.phoneWorkflow(request)
      if (!result.saved) throw Error()
      setSaved(result.saved)
      if (request.command === 'save') setMessage(t('flowSaved'))
      setConfirm('')
    } catch {
      setError(t(request.command === 'save' ? 'flowSaveError' : 'flowUnavailable'))
    } finally {
      setPending(false)
    }
  }
  useEffect(() => {
    void update({ command: 'list' })
  }, [])
  useEffect(() => {
    setMessage('')
    setConfirm('')
  }, [script.steps])
  const replace = saved.some((item) => item.name === name.trim())
  return (
    <fieldset className={Style.library} disabled={pending}>
      <div className={Style.bar}>
        <input
          maxLength={64}
          placeholder={t('flowName')}
          aria-label={t('flowName')}
          data-flow="name"
          value={name}
          onChange={(e) => {
            setName(e.currentTarget.value)
            setMessage('')
            setConfirm('')
          }}
        />
        <button
          type="button"
          data-action="flow-save"
          disabled={!script.steps.length || !name.trim() || (!replace && saved.length >= maxSaved)}
          onClick={() => void update({ command: 'save', name: name.trim(), script, replace })}
        >
          {t(replace ? 'flowReplace' : 'save')}
        </button>
      </div>
      <p>{t('flowStorageHint')}</p>
      {saved.length >= maxSaved && <p>{t('flowSavedLimit')}</p>}
      {!!error && <p role="alert">{error}</p>}
      {!!message && <p role="status">{message}</p>}
      {saved.map((item) => (
        <div className={Style.saved} key={item.name} data-flow="saved">
          <strong>{item.name}</strong>
          {item.name === confirm ? (
            <>
              <button
                type="button"
                className={Style.danger}
                data-action="flow-delete-confirm"
                onClick={() => void update({ command: 'delete', name: item.name })}
              >
                {t('flowConfirmDelete')}
              </button>
              <button type="button" onClick={() => setConfirm('')}>
                {t('cancel')}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                data-action="flow-load"
                onClick={() => {
                  change(item.script.steps)
                  setName(item.name)
                }}
              >
                {t('flowLoad')}
              </button>
              <button type="button" data-action="flow-delete" onClick={() => setConfirm(item.name)}>
                {t('flowDelete')}
              </button>
            </>
          )}
        </div>
      ))}
    </fieldset>
  )
}

export function WorkflowJson({ script, change, close }: Props & { close: () => void }) {
  const [value, setValue] = useState(JSON.stringify(script, null, 2))
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const apply = () => {
    try {
      const parsed = parseWorkflow(JSON.parse(value))
      change(parsed.steps)
      close()
    } catch {
      setError(t('flowBadJson'))
    }
  }
  const copy = async () => {
    if (await copyText(value)) setCopied(true)
    else setError(t('flowCopyFailed'))
  }
  return (
    <div className={Style.raw}>
      <p>{t('flowRawHint')}</p>
      <textarea
        value={value}
        spellCheck={false}
        aria-label={t('flowRawLabel')}
        data-flow="json"
        maxLength={262144}
        onChange={(e) => {
          setValue(e.currentTarget.value)
          setError('')
          setCopied(false)
        }}
      />
      <div className={Style.bar}>
        <button type="button" data-action="flow-apply" className={Style.primary} onClick={apply}>
          {t('flowApply')}
        </button>
        <button type="button" data-action="flow-copy" onClick={() => void copy()}>
          {t('flowCopy')}
        </button>
        <button type="button" data-action="flow-close-json" onClick={close}>
          {t('cancel')}
        </button>
      </div>
      {!!error && <p role="alert">{error}</p>}
      {copied && <p role="status">{t('flowCopied')}</p>}
    </div>
  )
}
