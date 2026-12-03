# Luna 组件独立重写

2026-12-02，全部 16 个私有 `luna-*` 包的独立实现已通过 10 个代码 PR 合入 `master`。首个包含全部实现的主干提交为 `3caf45c7`。各批次均经独立审查，最终 PR 提交的 GitHub Actions `test` 均实际运行并通过。联合主干的 1,590 项应用测试全部通过，零跳过，lint 通过。Licia 两种模式各通过 606 项、各有 4 项 pending。普通代码 CI 跳过了双平台打包。[联合 CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46691791320) · [MIT 发行总记录](mit-runbook.md)

## 逐批交付

包名省略 `luna-` 前缀。审查列链接到最终提交的复审记录或记载复审结论的 PR。

| 包 | 已验证行为与组件记录 | PR · 已审 head · CI | 合入 master |
|---|---|---|---|
| `notification` | 通知按次计时、焦点保持、多行图标居中 · [通知](#通知组件的首批验收) | [#163](https://github.com/MonsterXia/scrcpy-plus/pull/163) · [`aa78ade0`](https://github.com/MonsterXia/scrcpy-plus/pull/163) · [test](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46681679816/job/142764465631) | `e196a843` |
| `icon-list`、`drag-selector` | 分批加载、点击、框选取消、滚动及菜单还焦 · [图标列表与框选](luna-icons-migration.md) | [#166](https://github.com/MonsterXia/scrcpy-plus/pull/166) · [`d9113257`](https://github.com/MonsterXia/scrcpy-plus/pull/166) · [test](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46686482714/job/142781840258) | `8d2866ab` |
| `toolbar` | 三种投屏窗口的分隔、留白、Tab、空格与还焦 · [工具栏](luna-controls-migration.md) | [#167](https://github.com/MonsterXia/scrcpy-plus/pull/167) · [`7be32d10`](https://github.com/MonsterXia/scrcpy-plus/pull/167#issuecomment-7316955933) · [test](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46687179063/job/142784375537) | `6aa443ce` |
| `tab`、`setting`、`command-palette` | 标签关闭、设置 Markdown 与 React、快捷键和受控关闭 · [设置与导航](luna-styles-migration.md) | [#168](https://github.com/MonsterXia/scrcpy-plus/pull/168) · [`d873cb2b`](https://github.com/MonsterXia/scrcpy-plus/pull/168#issuecomment-7316885169) · [test](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46685569400/job/142778608803) | `1fbcf5ea` |
| `menu` | 全屏菜单、边缘子菜单、点击拦截和 Electron 原生回调 · [菜单](luna-grid-migration.md) | [#169](https://github.com/MonsterXia/scrcpy-plus/pull/169) · [`6ce911de`](https://github.com/MonsterXia/scrcpy-plus/pull/169#issuecomment-7316871116) · [test](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46685630011/job/142778848086) | `735eb461` |
| `logcat`、`virtual-list` | 11,000 条日志的筛选、选择与复制，变高行虚拟滚动 · [日志与列表](luna-stream-migration.md) | [#170](https://github.com/MonsterXia/scrcpy-plus/pull/170) · [`1dee9e25`](https://github.com/MonsterXia/scrcpy-plus/pull/170#issuecomment-7317151932) · [test](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46687080753/job/142783988018) | `4f9899d0` |
| `image-viewer`、`dom-viewer`、`split-pane` | 24 个截图切页场景、树和截图双向定位、分栏释放权重 · [图像与布局](luna-layout-migration.md) | [#171](https://github.com/MonsterXia/scrcpy-plus/pull/171) · [`592cf419`](https://github.com/MonsterXia/scrcpy-plus/pull/171#issuecomment-7317254137) · [test](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46688439648/job/142789032562) | `a8964105` |
| `data-grid` | 五个生产界面的行高、虚拟化、选择、焦点和列宽 · [表格](luna-grid-migration.md) | [#173](https://github.com/MonsterXia/scrcpy-plus/pull/173) · [`c28e87fe`](https://github.com/MonsterXia/scrcpy-plus/pull/173#issuecomment-7317666884) · [test](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46691193103/job/142798858036) | `3caf45c7` |
| `modal` | 生产语言初始化、HTML/DOM 内容、长内容页脚、确认取消和卸载 · [模态组件](luna-controls-migration.md) | [#174](https://github.com/MonsterXia/scrcpy-plus/pull/174) · [`0e46f2c1`](https://github.com/MonsterXia/scrcpy-plus/pull/174#issuecomment-7317514899) · [test](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46690083183/job/142794874598) | `924b0441` |
| `performance-monitor` | 真实进程指标、历史峰值、三档缩放和关闭重开 · [性能图表](luna-stream-migration.md) | [#176](https://github.com/MonsterXia/scrcpy-plus/pull/176) · [`9bd5b082`](https://github.com/MonsterXia/scrcpy-plus/pull/176#issuecomment-7317637820) · [test](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46690928796/job/142797910163) | `afe116c9` |

## 联合构建与来源核对

在 Windows x64、Node 22.21.1 的新检出上验证 `3caf45c7`，开始时没有 `node_modules` 和 `dist`。包版本、上游 gitHead、原件哈希和历史署名见 [vendor manifest](../../vendor/manifest.json)。首次通知候选的逐包基线及工作分工保存在 [#163 时的清单](https://github.com/MonsterXia/scrcpy-plus/blob/e196a843d622df1be1f8ce3912f51acce42d801d/docs/maintenance/luna-migration.md)。

```sh
npm ci
npm run build:renderer
npm run lint
node --test --test-concurrency=2 test/luna-*.test.cjs test/vendor.test.cjs test/data-grid-height.test.cjs
node script/check-luna-inputs.mjs
npm run runtime
node script/check-main-feedback.cjs release/luna-joint/electron
```

- **包入口。** 按锁文件从源码编译 18 个本地包并重建 Tango。16 个 Luna 包的 CJS、ESM、声明和包根 CSS 共 196 个生成文件。逐个核对物理 main、module、exports 的目标及 JS 入口相邻的声明，全部存在；12 个包导出 React 入口。上述联合定向测试 52/52 通过，lint 与两种语言的词条检查通过。
- **生产 renderer。** Vite 最终 JS chunk 有来自 13 个包的非空模块，CSS 输入涉及 15 个包。tab、setting、command-palette 在此构建仅贡献 CSS；menu 在此构建仅贡献 JS。用 Electron 45 的生产 renderer、模拟设备和安装桥接重验刷新、键盘、超时及长路径安装反馈，英文/中文 × 浅色/深色四组均通过，三行成功提示的图标与正文中心偏移均为 0 CSS px。
- **旧源码与字体。** 按 LF 和 CRLF 两种换行核对 manifest 内 128 条历史 `src/` 文件记录（65 个不同哈希）与当前各 Luna 包 `src/` 和 `vendor/luna-controls/` 文件，未发现完整文件哈希匹配。再从 `87e36e54` 的六份 `icon.css` 解码出五份不同的字体，Tab 与 Modal 共用其中一份。在本次生成的包文件和 40 个 renderer 输出中比对独立文件及文本内嵌 base64 字节，五份字体均未命中。16 个包的生成 CSS 中没有 `@font-face`。实现来源另由各批次的调用契约、基线行为及独立审查记录追溯。
- **现用依赖与声明。** 对 16 包的物理 CJS、ESM 和适用的 React 入口分别打包，按 esbuild 实际输出字节追踪依赖。command-palette、logcat、modal、performance-monitor、setting、tab、toolbar、virtual-list 的至少一个公开入口仍使用 Licia，包括 DOM 包装、事件、平台模块和搜索；工具栏的生产 React 路径使用已重写的四个平台模块。React 包装使用 React/JSX runtime，设置项 Markdown 使用 micromark，这些依赖继续按各自许可处理。实际生成的 notices 包含 16 个历史包的版本、上游提交、许可文本及 Scrcpy Plus 新实现的 MIT 声明。

## 通知组件的首批验收

契约来自包的使用说明、生成的公开声明、[通知宿主](../../src/share/renderer/lib/util.ts)、安装路径转义调用、现有工作区样式和对原版产物的黑盒观察。默认停留 2000 ms，在右下角显示；应用使用顶部居中。重复通知按调用顺序堆叠，各有独立计时，通知不占用键盘焦点。安装调用方传入 HTML 转义后的文件名，内容 API 延续原有 HTML 语义。README 约定 duration 为 0 时持续显示；基线实测逐条设置为 0 会立即消失，候选按公开约定保留到 dismissAll 或销毁。

- 自有 MIT 输入为 `vendor/packages/luna-notification/src/notification/{index.ts,style.scss}`。通过 DOM、窗口计时器、系统主题和系统字体显示四种符号。图标容器自行垂直居中，正文换行时与整段文字对齐。构造/getOption/setOption、notify/dismissAll/destroy 和公开选项类型由组件直接实现。应用实际构造实例并调用 notify；旧通用 Component 的 Emitter、子组件和 Licia DOM 包装接口无通知调用方，本批未作为私有包的扩展 API 提供。
- 移除该包的旧 `src/share`、内嵌字体 `icon.css`、编译时图标开关和 Licia 依赖。重建清理遗留的 `cjs/share`、`esm/share` 模块文件；原 JS、CSS、CJS 可构造入口以及项目现用 ESM 导入继续从同一包名解析。通知包没有 React 包装。保留应用全屏迁移、样式覆盖、已转义路径及语言选择入口。
- 原件 gitHead、原始 manifest、`upstream-package.json` 和 liriliri 的 LICENSE 保留。[发行 notices](../../script/lib/vendor-notices.mjs) 原有的上游记录继续生成，新实现和样式列入 Scrcpy Plus 的 MIT 段。回退本批提交后重建 vendor 和 renderer 即恢复原实现及字体。

### Windows x64 验证

```sh
npm run build:renderer
npm run check:i18n
node --test test/luna-notification.test.cjs test/hap-drop.test.cjs test/screenshot-clipboard.test.cjs test/vendor.test.cjs
node script/check-main-feedback.cjs release/luna-candidate
node script/check-luna-inputs.mjs
```

- Node 22.21.1，按锁文件安装并构建 18 个本地包和 Vite 生产 renderer。独立通知 TS 严格检查通过。上述定向 Node 测试 19/19 通过，覆盖 CJS/ESM、焦点、计时、清空/销毁、系统主题退订、全屏宿主及 16 包的实际导出；双语词条检查通过。
- Electron 45 使用生产 renderer 和模拟设备。基线四组刷新交互通过，新加的多行断言在基线复现：123.5 CSS px 高的卡片内，图标中心比正文中心高 38.75 px。候选四组分别核对鼠标/Enter 刷新、Tab 焦点、真实翻译、连续通知间距和超时。再从应用列表的“安装”按钮经模拟文件选择和安装桥接，触发带长路径和 `&` 的真实成功提示。两种语言 × 两种主题的三行正文实测均高 62.5 px，图标与正文中心偏移均为 0 px。五行样式用例的偏移也均为 0 px。实窗报告和截图在运行命令的输出目录中。
- 生成物 SHA-256：CJS `33debbb95b9bbd2928e9a61735dd839f4bec8a02f4d1625d6d61a0c22ed7a5bb`，ESM `4d79d6c728b73d6e9df4097ed2e709caf995fa8de902761e6eea70fdeea88da1`，包 CSS `c890169a328a22aa1143a2c2146eae7d431f30b121ca59284d3895d3268bc5c3`。实际输出 `dist/renderer/assets/app-BamaEpzG.css` 的 SHA-256 为 `2f9392e2ab56281a4b33d03d5c4d29d5a0904b897f413f1bafec1864ecc004bf`。旧通知字体为 1620 字节，SHA-256 `4dc3f74e87fc7d2ee27d8dba5c9dacfa94cee4d0a05819f48bd0c46b842f2ac7`；逐个检查 renderer 资产及 CSS 解码的 base64 后未命中。

## macOS arm64 控件联合验收（2026-12-02）

在 `0bd014c2` 基线上使用 Node 22.22.3、Electron 45.0.0 和独立测试配置重建本地包、main、preload、renderer。菜单探针已随 [#206](https://github.com/MonsterXia/scrcpy-plus/pull/206) 合入 `0bd014c2`。图标多选探针原先固定发送 Control，macOS 将 Control 点击解释为右键；改用 Playwright 的 ControlOrMeta 后，macOS 发送 Command，Windows 保持 Control。以下组件复验使用程序输入。

| 范围 | macOS 观测 |
| --- | --- |
| 表格与菜单 | [五处生产表格](luna-grid-migration.md#macos-五处生产表格2026-12-02)的两种语言与两种主题均通过。独立菜单另验全屏、键盘、子菜单、关闭还焦及外部点按。 |
| 图标列表与框选 | 96 项组件列表以及 120 项应用界面的双语明暗、名称、回退图标、筛选、滚动和选择。另验拖选取消恢复、多选切换、详情还焦与卸载。 |
| 工具栏、模态、设置、标签与命令面板 | 中英文 × 明暗四组通过。覆盖工具栏键盘及卸载、模态确认取消、标签关闭、设置输入、受控命令面板与焦点。路径选择的接受和取消使用模拟应答。 |
| 日志、虚拟列表与进程图 | 四组日志各写入 11,000 条，保留最后 10,000 条，复制断言读取夹具结果。虚拟列表以英文浅色测量 2,000 行、64,000 px 高度和手动滚动。独立进程窗口真实采样 CPU 和内存，三档缩放核对画布，并关闭重开。 |
| 图像、布局树、分栏与通知 | 四组布局验证截图与布局树双向选中、分栏拖动、图片缩放和卸载。截图在两个窗口宽度的 24 个切页组合中逐帧通过。四组通知的刷新、长路径安装提示、焦点与超时通过。设备截图及安装桥使用夹具。 |

在安装依赖并重建后运行以下命令。联合定向测试 52/52 通过，lint 与 i18n 通过。

```sh
node script/check-luna-grid.mjs
node script/check-luna-menu.mjs
node script/check-luna-icons.mjs
node script/check-application-icons.mjs
node script/check-luna-controls.mjs
node script/check-luna-styles.mjs candidate
for mode in list log monitor; do node_modules/.bin/electron script/check-luna-stream.cjs "$mode" || exit 1; done
node_modules/.bin/electron script/check-luna-process-built.cjs
node script/check-luna-layout.cjs release/luna-macos/layout.json
node script/check-screenshot-navigation.cjs release/luna-macos/navigation.json
node script/check-main-feedback.cjs release/luna-macos/feedback
node --test --test-concurrency=2 test/luna-*.test.cjs test/vendor.test.cjs test/data-grid-height.test.cjs
npm run lint
```

## 剩余验收项

| 范围 | 尚待取得的证据 |
|---|---|
| macOS 和物理输入 | 日志窗口与[合并、拆分镜像菜单](desktop-context-menu-migration.md#macos-合并右侧与拆分2026-12-02)已通过系统合成输入。上述控件已有程序键盘与焦点证据。[镜像菜单跨屏缩放](desktop-context-menu-migration.md#macos-镜像菜单跨屏缩放2026-12-02)已在 2× 内置屏和 1× 外接屏验证。[设置目录选择器](luna-styles-migration.md#macos-系统目录选择2026-12-02)的系统合成取消、选取和表单回填已通过。物理触摸框选、系统菜单物理点选，以及进程图表等其他控件的跨屏 DPI 变化仍待验收。 |
| 真机与系统服务 | Android/鸿蒙真机日志、应用操作及布局/截图采集，投屏工具栏的物理设备按键，系统剪贴板回读。各组 Windows 模拟设备实窗和真实进程指标的覆盖范围见上表。 |
| 干净安装与升级 | Windows x64 NSIS 和 macOS arm64 DMG 的干净安装及 dev.5 升级按下方运行链接分别追踪。 |
| MIT 发行 | 按总 runbook 继续追踪 Licia 等实际传递输入与对应发行单元。Luna 实现合入和 renderer 验收完成，项目整体许可证及最终发行制品仍由总发行流程核定。 |

### 安装后检查的入口

在 GitHub 托管运行器的 Windows NSIS 和 macOS DMG 安装检查中，`node script/check-luna-package.mjs <已安装的 resources 目录> [同一次构建的 dist 目录]` 比较完整 renderer 文件清单及逐文件内容、随包 notices、16 份历史署名和 MIT 段。它在 ASAR 和实际 resources 文件（含 unpacked）中查找基线 `87e36e54` 的五种 WOFF 字节和对应的连续 Base64 表示，打印 renderer、散装字体和 notices 的 SHA-256。安装器与 ASAR 的 SHA-256 沿用同一安装检查的输出，Windows 另记录安装器 Authenticode 状态，macOS 在安装副本上执行严格签名检查。

本地用新建的 ASAR 比对了同一 staging 的 renderer 和 notices。把六个历史 icon.css 的 WOFF 分别以二进制和 Base64 嵌在 unpacked 测试文件中，12 次均按对应文件报错。该夹具用于检查检测能力。实际双平台干净安装和从 dev.5 升级的结论以运行器记录为准。

提交 `3a18e804` 的 Windows x64 NSIS 和 macOS arm64 DMG 已通过干净安装。两份安装副本各有 40 个 renderer 文件与同次构建逐字节一致；Windows 检查 184 个 unpacked 文件、共 7,504 个资源文件，macOS 分别为 185 和 7,490。两边均检出完整的 16 份历史包声明，五种原字体匹配数均为零。Windows 记录 Authenticode 为 NotSigned，macOS 安装副本通过严格代码签名检查。安装器、ASAR 与 notices 的完整 SHA-256 均在对应日志中。[Windows 干净安装](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46849315458/job/143351476173) · [macOS 干净安装](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46849315458/job/143363099829)

同一提交从 dev.5 升级的 Windows 安装副本通过同样的检查，ASAR 哈希与其干净安装一致。macOS 升级作业首次因托管 arm64 运行器容量取消，已单独重试。升级、启动烟测和安装后资源核对的各平台结果可在该工作流逐项查看。[Windows 升级](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46851572947/job/143371314408) · [两平台升级运行](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46851572947)
