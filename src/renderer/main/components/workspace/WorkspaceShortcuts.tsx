// SPDX-License-Identifier: MIT
import { useEffect, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import { deviceId } from 'common/deviceIdentity'
import type { ITarget, WorkspaceShortcut } from 'common/types'
import { notify } from 'share/renderer/lib/util'
import store from '../../store'
import { currentShortcut, shortcutDevice, shortcutsKey, targetKey } from 'common/workspaceShortcut'
import { editable, modalOpen, shortcutChord } from './shortcutKeys'
import ShortcutEditor from './ShortcutEditor'
import Style from './WorkspaceShortcuts.module.scss'

function readBindings(value: unknown): WorkspaceShortcut[] {
  if (value == null) return []
  if (!Array.isArray(value) || !value.every(currentShortcut) ||
      new Set(value.map(item => item.chord)).size !== value.length ||
      new Set(value.map(targetKey)).size !== value.length) throw Error('Invalid shortcut settings')
  return value
}

function useShortcutActions(bindings: WorkspaceShortcut[]) {
  const pending = useRef(new Set<string>())
  const recent = useRef(new Map<string, number>())
  useEffect(() => {
    function press(event: KeyboardEvent) {
      if (event.defaultPrevented || event.repeat || editable(event.target) ||
          editable(document.activeElement) || modalOpen()) return
      const chord = shortcutChord(event)
      const item = bindings.find(binding => binding.chord === chord)
      if (!item) return
      event.preventDefault()
      event.stopPropagation()
      const now = Date.now()
      if (pending.current.has(item.chord) || now - (recent.current.get(item.chord) ?? 0) < 800) return
      const device = shortcutDevice(item.deviceId, store.targets, store.discoveryErrors)
      if (!device || store.targetsError) {
        notify(t('shortcutUnavailable'), { icon: 'error' })
        return
      }
      pending.current.add(item.chord)
      recent.current.set(item.chord, now)
      void main.runWorkspaceShortcut(item, { ...device }).then(status => {
        if (status === 'unavailable') notify(t('shortcutUnavailable'), { icon: 'error' })
      }).catch(() => notify(t('shortcutUnavailable'), { icon: 'error' }))
        .finally(() => pending.current.delete(item.chord))
    }
    window.addEventListener('keydown', press)
    return () => window.removeEventListener('keydown', press)
  }, [bindings])
}

export default observer(function WorkspaceShortcuts() {
  const [bindings, setBindings] = useState<WorkspaceShortcut[]>([])
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [editor, setEditor] = useState<{ device?: ITarget }>()
  useEffect(() => {
    let active = true
    async function read() {
      try {
        const items = readBindings(await main.getMainStore(shortcutsKey))
        if (active) { setBindings(items); setState('ready') }
      } catch {
        if (active) setState('error')
      }
    }
    void read()
    return () => { active = false }
  }, [])
  useShortcutActions(bindings)
  function open() {
    const device = store.overviewTarget
    const id = device && !store.overviewTargetIsFallback && deviceId(device, store.targets)
    const live = id && shortcutDevice(id, store.targets, store.discoveryErrors)
    setEditor({ device: live ? { ...live } : undefined })
  }

  return <>
    {store.panel === 'overview' && <button type="button" data-action="workspace-shortcuts"
      className={Style.trigger} onClick={open} disabled={state === 'loading'} aria-haspopup="dialog">
      {t('workspaceShortcuts')}
    </button>}
    {editor && <ShortcutEditor device={editor.device} bindings={bindings} failed={state === 'error'}
      onChange={setBindings} onClose={() => setEditor(undefined)} />}
  </>
})
