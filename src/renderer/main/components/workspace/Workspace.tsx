import { useEffect, useState, type PropsWithChildren, type ReactNode } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import type { ITarget } from 'common/types'
import type { HomeProject } from 'common/automation/desktopWorkflow'
import Home from '../home/Home'
import { rememberDevice } from '../home/recents'
import Panel from './Panel'
import { notify } from 'share/renderer/lib/util'
import store from '../../store'
import { deviceLogsPage, hasIosTools, isToolPage, navigationGroups, type HomeShortcut, type WorkspacePage } from '../../workspace'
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

const icons = {
  overview: 'phone',
  application: 'grid',
  files: 'file',
  screenshot: 'camera',
  shell: 'terminal',
  [deviceLogsPage]: 'list',
  process: 'processor',
  layout: 'debug',
  webview: 'browser',
} as const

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
  useMainFeedback(theme)
  const [jump, setJump] = useState<AppDestination>()
  useEffect(() => {
    if (jump && (panel !== 'application' || !overviewTarget || jump.connection !== connectionKey(overviewTarget))) {
      setJump(undefined)
    }
  }, [panel, overviewTarget, jump])

  const ios = overviewTarget?.platform === 'ios' ? overviewTarget : null
  const needsTrust = ios !== null && !hasIosTools(ios)
  const mirrorDevice = needsTrust ? null : ios ?? toolDevice
  const visiblePage = ios && panel === 'files' ? 'shell' : panel
  const group = navigationGroups.find(({ pages }) => pages.some((page) => page === visiblePage))
  const label = (page: WorkspacePage) => pageLabel(page, !!ios, toolDevice?.platform === 'android')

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
          aria-controls="panel-devices"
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
          {navigationGroups.map(({ id, pages }) => (
            <div className={Style.group} key={id}>
              <div className={Style.groupTitle}>{groupLabel(id)}</div>
              {pages.filter(page => !ios || page !== 'files').map((page) => {
                const title = label(page)
                const disabled = needsTrust && page !== 'overview'
                const icon = ios && page === 'shell' ? 'file' : icons[page]
                return (
                  <button
                    key={page}
                    type="button"
                    className={Style.navItem}
                    data-navigation={page}
                    aria-current={visiblePage === page ? 'page' : undefined}
                    aria-controls={`panel-${page}`}
                    aria-label={title}
                    title={disabled ? t('iosToolsTrust') : title}
                    disabled={disabled}
                    onClick={() => {
                      if (overviewTarget && !store.overviewTargetIsFallback) rememberDevice(overviewTarget, store.targets)
                      store.selectPanel(page)
                    }}
                  >
                    <span className={`icon-${icon}`} aria-hidden="true" />
                    <span className={Style.navLabel}>{title}</span>
                  </button>
                )
              })}
            </div>
          ))}
        </nav>

        <div className={Style.sidebarFooter}>
          <button
            type="button"
            className={Style.navItem}
            data-action="settings"
            aria-current={panel === 'settings' ? 'page' : undefined}
            aria-controls="panel-settings"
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
            {children}
          </ApplicationJump.Provider>
        </div>
      </main>
    </div>
  )
})
