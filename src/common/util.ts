// SPDX-License-Identifier: MIT
import english from './langs/en-US.json'
import chinese from './langs/zh-CN.json'
import { init } from 'share/common/i18n'

init({ 'en-US': english, 'zh-CN': chinese })
export { t, i18n, getLocale } from 'share/common/i18n'
