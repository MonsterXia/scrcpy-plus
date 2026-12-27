// SPDX-License-Identifier: MIT
import { observer } from 'mobx-react-lite'
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import type { Terminal } from '@xterm/xterm'
import { t } from 'common/util'
import type { ShellSessionId } from 'common/types'
import store from '../../store'
import WorkspaceDialog from '../workspace/WorkspaceDialog'
import Term from './Term'
import Style from './Shell.module.scss'

interface Tab {
  number: number
  session?: ShellSessionId | ''
  term?: Terminal
}

export default observer(function Shell() {
  const device = store.toolDevice?.key
  return <DeviceTabs key={device} device={device} />
})

const DeviceTabs = observer(function DeviceTabs({ device }: { device?: string }) {
  const prefix = useId()
  const next = useRef(2)
  const [tabs, setTabs] = useState<Tab[]>(() => device ? [{ number: 1 }] : [])
  const [number, select] = useState<number | undefined>(device ? 1 : undefined)
  const selected = tabs.find(tab => tab.number === number)
  const active = useRef(selected)
  active.current = selected
  const [search, setSearch] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const toolbar = useRef<HTMLElement>(null)
  const focusTabs = useRef(false)
  const android = store.toolDevice?.platform === 'android'

  useEffect(() => () => { active.current = undefined }, [])
  useLayoutEffect(() => {
    if (!focusTabs.current) return
    focusTabs.current = false
    const button = toolbar.current?.querySelector<HTMLButtonElement>('[role="tab"][aria-selected="true"]')
      ?? toolbar.current?.querySelector<HTMLButtonElement>('[data-add-shell]')
    button?.focus()
  }, [tabs])

  function add() {
    const number = next.current++
    setTabs(rows => [...rows, { number }])
    select(number)
  }
  function close(number: number) {
    const index = tabs.findIndex(tab => tab.number === number)
    const remaining = tabs.filter(tab => tab.number !== number)
    if (selected?.number === number) select((remaining[index] ?? remaining.at(-1))?.number)
    focusTabs.current = true
    setTabs(remaining)
  }
  function update(number: number, change: Partial<Tab>) {
    setTabs(previous => previous.map(tab => tab.number === number ? { ...tab, ...change } : tab))
  }
  async function shortcut(command: string) {
    if (!selected?.session || !device || store.toolDevice?.key !== device) return
    const origin = selected
    const id = selected.session
    const current = () => store.toolDevice?.key === device && store.panel === 'shell' &&
      active.current?.number === origin.number && active.current?.session === id
    setSearch(null)
    setFailed(false)
    try {
      await main.writeShell(id, command)
      // Allow the dialog to restore focus before returning input to the same tab.
      setTimeout(() => { if (current() && !document.querySelector('dialog[open], [aria-modal="true"]')) origin.term?.focus() }, 0)
    } catch {
      if (current()) setFailed(true)
    }
  }
  const options = android ? [
    [t('model'), 'getprop ro.product.model'], [t('plusOsVersion'), 'getprop ro.build.version.release'],
    [t('batteryInfo'), 'dumpsys battery'],
  ] : [
    [t('reboot'), 'reboot'], [t('getUdid'), 'bm get --udid'],
    [t('batteryInfo'), 'hidumper -s BatteryService -a -i'],
  ]
  const commands = options.filter(fields => fields.join(' ').toLowerCase().includes((search ?? '').toLowerCase()))

  return <>
    <section className={Style.shell} ref={toolbar}>
      <header><h1>{t('shell')}</h1><p>{t('shellDescription')}</p></header>
      <div className={Style.toolbar}>
        <span>{t('shellSessionCount', { total: tabs.length })}</span>
        <button type="button" data-add-shell disabled={!device} onClick={add}>{t('add')}</button>
        <button type="button" disabled={!selected} onClick={() => setSearch('')}>{t('shortcut')}</button>
      </div>
      {failed && <p role="alert">{t('shellWriteError')}</p>}
      <div className={Style.tabs} role="tablist" aria-label={t('shellSessions')}>
        {tabs.map(tab => {
          const label = t('shell') + ' ' + tab.number
          const base = prefix + '-' + tab.number
          return <div key={tab.number}>
            <button type="button" role="tab" id={base + '-tab'} aria-controls={base}
              aria-selected={number === tab.number} onClick={() => select(tab.number)}>{label}</button>
            <button type="button" aria-label={t('closeShell', { name: label })} title={t('closeShell', { name: label })}
              onClick={() => close(tab.number)}>×</button>
          </div>
        })}
      </div>
      <div className={Style.viewport}>
        {tabs.map(tab => <div key={tab.number} id={prefix + '-' + tab.number} role="tabpanel"
          aria-labelledby={prefix + '-' + tab.number + '-tab'} hidden={number !== tab.number}>
          <Term visible={number === tab.number && store.panel === 'shell'}
            onSessionIdChange={session => update(tab.number, { session })}
            onCreate={term => update(tab.number, { term })} />
        </div>)}
        {!tabs.length && <div className={Style.empty}>
          <p>{t(device ? 'shellEmpty' : 'targetNotConnected')}</p>
          <p>{t(device ? 'shellNewSessionHint' : 'workspaceConnectToStart')}</p>
        </div>}
      </div>
      <footer>{t('shellSessionHint')}</footer>
    </section>
    <WorkspaceDialog visible={search !== null} title={t('shortcut')} onClose={() => setSearch(null)}>
      <div className={Style.commands}>
        <p>{t(android ? 'androidShellShortcutHint' : 'shellShortcutHint')}</p>
        <input type="search" aria-label={t('typeCmd')} placeholder={t('typeCmd')} value={search ?? ''}
          onChange={event => setSearch(event.currentTarget.value)} />
        {commands.map(([label, command]) => <button type="button" key={command} disabled={!selected?.session}
          onClick={() => void shortcut(command + '\n')}><span>{label}</span><code>{command}</code></button>)}
        {commands.length === 0 && <p>{t('shellNoCommands')}</p>}
      </div>
    </WorkspaceDialog>
  </>
})
