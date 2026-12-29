// SPDX-License-Identifier: MIT
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import ToolWindow from 'share/renderer/tool-window/ToolWindow'
import Style from './mirror.module.scss'

const query = new URLSearchParams(location.search)
const zh = query.get('language') === 'zh-CN'
const theme = query.get('theme') === 'dark' ? 'dark' : 'light'
const title = zh ? '模拟投屏' : 'Simulated mirror'
document.documentElement.lang = zh ? 'zh-CN' : 'en-US'
document.title = title + ' · Scrcpy Plus'

// The sandboxed preload attaches its input listeners at DOMContentLoaded.
flushSync(() => createRoot(document.getElementById('app')!).render(
  <ToolWindow className={Style.window} theme={theme}>
    <Dialog size="compact" title={title} closeLabel={zh ? '关闭' : 'Close'} onDismiss={() => window.close()}
      footer={<DialogFooter>
        <button type="button" data-tone="primary" data-mirror-touch="">{zh ? '继续' : 'Continue'}</button>
      </DialogFooter>}>
      <div className={Style.device}>
        <span aria-hidden="true">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
            <rect x="5.5" y="2" width="13" height="20" rx="3" />
            <path d="M10 5h4M11 19h2" strokeLinecap="round" />
          </svg>
        </span>
        <div>
          <strong>{query.get('device')}</strong>
          <small>{query.get('platform')} · 1080 × 2400</small>
        </div>
      </div>
      <label className={Style.field}>
        {zh ? '示例文字' : 'Sample text'}
        <input type="text" autoComplete="off" spellCheck={false}
          placeholder={zh ? '在这里输入文字' : 'Enter sample text'} />
      </label>
    </Dialog>
  </ToolWindow>,
))
