# 关于窗口

本批基线为 `a9d4d7e`。从产品菜单选择“关于”会打开 `page=about`，使用同一个固定尺寸的工具窗口。三份新实现位于 `src/share/main/window/about.ts` 和 `src/share/renderer/about/`，适用[组件 MIT 许可](../../LICENSES/MIT.txt)。历史入口位于 electron-share 导入 `3d0720b`。独立实现者依据菜单、路由、公共窗口工厂、外观接口和可观察行为编写这三个文件。产品图标使用仓库中已有的明暗 PNG，图标来源仍按资产清单登记。公共工具窗、翻译、主题以及 React、MobX 的来源仍分别登记。

## 验收

macOS 27.2.1 arm64、Electron 45。在隔离的用户配置下，使用实际应用菜单、preload 和 renderer 路由。窗口外框 360×240，正文区 360×212，在中英文和明暗主题之间切换时，标题、说明、版本标签及 62 像素图标随之更新。中文说明在原有 12 像素字号下一行显示，两套图标的内容与仓库 PNG 一致。菜单重复选择可以聚焦已有窗口，最小化后重新选择会还原。

主干基线直接销毁这个窗口后再次触发菜单会报已销毁原生对象。候选可以重开。窗口正在关闭时多次触发菜单只重开一个窗口。分别从原生关闭回调和页面离开事件取消关闭后，继续使用原窗口；随后直接销毁不会额外打开窗口。真实应用在独立进程中运行，设备发现使用测试响应。另以实际具名窗口工厂和隔离设置夹具验证原生焦点切回。

`node --test test/shared-window-lifecycle.test.cjs test/update-menu.test.cjs test/build.test.cjs` 可检查菜单、尺寸、具名窗口竞争和分发声明。完成渲染构建后可运行 `node script/check-app-icon-ui.mjs dist/verify/about-icon-ui dist/renderer/index.html about` 复验“关于”窗口。通用图标脚本在本批基线及候选上运行到更新窗口时，均得到 56 像素，旧断言要求 64 像素；该项留给更新窗口单独核对。Windows 原生焦点和标题栏仍待平台交互复验。

回退本 PR 并重建 main 与 renderer 恢复先前实现。持久化的窗口名称及位置格式兼容。
