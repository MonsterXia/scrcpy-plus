# 设备应用工作区

2026-12-02，基线 `88461b35`，同步至 `2fe44aad` 后的实现提交 `7f045060`，桌面验收夹具补充提交 `8ae6d9e3`。上游为 surunzi 的 Echo `2b1439ff`，四个历史路径列在 [Echo 来源清单](echo-migration.md#109-项逐路径登记)。原路径覆盖应用视图、详情及两份样式；另核对了本仓拆出的操作组件、`3db19f04` 的安装后刷新、`89a3b742` 的 Android 工具、`20a852b6` 的增量图标点击。两基线的应用目录与偏好入口相同。

根据应用工作区的 preload 方法、安装事件及直接调用者，结合基线的真实 React、Luna 组件与模拟设备，独立编写 `src/renderer/main/components/application/` 下的页面、集合、目录读取 hook、详情、操作与样式。七份生产文件使用[组件 MIT 许可](../../LICENSES/MIT.txt)。主窗入口及旧偏好 `application.{sysBundle,listView,itemSize}` 沿用。共享 Dialog、DialogFooter、确认框、设备后端、Luna 控件、Licia 字符处理、默认图标和现有词典仍有各自的来源与许可。设备进程面板见 [PR #227](https://github.com/MonsterXia/scrcpy-plus/pull/227)，已合入 `07f38d3e`。

鸿蒙按每批 5 个、Android 按每批 64 个读取包元数据。每批成功条目可立即显示，缺项及失败可手动重试。同设备的安装事件触发刷新，在途刷新合并后续请求；卸载组件或换设备即放弃旧读取和菜单回调。列表使用 DOM 文本节点显示包标签；图标视图按元数据对象保存图标身份，后续批次追加时仍可完成初次点击。详情的复制值、系统字段差异、图片回退及原生菜单操作沿用原契约。详情底部复用公共组件，展开“应用维护”可清理或卸载，危险操作保留确认和取消默认焦点。

## 验证

macOS arm64、Node 22.22.3、Electron 45.0.0。所有设备响应均为夹具；实际渲染器、Luna 控件及 Electron 窗口参与桌面检查。

| 检查 | 结果 |
| --- | --- |
| 基线与候选 | `node --test test/application-{details,keyboard,refresh}.test.cjs test/workspace-panel-preferences.test.cjs`。既有 47 项基线通过。扩展后基线通过 48 项，复现 1 项失败：在卸载已发出但尚未返回时刷新列表，卸载完成后界面仍保留旧包，枚举仅两次。候选 49/49 通过，包括卸载完成后第三次枚举、旧设置和 Android 64+1 跨批。 |
| 基线与候选桌面 | 构建 renderer 后运行 `node_modules/.bin/electron test/fixtures/application-workspace-preview.cjs`。两端的简中/英文 × 明/暗四组均通过。960×640 隐藏窗口检查列表行、包详情、维护按钮可达、停止确认、Esc 返回抽屉再返回原行、切换图标视图。候选额外通过折叠项展开路径。 |
| 候选桌面 | `node script/check-application-icons.mjs` 使用生产 preload、模拟 IPC、隐藏窗口及 120 个包，四组语言和主题均通过。覆盖长名称与字面显示、默认图标、键盘和抽屉焦点、原生菜单回调、双击、滚动、过滤及视图重建。 |
| 构建与静态 | 在隔离依赖中运行 `npm run build:vendor`、`npm exec -- vite build --config vite.preload.ts`、`npm exec -- vite build --sourcemap hidden`。`App-B7TSGzEI.js.map` SHA-256 为 `3a6783bb1a88ea3d275fc4d30de53a9d8ef854c7f67bf141d0ef583081fb0417`。i18n 检查、应用目录 ESLint 和差异空白检查通过。全仓 `tsc --noEmit --ignoreDeprecations 6.0` 报 35 个其他路径诊断；两项设备面板未出现类型诊断。 |
| 回退 | 在临时 Git 索引中反向应用 `2fe44aad..8ae6d9e3`，树与 `2fe44aad` 一致。回退本批后重启桌面即可重新加载原面板，磁盘偏好格式兼容。 |

未进行真机安装、停止、卸载、清理数据或设备端写入，未制作发行包。后续可在专用鸿蒙与 Android 设备上复验实际安装事件、包元数据与大列表，Windows 桌面也需单独验收。
