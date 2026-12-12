// SPDX-License-Identifier: MIT
import { readPorts, portAcknowledgement } from 'hdckit/dist/hdc/portMapping'
import type { DeviceClient } from './serverPort'
import type { DeviceOperationContext } from '../../../common/automation/deviceContext'
import type { DevicePortMapping } from '../../../common/types'
import { handleEvent } from 'share/main/lib/util'
import type { bindHdcRoute } from './base'

type Direction = 'Forward' | 'Reverse'

let desktopClient: DeviceClient

function request(key: string, context: DeviceOperationContext, args: string[]) {
  if (context.deviceKey !== key || typeof context.host !== 'function') throw Error('Device context mismatch')
  return context.host(args)
}

async function inventory(key: string, direction: Direction, context?: DeviceOperationContext): Promise<DevicePortMapping[]> {
  if (!context) {
    const target = desktopClient.getTarget(key)
    const rows = await (direction === 'Forward' ? target.listForwards() : target.listReverses())
    return rows.map(({ local, remote }) => ({ local, remote }))
  }
  const listing = await request(key, context, ['fport', 'ls'])
  return readPorts(listing, direction === 'Reverse')
    .filter(row => row.target === key)
    .map(({ local, remote }) => ({ local, remote }))
}

export function listForwards(key: string, context?: DeviceOperationContext) {
  return inventory(key, 'Forward', context)
}

export function listReverses(key: string, context?: DeviceOperationContext) {
  return inventory(key, 'Reverse', context)
}

type Mutation = 'forward' | 'reverse' | 'removeForward' | 'removeReverse'

async function change(action: Mutation, key: string, source: string, destination: string, context?: DeviceOperationContext) {
  if (!context) {
    await desktopClient.getTarget(key)[action](source, destination)
    return
  }
  const remove = action === 'removeForward' || action === 'removeReverse'
  const operation = remove ? 'fport rm' : action === 'forward' ? 'fport' : 'rport'
  const response = await request(key, context, [...operation.split(' '), source, destination])
  if (!portAcknowledgement(response, operation, source, destination).accepted) {
    throw Error('Port operation success was not confirmed')
  }
}

export function forward(key: string, local: string, remote: string, context?: DeviceOperationContext) {
  return change('forward', key, local, remote, context)
}

export function reverse(key: string, remote: string, local: string, context?: DeviceOperationContext) {
  return change('reverse', key, remote, local, context)
}

export function removeForward(key: string, local: string, remote: string, context?: DeviceOperationContext) {
  return change('removeForward', key, local, remote, context)
}

export function removeReverse(key: string, remote: string, local: string, context?: DeviceOperationContext) {
  return change('removeReverse', key, remote, local, context)
}

export function init(client: DeviceClient, bindRoute: typeof bindHdcRoute) {
  desktopClient = client
  for (const [channel, list] of Object.entries({ listForwards, listReverses })) {
    handleEvent(channel, async (key: string, generation?: number) => {
      const route = generation === undefined ? undefined : bindRoute(key, generation)
      const rows = await list(key)
      route?.assertCurrent()
      return rows
    })
  }
  const mutations: Mutation[] = ['forward', 'reverse', 'removeForward', 'removeReverse']
  for (const channel of mutations) {
    handleEvent(channel, async (key: string, source: string, destination: string, generation?: number) => {
      if (generation === undefined) return change(channel, key, source, destination)
      const route = bindRoute(key, generation)
      await desktopClient.getTarget(key)[channel](source, destination, route.assertCurrent)
      route.assertCurrent()
    })
  }
}
