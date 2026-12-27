// SPDX-License-Identifier: MIT
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import store from '../../store'
import { retainApps, type AppDestination } from '../application/appSearch'
import { loadProfiles } from '../devices/deviceProfiles'
import { searchResults, verifyResult, type SearchResult } from './searchResults'
import Style from './WorkspaceSearch.module.scss'

type Props = { onJump: (app?: AppDestination) => void }

function discovery() {
  return { targets: store.targets, errors: store.discoveryErrors, includeSystem: store.application.sysBundle }
}

const SearchDialog = observer(function SearchDialog({ onJump, close }: Props & { close: () => void }) {
  const [query, setQuery] = useState('')
  const [selection, select] = useState<string>()
  const [failed, setFailed] = useState(false)
  const [checking, setChecking] = useState(false)
  const pending = useRef<SearchResult>(undefined)
  const list = useId()
  const hint = useId()
  const results = searchResults(discovery(), query)
  const index = results.findIndex(item => item.id === selection)
  const stale = failed || (!!selection && index < 0)
  const option = index >= 0 ? list + '-' + index : undefined
  useLayoutEffect(() => {
    void loadProfiles().catch(() => {})
    return () => { pending.current = undefined }
  }, [])
  useLayoutEffect(() => {
    if (option) document.getElementById(option)?.scrollIntoView?.({ block: 'nearest' })
  }, [option])

  useLayoutEffect(() => {
    if (!selection || index >= 0) return
    pending.current = undefined
    setChecking(false)
    setFailed(true)
    select(undefined)
  }, [selection, index])

  async function choose(result: SearchResult) {
    if (pending.current) return
    pending.current = result
    select(result.id)
    setChecking(true)
    const valid = await verifyResult(result, discovery).catch(() => false)
    if (pending.current !== result) return
    pending.current = undefined
    setChecking(false)
    if (!valid || (result.device && !store.selectOverviewTarget(result.device.key))) {
      setFailed(true)
      select(undefined)
      return
    }
    onJump(result.app)
    store.selectPanel(result.page)
    close()
  }

  return <Dialog title={t('workspaceSearch')} onDismiss={close} size="wide"
    footer={<DialogFooter><button type="button" onClick={close}>{t('close')}</button></DialogFooter>}>
    <input className={Style.field} role="combobox" autoComplete="off"
      aria-label={t('workspaceSearchHint')} placeholder={t('workspaceSearchHint')}
      aria-expanded="true" aria-autocomplete="list" aria-controls={list} aria-describedby={hint}
      aria-activedescendant={option} value={query} readOnly={checking}
      onChange={event => { setQuery(event.currentTarget.value); select(undefined); setFailed(false) }}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing || checking || !results.length) return
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault()
          const next = event.key === 'ArrowDown' ? index + 1 : index < 0 ? -1 : index - 1
          select(results[(next + results.length) % results.length].id)
          setFailed(false)
        } else if (event.key === 'Enter') {
          event.preventDefault()
          if (index >= 0) void choose(results[index])
        }
      }} />
    <p id={hint} className={Style.hint}>{t('workspaceSearchKeys')}</p>
    {stale && <p role="alert" className={Style.alert}>{t('workspaceSearchGone')}</p>}
    <div id={list} role="listbox" aria-label={t('workspaceSearch')} aria-busy={checking} className={Style.results}>
      {results.map((result, i) => <div role="option" key={result.id} id={list + '-' + i}
        aria-selected={index === i} onMouseDown={event => event.preventDefault()} onClick={() => void choose(result)}>
        <strong>{result.title}</strong>
        <span>{result.detail}</span>
      </div>)}
    </div>
    {!results.length && <p role="status">{t('workspaceSearchEmpty')}</p>}
    <p role="status" className={Style.hint}>{checking ? t('workspaceLoading')
      : store.targetsError ? t('workspaceConnectionError') : store.targets.length
        ? t('workspaceSearchCatalog') : t('targetNotConnected')}</p>
  </Dialog>
})

export default observer(function WorkspaceSearch({ onJump }: Props) {
  const [open, setOpen] = useState(false)
  const targets = store.targets
  useEffect(() => { if (targets) retainApps(targets) }, [targets])
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (event.isComposing || event.repeat || event.altKey || event.shiftKey || event.metaKey === event.ctrlKey ||
          event.key.toLowerCase() !== 'k' || document.querySelector('dialog[open]')) return
      const overlays = document.querySelectorAll('[aria-modal="true"]:not(dialog)')
      if (Array.from(overlays).some(node => !node.closest('[inert], [hidden], [aria-hidden="true"]'))) return
      event.preventDefault()
      event.stopPropagation()
      setOpen(true)
    }
    window.addEventListener('keydown', shortcut, true)
    return () => window.removeEventListener('keydown', shortcut, true)
  }, [])
  return <>
    <button type="button" className={Style.trigger} data-action="workspace-search"
      aria-keyshortcuts="Control+K Meta+K" aria-haspopup="dialog" onClick={() => setOpen(true)}>
      {t('workspaceSearch')}<kbd>{/Mac/.test(window.navigator.platform) ? '⌘K' : 'Ctrl+K'}</kbd>
    </button>
    {open && <SearchDialog onJump={onJump} close={() => setOpen(false)} />}
  </>
})
