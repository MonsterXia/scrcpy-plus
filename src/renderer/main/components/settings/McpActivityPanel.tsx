// SPDX-License-Identifier: MIT
import { useEffect, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import type { McpAccess, McpActivity, PhonePlatform } from 'common/automation/mcp'
import { t } from 'common/util'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import ConfirmDialog from 'share/renderer/dialog/ConfirmDialog'
import Style from './McpActivityPanel.module.scss'

function access(value: McpAccess) {
  return {
    view: t('activityView'), input: t('activityInput'), launch: t('activityLaunch'),
    manage: t('activityManage'), shell: t('activityShell'),
  }[value]
}

function platform(value: PhonePlatform) {
  return { android: t('mcpAndroid'), ios: t('mcpIphone'), harmony: t('mcpHarmony') }[value]
}

function receipt(row: McpActivity) {
  return {
    read: t('mcpOk'), failed: t('mcpError'), completed: t('activityCompleted'),
    denied: t('activityDenied'), delivered: t('activityDelivered'), unknown: t('activityUnknown'),
  }[row.receipt]
}

function basis(row: McpActivity) {
  if (!row.basis) return t('activityNoEvidence')
  return {
    'validated-frame': t('activityValidated'), frame: t('activityFrameRead'),
    layout: t('activityLayoutRead'), session: t('activitySessionRead'),
  }[row.basis]
}

function target(row: McpActivity) {
  return [
    row.platform && platform(row.platform),
    row.device && t('activityDevice', { id: row.device }),
    row.session && t('activitySession', { id: row.session }),
    row.app && t('activityApp', { id: row.app }),
  ].filter(Boolean).join(' · ') || t('activityNoTarget')
}

const ActivityDetails = observer(function ActivityDetails({ row }: { row: McpActivity }) {
  const { claim } = row
  const purpose = claim?.purpose && {
    inspect: t('activityInspect'), navigate: t('activityNavigate'), verify: t('activityVerify'),
    enter: t('activityEnter'), manage: t('activityManage'),
  }[claim.purpose]
  return <div data-activity-view="" className={Style.detail}>
    <section data-activity-observation="">
      <h3>{t('activityObserved')}</h3>
      <dl>
        <dt>{t('activityRequest')}</dt>
        <dd>{t('activitySequence', { id: row.id })} · {new Date(row.time).toLocaleString()}</dd>
        <dt>{t('activityOperation')}</dt><dd><code>{row.operation}</code></dd>
        <dt>{t('activityTarget')}</dt><dd>{target(row)}</dd>
        <dt>{t('activityRequired')}</dt><dd>{row.required ? access(row.required) : t('activityNoEvidence')}</dd>
        <dt>{t('activityBasis')}</dt>
        <dd>{basis(row)}{row.frame && <> · {t('activityFrame', { id: row.frame })}</>}</dd>
        <dt>{t('activityResult')}</dt>
        <dd><strong data-ok={row.ok}>{receipt(row)}</strong>{row.code && <> · <code>{row.code}</code></>}</dd>
      </dl>
      <p>{t('activityReceiptHint')}</p>
    </section>
    <section data-activity-claim="">
      <h3>{t('activityClaim')}</h3>
      {claim ? <>
        <dl>
          <dt>{t('activityTool')}</dt>
          <dd><code>{claim.tool.replace(/[.-]/g, '_')}</code> · {t('activityCall', { id: claim.group })}</dd>
          <dt>{t('mcpMode')}</dt>
          <dd>{claim.mode === 'automation' ? t('mcpAutomation') : t(claim.mode === 'simple' ? 'mcpSimple' : 'mcpFull')}</dd>
          <dt>{t('activityScope')}</dt><dd>{claim.allow.map(access).join(' · ')}</dd>
          <dt>{t('activityPlatforms')}</dt><dd>{claim.platforms.map(platform).join(' · ')}</dd>
          <dt>{t('activityPurpose')}</dt><dd>{purpose ?? t('activityUnreported')}</dd>
          <dt>{t('activityLocator')}</dt>
          <dd>{claim.locator ? t(claim.locator === 'id' ? 'activityControlId' : 'activityPosition') : t('activityUnreported')}</dd>
        </dl>
        <p>{t('activityClaimHint')}</p>
      </> : <p>{t('activityNoClaim')}</p>}
    </section>
  </div>
})

interface Props {
  active: boolean
  rows: McpActivity[]
  busy: boolean
  clear: () => void
}

export const McpActivityPanel = observer(function McpActivityPanel({ active, rows, busy, clear }: Props) {
  const [selected, setSelected] = useState<number>()
  const [confirm, setConfirm] = useState(false)
  const summary = useRef<HTMLElement>(null)
  const opener = useRef<HTMLButtonElement | null>(null)
  useEffect(() => {
    if (!active) {
      setSelected(undefined)
      setConfirm(false)
    }
  }, [active])
  // A refresh can evict an open entry. Never use its old list position
  // to display another request, or retain a copy beyond the activity limit.
  const current = rows.find(row => row.id === selected)
  const close = () => setSelected(undefined)
  return <details data-mcp-activity="">
    <summary ref={summary}>{t('mcpActivity')}</summary>
    <p>{t('mcpActivityHint')}</p>
    {!rows.length ? <p role="status">{t('mcpNoActivity')}</p> : <>
      <ol className={Style.list}>
        {rows.map(row => <li key={row.id} data-receipt={row.receipt}>
          <time>{new Date(row.time).toLocaleTimeString()}</time>
          <div>
            <code>{row.operation}</code>
            {row.device && <small>{t('activityDevice', { id: row.device })}</small>}
          </div>
          <span data-ok={row.ok}>{receipt(row)}</span>
          <button type="button" aria-haspopup="dialog" data-action="activity-details"
            aria-label={t('activityOpen', { id: row.id, operation: row.operation })}
            onClick={event => { opener.current = event.currentTarget; setSelected(row.id) }}>
            {t('activityDetails')}
          </button>
        </li>)}
      </ol>
      <button type="button" disabled={busy} data-action="activity-clear" aria-haspopup="dialog"
        onClick={() => setConfirm(true)}>{t('activityClear')}</button>
    </>}
    {active && selected !== undefined && <Dialog title={t('activityDetails')} size="wide" closeLabel={t('close')}
      restoreFocus={() => (opener.current?.isConnected ? opener.current : summary.current)?.focus()} onDismiss={close}
      footer={<DialogFooter><button type="button" onClick={close}>{t('close')}</button></DialogFooter>}>
      {current ? <ActivityDetails row={current} /> : <p role="status">{t('activityExpired')}</p>}
    </Dialog>}
    {active && confirm && <ConfirmDialog visible title={t('activityClear')} message={t('activityClearHint')}
      confirmLabel={t('activityClear')} onCancel={() => setConfirm(false)}
      onConfirm={() => { setConfirm(false); summary.current?.focus(); clear() }} />}
  </details>
})
