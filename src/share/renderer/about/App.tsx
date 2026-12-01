// SPDX-License-Identifier: MIT
import { observer } from 'mobx-react-lite'
import { t } from 'share/common/i18n'
import BaseStore from 'share/renderer/store/BaseStore'
import ToolWindow from 'share/renderer/tool-window/ToolWindow'
import lightIcon from '../../../renderer/assets/icon.png'
import darkIcon from '../../../renderer/assets/icon-dark.png'
import styles from './App.module.scss'

const appearance = new BaseStore()

export default observer(function About() {
  const theme = appearance.theme
  return (
    <ToolWindow theme={theme} className={styles.about}>
      <img src={theme === 'dark' ? darkIcon : lightIcon} width={62} height={62} alt="" />
      <h1>{PRODUCT_NAME}</h1>
      <p>{t('aboutDescription')}</p>
      <p>{t('version')} {VERSION}</p>
    </ToolWindow>
  )
})
