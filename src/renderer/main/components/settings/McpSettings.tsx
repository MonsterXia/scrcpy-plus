// SPDX-License-Identifier: MIT
import { useCallback, useEffect, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import type { McpClient, McpMode, McpPreferences, McpSetup, PhonePlatform } from 'common/automation/mcp'
import { copyText } from 'share/renderer/lib/clipboard'
import Style from './SettingsContent.module.scss'
import Mcp from './McpSettings.module.scss'

type Result = 'saved' | 'saveError' | 'passed' | 'failed' | 'copied' | 'copyError'
function feedback(result: Result, tools: number) {
  switch (result) {
    case 'saved':
      return t('mcpChanged')
    case 'saveError':
      return t('settingsSaveFailed')
    case 'passed':
      return t('mcpTestPassed', { total: tools })
    case 'failed':
      return t('mcpTestFailed')
    case 'copied':
      return t('mcpCopied')
    case 'copyError':
      return t('mcpCopyFailed')
  }
}
function instruction(client: McpClient) {
  switch (client) {
    case 'codex':
      return t('mcpCodexHint')
    case 'claude':
      return t('mcpClaudeHint')
    case 'cursor':
      return t('mcpCursorHint')
    case 'json':
      return t('mcpJsonHint')
  }
}

export default observer(function McpSettings({ active }: { active: boolean }) {
  const [setup, setSetup] = useState<McpSetup>()
  const [busy, setBusy] = useState<'saving' | 'testing' | 'copying'>()
  const [loadFailed, setLoadFailed] = useState(false)
  const [result, setResult] = useState<Result>()
  const revision = useRef(0)
  const loading = useRef(false)

  const refresh = useCallback(async (value?: McpPreferences) => {
    if (loading.current && !value) return
    const id = ++revision.current
    loading.current = true
    if (value) {
      setBusy('saving')
      setResult(undefined)
    }
    try {
      const next = await main.mcpSetup(value)
      if (revision.current !== id) return
      setLoadFailed(false)
      setSetup(next)
      if (value) setResult('saved')
    } catch {
      if (revision.current === id) {
        if (value) setResult('saveError')
        else setLoadFailed(true)
      }
    } finally {
      if (revision.current === id) {
        setBusy(undefined)
        loading.current = false
      }
    }
  }, [])

  useEffect(() => {
    if (!active) return
    setResult(undefined)
    setBusy(undefined)
    void refresh()
    const timer = window.setInterval(() => {
      if (!document.hidden) void refresh()
    }, 8000)
    return () => {
      window.clearInterval(timer)
      revision.current++
      loading.current = false
    }
  }, [active, refresh])

  async function run(action: 'testing' | 'copying') {
    if (!setup || busy) return
    const id = ++revision.current
    loading.current = true
    setResult(undefined)
    setBusy(action)
    const current = () => id === revision.current
    let ok = false
    try {
      if (action === 'testing') {
        const check = await main.testMcp()
        ok = check.ok && check.tools === setup.tools
      } else ok = await copyText(setup.configuration, current)
    } catch {
      ok = false
    }
    if (!current()) return
    setResult(action === 'testing' ? (ok ? 'passed' : 'failed') : ok ? 'copied' : 'copyError')
    setBusy(undefined)
    loading.current = false
    if (action === 'testing') void refresh()
  }

  if (!setup || loadFailed)
    return loadFailed ? (
      <section className={Style.card} data-mcp>
        <h2>{t('mcpTitle')}</h2>
        <p role="alert">{t('mcpLoadFailed')}</p>
        <button type="button" onClick={() => void refresh()}>
          {t('retry')}
        </button>
      </section>
    ) : null

  const p = setup.preferences
  const save = (patch: Partial<McpPreferences>) => void refresh({ ...p, ...patch })
  const platforms: [PhonePlatform, string][] = [
    ['android', t('mcpAndroid')],
    ['harmony', t('mcpHarmony')],
    ['ios', t('mcpIphone')],
  ]
  const permissions: ['input' | 'launch' | 'manage' | 'shell' | 'autoStart', string][] = [
    ['input', t('mcpInput')],
    ['launch', t('mcpLaunch')],
  ]
  if (p.mode === 'full') permissions.push(['manage', t('mcpManage')], ['shell', t('mcpShell')])
  if (setup.packaged) permissions.push(['autoStart', t('mcpAutoStart')])
  const failed = result === 'failed' || result === 'saveError' || result === 'copyError'
  return (
    <section className={Style.card} data-mcp aria-busy={!!busy}>
      <div className={Mcp.title}>
        <h2>{t('mcpTitle')}</h2>
        <span data-ready={setup.ready}>{setup.ready ? t('mcpReady') : t('mcpOffline')}</span>
      </div>
      <p>{t('mcpIntro')}</p>
      <div className={Mcp.options}>
        <label>
          {t('mcpClient')}
          <select
            aria-label={t('mcpClient')}
            value={p.client}
            disabled={!!busy}
            onChange={(e) => save({ client: e.currentTarget.value as McpClient })}
          >
            <option value="codex">{t('mcpCodex')}</option>
            <option value="claude">{t('mcpClaude')}</option>
            <option value="cursor">{t('mcpCursor')}</option>
            <option value="json">{t('mcpJson')}</option>
          </select>
        </label>
        <label>
          {t('mcpMode')}
          <select
            aria-label={t('mcpMode')}
            value={p.mode}
            disabled={!!busy}
            onChange={(e) => save({ mode: e.currentTarget.value as McpMode })}
          >
            <option value="simple">{t('mcpSimple')}</option>
            <option value="automation">{t('mcpAutomation')}</option>
            <option value="full">{t('mcpFull')}</option>
          </select>
        </label>
      </div>
      <p>
        {t(
          p.mode === 'simple'
            ? 'mcpSimpleHint'
            : p.mode === 'automation'
            ? 'mcpAutomationHint'
            : 'mcpFullHint',
          { total: setup.tools },
        )}
      </p>
      <div className={Mcp.actions}>
        <button
          type="button"
          onClick={() => void run('copying')}
          data-action="mcp-copy"
          disabled={!!busy || !setup.available}
          className={Mcp.primary}
        >
          {t('mcpCopy')}
        </button>
        <button
          type="button"
          onClick={() => void run('testing')}
          data-action="mcp-test"
          disabled={!!busy || !setup.available}
        >
          {t(busy === 'testing' ? 'mcpTesting' : 'mcpTest')}
        </button>
      </div>
      {result && (
        <div className={Mcp.feedback} role={failed ? 'alert' : 'status'}>
          {feedback(result, setup.tools)}
        </div>
      )}
      {!setup.available ? (
        <p role="alert">{t('mcpMissing')}</p>
      ) : (
        <>
          <p>{instruction(p.client)}</p>
          {(!setup.packaged || !p.autoStart) && <p>{t('mcpKeepOpen')}</p>}
        </>
      )}
      <div className={Mcp.sections}>
        <details>
          <summary>{t('mcpPermissions')}</summary>
          {p.mode !== 'full' && (
            <fieldset disabled={!!busy}>
              <legend>{t('mcpPlatforms')}</legend>
              <div className={Mcp.platforms}>
                {platforms.map(([key, label]) => {
                  const checked = p.platforms.includes(key)
                  return (
                    <label key={key}>
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={checked && p.platforms.length === 1}
                        onChange={() =>
                          save({
                            platforms: checked
                              ? p.platforms.filter((item) => item !== key)
                              : [...p.platforms, key],
                          })
                        }
                      />
                      {label}
                    </label>
                  )
                })}
              </div>
              {p.platforms.includes('ios') && <p>{t('mcpWda')}</p>}
            </fieldset>
          )}
          <fieldset disabled={!!busy}>
            <legend>{t('mcpAccess')}</legend>
            <p>{t(p.mode !== 'full' ? 'mcpView' : 'mcpFullView')}</p>
            {permissions.map(([key, label]) => (
              <label key={key}>
                <input type="checkbox" checked={p[key]} onChange={() => save({ [key]: !p[key] })} />
                {label}
              </label>
            ))}
          </fieldset>
          <p>{t('mcpPermissionHint')}</p>
        </details>
        {setup.available && (
          <details>
            <summary>{t('mcpPreview')}</summary>
            <pre tabIndex={0} data-mcp-config>
              {setup.configuration}
            </pre>
          </details>
        )}
        <details>
          <summary>{t('mcpActivity')}</summary>
          <p>{t('mcpActivityHint')}</p>
          {!setup.activity.length ? (
            <p>{t('mcpNoActivity')}</p>
          ) : (
            <ol>
              {setup.activity.map(({ time, operation, ok }, index) => (
                <li key={index}>
                  <time>{new Date(time).toLocaleTimeString()}</time>
                  <code>{operation}</code>
                  <span data-ok={ok}>{t(ok ? 'mcpOk' : 'mcpError')}</span>
                </li>
              ))}
            </ol>
          )}
        </details>
      </div>
    </section>
  )
})
