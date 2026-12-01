// SPDX-License-Identifier: MIT
// In the retained test tables each row ends with the expected return value.
module.exports = function tableAssertions(subject, expect) {
  function assertion(multiple) {
    return function check(input = subject, { strictEqual = false } = {}) {
      const operation = typeof input === 'function' ? input : subject
      function verify(cases) {
        for (const row of multiple ? cases : [cases]) {
          const actual = operation.apply(null, row.slice(0, -1))
          const expected = row[row.length - 1]
          if (strictEqual) expect(actual).to.equal(expected)
          else expect(actual).to.eql(expected)
        }
      }
      if (typeof input === 'function') return verify
      verify(input)
    }
  }
  return { test: assertion(false), tests: assertion(true) }
}
