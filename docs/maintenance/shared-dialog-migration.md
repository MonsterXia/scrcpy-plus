# 公共弹窗与操作区

主干基线 `6299559`。本批覆盖 `src/share/renderer/dialog/` 下的 Dialog、ConfirmDialog 和样式表。工作区表单和 iPhone 配置使用普通弹窗，应用详情与布局属性使用局部抽屉，进程与应用管理使用确认框。更新窗口单独使用 DialogFooter。

## 来源和范围

这三个路径在 `eb66cb5` 统一桌面弹窗时加入。此前的 electron-share 导入及后加工具组件见[来源清单](mit-migration.md)。新版依据组件调用参数、[桌面 UI 规范](../../.agents/skills/scrcpy-plus-project/references/ui-style.md)、实际页面交互和行为测试编写。独立实现者使用调用方与规格，未读取旧实现或上游源码。适用的[组件 MIT 文本](../../LICENSES/MIT.txt)和范围随桌面 notices 分发。

React / React DOM 19.3.1、scheduler 0.28.0、MobX 6.16.1、mobx-react-lite 4.1.1 和 use-sync-external-store 1.7.0 沿用各自的 MIT 声明。构建从锁定依赖读取许可全文，打包测试同时核对包名和原文。译文、主题状态与图标由既有入口提供。

## 复验和回退

- 普通对话框、局部抽屉和确认框共用调用方的 `visible` 与关闭回调。危险操作首先聚焦取消。Tab 在当前层循环，Escape 关闭顶层后将焦点还给可用的发起控件。进行中的 iPhone 配置由表单决定何时允许关闭。
- 公共底部操作保持纵向全宽。折叠区和滚动正文分别参与键盘导航。更新窗口、iPhone 配置、端口工具和进程工具的测试经过各自的真实组件入口。
- 可用 `node --test test/workspace-dialog.test.cjs test/application-keyboard.test.cjs test/tool-window-controls.test.cjs test/ios-setup-ui.test.cjs test/port-mapping-lifecycle.test.cjs test/update-view.test.cjs test/build.test.cjs` 核对调用契约与分发声明。使用 `node script/check-ios-auth-ui.mjs` 复验双语窄屏、明暗主题和进行中的表单，认证响应来自测试数据。
- 回退本批并重建 renderer 即恢复基线组件。调用方的接口和用户数据格式均兼容。

## macOS 验收

macOS 27.2.1 arm64、Electron 45。进程管理器在中文深色与英文浅色下打开确认框时默认聚焦取消，Escape 后回到停止按钮。独立 Electron 验收使用工作区弹窗和确认框，分别验证两层同时打开和先后打开时的初始焦点、Tab 循环、两次 Escape 和两次回焦。基线在父子同时打开时会把焦点移回父层，新回归用例在该基线上失败。

运行 `node script/check-shared-dialog.mjs` 在宽 310、高 340 的局部容器中覆盖中英文各两种主题。长正文可以滚动，两个操作按钮均完整可见，按钮中心真实命中。关闭确认后抽屉恢复交互。进行中的 iPhone 配置另外在 280 像素宽的 Electron 窗口复验。此批操作只涉及桌面页面，设备和认证响应使用模拟数据。Windows 原生窗口内的焦点与屏幕阅读器体验仍待独立交互复验。

在实际工具窗和端口表单的样式下，危险按钮悬停时仍保留可读配色。嵌套确认框打开时点击父层关闭按钮会保留父窗。进程表格的列宽调整手柄位于确认框后方。对应检查已加入 Electron 复验脚本。
