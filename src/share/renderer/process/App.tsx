// SPDX-License-Identifier: MIT
import { observer } from 'mobx-react-lite'
import { useEffect } from 'react'
import { t } from '../../common/i18n'
import ToolWindow from '../tool-window/ToolWindow'
import Graph from './components/Graph'
import ProcessManager from './components/ProcessMananger'
import Toolbar from './components/Toolbar'
import store from './store'
import style from './App.module.scss'

export default observer(function App() {
  useEffect(() => store.start(), [])
  return <ToolWindow className={style.window} theme={store.theme} title={t('processManager')}
    description={t('toolProcessDescription')}>
    <Graph />
    <Toolbar />
    <ProcessManager />
  </ToolWindow>
})
