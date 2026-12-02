# 设备进程面板

2026-12-02，基线 `ff70e6f6`，同步主干 `f18e6264` 后的实现提交 `ea64459f`。原路径为 [Echo 109 项来源清单](echo-migration.md#109-项逐路径登记)中 surunzi 的设备进程面板及其样式，上游边界 `2b1439ff`。后续工作区界面由 `e7258c8d` 引入，Android 输入来自 `89a3b742`。基线及同步后的主干在本面板和直接回归上相同。

按主窗 App 的设备边界、面板偏好、preload 的进程与包枚举接口、Luna grid 的行与选择事件、现有黑盒用例，独立编写 `components/process/{Process.tsx,Process.module.scss,useProcessSnapshot.ts}`；这三份文件适用[组件 MIT 正文](../../LICENSES/MIT.txt)。Luna 数据表、Licia 内存大小比较、工作区主题、现有词典及共享确认框继续沿用各自来源。iOS 工具、HDC 枚举和桌面自身的 Electron 进程管理窗口各有独立入口。

每次进入活动面板读取一次，之后在每次完成或出错五秒后重试。手动刷新与定时器共用一次在途读取；鸿蒙在一次活动期内复用成功读取的包名列表，Android 使用后端已判定的包身份。隐藏后停止轮询，设备切换重建，旧读取完成后不能写回或再排定时器。搜索覆盖名称、PID、用户，沿用 `process.onlyBundle`。停止操作从当前可见行发起，确认时绑定设备及包，主窗仍通过原 IPC 调用后端。

## 验证与回退

| 范围 | macOS arm64，Node 22.22.3，Electron 45.0.0 |
| --- | --- |
| 基线 | 使用候选的直接夹具在原面板运行 `node --test --test-name-pattern='^process' test/debug-workspaces.test.cjs`，8/8 通过。既有的实际 Luna 行、选择与确认、切机、拒绝及定时恢复，加上 Android 身份与旧设置、四种空态、隐藏和卸载后的迟到结果。 |
| 候选 | `node --test test/debug-workspaces.test.cjs test/workspace-panel-preferences.test.cjs`，26/26 通过。`npm run check:i18n`、面板目录 ESLint、`git diff --check` 均通过。 |
| 桌面 | 两端构建 renderer 后运行 `node_modules/.bin/electron test/fixtures/device-process-preview.cjs`。960×640 隐藏窗口，模拟 preload，简中/英文 × 明/暗共四组各通过。核对两个样本 PID、翻译、主题、键盘选行、停止对象、取消默认焦点、底部按钮边界、Esc 和焦点恢复。 |
| 构建 | 在隔离的 APFS 克隆依赖中补齐锁文件声明的本地包链接并运行 `npm run build:vendor`，随后 `npm exec -- vite build --sourcemap hidden`。候选主窗映射 `App-CjbuDqQp.js.map` 的 SHA-256 为 `f2df643f0ad3f8f362fc4c5787f78f24385a28821dfcf84a1651bde835b9f944`，含组件及轮询 hook。 |
| 回退 | 反向应用实现提交即可恢复原面板。临时 Git 索引中验证反向应用后与父提交树一致。保留原配置键及数据格式。 |

本批只覆盖合成设备，未连接手机、停止真实应用或制作安装包。后续可在独占设备时补鸿蒙和 Android 只读列表及实际负载复验。应用面板的元数据批次、详情、卸载和偏好单独验收。
