// SPDX-License-Identifier: MIT
import { t } from 'common/util'
import type { CriticalRegion } from './checkpointBaseline'
import { mapSide, pixelPercent, visualVerdict, type PixelCounts, type VisualCounts, type VisualRecord } from './visualHistory'

function measure(counts: PixelCounts, threshold: string, filtered: boolean) {
  const verdict = visualVerdict(counts, threshold)
  const { changed, total, rawChanged } = counts
  const raw = filtered && total && rawChanged !== undefined ?
    t('visualRaw', { changed: rawChanged, total, percent: pixelPercent(rawChanged, total) }) : ''
  const result = verdict ? t(verdict.passed ? 'visualPass' : 'visualFail', { changed, total, threshold, percent: verdict.percent })
    : t(total ? 'visualInvalidLimit' : 'visualAllIgnored')
  return {
    status: !verdict ? 'unavailable' : verdict.passed ? 'pass' : 'fail',
    raw,
    text: filtered && verdict ? t('visualEffective', { result }) : result,
  }
}

export function visualSummary(counts: VisualCounts, threshold: string, critical: CriticalRegion[] = [],
  showNames = true, showLocations = true) {
  const tolerance = counts.tolerance
  const filtered = !!tolerance && (tolerance.red > 0 || tolerance.green > 0 || tolerance.blue > 0)
  const global = measure(counts, threshold, filtered)
  const local = critical.map(({ name, x, y, width, height, threshold }, i) => {
    const result = measure(counts.local![i], threshold, filtered)
    const label = showNames ? name : t('regionName', { number: i + 1 })
    const location = showLocations ? t('regionPosition', { x, y, width, height }) : ''
    return { status: result.status, text: [label, location, result.raw, result.text].filter(Boolean).join(' · ') }
  })
  const statuses = [global, ...local].map(entry => entry.status)
  const status = statuses.includes('fail') ? 'fail' : statuses.includes('unavailable') ? 'unavailable' : 'pass'
  return {
    global, local, status, complete: !statuses.includes('unavailable'),
    colors: filtered ? t('visualColorSettings', { ...tolerance }) : t('visualExact'),
    result: !local.length ? global.text : t(status === 'pass' ? 'visualOverallPass' :
      status === 'fail' ? 'visualOverallFail' : 'visualOverallUnknown'),
  }
}

export function visualLabels(row: VisualRecord, showNames = true, showLocations = true) {
  const { script, index, revision, platform, width, height, rotation, regions } = row
  return {
    identity: t('visualIdentifiers', { script: script.slice(0, 12), index, revision: revision.slice(0, 12) }),
    conditions: t('visualConditions', { platform: platform === 'ios' ? 'iOS' : platform === 'android' ? 'Android' : 'HarmonyOS',
      width, height, rotation, regions: regions.length }),
    ...visualSummary(row, row.threshold, row.critical, showNames, showLocations),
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
