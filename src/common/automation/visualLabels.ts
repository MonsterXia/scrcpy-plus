// SPDX-License-Identifier: MIT
import { t } from 'common/util'
import { mapSide, visualVerdict, type VisualRecord } from './visualHistory'

export function visualLabels(row: VisualRecord) {
  const { script, index, revision, platform, width, height, rotation, regions, changed, total, threshold } = row
  const verdict = visualVerdict(row, threshold)!
  return {
    identity: t('visualIdentifiers', { script: script.slice(0, 12), index, revision: revision.slice(0, 12) }),
    conditions: t('visualConditions', { platform: platform === 'ios' ? 'iOS' : platform === 'android' ? 'Android' : 'HarmonyOS',
      width, height, rotation, regions: regions.length }),
    result: t(verdict.passed ? 'visualPass' : 'visualFail', { changed, total, threshold, percent: verdict.percent }),
  }
}

// A location map, not the screenshot or the grayscale canvas. The only
// geometry in the offline document comes from occupied grid positions.
export function visualMap(row: VisualRecord) {
  const cols = Math.min(row.width, mapSide)
  const rows = Math.min(row.height, mapSide)
  const path = row.cells?.map((count, i) => count ? 'M' + (i % cols) + ' ' + Math.floor(i / cols) + 'h1v1h-1Z' : '').join('')
  return { path, viewBox: '0 0 ' + cols + ' ' + rows }
}
