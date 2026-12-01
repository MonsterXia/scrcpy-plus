import contain from 'licia/contain'
import map from 'licia/map'

export { getLastPid } from './serverPid'
export { readTargets } from './targetList'

export function readPorts(result: string, reverse = false) {
  if (contain(result, 'Empty')) {
    return []
  }

  const lines = result.split('\n').filter((line) => {
    return line && contain(line, !reverse ? 'Forward' : 'Reverse')
  })

  return map(lines, (line) => {
    const parts = line.split(/\s+/)

    if (reverse) {
      return {
        target: parts[0],
        local: parts[2],
        remote: parts[1],
      }
    }

    return {
      target: parts[0],
      local: parts[1],
      remote: parts[2],
    }
  })
}
