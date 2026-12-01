// SPDX-License-Identifier: MIT

import { PanelPreferences } from './panelPreferences'

export class Process extends PanelPreferences {
  declare onlyBundle: boolean

  constructor() {
    super('process', { onlyBundle: false })
  }
}
