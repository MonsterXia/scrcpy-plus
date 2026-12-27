// SPDX-License-Identifier: MIT
import { useState } from 'react'
import { observer } from 'mobx-react-lite'
import type LogViewer from '@scrcpy-plus/ui-log-viewer'
import dateFormat from '@scrcpy-plus/utilities/dateFormat'
import { t } from 'common/util'
import { parseLogExceptions } from 'common/logExceptions'
import Style from './DeviceLogs.module.scss'

export function readExceptions(log: LogViewer) {
  const rows = log.snapshot('all')
  return parseLogExceptions(rows).map(trace => ({
    ...trace,
    id: log.historyStart + trace.indices[0],
  }))
}

interface Props {
  traces: ReturnType<typeof readExceptions>
  reveal: (id: number) => void
}

export default observer(function LogExceptions({ traces, reveal }: Props) {
  const [limit, setLimit] = useState(50)
  if (!traces.length) return <div className={Style.empty}>{t('deviceLogNoExceptions')}</div>
  return <div className={Style.exceptions}>
    <p>{t('deviceLogExceptionHint')}</p>
    <ol>
      {traces.slice(0, limit).map(({ id, time, processLabel, processName, kind, summary, lines }, i) =>
        <li key={id + '-' + i} data-exception-kind={kind}>
          <details>
            <summary>
              <strong>{t(kind === 'crash' ? 'deviceLogCrash' : kind === 'stack' ? 'deviceLogStack' : 'deviceLogPartial')}</strong>
              {' '}{dateFormat(new Date(time), 'mm-dd HH:MM:ss.l')} · {processLabel}
              {processName && processLabel !== processName && ' · ' + processName}
              <div>{summary}</div>
            </summary>
            <pre>{lines.join('\n')}</pre>
          </details>
          <button type="button" onClick={() => reveal(id)}>{t('deviceLogShowSource')}</button>
        </li>
      )}
    </ol>
    {traces.length > limit && <button type="button" onClick={() => setLimit(n => n + 50)}>{t('deviceLogMoreExceptions')}</button>}
  </div>
})
