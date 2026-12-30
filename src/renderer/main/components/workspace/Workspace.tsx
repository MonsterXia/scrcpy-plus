import { useEffect, useState, type PropsWithChildren, type ReactNode } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import type { ITarget } from 'common/types'
import type { HomeProject } from 'common/automation/desktopWorkflow'
import Home from '../home/Home'
import Quality from '../quality/Quality'
import { QualityPublisher, type QualityRun } from '../quality/runSummary'
import { rememberDevice } from '../home/recents'
import Panel from './Panel'
import { notify } from 'share/renderer/lib/util'
import store from '../../store'
import { hasIosTools, isToolPage, navigationGroups, toolIcons, type HomeShortcut, type WorkspacePage } from '../../workspace'
import DeviceTools, { deviceToolRestriction } from './DeviceTools'
import brandLight from '../../../assets/icon.png'
import brandDark from '../../../assets/icon-dark.png'
import StartMirrorIcon from './StartMirrorIcon'
import MultiMirrorIcon from './MultiMirrorIcon'
import ScrollCapture from '../screenshot/ScrollCapture'
import WorkspaceSearch from './WorkspaceSearch'
import WorkspaceShortcuts from './WorkspaceShortcuts'
import { pageLabel } from './pageLabel'
import { ApplicationJump, connectionKey, type AppDestination } from '../application/appSearch'
import useMainFeedback from './useMainFeedback'
import Style from './Workspace.module.scss'

function groupLabel(id: (typeof navigationGroups)[number]['id']) {
  return t(id === 'devices' ? 'workspaceDevices' : 'workspaceDebugging')
}

function StartMirroring({ ready, device }: { ready: boolean; device: ITarget | null }) {
  async function open() {
    if (!device) return
    try {
      await main.showScreencast(device.key)
      rememberDevice(device, store.targets, true)
    } catch {
      notify(t('commonErr'), { icon: 'error' })
    }
  }

  return (
    <button
      className={Style.secondaryButton}
      type="button"
      data-action="screencast"
      disabled={!ready || !device}
      title={device ? t('screencast') : t('targetNotConnected')}
      onClick={open}
    >
      <StartMirrorIcon />
      {t('workspaceStartMirroring')}
    </button>
  )
}

