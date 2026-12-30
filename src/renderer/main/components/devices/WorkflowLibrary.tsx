// SPDX-License-Identifier: MIT
import { useEffect, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import {
  currentHomeProject, maxSaved, type HomeProject, type SavedWorkflow, type LibraryCommand, type WorkflowFolder,
} from 'common/automation/desktopWorkflow'
import type { Workflow } from 'common/automation/workflow'
import ConfirmDialog from 'share/renderer/dialog/ConfirmDialog'
import { rememberProject } from '../home/recents'
import { draftRevision } from './draftLibrary'
import { WorkflowShare } from './WorkflowShare'
import { RegressionDialog } from './RegressionDialog'
import { deletionMessage, libraryPaths, parentOf, WorkflowLibraryEditor, type Entry, type Library } from './WorkflowLibraryEditor'
import Style from './AutomationPanel.module.scss'
import Layout from './WorkflowLibrary.module.scss'

interface Props {
  active: boolean
  openSuites: () => void
  busy: boolean
  projectJump?: HomeProject
  script: Workflow
  groupId?: string
  change: (script: Workflow, groupId?: string) => void
}

type Prompt =
  | { kind: 'regression' }
  | { kind: 'share' }
  | { kind: 'edit'; entry?: Entry }
  | { kind: 'remove'; entry: WorkflowFolder }
  | { kind: 'replace' }
  | { kind: 'delete'; entry: SavedWorkflow }

const errors = {
  select: () => t('homeProjectSelect'),
  read: () => t('flowUnavailable'),
  write: () => t('flowSaveError'),
  conflict: () => t('flowNameTaken'),
}

function remember(projects: HomeProject[], name: string, folder = '') {
  const reference = projects.find(item => item.name === name && item.folder === folder)
  if (reference) rememberProject(reference)
}

export const WorkflowLibrary = observer(function WorkflowLibrary({
  active, busy, script, groupId, change, projectJump, openSuites,
}: Props) {
  const [library, setLibrary] = useState<Library>({ folders: [], saved: [], projects: [] })
  const currentJump = useRef<HomeProject>(undefined)
  const revision = draftRevision()
  const loaded = useRef(revision)
  const [focus, setFocus] = useState<HomeProject>()
  const loadButton = useRef<HTMLButtonElement>(null)
  const [folder, setFolder] = useState('')
  const [search, setSearch] = useState('')
  const [name, setName] = useState('')
  const [pending, setPending] = useState(false)
  const [prompt, setPrompt] = useState<Prompt>()
  const [notice, setNotice] = useState<'flowSaved' | 'flowShareWritten' | 'flowShareImported'>()
  const [error, setError] = useState<keyof typeof errors>()
  const reset = (next?: Prompt) => {
    setError(undefined)
    setNotice(undefined)
    setPrompt(next)
  }
  const navigate = (id: string) => {
    reset()
    setFolder(id)
    setSearch('')
    setName('')
  }
  const update = async (request: LibraryCommand, destination?: string, jump?: HomeProject) => {
    setError(undefined)
    setNotice(undefined)
    setPending(true)
    try {
      const result = await main.phoneWorkflow({ ...request, includeProjects: true })
      if (!result.saved || !result.folders) {
        setError(result.error === 'BUSY' ? 'conflict' : request.command === 'list' ? 'read' : 'write')
        return
      }
      const projects = result.projects ?? []
      setLibrary({ saved: result.saved, folders: result.folders, projects })
      if (destination !== undefined) navigate(destination)
      if (jump && currentJump.current === jump) {
        if (currentHomeProject(projects, jump)) {
          // Keep an unfinished Save field and its destination intact.
          if (name) setSearch(jump.name)
          else navigate(jump.folder)
          setFocus(jump)
        } else setError('select')
      }
      if (request.command === 'save') {
        remember(projects, request.name, request.folder)
        setNotice('flowSaved')
        setSearch('')
      }
      setPrompt(undefined)
    } catch {
      setError(request.command === 'list' ? 'read' : 'write')
    } finally {
      setPending(false)
    }
  }
  useEffect(() => {
    if (projectJump && (pending || prompt)) {
      setError('select')
      return
    }
    currentJump.current = projectJump
    loaded.current = revision
    void update({ command: 'list' }, undefined, projectJump)
  }, [projectJump])
  // The assistant can save a draft while this library is mounted but hidden.
  // Refresh on return without discarding a search, name field or pending edit.
  useEffect(() => {
    if (!active || pending || prompt || loaded.current === revision) return
    loaded.current = revision
    void update({ command: 'list' })
  }, [active, pending, prompt, revision])
  useEffect(() => {
    if (!active) {
      currentJump.current = undefined
      setFocus(undefined)
    } else if (focus && !busy && !pending) {
      loadButton.current?.focus()
      setFocus(undefined)
    }
  }, [active, focus, busy, pending])
  useEffect(() => {
    reset()
  }, [script, groupId])

  const { saved: scripts, folders } = library
  const paths = libraryPaths(folders)
  const query = search.trim().toLocaleLowerCase()
  const matches = (item: Entry) => query
    ? item.name.toLocaleLowerCase().includes(query)
    : parentOf(item) === folder
  const visible = [...folders, ...scripts].filter(matches)
  const taken = (item: Entry) => parentOf(item) === folder && item.name === name.trim()
  const replace = scripts.some(taken)
  const conflict = folders.some(taken)
  const save = () => void update({ command: 'save', name: name.trim(), folder, script, replace, ...(groupId && { groupId }) })
  const message = error && errors[error]()
  return (
    <fieldset className={Style.library} disabled={pending}>
      <div className={Style.bar}>
        <select data-flow="folder" aria-label={t('flowFolder')} className={Layout.path} value={folder}
          title={paths.get(folder)} onChange={e => navigate(e.currentTarget.value)}>
          {[...paths].map(([id, path]) => <option key={id} value={id}>{path}</option>)}
        </select>
        <button type="button" data-action="flow-new-folder" aria-haspopup="dialog"
          onClick={() => reset({ kind: 'edit' })}>{t('deviceFilesNewFolder')}</button>
        <button type="button" data-action="flow-share-project" aria-haspopup="dialog"
          onClick={() => reset({ kind: 'share' })}>{t('flowShareProject')}</button>
        <button type="button" data-action="flow-regression" aria-haspopup="dialog"
          onClick={() => reset({ kind: 'regression' })}>{t('regressionTitle')}</button>
        <button type="button" data-action="flow-suites" aria-haspopup="dialog"
          onClick={openSuites}>{t('suiteTitle')}</button>
        <input type="search" data-flow="search" placeholder={t('flowLibrarySearch')} aria-label={t('flowLibrarySearch')}
          value={search} onChange={e => { setSearch(e.currentTarget.value); reset() }} />
      </div>
      <div className={Style.bar}>
        <input maxLength={64} placeholder={t('flowName')} aria-label={t('flowName')} data-flow="name"
          value={name} onChange={e => { setName(e.currentTarget.value); reset() }} />
        <button type="button" data-action="flow-save"
          disabled={!script.steps.length || !name.trim() || conflict || (!replace && scripts.length >= maxSaved)}
          onClick={() => replace ? reset({ kind: 'replace' }) : save()}>
          {t(replace ? 'flowReplace' : 'save')}
        </button>
      </div>
      <p>{t('flowStorageHint')}</p>
      {scripts.length >= maxSaved && <p>{t('flowSavedLimit')}</p>}
      {conflict && <p role="alert">{t('flowNameTaken')}</p>}
      {message && prompt?.kind !== 'edit' && <p role="alert">{message}</p>}
      {notice && <p role="status">{notice === 'flowSaved' ? t('flowSaved')
        : t(notice === 'flowShareWritten' ? 'flowShareWritten' : 'flowShareImported')}</p>}
      {query && !visible.length && <p role="status">{t('flowLibraryEmpty')}</p>}
      {visible.map(item => {
        const directory = 'id' in item
        const parent = parentOf(item)
        return (
          <div className={Style.saved} key={directory ? item.id : JSON.stringify([parent, item.name])}
            data-flow={directory ? 'folder-row' : 'saved'}>
            <div className={Layout.label}>
              <strong>{item.name}</strong>
              {query && <small>{paths.get(parent)}</small>}
            </div>
            {prompt?.kind === 'delete' && item === prompt.entry ? (
              <>
                <button type="button" className={Style.danger} data-action="flow-delete-confirm"
                  onClick={() => void update({ command: 'delete', name: item.name, folder: parent })}>
                  {t('flowConfirmDelete')}
                </button>
                <button type="button" onClick={() => reset()}>{t('cancel')}</button>
              </>
            ) : (
              <>
                <button type="button" data-action={directory ? 'flow-open-folder' : 'flow-load'}
                  ref={!directory && focus?.name === item.name && focus.folder === parent ? loadButton : undefined}
                  onClick={() => {
                    navigate(directory ? item.id : parent)
                    if (!directory) {
                      remember(library.projects ?? [], item.name, parent)
                      change(item.script, item.groupId)
                      setName(item.name)
                    }
                  }}>
                  {t(directory ? 'open' : 'flowLoad')}
                </button>
                <button type="button" data-action={directory ? 'flow-edit-folder' : 'flow-edit-script'}
                  aria-haspopup="dialog" onClick={() => reset({ kind: 'edit', entry: item })}>
                  {t('flowOrganize')}
                </button>
                <button type="button" data-action={directory ? 'flow-delete-folder' : 'flow-delete'}
                  onClick={() => reset(directory ? { kind: 'remove', entry: item } : { kind: 'delete', entry: item })}>
                  {t('flowDelete')}
                </button>
              </>
            )}
          </div>
        )
      })}
      {active && prompt?.kind === 'regression' && <RegressionDialog close={() => reset()} />}
      {active && prompt?.kind === 'share' && <WorkflowShare library={library} paths={paths} folder={folder}
        close={() => reset()} onExport={() => { reset(); setNotice('flowShareWritten') }}
        onImport={(next, destination) => {
          setLibrary(next)
          navigate(destination)
          setNotice('flowShareImported')
        }} />}
      {active && prompt?.kind === 'edit' && <WorkflowLibraryEditor library={library} paths={paths}
        parent={prompt.entry ? parentOf(prompt.entry) : folder} entry={prompt.entry}
        close={() => reset()} pending={pending} error={message} save={update} />}
      {active && prompt?.kind === 'replace' && <ConfirmDialog visible title={t('flowReplace')}
        confirmLabel={t('flowReplace')} onCancel={() => reset()} onConfirm={() => { reset(); save() }}
        message={t('flowReplaceConfirm', { name: name.trim(), folder: paths.get(folder) })} />}
      {active && prompt?.kind === 'remove' && <ConfirmDialog visible title={t('flowDeleteFolder')}
        confirmLabel={t('flowDeleteFolder')} onCancel={() => reset()}
        message={deletionMessage(prompt.entry, library, paths)}
        onConfirm={() => {
          reset()
          void update({ command: 'delete-folder', id: prompt.entry.id, confirm: true }, parentOf(prompt.entry))
        }} />}
    </fieldset>
  )
})
