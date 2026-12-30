// SPDX-License-Identifier: MIT
import { useEffect, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import type { SuiteItem, WorkflowSuite } from 'common/automation/workflowSuite'
import type { SavedWorkflow, WorkflowCommand } from 'common/automation/desktopWorkflow'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import { libraryPaths, type Library } from './WorkflowLibraryEditor'
import type { SuiteCase } from './runWorkflowSuite'
import Style from './WorkflowSuite.module.scss'

interface Catalog extends Library {
  suites: WorkflowSuite[]
  versions: string[]
}
export interface PreparedSuite {
  suite: WorkflowSuite
  cases: SuiteCase[]
}

function sameFile(a: SuiteItem, b: SuiteItem) {
  return a.folder === b.folder && a.name === b.name
}

export const WorkflowSuiteEditor = observer(function WorkflowSuiteEditor({ close, prepare, current }: {
  close: () => void
  prepare: (prepared: PreparedSuite) => void
  current?: string
}) {
  const [catalog, setCatalog] = useState<Catalog>()
  const [pending, setPending] = useState(true)
  const [error, setError] = useState<'load' | 'save' | 'stale' | 'duplicate'>()
  const [selected, setSelected] = useState<WorkflowSuite>()
  const [name, setName] = useState('')
  const [items, setItems] = useState<SuiteItem[]>([])
  const choose = (suite?: WorkflowSuite) => {
    setSelected(suite)
    setName(suite?.name ?? '')
    setItems(suite?.items ?? [])
    setError(undefined)
  }
  async function request(command: WorkflowCommand, id?: string) {
    setPending(true)
    try {
      const { suites, saved, folders, versions, error } = await main.phoneWorkflow(command)
      if (!suites || !saved || !folders || !versions || versions.length !== saved.length) {
        setError(error === 'BUSY' ? 'duplicate' : error === 'NOT_FOUND' ? 'stale' : 'save')
        return
      }
      setCatalog({ suites, saved, folders, versions })
      choose(suites.find(item => item.id === id))
    } catch {
      setError('load')
    } finally {
      setPending(false)
    }
  }
  useEffect(() => { void request({ command: 'suite-list' }, current) }, [])
  const { suites = [], saved = [], folders = [], versions = [] } = catalog ?? {}
  const paths = libraryPaths(folders)
  const reference = (script: SavedWorkflow, i: number): SuiteItem =>
    ({ name: script.name, folder: script.folder ?? '', version: versions[i] })
  const available = saved.map(reference)
  const indices = items.map(item => available.findIndex(candidate => sameFile(item, candidate)))
  const missing = indices.includes(-1)
  const changed = items.some((item, i) => versions[indices[i]] !== item.version)
  const unsaved = !selected || selected.name !== name.trim() || items !== selected.items
  function move(index: number, offset: number) {
    const next = items.slice()
    const [item] = next.splice(index, 1)
    if (offset) next.splice(index + offset, 0, item)
    setItems(next)
  }
  function save() {
    const suite = {
      name: name.trim(), id: selected?.id ?? crypto.randomUUID(),
      items: indices.map(index => available[index]),
    }
    void request({ command: 'suite-save', suite, previous: selected }, suite.id)
  }
  return (
    <Dialog title={t('suiteTitle')} size="wide" onDismiss={pending ? undefined : close} footer={
      <DialogFooter>
        <button type="button" data-action="suite-prepare" data-tone="primary"
          disabled={pending || changed || unsaved || !selected}
          onClick={() => selected && prepare({
            suite: selected, cases: items.map((item, i) => ({ item, script: saved[indices[i]].script })),
          })}>{t('suitePrepare')}</button>
        <button type="button" data-action="suite-save"
          disabled={pending || !name.trim() || missing || items.length < 2 || (!changed && !unsaved)}
          onClick={save}>{t(changed && !missing ? 'suiteUpdate' : 'save')}</button>
        <button type="button" data-action="suite-close" disabled={pending} onClick={close}>{t('close')}</button>
      </DialogFooter>
    }>
      <fieldset className={Style.stack} disabled={pending}>
        <label>{t('suiteTitle')}
          <select data-flow="suite" value={selected?.id ?? 'new'}
            onChange={e => choose(suites.find(item => item.id === e.currentTarget.value))}>
            <option value="new">{t('suiteNew')}</option>
            {suites.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}
          </select>
        </label>
        <label>{t('suiteName')}
          <input data-flow="suite-name" value={name} maxLength={64} onChange={e => setName(e.currentTarget.value)} />
        </label>
        <p>{t('suiteHint')}</p>
        {error && <p role="alert">{error === 'stale' ? t('suiteStale') : error === 'duplicate'
          ? t('flowNameTaken') : t(error === 'load' ? 'flowUnavailable' : 'flowSaveError')}</p>}
        {changed && <p role="alert">{t('suiteChanged')}</p>}
        <ol className={Style.stack}>
          {items.map((item, i) => <li key={i} className={Style.row}>
            <span>{i + 1}. {item.name} · {paths.get(item.folder)} · <code>{item.version.slice(0, 12)}</code>
              {versions[indices[i]] !== item.version && <strong> → {versions[indices[i]]?.slice(0, 12) ?? t('suiteMissing')}</strong>}
            </span>
            <div role="group" aria-label={item.name}>
              <button type="button" disabled={!i} data-action="suite-up" onClick={() => move(i, -1)}>{t('flowUp')}</button>
              <button type="button" disabled={i === items.length - 1} data-action="suite-down"
                onClick={() => move(i, 1)}>{t('flowDown')}</button>
              <button type="button" onClick={() => move(i, 0)}>{t('regressionRemove')}</button>
            </div>
          </li>)}
        </ol>
        {available.map((item, i) => {
          const index = indices.indexOf(i)
          return <label key={i} data-suite-script={i} className={Style.choice}>
            <input type="checkbox" checked={index !== -1} onChange={() =>
              index === -1 ? setItems([...items, item]) : move(index, 0)} />
            <span>{item.name} · {paths.get(item.folder)} · <code>{item.version.slice(0, 12)}</code></span>
          </label>
        })}
      </fieldset>
    </Dialog>
  )
})
