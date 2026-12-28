// SPDX-License-Identifier: MIT
import { useEffect, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import type { Workflow } from 'common/automation/workflow'
import { readRepairReply, repairRequest, type RepairPreview } from 'common/automation/workflowRepair'
import { t } from 'common/util'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import { copyText } from 'share/renderer/lib/clipboard'
import Style from './WorkflowRepair.module.scss'

interface Props {
  script: Workflow
  runId: number
  row: number
  deviceName: string
  saved: () => void
}

type Choice = RepairPreview['choices'][number]
type Request = Promise<RepairPreview | undefined>

export const WorkflowRepair = observer(function WorkflowRepair(props: Props) {
  const [request, setRequest] = useState<Request>()
  const { runId, row, script } = props
  const open = () => {
    setRequest(main.phoneWorkflow({ command: 'preview-repair', runId, row, script })
      .then(result => result.repair, () => undefined))
  }
  return <>
    <button type="button" data-action="flow-repair" data-repair-row={row} aria-haspopup="dialog" onClick={open}>
      {t('repairOpen')}
    </button>
    {request && <RepairDialog {...props} request={request} close={() => setRequest(undefined)} />}
  </>
})

function target(value: RepairPreview['original']) {
  if ('resourceId' in value) return <>{t('flowByResource')} <bdi>{value.resourceId}</bdi></>
  return <><bdi>{value.label}</bdi>{value.role && <> · <bdi>{value.role}</bdi></>}</>
}

const RepairDialog = observer(function RepairDialog({
  script, runId, row, deviceName, request, close, saved,
}: Props & { request: Request; close: () => void }) {
  const [preview, setPreview] = useState<RepairPreview | null>()
  const [selected, setSelected] = useState<string[]>([])
  const [local, setLocal] = useState<Choice>()
  const [copy, setCopy] = useState<'pending' | 'copied' | 'failed'>()
  const [reply, setReply] = useState('')
  const replyField = useRef<HTMLTextAreaElement>(null)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [expired, setExpired] = useState(false)
  const [error, setError] = useState<'conflict' | 'failed'>()
  const active = useRef(true)

  useEffect(() => {
    active.current = true
    void request.then(result => {
      if (active.current) setPreview(result ?? null)
    })
    return () => { active.current = false }
  }, [request])

  useEffect(() => {
    if (copy === 'copied') replyField.current?.focus()
  }, [copy])

  useEffect(() => {
    if (!preview) return
    const timer = setTimeout(() => setExpired(true), preview.expiresAt - Date.now())
    return () => clearTimeout(timer)
  }, [preview])

  const payload = preview && selected.length ? repairRequest(preview, selected, t('repairPrompt')) : undefined
  const suggestion = preview && copy === 'copied' && reply
    ? readRepairReply(reply, preview, selected)
    : undefined
  const choice = local ?? suggestion?.choice
  const ready = !!choice && !!name.trim() && !busy && !error && !expired
  const reset = (ids: string[], candidate?: Choice) => {
    setSelected(ids)
    setLocal(candidate)
    setCopy(undefined)
    setReply('')
    setName('')
    setError(undefined)
  }
  const copyRequest = async () => {
    if (!payload || !preview || Date.now() >= preview.expiresAt) return
    reset(selected)
    setCopy('pending')
    const ok = await copyText(payload, () => active.current && Date.now() < preview.expiresAt)
    if (active.current) setCopy(ok ? 'copied' : 'failed')
  }
  const reject = async () => {
    if (busy || !active.current) return
    active.current = false
    setBusy(true)
    try {
      await main.phoneWorkflow({ command: 'reject-repair', runId, row })
    } catch {
      // An unavailable service must not trap the user in a stale review.
    } finally {
      close()
    }
  }
  const save = async () => {
    if (!ready || !choice) return
    setBusy(true)
    try {
      const result = await main.phoneWorkflow({
        command: 'save-repair', runId, row, script, id: choice.id, name: name.trim(),
      })
      if (result.saved) {
        close()
        saved()
        return
      }
      setError(result.error === 'BUSY' ? 'conflict' : 'failed')
    } catch {
      setError('failed')
    }
    setBusy(false)
  }

  return (
    <Dialog size="wide" title={t('repairOpen')} onDismiss={() => void reject()}
      footer={<DialogFooter>
        <button type="button" data-action="repair-save" data-tone="primary"
          disabled={!ready} onClick={() => void save()}>{t('repairSave')}</button>
        <button type="button" data-action="repair-reject" disabled={busy}
          onClick={() => void reject()}>{t('repairReject')}</button>
      </DialogFooter>}>
      <fieldset data-repair="" className={Style.review} disabled={busy || expired || copy === 'pending' || error === 'failed'}>
        <strong><bdi>{deviceName}</bdi></strong>
        {preview === undefined ? <p role="status">{t('workspaceLoading')}</p>
          : !preview ? <p role="alert">{t('repairUnavailable')}</p>
          : expired ? <p role="alert">{t('repairExpired')}</p>
          : <>
            <div data-repair-original="">
              {t('repairOriginal', { step: preview.index })} <strong>{target(preview.original)}</strong>
            </div>
            {!preview.choices.length ? <p role="alert">{t('repairEmpty')}</p> :
              <div className={Style.columns}>
                <section className={Style.column}>
                  <strong>{t('repairChoices')}</strong>
                  <p>{t('repairChoose')}</p>
                  <ul className={Style.choices}>
                    {preview.choices.map(item => {
                      const checked = selected.includes(item.id)
                      return <li key={item.id} data-repair-choice={item.id}>
                        <label>
                          <input type="checkbox" data-repair-select="" checked={checked}
                            aria-label={t('repairSelect', { name: item.label })}
                            disabled={!checked && selected.length >= 5}
                            onChange={() => reset(checked ? selected.filter(id => id !== item.id) : [...selected, item.id])} />
                          <span>{target(item)}</span>
                        </label>
                        <button type="button" data-action="repair-local" aria-pressed={local?.id === item.id}
                          aria-label={t('repairCompare', { name: item.label })}
                          onClick={() => reset([], item)}>{t('repairLocal')}</button>
                      </li>
                    })}
                  </ul>
                  {copy === 'copied' && <>
                    <p role="status">{t('repairCopied')}</p>
                    <label>{t('repairReply')}
                      <textarea ref={replyField} data-repair-reply="" spellCheck={false} rows={3} maxLength={1025}
                        value={reply} onChange={e => {
                          setReply(e.currentTarget.value)
                          setName('')
                          setError(undefined)
                        }} />
                    </label>
                    {!!reply && !suggestion && <p role="alert">{t('repairInvalidReply')}</p>}
                  </>}
                </section>
                <section className={Style.column}>
                  {payload && copy !== 'copied' && <>
                    <strong>{t('repairRequest')}</strong>
                    <p>{t('repairPrivacy')}</p>
                    <pre tabIndex={0} data-repair-request="">{payload}</pre>
                    <button type="button" data-action="repair-copy" onClick={() => void copyRequest()}>
                      {t('repairCopy')}
                    </button>
                    {copy === 'failed' && <p role="alert">{t('repairCopyFailed')}</p>}
                  </>}
                  {!payload && !choice && <p>{t('repairLocalHint')}</p>}
                  {choice && <section className={Style.column} data-repair-diff="" aria-live="polite">
                    <strong>{t('repairStep', { step: preview.index })}</strong>
                    <div className={Style.diff}>
                      <del data-repair-before="">{target(preview.original)}</del>
                      <span aria-hidden="true">→</span>
                      <ins data-repair-after="">{target(choice)}</ins>
                    </div>
                    <p>{t('repairUnchanged')}</p>
                    {suggestion && <strong>{t('repairUntrusted')}</strong>}
                    <p data-repair-reason="">{suggestion ? <bdi>{suggestion.reason}</bdi> :
                      t('role' in preview.original && preview.original.role === choice.role
                        ? 'repairSameRole' : 'repairUnique')}</p>
                    <label>{t('flowName')}
                      <input data-repair-name="" type="text" value={name} maxLength={64} autoComplete="off"
                        onChange={e => { setName(e.currentTarget.value); setError(undefined) }} />
                    </label>
                    {error && <p role="alert">{t(error === 'conflict' ? 'draftConflict' : 'repairFailed')}</p>}
                  </section>}
                  <p>{t('repairRunHint')}</p>
                </section>
              </div>}
          </>}
      </fieldset>
    </Dialog>
  )
})
