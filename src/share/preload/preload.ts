// SPDX-License-Identifier: MIT
import { webUtils } from 'electron'
import { Titlebar, TitlebarColor } from 'custom-electron-titlebar'
import { colorBgContainer, colorBgContainerDark } from 'common/theme'
import main from './main'

let titlebar: Titlebar | undefined

function setTitle(title: string) {
  document.title = title
  titlebar?.updateTitle(title)
}

function showMirrorHeading(heading: { name: string; detail?: string } | null, inset: number, height: number,
  position: number, count: number, revision: number, layout: string, role?: 'primary' | 'thumbnail', live = true) {
  const label = document.getElementById('merged-mirror-label')
  if (!label) return
  const root = document.documentElement
  const app = document.getElementById('app')
  if (app) app.inert = role === 'thumbnail'
  if (role) label.dataset.role = role
  else delete label.dataset.role
  label.replaceChildren()
  label.hidden = !heading
  label.title = heading ? [heading.name, heading.detail].filter(Boolean).join(' · ') : ''
  if (!heading) {
    delete label.dataset.position
    delete label.dataset.count
    delete label.dataset.revision
    delete label.dataset.layout
    delete label.dataset.live
    label.removeAttribute('tabindex')
    label.removeAttribute('aria-label')
    delete root.dataset.mirrorLabel
    root.style.removeProperty('--mirror-tool-inset')
    root.style.removeProperty('--mirror-header-height')
    return
  }

  label.dataset.position = String(position)
  label.dataset.count = String(count)
  label.dataset.layout = layout
  label.dataset.live = String(live)
  label.dataset.revision = String(revision)
  label.tabIndex = role === 'thumbnail' ? -1 : 0
  const name = document.createElement('span')
  name.textContent = heading.name
  label.append(name)
  if (heading.detail) {
    const detail = document.createElement('small')
    detail.textContent = heading.detail
    label.append(detail)
  }
  root.dataset.mirrorLabel = label.title
  root.style.setProperty('--mirror-header-height', height + 'px')
  root.style.setProperty('--mirror-tool-inset', inset + 'px')
}

main.on('mergedMirrorLabel', showMirrorHeading)
main.on('refreshMenu', () => titlebar?.refreshMenu())

window.addEventListener('DOMContentLoaded', async () => {
  if (await main.isCustomTitlebar()) {
    titlebar = new Titlebar({ containerOverflow: 'hidden' })
    document.body.classList.add('custom-titlebar')
    if (process.platform !== 'darwin' && new URL(window.location.href).searchParams.get('page')) {
      document.body.classList.add('hide-cet-menubar')
    }
  }

  let revision = 0
  async function applyTheme() {
    const current = ++revision
    const dark = await main.getTheme() === 'dark'
    if (current !== revision) return
    document.body.classList.toggle('-theme-with-dark-background', dark)
    if (titlebar) {
      const background = TitlebarColor.fromHex(dark ? colorBgContainerDark : colorBgContainer)
      // 4.4.1 reads the menu color from its options when updateBackground repaints.
      const options = Reflect.get(titlebar, 'currentOptions')
      options.menuBarBackgroundColor = background
      titlebar.updateBackground(background)
    }
  }
  main.on('updateTheme', applyTheme)
  await applyTheme()
}, { once: true })

export default {
  setTitle,
  getPathForFile: (file: File) => webUtils.getPathForFile(file),
}
