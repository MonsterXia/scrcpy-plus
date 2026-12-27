// SPDX-License-Identifier: MIT
import { t } from 'common/util'
import type DataGrid from '@scrcpy-plus/ui-data-grid'
import UiDataGrid from '@scrcpy-plus/ui-data-grid/react'
import { computed } from 'mobx'
import { observer } from 'mobx-react-lite'
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { notify } from 'share/renderer/lib/util'
import { normalizePort } from '../../lib/portEndpoint'
import store from '../../store'
import ConfirmDialog from '../workspace/ConfirmDialog'
import WorkspaceDialog from '../workspace/WorkspaceDialog'
import type { OverviewToolProps } from './Overview'
import styles from './PortMappingModal.module.scss'

type Mapping = { local: string; remote: string }
type Direction = 'forward' | 'reverse'
type Session = {
  target: string
  direction: Direction
  generation: number
  connectionGeneration?: number
  writing: boolean
}
type Removal = { mapping: Mapping; session: Session; generation: number }

const columns = computed(() => [
  { id: 'local', title: t('local'), sortable: true },
  { id: 'remote', title: t('remote'), sortable: true },
])

function changeMapping(
  { target, direction, connectionGeneration }: Session,
  { local, remote }: Mapping,
  operation: 'add' | 'remove'
) {
  const scope: [number?] = connectionGeneration === undefined ? [] : [connectionGeneration]
  if (direction === 'forward') {
    return operation === 'add'
      ? main.forward(target, local, remote, ...scope)
      : main.removeForward(target, local, remote, ...scope)
  }
  return operation === 'add'
    ? main.reverse(target, remote, local, ...scope)
    : main.removeReverse(target, remote, local, ...scope)
}

