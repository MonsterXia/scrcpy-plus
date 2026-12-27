// SPDX-License-Identifier: MIT
import { observable } from 'mobx'
export default observable({
  target: { key: 'fixture', platform: 'android', name: 'Test device' },
  panel: 'hilog',
  theme: 'light',
})
