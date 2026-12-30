// SPDX-License-Identifier: MIT
import { useEffect, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import { maxSaved } from 'common/automation/desktopWorkflow'
import type { ProjectFileCommand, ProjectPreview } from 'common/automation/projectFiles'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import { parentOf, type Library } from './WorkflowLibraryEditor'
import Style from './WorkflowShare.module.scss'

interface Props {
  library: Library
  paths: Map<string, string>
  folder: string
  close: () => void
  onExport: () => void
  onImport: (next: Library, destination: string) => void
}

function discard(id?: string) {
  if (id) void main.phoneWorkflow({ command: 'project-discard', id }).catch(() => {})
}

export const WorkflowShare = observer(function WorkflowShare({
  library, paths, folder, close, onExport, onImport,
}: Props) {
  const [selection, setSelection] = useState(new Map<string, boolean>())
  const [review, setReview] = useState<{ importing: boolean; data: ProjectPreview }>()
  const [names, setNames] = useState<string[]>([])
  const [destination, setDestination] = useState(folder)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<'flowNameTaken' | 'flowShareExists' | 'flowShareFailed'>()
  const active = useRef(false)
  const token = useRef<string | undefined>(undefined)
  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
      discard(token.current)
    }
  }, [])
  const back = () => {
    discard(token.current)
    token.current = undefined
    setReview(undefined)
    setError(undefined)
  }
  const select = (name: string, include?: boolean) => {
    const next = new Map(selection)
    if (include === undefined) next.delete(name)
    else next.set(name, include)
    setSelection(next)
    setError(undefined)
  }
  const request = async (command: ProjectFileCommand) => {
    if (pending) return
    setPending(true)
    setError(undefined)
    try {
      const result = await main.phoneWorkflow(command)
      if (!active.current) {
        discard(result.projectPreview?.id)
        return
      }
      if (result.error) {
        if (result.error === 'BUSY' && command.command === 'project-save-export') setError('flowShareExists')
        else if (result.error === 'BUSY' && command.command === 'project-save-import') setError('flowNameTaken')
        else setError('flowShareFailed')
      } else if (result.projectPreview) {
        token.current = result.projectPreview.id
        setNames(result.projectPreview.scripts.map(item => item.name))
        setReview({ importing: command.command === 'project-preview-import', data: result.projectPreview })
      } else if (result.exportStatus === 'saved') {
        token.current = undefined
        onExport()
      } else if (result.saved && result.folders) {
        token.current = undefined
        onImport({ saved: result.saved, folders: result.folders, projects: result.projects ?? [] }, destination)
      }
    } catch {
      setError('flowShareFailed')
    } finally {
      setPending(false)
    }
  }

  const here = library.saved.filter(item => parentOf(item) === folder)
  const taken = new Set([...library.folders, ...library.saved]
    .filter(item => parentOf(item) === destination).map(item => item.name))
  const trimmed = names.map(name => name.trim())
  const conflicts = trimmed.map(name => taken.has(name) || trimmed.indexOf(name) !== trimmed.lastIndexOf(name))
  const full = library.saved.length + names.length > maxSaved
  const blocked = full || trimmed.includes('') || conflicts.includes(true)
  const actions = !review ? <>
    <button type="button" data-action="share-preview" data-tone="primary" disabled={pending || !selection.size}
      onClick={() => void request({ command: 'project-preview-export', folder,
        scripts: [...selection].map(([name, mappings]) => ({ name, mappings })) })}>{t('flowSharePreview')}</button>
    <button type="button" data-action="share-open" disabled={pending}
      onClick={() => void request({ command: 'project-preview-import' })}>{t('flowShareOpen')}</button>
  </> : <>
    <button type="button" data-action="share-save" data-tone="primary" disabled={pending || (review.importing && blocked)}
      onClick={() => void request(review.importing
        ? { command: 'project-save-import', id: review.data.id, folder: destination, names: trimmed }
        : { command: 'project-save-export', id: review.data.id })}>
      {t(review.importing ? 'flowShareAdd' : 'flowShareWrite')}
    </button>
    <button type="button" data-action="share-back" onClick={back} disabled={pending}>{t('back')}</button>
  </>

  return (
    <Dialog size="wide" title={t('flowShareProject')} onDismiss={pending ? undefined : close}
      footer={<DialogFooter>{actions}<button type="button" data-confirm-cancel="" onClick={close} disabled={pending}>
        {t('cancel')}
      </button></DialogFooter>}>
      <fieldset disabled={pending} className={Style.body}>
        {error && <p role="alert">{error === 'flowNameTaken' ? t('flowNameTaken')
          : t(error === 'flowShareExists' ? 'flowShareExists' : 'flowShareFailed')}</p>}
        {!review ? <>
          <p>{here.length ? t('flowShareChoose', { folder: paths.get(folder) }) : t('flowShareEmpty')}</p>
          {here.map(({ name, script }) => (
            <div key={name} className={Style.choice}>
              <label>
                <input type="checkbox" data-flow="share-script" checked={selection.has(name)}
                  onChange={e => select(name, e.currentTarget.checked ? false : undefined)} />
                <bdi>{name}</bdi>
              </label>
              {script.project && selection.has(name) && <label>
                <input type="checkbox" data-flow="share-mappings" checked={selection.get(name)}
                  onChange={e => select(name, e.currentTarget.checked)} />
                {t('flowShareMappings', { name })}
              </label>}
            </div>
          ))}
        </> : <>
          <p>{t(review.importing ? 'flowShareRead' : 'flowShareWarning')}</p>
          {review.importing ? <>
            <label>{t('flowFolderDestination')}
              <select data-flow="share-folder" value={destination}
                onChange={e => { setDestination(e.currentTarget.value); setError(undefined) }}>
                {[...paths].map(([id, path]) => <option key={id} value={id}>{path}</option>)}
              </select>
            </label>
            {full && <p role="alert">{t('flowSavedLimit')}</p>}
            {review.data.scripts.map((item, index) => (
              <div key={item.file}>
                <label><bdi>{item.name}</bdi>
                  <input data-flow="share-name" maxLength={64} value={names[index]} aria-invalid={conflicts[index] || !trimmed[index]}
                    onChange={e => {
                      const next = [...names]
                      next[index] = e.currentTarget.value
                      setNames(next)
                      setError(undefined)
                    }} />
                </label>
                {conflicts[index] && <p role="alert">{t('flowNameTaken')}</p>}
              </div>
            ))}
          </> : <p>{t('flowShareWhere')}</p>}
          <details open>
            <summary>{t('flowShareManifest')}</summary>
            <pre data-flow="share-manifest" tabIndex={0}>{review.data.manifest}</pre>
          </details>
          {review.data.scripts.map(row => <details key={row.file}>
            <summary><bdi>{row.name}</bdi> <code>{row.file}</code></summary>
            <pre tabIndex={0}>{row.text}</pre>
          </details>)}
        </>}
      </fieldset>
    </Dialog>
  )
})
