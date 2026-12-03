const assert = require('node:assert/strict')
const { test } = require('node:test')

test('standalone calendar preserves Zod date validation across the four-digit year range', async () => {
  const { date } = await import('../src/mcp/iso-formats.mjs')
  const { regexes } = await import('zod/v4/core')
  const compare = value => assert.equal(date.test(value), regexes.date.test(value), value)
  for (let year = 0; year < 10000; year++) compare(String(year).padStart(4, '0') + '-02-29')
  for (const year of ['0000', '0400', '1000', '1900', '2000', '2023', '2024', '2100']) {
    for (let month = 0; month <= 13; month++) {
      for (let day = 0; day <= 32; day++) {
        compare([year, String(month).padStart(2, '0'), String(day).padStart(2, '0')].join('-'))
      }
    }
  }
  for (const value of ['1-01-01', '10000-01-01', '2024-1-12', '2000-01-01\n', '２０００-01-01']) compare(value)
})

test('time and datetime preserve precision, wall time and numeric offset combinations', async () => {
  const candidate = await import('../src/mcp/iso-formats.mjs')
  const { regexes } = await import('zod/v4/core')
  const clocks = ['00:00', '23:59:59', '24:00:00', '23:60:00', '01:02:60', '01:02:03.',
    '01:02:03.1', '01:02:03.123', '01:02:03.123456', '01:02:03.123456789']
  const zones = ['', 'Z', '+00:00', '-23:59', '+24:00', '+00:60', '+0:00', 'z', '+2359']
  for (const precision of [null, undefined, -1, 0, 1, 3, 6, 9]) {
    for (const value of clocks) {
      for (const seconds of [undefined, false, true]) {
        const options = { precision, seconds }
        assert.equal(candidate.time(options).test(value), regexes.time(options).test(value), value)
      }
    }
    for (const local of [false, true]) {
      for (const offset of [false, true]) {
        const options = { precision, local, offset }
        const current = candidate.datetime(options)
        const previous = regexes.datetime(options)
        for (const clock of clocks) {
          for (const zone of zones) {
            const value = '2024-02-29T' + clock + zone
            assert.deepEqual(current.exec(value), previous.exec(value), JSON.stringify({ value, options }))
          }
        }
      }
    }
  }
})
