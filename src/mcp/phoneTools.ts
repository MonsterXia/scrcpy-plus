// SPDX-License-Identifier: MIT
import descriptions from '../common/automation/descriptions.json'
import type { OperationSchema, ParameterSchema } from '../common/automation/protocol'
import { invalid, validateParameters } from '../common/automation/protocol'

const device: ParameterSchema = { type: 'string', minLength: 1, maxLength: 1024 }
const pixel: ParameterSchema = { type: 'integer', minimum: 0, maximum: 16383 }
const image: ParameterSchema = { type: 'boolean' }
const label: ParameterSchema = { type: 'string', minLength: 1, maxLength: 255 }
const target = { device, image }

export const phoneTools: Record<string, OperationSchema> = {
  phone_list: {
    description: descriptions.phone_list,
    readOnly: false,
    parameters: { statusOnly: { type: 'boolean' } },
    required: [],
  },
  phone_observe: {
    description: descriptions.phone_observe,
    readOnly: false,
    parameters: target,
    required: [],
  },
  phone_tap: {
    description: descriptions.phone_tap,
    readOnly: false,
    parameters: {
      ...target,
      id: { type: 'integer', minimum: 1, maximum: Number.MAX_SAFE_INTEGER },
      x: pixel,
      y: pixel,
    },
    required: [],
  },
  phone_type: {
    description: descriptions.phone_type,
    readOnly: false,
    parameters: { ...target, text: { type: 'string', minLength: 1, maxLength: 16384 } },
    required: ['text'],
  },
  phone_swipe: {
    description: descriptions.phone_swipe,
    readOnly: false,
    parameters: { ...target, direction: { type: 'string', enum: ['up', 'down', 'left', 'right'] } },
    required: ['direction'],
  },
  phone_back: {
    description: descriptions.phone_back,
    readOnly: false,
    parameters: target,
    required: [],
  },
  phone_home: {
    description: descriptions.phone_home,
    readOnly: false,
    parameters: target,
    required: [],
  },
  phone_open_app: {
    description: descriptions.phone_open_app,
    readOnly: false,
    parameters: { ...target, name: label },
    required: ['name'],
    timeoutMs: 45000,
  },
  phone_wait: {
    description: descriptions.phone_wait,
    readOnly: false,
    parameters: { ...target, text: label },
    required: ['text'],
    timeoutMs: 15000,
  },
}
export type PhoneParams = {
  device?: string
  id?: number
  x?: number
  y?: number
  image?: boolean
  direction?: string
  text?: string
  name?: string
  statusOnly?: boolean
}

export function validatePhoneTool(name: string, params: Record<string, unknown>, timeout?: unknown) {
  if (!Object.hasOwn(phoneTools, name)) invalid('Unknown phone tool')
  const limit = validateParameters(phoneTools[name], params, timeout)
  if (name === 'phone_tap') {
    const id = params.id !== undefined,
      x = params.x !== undefined,
      y = params.y !== undefined
    if (x !== y || id === x) invalid('Specify a single id OR both x and y from phone_observe')
  }
  if (name === 'phone_wait' && !(params.text as string).trim()) invalid('Expected non-empty visible text')
  if (name === 'phone_open_app' && !(params.name as string).trim())
    invalid('Expected an app name or bundle identifier')
  return limit
}
