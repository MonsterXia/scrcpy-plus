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
      return { key, title: t('searchGuideTheme'), body: t('searchGuideThemeHow'), page: 'settings', target: key }
    case 'language':
      return { key, title: t('searchGuideLanguage'), body: t('searchGuideLanguageHow'), page: 'settings', target: key }
    case 'hdc':
      return { key, title: t('searchGuideHdc'), body: t('searchGuideHdcHow'), page: 'settings', target: key }
    case 'mcp':
      return { key, title: t('searchGuideMcp'), body: t('searchGuideMcpHow'), page: 'settings', target: key }
    case 'ports':
      return { key, title: t('portMapping'), body: t('searchGuidePortsHow'), requires: t('searchGuideHarmony'), page: 'overview' }
    case 'remote':
      return { key, title: t('remoteController'), body: t('searchGuideRemoteHow'), requires: t('searchGuideHarmony'), page: 'overview' }
    case 'automation':
      return { key, title: t('searchGuideAutomation'), body: t('searchGuideAutomationHow'),
        requires: t('searchGuideAutomationNeeds'), page: 'devices', target: key }
    case 'package':
      return { key, title: t('searchGuidePackage'), body: t('searchGuidePackageHow'), page: 'devices', target: key }
    case 'layout':
      return { key, title: t('inspectTitle'), body: t('searchGuideLayoutHow'), requires: t('searchGuideCapture'), page: 'overview' }
    case 'contrast':
      return { key, title: t('contrastTitle'), body: t('searchGuideContrastHow'), requires: t('searchGuideCapture'), page: 'overview' }
    case 'localization':
      return { key, title: t('localCompare'), body: t('searchGuideLocalizationHow'), requires: t('searchGuideCapture'), page: 'overview' }
    case 'entries':
      return { key, title: t('entriesTitle'), body: t('searchGuideEntriesHow'),
        requires: t('searchGuideAutomationNeeds'), page: 'devices', target: 'automation' }
    case 'ocr':
      return { key, title: t('searchGuideOcr'), body: t('searchGuideOcrHow'), requires: t('searchGuideCapture'), page: 'overview' }
    case 'connection':
      return { key, title: t('searchGuideConnection'), body: t('searchGuideConnectionHow'),
        requires: t('searchGuideConnectionNeeds'), page: 'devices' }
    case 'ios':
      return { key, title: t('searchGuideIos'), body: t('searchGuideIosHow'), requires: t('compatRunner'), page: 'overview' }
    case 'recording':
      return { key, title: t('searchGuideRecording'), body: t('searchGuideRecordingHow'),
        requires: t('searchGuideAutomationNeeds'), page: 'devices', target: 'automation' }
    case 'shortcuts':
      return { key, title: t('workspaceShortcuts'), body: t('searchGuideShortcutsHow'), page: 'overview' }
  }
}
