// SPDX-License-Identifier: MIT
// RFC 3339 §5.7 and Appendix C: leap years are divisible by four, except
// for century years that are not divisible by 400. Include proleptic year 0000.
const fourYearSteps = Array.from({ length: 24 }, (_, i) => String(4 * (i + 1)).padStart(2, '0')).join('|')
const leapYear = `(?:[0-9]{2}(?:${fourYearSteps})|(?:00|${fourYearSteps})00)`
const month = '(?:0[1-9]|1[0-2])'
const dayThrough28 = '(?:0[1-9]|1[0-9]|2[0-8])'
const commonDate = `[0-9]{4}-(?:${month}-${dayThrough28}|(?:0[13-9]|1[0-2])-(?:29|30)|(?:01|03|05|07|08|10|12)-31)`
const calendar = `(?:${commonDate}|${leapYear}-02-29)`
export const date = new RegExp(`^${calendar}$`)

const minuteClock = '(?:[01][0-9]|2[0-3]):[0-5][0-9]'
const seconds = ':[0-5][0-9]'

function clock(precision, allowMinuteOnly) {
  if (precision === -1) return minuteClock
  if (precision === 0) return minuteClock + seconds
  if (typeof precision === 'number') return `${minuteClock}${seconds}\\.\\d{${precision}}`
  const withFraction = `${seconds}(?:\\.[0-9]+)?`
  return minuteClock + (allowMinuteOnly ? `(?:${withFraction})?` : withFraction)
}

export function time({ precision, seconds }) {
  return new RegExp(`^${clock(precision, !seconds)}$`)
}

export function datetime({ precision, offset, local }) {
  const zone = offset ? `(?:Z|([+-]${minuteClock}))` : 'Z'
  const zoned = clock(precision, false) + zone
  const wallTime = local ? `(?:${zoned}|${clock(precision, true)})` : zoned
  return new RegExp(`^${calendar}T${wallTime}$`)
}
