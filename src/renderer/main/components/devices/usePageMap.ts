// SPDX-License-Identifier: MIT
import { useLayoutEffect, useRef, useState } from 'react'
import type { ITarget } from 'common/types'
import type { Workflow } from 'common/automation/workflow'
import type { PageGrant, PageTrace } from 'common/automation/pageMap'
import { pageConnection } from 'common/automation/pageMap'
import { addTrace, traceCount, traceLimit, type PageGraph } from './pageGraph'

export type Choice = { source: PageTrace['source']; grant: PageGrant }

export function usePageMap(active: boolean, script: Workflow, devices: string[], targets: ITarget[]) {
  const [graphs, setGraphs] = useState<PageGraph[]>([])
  const [open, show] = useState(false)
  const [pending, setPending] = useState<(Choice & { script: Workflow })>()
  const receiving = useRef<Choice | undefined>(undefined)
  const selected = pending?.script === script && devices.includes(pending.grant.device) &&
    pageConnection(targets, pending.grant.device) === pending.grant.connection &&
    (pending.source !== 'recording' || devices.length === 1) ? pending : undefined

  function clear() {
    receiving.current = undefined
    setGraphs([])
    setPending(undefined)
  }
  useLayoutEffect(() => {
    if (!active) {
      clear()
      show(false)
    } else if (pending && !selected) setPending(undefined)
  }, [active, pending, selected])
  useLayoutEffect(() => () => { receiving.current = undefined }, [])

  function arm(choice?: Choice) {
    setPending(choice && { ...choice, script })
    show(false)
  }
  function take(source: Choice['source'], participants: string[]) {
    setPending(undefined)
    receiving.current = undefined
    if (!active || source !== selected?.source || !participants.includes(selected.grant.device) ||
        traceCount(graphs) >= traceLimit) return
    const { grant } = selected
    receiving.current = { source, grant }
    return grant
  }
  function accept(trace?: PageTrace) {
    const ticket = receiving.current
    receiving.current = undefined
    if (!ticket || !trace || trace.source !== ticket.source ||
        trace.app !== ticket.grant.app || trace.platform !== ticket.grant.platform) return
    setGraphs(previous => addTrace(previous, trace))
  }

  return {
    open, show, graphs, setGraphs, clear, selected, arm, take, accept,
    recording: () => receiving.current?.source === 'recording',
  }
}