export default observer(function Workspace({
  children,
  feedback,
  onOpenSettings,
  onProject,
  onShortcut,
}: PropsWithChildren<{
  feedback?: ReactNode
  onOpenSettings: () => void
  onProject: (project: HomeProject) => void
  onShortcut: (shortcut: HomeShortcut) => void
}>) {
  const { theme, panel, overviewTarget, toolDevice, ready } = store
  const sharedPanel = panel === 'projects' ? 'panel-projects' : 'panel-devices'
  const settingsPanel = panel === 'assistant' ? 'panel-assistant' : 'panel-settings'
  useMainFeedback(theme)
  const [jump, setJump] = useState<AppDestination>()
  const [run, setRun] = useState<QualityRun>()
  const [expanded, setExpanded] = useState(true)
  useEffect(() => {
    if (isToolPage(panel) || panel === 'overview') setExpanded(true)
  }, [panel])
  useEffect(() => {
    if (jump && (panel !== 'application' || !overviewTarget || jump.connection !== connectionKey(overviewTarget))) {
      setJump(undefined)
    }
  }, [panel, overviewTarget, jump])

  const ios = overviewTarget?.platform === 'ios' ? overviewTarget : null
  const needsTrust = ios !== null && !hasIosTools(ios)
  // On the hub, shortcuts and cards must agree on the selected device.
  const restricted = panel === 'tools' ? deviceToolRestriction(overviewTarget) : needsTrust ? t('iosToolsTrust') : undefined
  const mirrorDevice = needsTrust ? null : ios ?? toolDevice
  const visiblePage = ios && panel === 'files' ? 'shell' : panel
  const group = navigationGroups.find(({ pages }) => pages.some((page) => page === visiblePage))
  const label = (page: WorkspacePage) => pageLabel(page, !!ios, toolDevice?.platform === 'android')
  function openTool(page: WorkspacePage) {
    if (overviewTarget && !store.overviewTargetIsFallback) rememberDevice(overviewTarget, store.targets)
    store.selectPanel(page)
  }

  return (
    <div className={Style.workspace} data-theme={theme} data-workspace>
      <aside className={Style.sidebar}>
        <div className={Style.brand}>
          <img className={Style.brandMark} src={theme === 'dark' ? brandDark : brandLight} alt="" />
          <span className={Style.brandName}>{t('workspaceProduct')}</span>
        </div>
        <button
          type="button"
          className={Style.multiMirror}
          data-navigation="devices"
          aria-current={panel === 'devices' ? 'page' : undefined}
          aria-controls={sharedPanel}
          aria-label={t('plusDevices')}
          title={t('plusDevices')}
          onClick={() => store.selectPanel('devices')}
        >
          <span className={Style.multiMirrorIcon}><MultiMirrorIcon /></span>
          <span className={Style.multiMirrorCopy}>
            <strong>{t('plusDevices')}</strong>
            <small>{t('plusPlatforms')}</small>
          </span>
        </button>

        <nav className={Style.navigation} aria-label={t('workspaceNavigation')}>
          <button type="button" className={Style.navItem} data-navigation="home"
            aria-current={panel === 'home' ? 'page' : undefined} aria-controls="panel-home"
            aria-label={label('home')} title={label('home')} onClick={() => store.selectPanel('home')}>
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none"
              stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
              <path d="M3 10 12 3l9 7v11h-6v-7H9v7H3z" />
            </svg>
            <span className={Style.navLabel}>{label('home')}</span>
          </button>
          <button type="button" className={Style.navItem} data-navigation="projects"
            aria-current={panel === 'projects' ? 'page' : undefined} aria-controls={sharedPanel}
            aria-label={label('projects')} title={label('projects')} onClick={() => store.selectPanel('projects')}>
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none"
              stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <rect x="4" y="4" width="16" height="17" rx="2" />
              <rect x="8" y="2" width="8" height="5" rx="1" fill="var(--workspace-bg)" />
              <path d="m8 14 3 3 5-6" />
            </svg>
            <span className={Style.navLabel}>{label('projects')}</span>
          </button>
          <button type="button" className={Style.navItem} data-navigation="quality"
            aria-current={panel === 'quality' ? 'page' : undefined} aria-controls="panel-quality"
            aria-label={label('quality')} title={label('quality')} onClick={() => store.selectPanel('quality')}>
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none"
              stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 3v18h18M8 16v-4m5 4V5m5 11V8" />
            </svg>
            <span className={Style.navLabel}>{label('quality')}</span>
          </button>
          <button type="button" className={Style.navItem} data-navigation="assistant"
            aria-current={panel === 'assistant' ? 'page' : undefined} aria-controls={settingsPanel}
            aria-label={label('assistant')} title={label('assistant')} onClick={() => store.selectPanel('assistant')}>
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none"
              stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 3v3M2 12v3m20-3v3M9 12v2m6-2v2" />
              <rect x="5" y="6" width="14" height="14" rx="4" />
            </svg>
            <span className={Style.navLabel}>{label('assistant')}</span>
          </button>
          <div className={Style.toolEntry} data-active={!!group}>
            <button type="button" className={Style.navItem} data-navigation="tools"
              aria-current={panel === 'tools' ? 'page' : undefined} aria-controls="panel-tools"
              aria-label={label('tools')} title={label('tools')} onClick={() => store.selectPanel('tools')}>
              <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none"
                stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="6" width="18" height="14" rx="2" />
                <path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M3 12h18M8 11v3m8-3v3" />
              </svg>
              <span className={Style.navLabel}>{label('tools')}</span>
            </button>
            <button type="button" className={Style.toggle} data-action="toggle-tools"
              aria-expanded={expanded} aria-controls="device-tool-links"
              title={t('toolsToggle')} aria-label={t('toolsToggle')} onClick={() => setExpanded(!expanded)}>
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.6" />
              </svg>
            </button>
          </div>
          <div id="device-tool-links" className={Style.toolLinks} hidden={!expanded}>
            {navigationGroups.map(({ id, pages }) => (
              <div className={Style.group} key={id}>
                {pages.filter(page => !ios || page !== 'files').map((page) => {
                  const title = label(page)
                  const disabled = !!restricted && page !== 'overview'
                  const icon = ios && page === 'shell' ? 'file' : toolIcons[page]
                  return (
                    <button
                      key={page}
                      type="button"
                      className={Style.navItem}
                      data-navigation={page}
                      aria-current={visiblePage === page ? 'page' : undefined}
                      aria-controls={`panel-${page}`}
                      aria-label={title}
                      title={disabled ? restricted : title}
                      disabled={disabled}
                      onClick={() => openTool(page)}
                    >
                      <span className={`icon-${icon}`} aria-hidden="true" />
                      <span className={Style.navLabel}>{title}</span>
                    </button>
                  )
                })}
              </div>
            ))}
          </div>
        </nav>

        <div className={Style.sidebarFooter}>
          <button
            type="button"
            className={Style.navItem}
            data-action="settings"
            aria-current={panel === 'settings' ? 'page' : undefined}
            aria-controls={settingsPanel}
            aria-label={t('settings')}
            title={t('settings')}
            onClick={onOpenSettings}
          >
            <span className="icon-setting" aria-hidden="true" />
            <span className={Style.navLabel}>{t('settings')}</span>
          </button>
        </div>
      </aside>

      <main className={Style.main}>
        <header className={Style.topbar}>
          <div className={Style.breadcrumb}>
            <span>{group ? groupLabel(group.id) : t('workspaceProduct')}</span>
            <span aria-hidden="true">/</span>
            <span className={Style.currentPage}>{label(visiblePage)}</span>
          </div>
          <WorkspaceSearch onJump={setJump} />
          <div className={Style.actions}>
            <WorkspaceShortcuts />
            <ScrollCapture active={panel === 'screenshot'} className={Style.secondaryButton}
              device={ready && !store.iosToolsInterrupted ? mirrorDevice : null} />
            {isToolPage(panel) && <StartMirroring ready={ready} device={mirrorDevice} />}
          </div>
        </header>
        <div>{feedback}</div>
        <div className={Style.content}>
          <ApplicationJump.Provider value={panel === 'application' ? jump : undefined}>
            <Panel id="home" active={panel === 'home'}>
              {panel === 'home' && <Home onProject={onProject} onApp={setJump} onShortcut={onShortcut} />}
            </Panel>
            <Panel id="tools" active={panel === 'tools'}>
              {panel === 'tools' && <DeviceTools open={openTool} />}
            </Panel>
            <Panel id="quality" active={panel === 'quality'}>
              {panel === 'quality' && <Quality run={run} onShortcut={onShortcut} />}
            </Panel>
            <QualityPublisher.Provider value={setRun}>{children}</QualityPublisher.Provider>
          </ApplicationJump.Provider>
        </div>
      </main>
    </div>
  )
})
