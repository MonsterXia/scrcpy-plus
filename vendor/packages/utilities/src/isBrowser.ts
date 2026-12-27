// SPDX-License-Identifier: MIT
const isBrowser: boolean = typeof window === 'object' &&
  typeof document === 'object' && document.nodeType === 9

export = isBrowser
