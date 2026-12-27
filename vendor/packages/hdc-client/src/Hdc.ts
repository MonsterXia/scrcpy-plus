// SPDX-License-Identifier: MIT
import Client from './hdc/Client'
import type { ClientOptions } from './types'

type Options = Partial<Pick<ClientOptions, 'bin' | 'host' | 'port'>>

export default class Hdc {
  static createClient({ host, port, bin }: Options = {}): Client {
    if (!port) {
      const configured = Number.parseInt(process.env.OHOS_HDC_SERVER_PORT || '8710', 10)
      if (!Number.isNaN(configured)) port = configured
    }
    return new Client({ host, bin, port: port === undefined ? 8710 : port })
  }
}
