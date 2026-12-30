import { useEffect, useLayoutEffect, useRef, useState, type PropsWithChildren } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import store from '../../store'
import Style from './SettingsContent.module.scss'
import McpSettings from './McpSettings'
import PhoneNotifications from './PhoneNotifications'

type EditablePreferences = {
  language: string
  theme: string
  hdcPath: string
  killHdcWhenExit: boolean
}

type Feedback = {
  error?: 'settingsSaveFailed' | 'workspaceBrowseFailed' | 'commonErr'
  status?: 'requireReload' | 'workspaceSettingsSaved'
}

function appearanceControls(): {
  name: 'language' | 'theme'
  label: string
  hint?: string
  options: [string, string][]
}[] {
  const system: [string, string] = ['system', t('sysPreference')]
  return [
    {
      name: 'language',
      label: t('language'),
      hint: t('languageInstantHint'),
      options: [
        system,
        ['en-US', t('workspaceEnglish')],
        ['zh-CN', t('workspaceChinese')],
      ],
    },
    {
      name: 'theme',
      label: t('theme'),
      options: [system, ['light', t('light')], ['dark', t('dark')]],
    },
  ]
}

function errorLabel(error: NonNullable<Feedback['error']>) {
  switch (error) {
    case 'settingsSaveFailed':
      return t('settingsSaveFailed')
    case 'workspaceBrowseFailed':
      return t('workspaceBrowseFailed')
    case 'commonErr':
      return t('commonErr')
  }
}

function SettingsSection({ title, children }: PropsWithChildren<{ title: string }>) {
  return (
    <section className={Style.card}>
      <h2>{title}</h2>
      {children}
    </section>
  )
}

export default observer(function SettingsContent() {
  const { settings } = store
  const assistant = store.panel === 'assistant'
  const page = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (page.current) page.current.scrollTop = 0
  }, [assistant])
  const savedPath = settings.hdcPath
  const [draft, setDraft] = useState<string | null>(null)
  const path = draft ?? savedPath
  const pathPicker = useRef<symbol | undefined>(undefined)
  const writes = useRef(new Set<keyof EditablePreferences>())
  const [pending, setPending] = useState<ReadonlySet<keyof EditablePreferences>>(() => new Set())
  const [feedback, setFeedback] = useState<Feedback>({})
  const mounted = useRef(false)

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  useEffect(() => setDraft((edit) => edit === savedPath ? null : edit), [savedPath])

  function showError(error: NonNullable<Feedback['error']>) {
    if (mounted.current) setFeedback((previous) => ({ ...previous, error }))
  }

  async function save<Key extends keyof EditablePreferences>(name: Key, value: EditablePreferences[Key]) {
    const activeWrites = writes.current
    if (activeWrites.has(name)) return
    if (name === 'hdcPath') pathPicker.current = undefined
    activeWrites.add(name)
    setPending(new Set(activeWrites))
    setFeedback({})
    try {
      await settings.set(name, value)
      if (mounted.current) {
        const status = name === 'hdcPath' ? 'requireReload' : 'workspaceSettingsSaved'
        setFeedback((previous) => ({ ...previous, status }))
      }
    } catch {
      showError('settingsSaveFailed')
    } finally {
      activeWrites.delete(name)
      if (mounted.current) setPending(new Set(activeWrites))
    }
  }

  async function browse() {
    if (writes.current.has('hdcPath')) return
    const picker = Symbol()
    pathPicker.current = picker
    try {
      const { canceled, filePaths } = await main.showOpenDialog({ properties: ['openFile'] })
      if (!mounted.current || pathPicker.current !== picker || canceled || filePaths.length === 0) return
      const chosen = filePaths[0]
      setDraft(chosen === settings.hdcPath ? null : chosen)
      await save('hdcPath', chosen)
    } catch {
      if (pathPicker.current === picker) showError('workspaceBrowseFailed')
    }
  }

  async function restart() {
    try {
      await main.relaunch()
    } catch {
      showError('commonErr')
    }
  }

  // The keyed region can move past Appearance without remounting its owner.
  const card = (
    <div key="mcp" data-search-target="mcp" tabIndex={-1} role="region" aria-label={t('mcpTitle')}>
      <McpSettings active={assistant || store.panel === 'settings'} assistant={assistant} />
    </div>
  )
  if (assistant) return (
    <div ref={page} className={Style.page} data-assistant>
      <header className={Style.heading}>
        <h1>{t('workspaceAssistant')}</h1>
        <p>{t('assistantHint')}</p>
      </header>
      {card}
    </div>
  )
  return (
    <div ref={page} className={Style.page} data-settings>
      <header className={Style.heading}>
        <h1>{t('settings')}</h1>
        <p>{t('workspaceSettingsHint')}</p>
      </header>

      {feedback.error && <div role="alert" className={Style.message}>{errorLabel(feedback.error)}</div>}
      {feedback.status && <div role="status" className={Style.message}>{t(feedback.status === 'requireReload' ? 'requireReload' : 'workspaceSettingsSaved')}</div>}

      <SettingsSection title={t('appearance')}>
        {appearanceControls().map(({ name, label, hint, options }) => {
          const title = <strong>{label}</strong>
          return (
            <label className={Style.row} key={name}>
              {hint ? <span>{title}<small>{hint}</small></span> : title}
              <select
                data-search-target={name}
                aria-label={label}
                value={settings[name]}
                disabled={pending.has(name)}
                onChange={(event) => void save(name, event.currentTarget.value)}
              >
                {options.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
          )
        })}
      </SettingsSection>

      {card}

      <SettingsSection title={t('phoneInbox')}>
        {store.panel === 'settings' && <PhoneNotifications />}
      </SettingsSection>

      <SettingsSection title={t('workspaceHdc')}>
        <label className={Style.pathLabel} htmlFor="settings-hdc-path">{t('hdcPath')}</label>
        <p>{t('workspaceHdcPathHint')}</p>
        <form className={Style.path} onSubmit={(event) => {
          event.preventDefault()
          void save('hdcPath', path)
        }}>
          <input
            id="settings-hdc-path"
            data-search-target="hdc"
            value={path}
            spellCheck={false}
            onChange={(event) => {
              pathPicker.current = undefined
              const value = event.currentTarget.value
              setDraft(value === savedPath ? null : value)
            }}
            disabled={pending.has('hdcPath')}
          />
          <button type="button" disabled={pending.has('hdcPath')} onClick={browse}>{t('browse')}</button>
          <button type="submit" disabled={pending.has('hdcPath') || path === savedPath}>{t('save')}</button>
        </form>

        <label className={Style.row}>
          <span>{t('killHdcWhenExit')}</span>
          <input
            type="checkbox"
            checked={settings.killHdcWhenExit}
            disabled={pending.has('killHdcWhenExit')}
            onChange={(event) => void save('killHdcWhenExit', event.currentTarget.checked)}
          />
        </label>
      </SettingsSection>

      <SettingsSection title={t('workspaceUpdates')}>
        <p>{t('workspaceUpdatesMenuHint')}</p>
        <label className={Style.row}>
          <span>
            <strong>{t('betaUpdate')}</strong>
            <small>{t('workspaceBetaHint')}</small>
          </span>
          <input type="checkbox" checked={settings.betaUpdate} disabled />
        </label>
      </SettingsSection>

      <SettingsSection title={t('workspaceProduct')}>
        <div className={Style.row}>
          <span>{t('hdcRestartHint')}</span>
          <button type="button" onClick={restart}>{t('restartApp')}</button>
        </div>
      </SettingsSection>
    </div>
  )
})
