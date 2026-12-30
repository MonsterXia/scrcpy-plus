// SPDX-License-Identifier: MIT
import { useCallback, useEffect, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import {
  links,
  shop,
  type ExploreRequest,
  type ExploreView,
  type Page,
  type StopReason,
} from 'common/automation/exploration'
import ConfirmDialog from 'share/renderer/dialog/ConfirmDialog'
import store from '../../store'
import Style from './McpSettings.module.scss'

function label(page: Page) {
  return t(page === 'home' ? 'shopHome' : page === 'catalog' ? 'shopCatalog' : 'shopDetail')
}
function reason(stop: StopReason) {
  switch (stop) {
    case 'unavailable':
      return t('shopUnavailable')
    case 'permission':
      return t('shopPermission')
    case 'foreground':
      return t('shopForeground')
    case 'receipt':
      return t('shopReceipt')
    case 'target':
      return t('shopTarget')
    case 'manual':
      return t('shopManual')
    case 'client':
      return t('shopClient')
    case 'time':
      return t('shopTime')
    case 'steps':
      return t('shopLimit')
  }
}

type Confirmation = Extract<ExploreRequest, { command: 'grant' | 'approve' }>

export default observer(function ExploreShop({
  active,
  enabled,
  androidEnabled,
}: {
  active: boolean
  enabled: boolean
  androidEnabled: boolean
}) {
  const [open, setOpen] = useState(false)
  const [view, setView] = useState<ExploreView>()
  const [confirm, setConfirm] = useState<Confirmation>()
  const [error, setError] = useState(false)
  const [code, setCode] = useState('')
  const [steps, setSteps] = useState(5)
  const [seconds, setSeconds] = useState(120)
  const [allow, setAllow] = useState<Page[]>([])
  const [choice, setChoice] = useState(shop.device as string)
  const [packageName, setPackageName] = useState('')
  const devices = androidEnabled
    ? store.targets.filter(
        (row) =>
          row.platform === 'android' &&
          row.transport === 'usb' &&
          row.state === 'ready' &&
          !row.ambiguousIdentity &&
          row.androidAttachment,
      )
    : []
  const selected = devices.find((row) => String(row.androidAttachment) === choice)
  const demo = choice === shop.device
  const section = useRef<HTMLDetailsElement>(null)
  const screen = useRef<HTMLDivElement>(null)
  const revision = useRef(0)
  const busy = useRef(false)
  const run = useCallback(async (request: ExploreRequest) => {
    if (busy.current && request.command === 'status') return
    const id = ++revision.current
    busy.current = true
    try {
      const next = await main.exploreShop(request)
      if (revision.current !== id) return
      setView(next)
      setConfirm((current) =>
        current?.command === 'approve' && current.proposal !== next?.proposal ? undefined : current,
      )
      if (request.command === 'grant') {
        setCode('')
        setAllow([])
      }
      if (request.command !== 'status') setError(false)
    } catch {
      if (revision.current === id) setError(true)
    } finally {
      if (revision.current === id) busy.current = false
    }
  }, [])

  useEffect(() => {
    if (!open || !active) return
    void run({ command: 'status' })
    const timer = window.setInterval(() => void run({ command: 'status' }), 500)
    return () => {
      window.clearInterval(timer)
      revision.current++
      busy.current = false
      setConfirm(undefined)
      setCode('')
      setAllow([])
      setChoice(shop.device)
      setPackageName('')
      void main.exploreShop({ command: 'leave' }).catch(() => {})
    }
  }, [open, active, run])

  // The application acknowledges its actual rendered destination, never the
  // client's requested text. An absent or mismatched receipt ends the lease.
  const delivery = view?.delivery
  const session = view?.id
  useEffect(() => {
    if (!active || !open || !delivery || !session) return
    const frame = requestAnimationFrame(() => {
      const node = screen.current
      if (section.current?.open && !document.hidden && node?.getClientRects().length) {
        void run({
          command: 'receipt',
          id: session,
          delivery,
          page: node.dataset.explorePage as Page,
        })
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [active, open, delivery, session, run])

  function dispatch() {
    const request = confirm
    setConfirm(undefined)
    if (!request || !active || !section.current?.open || document.hidden) return
    if (request.command === 'approve') {
      const node = screen.current
      if (
        !node?.getClientRects().length ||
        node.dataset.explorePage !== request.from ||
        node.querySelectorAll('[data-link="' + request.to + '"]').length !== 1
      ) {
        void run({ command: 'leave' })
        return
      }
    }
    void run(request)
  }
  const running = view && !view.reason
  const page = view?.delivery ? view.pending : view?.page
  const selection = confirm?.command === 'grant' ? confirm.android : view?.android
  const subject = selection ? selection.packageName + ' · ' + selection.key : t('shopDemo')
  return (
    <details ref={section} data-explore onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>{t('shopTitle')}</summary>
      {running && page && (
        <div className={Style.shop}>
          <strong>
            {t('shopActive', {
              subject,
              seconds: Math.max(0, Math.ceil((view.expiresAt - Date.now()) / 1000)),
              count: view.path.length,
              total: view.steps,
            })}
          </strong>
          <p>{t('shopScope', { actions: view.allow.map(label).join(' / ') })}</p>
          <div className={Style.screen} ref={screen} data-explore-page={page}>
            <strong>{label(page)}</strong>
            {!view.android && (
              <p>{t(page === 'home' ? 'shopWelcome' : page === 'catalog' ? 'shopItems' : 'shopItem')}</p>
            )}
            <div className={Style.platforms}>
              {links[page].map((to) => (
                <span data-link={to} key={to}>
                  {label(to)}
                </span>
              ))}
            </div>
          </div>
          <p>
            {view.checking
              ? t('shopChecking')
              : view.pending
              ? t('shopProposal', {
                  from: label(view.page),
                  to: label(view.pending),
                })
              : t('shopWaiting')}
          </p>
          <div className={Style.actions}>
            <button
              type="button"
              data-takeover
              onClick={() => void run({ command: 'takeover', id: view.id })}
            >
              {t('shopTakeover')}
            </button>
            {view.pending && view.proposal && (
              <button
                type="button"
                data-approve
                className={Style.primary}
                onClick={() =>
                  setConfirm({
                    command: 'approve',
                    id: view.id,
                    proposal: view.proposal!,
                    from: view.page,
                    to: view.pending!,
                  })
                }
              >
                {t('shopApprove')}
              </button>
            )}
          </div>
        </div>
      )}
      {view && (
        <div className={Style.shop}>
          {view.reason && (
            <strong role="status" data-reason={view.reason}>
              {reason(view.reason)}
            </strong>
          )}
          {!!view.path.length && (
            <ol>
              {view.path.map(({ from, to }, i) => (
                <li key={i}>{t('shopVisit', { from: label(from), to: label(to) })}</li>
              ))}
            </ol>
          )}
        </div>
      )}
      {!running &&
        (!enabled ? (
          <p>{t('shopDisabled')}</p>
        ) : (
          <div className={Style.shop}>
            <p>{t('shopInstructions')}</p>
            <div className={Style.scope}>
              <label>
                {t('shopDevice')}
                <select
                  data-shop-device
                  value={demo || selected ? choice : ''}
                  onChange={(e) => {
                    setChoice(e.currentTarget.value)
                    setPackageName('')
                  }}
                >
                  <option value={shop.device}>{t('shopDemo')}</option>
                  {!demo && !selected && (
                    <option value="" disabled>
                      {t('shopDisconnected')}
                    </option>
                  )}
                  {devices.map((row) => (
                    <option key={row.key} value={row.androidAttachment}>
                      {row.name} · {row.key}
                    </option>
                  ))}
                </select>
              </label>
              {!demo && (
                <label>
                  {t('shopPackage')}
                  <input
                    value={packageName}
                    onChange={(e) => setPackageName(e.target.value.trim())}
                    autoComplete="off"
                    maxLength={180}
                  />
                </label>
              )}
            </div>
            <p>{t('shopAndroid')}</p>
            <div className={Style.scope}>
              <label>
                {t('shopCode')}
                <input
                  data-code
                  autoComplete="off"
                  maxLength={12}
                  value={code}
                  onChange={(e) => setCode(e.target.value.trim().toLowerCase())}
                />
              </label>
              <label>
                {t('shopSteps')}
                <input
                  data-steps
                  type="number"
                  min={1}
                  max={20}
                  value={steps || ''}
                  onChange={(e) => setSteps(e.target.valueAsNumber)}
                />
              </label>
              <label>
                {t('shopSeconds')}
                <input
                  type="number"
                  min={10}
                  max={300}
                  value={seconds || ''}
                  onChange={(e) => setSeconds(e.target.valueAsNumber)}
                />
              </label>
            </div>
            <fieldset>
              <legend>{t('shopAllow')}</legend>
              <div className={Style.platforms}>
                {(['catalog', 'detail', 'home'] as Page[]).map((to) => (
                  <label key={to}>
                    <input
                      type="checkbox"
                      data-permit={to}
                      checked={allow.includes(to)}
                      onChange={(e) =>
                        setAllow(e.target.checked ? [...allow, to] : allow.filter((item) => item !== to))
                      }
                    />
                    {label(to)}
                  </label>
                ))}
              </div>
            </fieldset>
            <button
              type="button"
              data-grant
              disabled={
                (!demo &&
                  (!selected || !/^[a-zA-Z][a-zA-Z0-9_]*(?:\.[a-zA-Z][a-zA-Z0-9_]*)+$/.test(packageName))) ||
                !/^[0-9a-f]{12}$/.test(code) ||
                !allow.includes('catalog') ||
                !Number.isInteger(steps) ||
                steps < 1 ||
                steps > 20 ||
                !Number.isInteger(seconds) ||
                seconds < 10 ||
                seconds > 300
              }
              onClick={() =>
                setConfirm({
                  command: 'grant',
                  ...(demo
                    ? shop
                    : ({
                        device: 'android-usb',
                        app: 'test-app',
                        android: {
                          key: selected!.key,
                          androidAttachment: selected!.androidAttachment!,
                          packageName,
                        },
                      } as const)),
                  code,
                  seconds,
                  steps,
                  allow,
                })
              }
            >
              {t('shopGrant')}
            </button>
          </div>
        ))}
      {error && <p role="alert">{t('shopError')}</p>}
      {confirm && (
        <ConfirmDialog
          visible
          title={t('shopTitle')}
          onCancel={() => setConfirm(undefined)}
          confirmLabel={t(confirm.command === 'grant' ? 'shopStart' : 'shopApprove')}
          onConfirm={dispatch}
          message={
            confirm.command === 'grant'
              ? t('shopGrantMessage', {
                  subject,
                  code: confirm.code,
                  steps: confirm.steps,
                  seconds: confirm.seconds,
                  actions: confirm.allow.map(label).join(' / '),
                })
              : t('shopApproveMessage', {
                  subject,
                  from: label(confirm.from),
                  to: label(confirm.to),
                })
          }
        />
      )}
    </details>
  )
})
