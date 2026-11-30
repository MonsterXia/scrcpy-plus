// SPDX-License-Identifier: MIT

import { PanelPreferences } from './panelPreferences'

export class Application extends PanelPreferences {
  declare itemSize: number
  declare sysBundle: boolean
  declare listView: boolean

  constructor() {
    super('application', { itemSize: 48, sysBundle: false, listView: false })
  }
}
