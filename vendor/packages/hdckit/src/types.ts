// SPDX-License-Identifier: MIT
import type { TcpNetConnectOpts } from 'node:net'

/** TCP endpoint with an optional native HDC executable for this client. */
export interface ClientOptions extends TcpNetConnectOpts {
  bin?: string
}

/** Named values returned by the device parameter service. */
export type Parameters = { [key: string]: string }
