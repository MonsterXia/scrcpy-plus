# 设备 HiLog 与 Android Logcat 工作区

基线 `46b4466a`（[设备终端 #258](https://github.com/MonsterXia/scrcpy-plus/pull/258) 已合入），候选实现 `54269a27`。历史来源为 surunzi 的 Echo `2b1439ff` 和 `a6c33a2b` 的面板入口；工作区与 Android 增量见 `e7258c8d`、`89a3b742`，控件适配见 `95c89120`。[Echo 来源表](echo-migration.md#109-项逐路径登记)

根据设备日志 IPC 的输出记录、Luna Logcat 的公开选项、事件及批量淘汰规则、既有导出样例、当前工作区生命周期和基线夹具，独立编写 `src/renderer/main/components/hilog/` 下的四个文件（现位于 [deviceLogs](../../src/renderer/main/components/deviceLogs/)），适用[组件 MIT 许可](../../LICENSES/MIT.txt)。Luna、Licia 的日期格式化/下载/复制、公共原生菜单、词典和设备后端各自保留来源。工作区继续使用原有主窗入口。

- 每次设备切换或主动重启建立新会话。放弃的打开请求若迟到，会释放返回的句柄。隐藏/显示使用暂停与恢复；用户手动暂停、文本筛选、显示模式、折行及未导出的历史在同设备切换面板期间保留。断流时显示中断状态，可重启。
- 每条记录只转换一次，显示和导出共用标签和优先级。鸿蒙保留种类、domain 和 tag，Android 保留原 tag 与 PID 列。字段匹配在每个筛选条件变化时重新评估；达到 11,000 条后移除最早的 1,000 条。保存包含全部保留记录，支持多行消息。复制优先取选区，其次取实际行消息。原生菜单绑定到打开它的会话，旧菜单不能清空重启后到达的记录。
- 独立的面板样式为虚拟列表提供受工作区限制的可用高度，沿用现有主题变量。

## 验证与回退

macOS arm64，Node 22.22.3，Electron 45。下列两端使用的设备事件均为合成输入。

| 检查 | 结果 |
| --- | --- |
| 基线 | 把候选的两项面板用例加入 `test/debug-workspaces.test.cjs`，运行 `node --test --test-name-pattern='hilog\|Android logcat' test/debug-workspaces.test.cjs`。6 项通过，1 项复现旧菜单清空新日志。面板切换保留筛选与导出、隐藏输出丢弃、设备切换和卸载清理通过。 |
| 候选 | `node --test test/debug-workspaces.test.cjs test/hilog-lifecycle.test.cjs` 39/39，含上述回归、真实 Luna 的 11,000 条淘汰与复制、导出格式、失败/迟到打开、Android EOF 和模拟主进程订阅。 |
| 隐藏桌面 | 两端构建 renderer 后运行预览。当前入口为 `node test/fixtures/device-hilog-preview.cjs`，由 Node 等待 Electron 退出并清理临时配置。960×640，真实 Luna 和模拟 preload。基线英文浅色日志区高 0 px，样本行不可见。候选中英 × 明暗四组均显示样本消息及 `A0001/Sample`，英文高 300 px、中文高 294 px；页脚完整。筛选后仍可保存，离开再返回保留筛选、折行及暂停。 |
| 静态与构建 | `npm run build:vendor`、`node_modules/.bin/vite build --sourcemap hidden`、`npm run check:i18n`、HiLog 目录 ESLint、`git diff --check` 通过。主窗 `App-Co_PZHVn.js.map` SHA-256 为 `fb8efa322b9f04557a1a85ac16b4b21b725bc2c61f36da36172055d96a1c1d36`。全仓 tsc 报 16 条其他路径诊断。 |
| 回退 | 临时 Git 索引中反向应用实现后与基线树相同；重启窗口使用原实现。没有磁盘数据迁移。 |

本批未连接真机、读取真实设备日志或制作安装包。Windows 桌面、鸿蒙与 Android 实际持续输出、物理断线和重连留待专用设备验收；后端与 Luna 内部实现由对应维护线跟踪。
