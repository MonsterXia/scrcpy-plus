// SPDX-License-Identifier: MIT
import Logger from '@scrcpy-plus/utilities/Logger'
import { applicationLogTimestamp } from './applicationLogs'
import { isDev } from './util'

const instances = new Set<Logger>()
let threshold: number | string = isDev() ? Logger.level.DEBUG : Logger.level.INFO
const initials: Record<string, string> = { debug: 'D', info: 'I', warn: 'W', error: 'E' }

function namedLogger(name: string) {
  const logger = new Logger(name)
  logger.setLevel(threshold)
  logger.formatter = (type, args) => [applicationLogTimestamp(), initials[type] ?? '?', name + ':', ...args]
  instances.add(logger)
  return logger
}

function setLevel(level: string | number) {
  threshold = level
  for (const logger of instances) logger.setLevel(level)
}

export default Object.assign(namedLogger, { setLevel })
