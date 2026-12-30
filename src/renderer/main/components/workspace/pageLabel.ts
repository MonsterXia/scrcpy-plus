// SPDX-License-Identifier: MIT
import { t } from 'common/util'
import { deviceLogsPage, type WorkspacePage } from '../../workspace'

export function pageLabel(page: WorkspacePage, ios: boolean, android: boolean) {
  switch (page) {
    case 'home':
      return t('workspaceHome')
    case 'tools':
      return t('workspaceDeviceTools')
    case 'projects':
      return t('workspaceProjects')
    case 'quality':
      return t('workspaceQuality')
    case 'assistant':
      return t('workspaceAssistant')
    case 'devices':
      return t('plusDevices')
    case 'files':
      return t('deviceFiles')
    case 'shell':
      return ios ? t('iosDeviceFiles') : t('shell')
    case deviceLogsPage:
      if (ios) return t('iosDeviceLogs')
      return android ? t('androidLogcat') : t('deviceLogs')
    case 'settings':
      return t('settings')
    case 'overview':
      return t('overview')
    case 'application':
      return t('application')
    case 'screenshot':
      return t('screenshot')
    case 'process':
      return t('process')
    case 'layout':
      return t('layout')
    case 'webview':
      return t('webview')
  }
}
