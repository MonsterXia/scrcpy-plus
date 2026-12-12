# 投屏工具栏按钮

基线 `45b1141`。鸿蒙投屏工具栏和 Android/iOS 原生投屏工具栏共用 `src/share/renderer/components/ToolbarIcon.tsx`。旧路径来自 electron-share 导入 `3d0720b`。独立实现者从两个工具栏调用方、Luna 按钮 CSS 和可见交互编写了新组件，该文件适用[组件 MIT 许可](../../LICENSES/MIT.txt)。Luna、React 的上游条款与原有图标素材继续分别登记。

按钮沿用原生 title 和无障碍名称、装饰图标、已按下状态和禁用状态。没有传 pressed 时省略对应 ARIA 属性。附加类和禁用样式属于按钮外层；按钮本身响应 Enter、空格和单击。基线与候选分别在 macOS arm64、Electron 45 上通过中英文和明暗主题下的鸿蒙、Android、iOS 三种工具栏表现，共 12 组。另在真实 Chrome 的 380 像素宽窗口检查图标、可见范围、焦点、折叠及禁用回调。两种验证使用合成连接状态和回调，未向设备发送按键。

可运行 `node --test test/shared-toolbar-icon.test.cjs test/text-input-toolbar.test.cjs test/plus-native-renderer.test.cjs` 复验按钮和两个生产工具栏。Windows 原生窗口、物理设备输入仍待各自平台抽查。单独回退这个 PR 并重建 renderer 可以恢复原按钮；未改变按键发送后端或持久化数据。

按实际调用范围核对了其余通用控件。当时的多页面 renderer 未通过生产入口引用 `CopyButton`、`SettingPath` 或 `components/setting`。这些历史源码未纳入本批 MIT 文件。后续已[清理两个设置组件与关联样式](echo-shared-runtime.md#四份非运行时文件清理)，保留历史声明。
