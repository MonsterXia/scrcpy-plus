// SPDX-License-Identifier: MIT
import type { MirrorSession } from './types'

// A group may reuse an existing window. Only an explicit user action may
// retry a failed connection. Neither action may revive a closing session.
export function mirrorStartAction(session?: MirrorSession) {
  if (!session) return 'start'
  if (session.cleanupOnly) return 'blocked'
  switch (session.state) {
    case 'starting':
    case 'authorizing':
    case 'running': return 'reuse'
    case 'error':
    case 'disconnected': return 'retry'
    default: return 'blocked'
  }
}
