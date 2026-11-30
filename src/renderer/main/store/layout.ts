// SPDX-License-Identifier: MIT

import { PanelPreferences } from './panelPreferences'

export class Layout extends PanelPreferences {
  declare border: boolean
  declare attribute: boolean
  declare weights: number[]

  constructor() {
    super('layout', { border: true, attribute: false, weights: [30, 70, 30] })
  }
}