export default observer(function PortMappingModal({
  visible,
  onClose,
  deviceKey: target,
  connectionGeneration,
  isCurrentDevice,
}: OverviewToolProps) {
  const session = useRef<Session | null>(null)
  const grid = useRef<DataGrid | null>(null)
  const [direction, setDirection] = useState<Direction>('forward')
  const [local, setLocal] = useState('')
  const [remote, setRemote] = useState('')
  const [rows, setRows] = useState<Mapping[]>([])
  const [selection, setSelection] = useState<Mapping | null>(null)
  const [removal, setRemoval] = useState<Removal | null>(null)
  const [loading, setLoading] = useState(false)
  const [writing, setWriting] = useState(false)
  const [failed, setFailed] = useState(false)

  function isCurrent(candidate: Session) {
    return (
      session.current === candidate && isCurrentDevice(candidate.target, candidate.connectionGeneration)
    )
  }

  async function readMappings(current: Session, next = current.direction) {
    if (!isCurrent(current)) return

    current.direction = next
    const generation = ++current.generation
    const ownsRead = () =>
      isCurrent(current) && current.generation === generation
    setRows([])
    setSelection(null)
    setRemoval(null)
    setFailed(false)
    setLoading(true)
    try {
      const scope: [number?] = current.connectionGeneration === undefined ? [] : [current.connectionGeneration]
      const mappings =
        next === 'forward'
          ? await main.listForwards(current.target, ...scope)
          : await main.listReverses(current.target, ...scope)
      if (ownsRead()) setRows(mappings)
    } catch {
      if (ownsRead()) {
        setFailed(true)
        notify(t('commonErr'), { icon: 'error' })
      }
    } finally {
      if (ownsRead()) setLoading(false)
    }
  }

  const openSession = useEffectEvent((key: string) => {
    const current = { target: key, direction, generation: 0, connectionGeneration, writing: false }
    session.current = current
    void readMappings(current)
  })

  useLayoutEffect(() => {
    setWriting(false)
    if (visible && target) {
      openSession(target)
    } else {
      setRows([])
      setSelection(null)
      setRemoval(null)
      setLoading(false)
      setFailed(false)
    }
    return () => {
      session.current = null
    }
  }, [visible, target, connectionGeneration])

  useEffect(() => {
    for (const node of grid.current?.nodes ?? []) {
      const { local, remote } = node.data
      node.container.tabIndex = 0
      node.container.setAttribute('aria-label', `${local} → ${remote}`)
    }
  }, [rows])

  async function writeMapping(
    current: Session,
    mapping: Mapping,
    operation: 'add' | 'remove'
  ) {
    if (!isCurrent(current) || current.writing) return

    current.writing = true
    setWriting(true)
    setRemoval(null)
    try {
      await changeMapping(current, mapping, operation)
      await readMappings(current)
    } catch {
      if (isCurrent(current)) {
        setFailed(true)
        notify(t('commonErr'), { icon: 'error' })
      }
    } finally {
      current.writing = false
      if (isCurrent(current)) setWriting(false)
    }
  }

  const controlsDisabled = writing || !target
  const hasEndpoints = Boolean(local.trim() && remote.trim())
  return (
    <WorkspaceDialog
      title={t('portMapping')}
      visible={visible}
      onClose={onClose}
      wide
    >
      <div className={styles.workspace}>
        <div className={styles.content} inert={removal !== null}>
          <p className={styles.hint}>{t('workspacePortDialogHint')}</p>
          <form
            className={styles.editor}
            onSubmit={(event) => {
              event.preventDefault()
              const current = session.current
              if (!current || !hasEndpoints) return
              const mapping = {
                local: normalizePort(local),
                remote: normalizePort(remote),
              }
              void writeMapping(current, mapping, 'add')
            }}
          >
            <label>
              <span>{t('workspacePortDirection')}</span>
              <select
                data-port-direction
                value={direction}
                disabled={controlsDisabled}
                onChange={({ currentTarget }) => {
                  const current = session.current
                  if (!current || current.writing || !isCurrent(current)) return
                  const next =
                    currentTarget.value === 'reverse' ? 'reverse' : 'forward'
                  setDirection(next)
                  void readMappings(current, next)
                }}
              >
                <option value="forward">{t('portForwarding')}</option>
                <option value="reverse">{t('portReversing')}</option>
              </select>
            </label>
            <label>
              <span>{t('local')}</span>
              <input
                data-port-input="local"
                value={local}
                placeholder={t('workspacePortPlaceholder')}
                disabled={controlsDisabled}
                onChange={({ currentTarget }) => setLocal(currentTarget.value)}
              />
            </label>
            <label>
              <span>{t('remote')}</span>
              <input
                data-port-input="remote"
                value={remote}
                placeholder={t('workspacePortPlaceholder')}
                disabled={controlsDisabled}
                onChange={({ currentTarget }) => setRemote(currentTarget.value)}
              />
            </label>
            <button
              type="submit"
              data-action="add"
              disabled={controlsDisabled || !hasEndpoints}
            >
              {t('add')}
            </button>
          </form>
          <div className={styles.toolbar}>
            <span role="status">
              {loading
                ? t('workspaceLoading')
                : t('workspacePortCount', { total: rows.length })}
            </span>
            <button
              type="button"
              data-action="delete"
              disabled={controlsDisabled || !selection}
              onClick={() => {
                const current = session.current
                if (
                  selection &&
                  current &&
                  !current.writing &&
                  isCurrent(current)
                ) {
                  setRemoval({
                    mapping: selection,
                    session: current,
                    generation: current.generation,
                  })
                }
              }}
            >
              {t('delete')}
            </button>
            <button
              type="button"
              data-action="refresh"
              disabled={controlsDisabled}
              aria-busy={loading}
              onClick={() => {
                const current = session.current
                if (current && !current.writing) void readMappings(current)
              }}
            >
              {t('refresh')}
            </button>
          </div>
          {failed && (
            <p role="alert" className={styles.error}>
              {t('workspacePortFailed')}
            </p>
          )}
          {!target && <p className={styles.hint}>{t('targetNotConnected')}</p>}
          <div
            className={styles.table}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' && event.key !== ' ') return
              const widget = grid.current
              const row = widget?.nodes.find(
                (node) => node.container === event.target
              )
              if (widget && row) {
                event.preventDefault()
                widget.selectSingle(row)
              }
            }}
          >
            <UiDataGrid
              columns={columns.get()}
              data={rows}
              theme={store.theme}
              selectable
              rowHeight={28}
              minHeight={220}
              maxHeight={220}
              onCreate={(widget) => {
                grid.current = widget
              }}
              onSelect={(row) => {
                if (!Array.isArray(row)) {
                  const { local, remote } = row.data
                  setSelection({ local, remote })
                }
              }}
              onDeselect={() => setSelection(null)}
            />
          </div>
          {target && !loading && !failed && !rows.length && (
            <p className={styles.empty}>{t('workspaceNoPorts')}</p>
          )}
        </div>
        <ConfirmDialog
          visible={removal !== null}
          title={t('delete')}
          message={t('workspaceDeletePort', {
            local: removal?.mapping.local ?? '',
            remote: removal?.mapping.remote ?? '',
          })}
          confirmLabel={t('delete')}
          onCancel={() => setRemoval(null)}
          onConfirm={() => {
            if (removal && removal.generation === removal.session.generation) {
              void writeMapping(removal.session, removal.mapping, 'remove')
            }
          }}
        />
      </div>
    </WorkspaceDialog>
  )
})
