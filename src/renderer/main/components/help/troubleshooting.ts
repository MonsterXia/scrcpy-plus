// SPDX-License-Identifier: MIT
import type { DiagnosticStep, MirrorPlatform } from 'common/types'
import { t } from 'common/util'

// Stable local topics. Only the platform and the diagnostic enums choose the
// instructions. Never interpolate IPC errors, device keys or service output.
export function troubleshooting(platform: MirrorPlatform, { stage, result }: DiagnosticStep) {
  if (result === 'authorized' || result === 'confirmed' || result === 'versionOk' || result === 'listed') return
  if (result === 'ambiguous') return {
    topic: 'identity', checks: [t('guideIdentify'), t('guideRefresh')],
  }
  if (platform === 'android') {
    if (result === 'busy') return {
      topic: 'usb-busy', checks: [t('guideBusy'), t('guideAdbCheck'), t('guideUsbRetry')],
    }
    if (result === 'unauthorized' || result === 'enumerated') return {
      topic: 'android-authorization', checks: [t('guideAndroidUnlock'), t('guideAndroidPrompt'), t('guideUsbRetry')],
    }
    if (stage === 'adb') return {
      topic: 'adb', checks: [t('guideAdbCheck'), t('guideAndroidPrompt'), t('guideRefresh')],
    }
    return {
      topic: 'android-discovery', checks: [t('guideCable'), t('guideAndroidDriver'), t('guideAndroidUnlock')],
    }
  }
  if (platform === 'harmony') {
    switch (stage) {
      case 'hdc':
        return { topic: 'hdc', checks: [t('guideHdcPath'), t('guideHdcServer'), t('guideRefresh')] }
      case 'debug':
        return { topic: 'harmony-authorization', checks: [t('guideHdcServer'), t('guideHdcDebug'), t('guideRefresh')] }
      case 'control':
        return { topic: 'control', checks: [t('guideHdcDebug'), t('guideControl'), t('guideMirrorRetry')] }
      case 'capture':
        return { topic: 'capture', checks: [t('guideControl'),
          t(result === 'jpegFallback' ? 'guideJpeg' : 'guideCapture'), t('guideMirrorRetry')] }
      case 'paint':
        return { topic: 'paint', checks: [t('guideFirstFrame'), t('guideVisible'), t('guideMirrorRetry')] }
      default:
        return { topic: 'harmony-discovery', checks: [t('guideHdcServer'), t('guideRefresh')] }
    }
  }
  switch (stage) {
    case 'trust':
      return { topic: 'trust', checks: [t('guideTrust'), t('guideApple'), t('guideRefresh')] }
    case 'metadata':
      return { topic: 'metadata', checks: [t('guideApple'), t('guideTrust'), t('guideOverview')] }
    case 'install':
    case 'launch':
      return { topic: stage, checks: [t('guideVersion'), t('guideOverview')] }
    case 'developer':
      return { topic: 'developer', checks: [t('guideTrust'), t('guideDeveloper')] }
    case 'wda':
      return { topic: 'wda', checks: [t('guideVersion'), t('guideDeveloper'),
        result === 'wdaInUse' ? t('guideWdaBusy') : t(result === 'wdaOutdated' ? 'guideUpgrade' : 'guideWda')] }
    case 'replay':
      return { topic: 'replay', checks: [t('guideWda'), t('guideReplay'), t('guideScreenshot')] }
    default:
      return { topic: 'iphone-discovery', checks: [t('guideCable'), t('guideApple'), t('guideRefresh')] }
  }
}
