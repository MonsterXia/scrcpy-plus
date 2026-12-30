// SPDX-License-Identifier: MIT
import { autorun } from 'mobx'
import { lazy, type ComponentType } from 'react'
import { createRoot } from 'react-dom/client'
import getUrlParam from '@scrcpy-plus/utilities/getUrlParam'
import { t } from 'common/util'
import log from 'share/common/log'
import 'share/renderer/main'
import { startVideoSession } from 'share/renderer/video/store'
import { initLanguage } from './lib/language'
import { installMergedPanes } from './lib/mergedPanes'
import './window-controls.css'
import 'share/renderer/widgets.scss'
import './widgets.scss'
import 'share/renderer/main.scss'
import './main.scss'
import './icon.css'

interface WindowPage {
  load: () => Promise<{ default: ComponentType }>
  title: () => string
}

const workspace: WindowPage = {
  load: () => import('./main/App.js'),
  title: () => PRODUCT_NAME,
}

const pages = new Map<string, WindowPage>([
  ['about', {
    load: () => import('share/renderer/about/App.js'),
    title: () => t('aboutApp'),
  }],
  ['native-mirror', {
    load: () => import('./native-mirror/App.js'),
    title: () => '',
  }],
  ['process', {
    load: () => import('share/renderer/process/App.js'),
    title: () => t('processManager'),
  }],
  ['screencast', {
    load: () => import('./screencast/App.js'),
    title: () => t('screencast'),
  }],
  ['terminal', {
    load: () => import('share/renderer/terminal/App.js'),
    title: () => t('applicationLogs'),
  }],
  ['update', {
    load: () => import('./update/App.js'),
    title: () => t('softwareUpdate'),
  }],
  ['video', {
    load: () => import('share/renderer/video/App.js'),
    title: () => '',
  }],
])

async function openWindowPage() {
  const logger = log('renderer')
  logger.info('start')
  const name = getUrlParam('page')
  if (name === 'video') startVideoSession()
  await initLanguage()

  logger.info('render app')
  const page = pages.get(name ?? '') ?? workspace
  const mount = document.getElementById('app')
  if (!mount) throw new Error('Renderer mount element #app is missing')
  if (name === 'update') document.body.classList.add('update-window')
  if (name === 'native-mirror' || name === 'screencast') {
    installMergedPanes()
    const button = document.createElement('button')
    button.id = 'merged-tap-primary'
    button.type = 'button'
    button.textContent = '⇄'
    autorun(() => {
      button.title = t('tapChoosePrimary')
      button.setAttribute('aria-label', button.title)
    })
    button.addEventListener('click', () => void main.chooseTapPrimary())
    document.body.append(button)
    const stop = document.createElement('button')
    stop.id = 'merged-video-stop'
    stop.type = 'button'
    stop.hidden = true
    autorun(() => { stop.textContent = t('mergedVideoStop') })
    stop.addEventListener('click', () => void main.stopMergedVideo())
    main.on('mergedVideoActive', (active: boolean) => { stop.hidden = !active })
    const camera = document.createElement('button')
    camera.id = 'virtual-camera-stop'
    camera.type = 'button'
    camera.hidden = true
    autorun(() => { camera.textContent = t('cameraSharingStop') })
    camera.addEventListener('click', () => void main.stopVirtualCamera())
    main.on('virtualCameraActive', (active: boolean) => { camera.hidden = !active })
    const position = () => (document.fullscreenElement ?? document.body).append(stop, camera)
    document.addEventListener('fullscreenchange', position)
    position()
  }
  autorun(() => preload.setTitle(page.title()))
  const Page = lazy(page.load)
  createRoot(mount).render(<Page />)
}

void openWindowPage()
