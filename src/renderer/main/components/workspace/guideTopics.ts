// SPDX-License-Identifier: MIT
import { t } from 'common/util'
import type { GuideKey } from './searchGuides'

export interface GuideTopic {
  key: GuideKey
  title: string
  body: string
  requires?: string
  page: 'overview' | 'settings' | 'devices'
  target?: 'theme' | 'language' | 'hdc' | 'mcp' | 'automation' | 'package' | 'ports' | 'remote'
}

// Translate on lookup so a language change also updates an open guide.
// Read-only instructions cover tools whose pages would initiate a capture.
export function guideTopic(key: GuideKey): GuideTopic {
  switch (key) {
    case 'theme':
      return { key, title: t('guideTheme'), body: t('guideThemeHow'), page: 'settings', target: key }
    case 'language':
      return { key, title: t('guideLanguage'), body: t('guideLanguageHow'), page: 'settings', target: key }
    case 'hdc':
      return { key, title: t('guideHdc'), body: t('guideHdcHow'), page: 'settings', target: key }
    case 'mcp':
      return { key, title: t('guideMcp'), body: t('guideMcpHow'), page: 'settings', target: key }
    case 'ports':
      return { key, title: t('portMapping'), body: t('guidePortsHow'), requires: t('guideHarmony'), page: 'overview' }
    case 'remote':
      return { key, title: t('remoteController'), body: t('guideRemoteHow'), requires: t('guideHarmony'), page: 'overview' }
    case 'automation':
      return { key, title: t('guideAutomation'), body: t('guideAutomationHow'),
        requires: t('guideAutomationNeeds'), page: 'devices', target: key }
    case 'package':
      return { key, title: t('guidePackage'), body: t('guidePackageHow'), page: 'devices', target: key }
    case 'layout':
      return { key, title: t('inspectTitle'), body: t('guideLayoutHow'), requires: t('guideCapture'), page: 'overview' }
    case 'contrast':
      return { key, title: t('contrastTitle'), body: t('guideContrastHow'), requires: t('guideCapture'), page: 'overview' }
    case 'localization':
      return { key, title: t('localCompare'), body: t('guideLocalizationHow'), requires: t('guideCapture'), page: 'overview' }
    case 'entries':
      return { key, title: t('entriesTitle'), body: t('guideEntriesHow'),
        requires: t('guideAutomationNeeds'), page: 'devices', target: 'automation' }
    case 'ocr':
      return { key, title: t('guideOcr'), body: t('guideOcrHow'), requires: t('guideCapture'), page: 'overview' }
    case 'connection':
      return { key, title: t('guideConnection'), body: t('guideConnectionHow'),
        requires: t('guideConnectionNeeds'), page: 'devices' }
    case 'ios':
      return { key, title: t('guideIos'), body: t('guideIosHow'), requires: t('compatRunner'), page: 'overview' }
    case 'recording':
      return { key, title: t('guideRecording'), body: t('guideRecordingHow'),
        requires: t('guideAutomationNeeds'), page: 'devices', target: 'automation' }
    case 'shortcuts':
      return { key, title: t('workspaceShortcuts'), body: t('guideShortcutsHow'), page: 'overview' }
  }
}
