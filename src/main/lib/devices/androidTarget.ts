// SPDX-License-Identifier: MIT
import type { ITarget } from '../../../common/types'

// A catalog operation borrows the exact live ADB client. A workflow may
// reopen a client between runs, only on the same observed USB attachment.
export type AndroidTarget = string | { key: string; connectionGeneration: number } | { key: string; androidAttachment: number }

export class AndroidConnectionChanged extends Error {
  constructor() { super('Android connection changed') }
}

export function androidAttachmentTarget({ key, androidAttachment }: Pick<ITarget, 'key' | 'androidAttachment'>): AndroidTarget {
  return androidAttachment === undefined ? key : { key, androidAttachment }
}
