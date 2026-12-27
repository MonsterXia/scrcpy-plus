# 第二轮补查 · Licia、Luna 和 hdckit 本地依赖

覆盖 `vendor/packages` 的 18 个独立包与 `vendor/luna-controls` 的共享实现。包含 535 个包内 TS/TSX 源文件、4 个共享 JS/声明和 16 个样式源，逐文件记录工具结果及人工核查深度。[逐文件覆盖明细](vendor-source-coverage.tsv)

## 修复和验收

| 编号 | 已确认问题及修复 | 复现和回归 |
| --- | --- | --- |
| VEND2-01 · P2 | `container` 在计数读取或 CPU 样本读取失败时只拒绝内部 Promise，调用者一直等待。以单条 Promise 链传播错误，跳过已退役或无法比较的 CPU 样本。 | 让第二次计数读取抛错，验证调用者及时收到原始错误；在清单包含已退役 CPU 时继续返回有效数据。[实现](../../../../vendor/packages/utilities/src/container.ts#L30)、[回归](../../../../test/utilities-dom-rewrite.test.cjs) |
| VEND2-02 · P3 | cgroup v2 的 `memory.max` 值带换行时把无限制返回为 `NaN`，空 CPU 集合凭空得到 CPU 0。去除文件内容首尾空白并保留空集合。 | 模拟 v1/v2 内核文件，保留正常数字、无限制标记、CPU 范围和单位转换。[实现](../../../../vendor/packages/utilities/src/cgroup.ts#L37)、[回归](../../../../test/utilities-platform-rewrite.test.cjs) |
| VEND2-03 · P3 | `fullscreen` 未观察现代浏览器请求的 Promise，原生拒绝造成未处理异常。消费拒绝并沿用已有浏览器全屏错误事件和同步调用契约。 | 双重请求失败和浏览器错误事件均使用合成 API，另保留前缀和接收者契约测试。[实现](../../../../vendor/packages/utilities/src/fullscreen.ts#L41)、[回归](../../../../test/utilities-browser-capability-rewrite.test.cjs) |
| VEND2-04 · P3 | `notify` 只等待已弃用的权限回调，忽略现代 Promise 及其拒绝，也未转发原生通知的 `error`。同一请求只采用第一个结果并派发错误。 | 合成仅 Promise、仅回调和两者均返回的宿主，核对拒绝、一次展示及错误事件。[实现](../../../../vendor/packages/utilities/src/notify.ts#L70)、[回归](../../../../test/utilities-browser-capability-rewrite.test.cjs)、[旧宿主契约](../../../../test/utilities-colors-ui.test.cjs) |
| VEND2-05 · P2 | UITest 接到异常帧后静默等待 RPC 超时，帧长度也未限制。拒绝不合规的帧，关闭连接并结束该连接的等待。按单帧 64 MiB 限制缓存。 | 本机合成帧验证格式错误时立即退役，正常碎片、粘包、乱序响应和超时仍按原规则处理。[解析器](../../../../vendor/packages/hdc-client/src/hdc/uiTestFrames.ts#L5)、[连接](../../../../vendor/packages/hdc-client/src/hdc/UiTestConnection.ts#L76)、[回归](../../../../test/uitest-stream.test.cjs) |
| VEND2-06 · P2 | HDC Tracker 停止时只关闭写侧，挂起的查询依赖对端继续关闭。套接字错误和随后失败的读也可能重复发布错误。统一让连接结束和出错走一次性退休，立即释放套接字。 | 合成未完成的查询及套接字 reset，检查没有重复错误；真实回环服务器保留一次性查询和监听各自独立的通道。[实现](../../../../vendor/packages/hdc-client/src/hdc/Tracker.ts#L19)、[回归](../../../../test/hdc-client-discovery.test.cjs) |
| VEND2-07 · P3 | 进程 CPU 列使用 Luna 的数字字符串排序，对小数位数不同的百分比给出错误结果。该列使用数值比较，其他文本列沿用原排序行为。 | 同一面板中对 `9.9` 和 `9.10` 点击 CPU 列排序，确认 `9.10` 先于 `9.9`。[实现](../../../../src/renderer/main/components/process/Process.tsx#L19)、[回归](../../../../test/debug-workspaces.test.cjs) |
| VEND2-08 · P3 | React Setting 忽略函数过滤器，带键字段的面板监听覆盖字段自己的监听。过滤器接收当前字段的键、值和文字，改变字段时按顺序调用两个监听。 | 渲染两个复选框，过滤掉其中一个，点击剩余复选框并核对两个回调的键和值；保留无浏览器环境的服务端渲染验证。[实现](../../../../vendor/packages/ui-setting/src/setting/react.tsx#L29)、[回归](../../../../test/ui-styles-migration.test.cjs#L46) |
| VEND2-09 · P3 | React Tab 卸载受控项时回调 `onClose`，把父组件已经做出的列表变更再次报告为用户关闭。同步移除保留选择更新，用户关闭继续发出关闭事件。 | 用 React 更新移除一项，确认关闭计数无变化，再点击另一项的关闭按钮并核对只收到一次关闭事件。[实现](../../../../vendor/packages/ui-tab/src/tab/react.tsx#L38)、[回归](../../../../test/ui-styles-migration.test.cjs#L67) |
| VEND2-10 · P3 | SplitPane 创建子项时接受非有限最小值，破坏分隔条的可用范围和键盘调整。创建时回退到 24 像素，同时保留负的有限值归零。Vue 兼容入口也转发既有分隔条无障碍标签。 | 传入 `Infinity` 和 `NaN`，检查 ARIA 范围及方向键调整后的两侧宽度。Vue 分支经过构建，运行时仍需 Vue 宿主验证。[实现](../../../../vendor/packages/ui-split-pane/src/split-pane/index.ts#L52)、[Vue 入口](../../../../vendor/packages/ui-split-pane/src/split-pane/vue.ts#L7)、[回归](../../../../test/ui-layout-runtime.test.cjs#L194) |

Licia 兼容复制与 Luna 表头、分隔条的修复和测试跟踪见[桌面 UI2-08 和 UI2-09](desktop.md)。首轮与本轮的 HarmonyOS 调用链、工具原生转发和生命周期另见[设备 Runbook](devices.md)。

## 审查深度

| 包 | 源文件数 | 具体核查 |
| --- | ---: | --- |
| `hdckit` | 34 | 根和深路径入口、连接握手与读取、Tracker、Shell、目标清单、转发回执、给定设备的安装/文件传输经过的命令包装、HiLog、UITest 帧和 SDK 生命周期。 |
| `licia` | 456 | 第二轮初查完成全量语法和规则扫描，映射应用与 hdckit 直接导入的 35 个入口，抽查浏览器权限、cgroup 采样、DOM 复制与下载、URL/剪贴板。后续全量语义复查覆盖所有 456 个模块。[A–I](../full/licia-a-i.tsv)、[J–R](../full/licia-j-r.tsv)、[S–Z](../full/licia-s-z.tsv) |
| `luna-command-palette` | 3 | 键盘、过滤与命令选择契约，未列作主界面活跃路径。 |
| `luna-data-grid` | 3 | 实装进程、应用、WebView、端口表格的选择身份、排序、行高虚拟化和表头翻译。 |
| `luna-dom-viewer` | 5 | 布局树的选择、展开、折叠、变更观察及生命周期。 |
| `luna-drag-selector` | 3 | 通过 IconList 检查拖选、指针取消与销毁接入。 |
| `luna-icon-list` | 3 | 应用图标列表选中、双击、过滤和跨批次保留。 |
| `luna-image-viewer` | 5 | 截图和布局的当前图像、比例、转向、缩放和加载生命周期。 |
| `luna-logcat` | 4 | HarmonyOS、Android 日志过滤、内容显示、清除和菜单复制。 |
| `luna-menu` | 2 | 共享原生菜单序列化、弹出和回调生命周期。 |
| `luna-modal` | 6 | 语言设置和组件导出契约，主工作区当前使用共享 Dialog。 |
| `luna-notification` | 2 | 共享消息的创建、定时清除、主题及全屏容器。 |
| `luna-performance-monitor` | 4 | 本地进程窗口采样、停启和画布展示。 |
| `luna-setting` | 4 | 共用 Widget、表单、过滤和旧组件契约，主设置页采用现有专用组件。 |
| `luna-split-pane` | 6 | 布局分隔条、权重、隐藏列、指针和键盘调整。 |
| `luna-tab` | 3 | 标签组件键盘和选中项契约，主界面导航采用现有 Workspace 组件。 |
| `luna-toolbar` | 5 | 投屏工具条及共享按钮、主题和选项变化。 |
| `luna-virtual-list` | 3 | 日志的可见区域、动态行测量、刷新及销毁。 |

TypeScript AST 和 ESLint 基础规则逐项检查源码语法、不可达控制流、错误的比较和状态以及 Promise 执行器。类型感知 `no-floating-promises` 与 `await-thenable` 另扫同一输入。样式源通过 `node script/build-vendor.mjs` 实际编译。静态检查复查排除了 `NaN` 自比较和定时器返回值的无效告警。历史 Licia 路径由当前 456 个 TS 模块生成，旧 `upstream` 索引、构建模板和 459 个测试目录文件单独保留为参考与夹具。第二轮逐文件表保留初查深度，Licia 的最终逐文件语义结果见上表的三个分区。

本轮旧路径专用回归运行了 51 项，50 项通过，1 项浏览器可选用例跳过。另一次 hdckit、UITest、共享 preload 和镜像窗口定向运行 30 项通过。16 个 Luna 包均在独立目录重建，全部 47 个 `test/luna-*.test.cjs` 用例通过。逐文件表补记 45 个 Luna 实现、16 个样式和 4 个共享实现与声明的语义检查及证据。合成测试没有连接实际 HDC 设备，也没有请求真实通知权限。整个 Licia 浏览器手动用例、实际 Linux cgroup 环境、原生全屏、Vue 宿主和其他真机组合仍待验证。逐文件行中的「自动检查」表示工具读取与检查，人工语义复核和单项运行已分别标出。
