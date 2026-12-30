// SPDX-License-Identifier: MIT
import { useEffect, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import {
  inspectDraft,
  type WorkflowDraft,
} from 'common/automation/workflowDraft'
import { parseWorkflow, type WorkflowStep } from 'common/automation/workflow'
import { actionNames, targetSummary } from 'common/automation/workflowLabels'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import ConfirmDialog from 'share/renderer/dialog/ConfirmDialog'
import Style from './WorkflowDrafts.module.scss'
import { draftSaved } from './draftLibrary'

interface Props {
  close: (saved?: boolean) => void
}

function readJson(text: string) {
  try {
    return JSON.parse(text) as unknown
  } catch {
    return undefined
  }
}

export const WorkflowDrafts = observer(function WorkflowDrafts({
  close,
}: Props) {
  const [drafts, setDrafts] = useState<WorkflowDraft[]>()
  const [failed, setFailed] = useState(false)
  const [selected, setSelected] = useState<WorkflowDraft>()
  useEffect(() => {
    let active = true
    void main.phoneWorkflow({ command: 'drafts' }).then(
      ({ drafts }) => {
        if (!active) return
        if (!drafts) return setFailed(true)
        setDrafts(drafts)
        if (drafts.length === 1) setSelected(drafts[0])
      },
      () => active && setFailed(true)
    )
    return () => {
      active = false
    }
  }, [])
  if (selected) return <Review draft={selected} close={close} />
  return (
    <Dialog
      title={t('flowDrafts')}
      onDismiss={() => close()}
      footer={
        <DialogFooter>
          <button type="button" onClick={() => close()}>
            {t('cancel')}
          </button>
        </DialogFooter>
      }
    >
      {failed ? (
        <p role="alert">{t('flowUnavailable')}</p>
      ) : !drafts ? (
        <p role="status">{t('workspaceLoading')}</p>
      ) : !drafts.length ? (
        <p>{t('draftEmpty')}</p>
      ) : (
        <div className={Style.list}>
          {drafts.map((draft) => (
            <button
              type="button"
              key={draft.id}
              onClick={() => setSelected(draft)}
            >
              {draft.source === 'recording' && (
                <strong className={Style.source}>{t('draftRecording')}</strong>
              )}
              {t('draftSummary', {
                id: draft.id.slice(0, 8),
                count: draft.script.steps.length,
              })}
            </button>
          ))}
        </div>
      )}
    </Dialog>
  )
})

function stepDetails(step: WorkflowStep) {
  if ('control' in step || step.action === 'wait_gone')
    return <p data-draft-locator={'control' in step ? 'control' : 'text'}>{targetSummary(step)}</p>
  if ('label' in step)
    return (
      <dl>
        <dt>{t('flowByLabel')}</dt>
        <dd data-draft-locator="label">
          <bdi>{step.label}</bdi>
        </dd>
        {step.role && (
          <>
            <dt>{t('draftRole')}</dt>
            <dd data-draft-role="">
              <bdi>{step.role}</bdi>
            </dd>
          </>
        )}
      </dl>
    )
  if ('resourceId' in step)
    return (
      <dl>
        <dt>{t('flowByResource')}</dt>
        <dd data-draft-locator="resourceId">{step.resourceId}</dd>
      </dl>
    )
  if ('variable' in step)
    return (
      <dl>
        <dt>{t('draftVariableName')}</dt>
        <dd data-draft-variable="">{step.variable}</dd>
      </dl>
    )
  if ('x' in step)
    return (
      <>
        <dl>
          <dt>{t('flowByPoint')}</dt>
          <dd data-draft-locator="point">
            {step.x + ', ' + step.y}
            {step.action === 'swipe' && ' → ' + step.toX + ', ' + step.toY}
          </dd>
          {step.orientation && (
            <>
              <dt>{t('flowDirectionLock')}</dt>
              <dd>
                {t(
                  step.orientation === 'portrait'
                    ? 'flowPortrait'
                    : 'flowLandscape'
                )}
              </dd>
            </>
          )}
        </dl>
        <b data-draft-risk="">
          {t(step.action === 'tap' ? 'flowPointRisk' : 'flowReviewPoint')}
        </b>
      </>
    )
  return null
}

const Review = observer(function Review({
  draft,
  close,
}: Props & { draft: WorkflowDraft }) {
  const [text, setText] = useState(() => JSON.stringify(draft.script, null, 2))
  const [name, setName] = useState('')
  const [pending, setPending] = useState(false)
  const [reject, setReject] = useState(false)
  const [error, setError] = useState<'busy' | 'failed'>()
  const [expired, setExpired] = useState(() => Date.now() >= draft.expiresAt)
  useEffect(() => {
    const timer = setTimeout(
      () => setExpired(true),
      draft.expiresAt - Date.now()
    )
    return () => clearTimeout(timer)
  }, [draft])
  const value = readJson(text)
  const review = inspectDraft(value, draft.allow)
  const labels = actionNames()
  const messages = {
    version: t('draftVersion'),
    steps: t('draftStepCount'),
    fields: t('draftFields'),
    project: t('draftProject'),
    invalid: t('draftInvalidStep'),
    variable: t('draftVariable'),
    permission: t('draftDenied'),
  }
  const decide = async (save: boolean) => {
    setPending(true)
    setReject(false)
    try {
      const id = draft.id
      const result = await main.phoneWorkflow(
        save
          ? {
              command: 'save-draft',
              id,
              name,
              script: parseWorkflow(value, draft.allow),
            }
          : { command: 'reject-draft', id }
      )
      if (result.error === 'NOT_FOUND') setExpired(true)
      else if (result.error || !result.drafts) setError(result.error === 'BUSY' ? 'busy' : 'failed')
      else {
        if (save) draftSaved()
        close(save)
      }
    } catch {
      setError('failed')
    } finally {
      setPending(false)
    }
  }
  const dismiss = () => {
    if (!pending) close()
  }
  return (
    <Dialog
      title={t('draftReview', { id: draft.id.slice(0, 8) })}
      size="wide"
      onDismiss={dismiss}
      footer={
        <DialogFooter>
          <button
            type="button"
            data-action="draft-save"
            data-tone="primary"
            disabled={expired || pending || !review.valid || !name.trim()}
            onClick={() => void decide(true)}
          >
            {t('draftSave')}
          </button>
          <button
            type="button"
            data-action="draft-reject"
            data-tone="danger"
            disabled={expired || pending}
            onClick={() => setReject(true)}
          >
            {t('draftReject')}
          </button>
          <button type="button" disabled={pending} onClick={dismiss}>
            {t('cancel')}
          </button>
        </DialogFooter>
      }
    >
      <div className={Style.list} data-draft="">
        {draft.source === 'recording' && (
          <strong data-draft-source="recording">
            {t('draftRecordingHint')}
          </strong>
        )}
        <p>{t('draftHint')}</p>
        <label>
          {t('flowName')}
          <input
            value={name}
            maxLength={64}
            disabled={pending}
            data-draft-name=""
            onChange={(e) => {
              setName(e.currentTarget.value)
              setError(undefined)
            }}
          />
        </label>
        <div className={Style.review}>
          <textarea
            value={text}
            spellCheck={false}
            aria-label={t('flowRawLabel')}
            maxLength={262144}
            disabled={pending}
            onChange={(e) => {
              setText(e.currentTarget.value)
              setError(undefined)
            }}
          />
          <div aria-live="polite">
            {value === undefined ? (
              <p role="alert">{t('flowBadJson')}</p>
            ) : (
              <>
                {review.errors.map((key) => (
                  <p role="alert" key={key}>
                    {messages[key]}
                  </p>
                ))}
                <ol>
                  {review.steps.map((step) => (
                    <li key={step.index} data-draft-step={step.index}>
                      {step.action && <strong>{labels[step.action]}</strong>}
                      {step.access === 'input' && <b>{t('draftInput')}</b>}
                      {step.access === 'launch' && <b>{t('draftLaunch')}</b>}
                      {step.parsed && stepDetails(step.parsed)}
                      {step.errors.map((key) => (
                        <p key={key} role="alert">
                          {messages[key]}
                        </p>
                      ))}
                    </li>
                  ))}
                </ol>
                {!!review.variables.length && (
                  <p>
                    {t('draftBindings', { names: review.variables.join(', ') })}
                  </p>
                )}
              </>
            )}
          </div>
        </div>
        {(expired || error) && (
          <p role="alert">
            {expired
              ? t('draftExpired')
              : error === 'busy'
              ? t('draftConflict')
              : t('draftFailed')}
          </p>
        )}
      </div>
      <ConfirmDialog
        visible={reject && !expired}
        title={t('draftReject')}
        message={t('draftDiscard')}
        confirmLabel={t('draftReject')}
        onCancel={() => setReject(false)}
        onConfirm={() => void decide(false)}
      />
    </Dialog>
  )
})
