# MIT 迁移长期 Runbook

**日常开发在 master 继续。** 当前桌面和独立 CLI/MCP 沿用各自现行的 AGPL 声明。每次从当时的主干选一个有明确边界的组件，独立实现、验证、合入；其余组件保留原实现。最终目标是自有代码采用 MIT，Windows x64 和 macOS arm64 的目标安装包排除强 copyleft 组件，并保留免配置 USB iOS。逐文件来源、历史安装包哈希和解包命令见[来源与制品清单](mit-migration.md)。

## 当前进度

2026-12-04，Echo 已启动的批次全部合入远端 `master`，见 [合入记录](echo-migration.md#近期合入记录)。下轮维护以 [Echo 剩余范围与验收](#echo-剩余范围与验收) 为入口。

2026-12-02 核对到 `master` 的 `34c194dc`。桌面和独立 CLI/MCP 继续沿用各自的 AGPL 声明。最终许可切换仍需在同一源码提交上核验两平台安装包和 CLI tgz。

| 组件 | 已合入与已验证 | 下一步 |
| --- | --- | --- |
| Echo 与共享窗口 | 鸿蒙 HiLog 主进程会话 [#159](https://github.com/MonsterXia/scrcpy-plus/pull/159)、桌面原生右键菜单 IPC [#162](https://github.com/MonsterXia/scrcpy-plus/pull/162) 及 renderer 菜单桥 [#169](https://github.com/MonsterXia/scrcpy-plus/pull/169) 已合入。[109 项 Echo 来源](echo-migration.md)和[桌面构建输入](desktop-context-menu-migration.md)记录了已替换与仍随包的路径。截图面板的 PNG 转换见 [#195](https://github.com/MonsterXia/scrcpy-plus/pull/195)。 | macOS 原生菜单和合并镜像右侧菜单已用合成输入复验，待物理点选、多屏及两路真机画面。用两台授权设备复验 HiLog 断连、关闭与重开。 |
| hdckit | 设备发现 [#153](https://github.com/MonsterXia/scrcpy-plus/pull/153)、主机握手与连接 [#172](https://github.com/MonsterXia/scrcpy-plus/pull/172)、客户端与服务退出 [#177](https://github.com/MonsterXia/scrcpy-plus/pull/177)、目标就绪与 shell [#179](https://github.com/MonsterXia/scrcpy-plus/pull/179)、端口映射 [#182](https://github.com/MonsterXia/scrcpy-plus/pull/182)、文件收发与应用安装 [#183](https://github.com/MonsterXia/scrcpy-plus/pull/183)、流式 HiLog [#184](https://github.com/MonsterXia/scrcpy-plus/pull/184) 和 UITest 主机 RPC [#186](https://github.com/MonsterXia/scrcpy-plus/pull/186) 已合入。macOS USB 真机已验证设备发现、只读 shell、HiLog 关闭重开和并发显示尺寸查询。JPEG 捕获开始、停止与监听交接已合入 [#187](https://github.com/MonsterXia/scrcpy-plus/pull/187)。各批契约和复验命令见[客户端记录](hdckit-migration.md)。 | [#205](https://github.com/MonsterXia/scrcpy-plus/pull/205) 已迁移布局、尺寸、触摸和文本 RPC。[#219](https://github.com/MonsterXia/scrcpy-plus/pull/219) 和 [#240](https://github.com/MonsterXia/scrcpy-plus/pull/240) 已迁移控制连接引导及设备代理兼容性检查。接续代理写入、启动退出和映射分配；复验双设备隔离、物理拔插、真机画面和同源安装版。 |
| Luna | 16 个包的独立实现通过 10 个代码 PR 合入，首个包含全部实现的提交为 `3caf45c7`。Windows 联合构建核对 196 个生成文件，定向测试 52/52。[逐包 PR 与联合 CI](https://github.com/MonsterXia/scrcpy-plus/pull/181) · [组件验收](luna-migration.md) | macOS 五处生产表格的双语和明暗主题实窗已由 [#217](https://github.com/MonsterXia/scrcpy-plus/pull/217) 核验。继续复验物理输入和真机。对同源干净安装和升级制品核对字体、哈希及 notices。8 个包的公开入口仍用到 Licia。 |
| Licia | [#164](https://github.com/MonsterXia/scrcpy-plus/pull/164) 已替换 456 个深路径中的 6 个，覆盖平台检测、对象标签、JS 和类型生成。字符串与路径 [#189](https://github.com/MonsterXia/scrcpy-plus/pull/189) 再替换 5 个。类型判断 [#200](https://github.com/MonsterXia/scrcpy-plus/pull/200) 再替换 21 个。浏览器 DOM [#220](https://github.com/MonsterXia/scrcpy-plus/pull/220)、[#243](https://github.com/MonsterXia/scrcpy-plus/pull/243)，函数包装和重叠请求 [#223](https://github.com/MonsterXia/scrcpy-plus/pull/223)、[#239](https://github.com/MonsterXia/scrcpy-plus/pull/239)，截图编码 [#237](https://github.com/MonsterXia/scrcpy-plus/pull/237) 已合入。`34c194dc` 的 51 个 TS 模块与随包声明清单逐名一致，累计 51/456。常规及 fallback 验证见[模块清单](licia-platform-migration.md)。 | 余下 405 个模块仍取自导入的 JS。按应用、hdckit、Luna 和打包脚本的实际调用拆批。 |

桌面 preload 的三个桥接对象及设备 IPC 分派已有[#222](https://github.com/MonsterXia/scrcpy-plus/pull/222)、[#235](https://github.com/MonsterXia/scrcpy-plus/pull/235) 的[验证记录](desktop-preload-migration.md)。设备进程和应用列表的当前边界分别见[#227](https://github.com/MonsterXia/scrcpy-plus/pull/227)、[#241](https://github.com/MonsterXia/scrcpy-plus/pull/241)，布局 XML 和坐标见[#245](https://github.com/MonsterXia/scrcpy-plus/pull/245)。HOScrcpy 与 Hypium 的载荷签名后续已分别复验于[#224](https://github.com/MonsterXia/scrcpy-plus/pull/224)、[#232](https://github.com/MonsterXia/scrcpy-plus/pull/232)，二者的再分发授权继续逐项核对。

Windows iOS 媒体裁剪 [#154](https://github.com/MonsterXia/scrcpy-plus/pull/154) 合入 `62eda296`，Android USB 三个 libusb 示例裁剪 [#160](https://github.com/MonsterXia/scrcpy-plus/pull/160) 合入 `aad4ee87`。组合提交 `12feb188` 在 Windows 升级安装后同时检查两项。同一提交的 macOS arm64 封装与安装烟测在运行器重试后通过。Windows iPhone 读写真机验收由 [#148](https://github.com/MonsterXia/scrcpy-plus/pull/148) 跟踪，Android 在 macOS arm64 的直连、外部 ADB 复用和物理拔插已由 [#198](https://github.com/MonsterXia/scrcpy-plus/pull/198) 验证，Windows x64 的对应验证仍待完成。[组合验收运行](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46690721362/attempts/2)

### 2026-12-02 并行批次合入记录

本轮从 `0a0c8667` 拆分，各组件按独立 PR 审查与合入。下表给出主干合入点和可复验的组件记录。

| 组件 | PR 与合入提交 | 已验证范围和下一步 |
| --- | --- | --- |
| [hdckit JPEG 捕获](hdckit-uidriver-screen-capture.md) | [#187](https://github.com/MonsterXia/scrcpy-plus/pull/187) · `9c8a1ccf` | 开始、停止和监听交接已迁移。主机回归 112/112。待真机 JPEG、断连恢复和安装版。 |
| [iOS 签名器](ios-signing-migration.md) | [#188](https://github.com/MonsterXia/scrcpy-plus/pull/188) · `0ec40978` | macOS arm64 实测替换静态库后重新链接并验证协议应答。待 Windows MSVC、发行材料封存和根助手授权。 |
| [Licia 字符串与路径](licia-platform-migration.md) | [#189](https://github.com/MonsterXia/scrcpy-plus/pull/189) · `85a1b409` | 迁移 5 个模块，累计 11/456。应用 1,619 项通过，常规和 fallback 各 606 项通过、4 项既有 pending。 |
| [hdckit 真机读取](hdckit-migration.md) | [#190](https://github.com/MonsterXia/scrcpy-plus/pull/190) · `d8fd85f7` | 同一鸿蒙 USB 设备两次打开并关闭 HiLog，各收 50 条。两轮各并发查询两次尺寸，四个应答均与原生 RenderService 一致。待双机和物理拔插。 |
| [macOS 原生菜单](desktop-context-menu-migration.md) | [#191](https://github.com/MonsterXia/scrcpy-plus/pull/191) · `813fedcb` | 双语菜单均经系统事件取消、辅助功能点选并验证窗口间回调隔离。待物理点选、多屏及合并镜像右侧菜单。 |
| [iPhone DDI 和冻结助手](ios-frozen-device-services.md) | [#192](https://github.com/MonsterXia/scrcpy-plus/pull/192) · `357bc8a4` | iOS 27.2.1 上验证版本分流。安装版首次等待首帧超时，随后两次会话均取得首帧。待 iOS 17–26 已挂载快速路径、物理拔插及 Windows 真机。 |
| [Android USB 分发](android-usb-distribution.md) | [#193](https://github.com/MonsterXia/scrcpy-plus/pull/193) · `9901c2c0` | macOS arm64 组件 DMG 的两个 binding 均可加载，复用既有 ADB 服务验证通过。Android 实机直连和拔插待验。 |
| [CLI/MCP 快速 email](cli-mcp-migration.md) | [#194](https://github.com/MonsterXia/scrcpy-plus/pull/194) · `9775a213` | 已核对上游规范修订、实际构建输入和 tgz 声明。剩余完整 URI、emoji、Base64、datetime 及自有代码授权。 |
| [Echo 截图转 PNG](echo-migration.md) | [#195](https://github.com/MonsterXia/scrcpy-plus/pull/195) · `5b1ed8ac` | 四组图像与基线逐字节一致，双语截图面板和异常透传已验。应用 1,617 项通过。待真机、系统剪贴板粘贴和 Windows 安装版。 |

### 第二批并行合入记录

以下组件均可从对应合入提交独立复验。

| 组件 | PR 与合入提交 | 已验证范围和下一步 |
| --- | --- | --- |
| [iPhone 原会话重连](ios-frozen-device-services.md) | [#197](https://github.com/MonsterXia/scrcpy-plus/pull/197) · `3580fe5a` | iOS 27.2.1 物理拔插后原投屏会话恢复并导出 PNG，租约释放。待 17–26 已挂载 DDI 和 Windows 真机。 |
| [Android USB](android-usb-distribution.md) | [#198](https://github.com/MonsterXia/scrcpy-plus/pull/198) · `4dfc33fb` | macOS 小米真机直连、外部 ADB 复用和物理拔插均通过。待 Windows x64 真机。 |
| [签名器许可材料](ios-signing-migration.md) | [#199](https://github.com/MonsterXia/scrcpy-plus/pull/199) · `387701b9` | 构建时为签名器的传递依赖 apple-codesign-quick 0.1.0 收录 LGPL-2.1-or-later 的许可正文。根签名器授权及分平台重链接材料继续单列验收。 |
| [Licia 类型判断](licia-platform-migration.md) | [#200](https://github.com/MonsterXia/scrcpy-plus/pull/200) · `4ba18626` | 独立实现 21 个深路径，累计 32/456。接续数组、浏览器 DOM 等实际调用。 |
| [iOS 工作区实时日志](ios-frozen-device-services.md) | [#201](https://github.com/MonsterXia/scrcpy-plus/pull/201) · `8e62487c` | macOS 配对 USB 日志由仓内传输订阅，原冻结助手、候选源码和新冻结助手各读 10 行并验证取消。记录解码和 11 个冻结依赖仍在。 |
| [HOScrcpy 设备库](hoscrcpy-device-libraries.md) | [#202](https://github.com/MonsterXia/scrcpy-plus/pull/202) · `bf584cf4` | 六个 ELF 的哈希与上游发行 JAR 逐一一致，已解析内嵌证书。载荷签名、证书链和再分发授权待核。 |
| [MIT 安装包预检](mit-migration.md) | [#204](https://github.com/MonsterXia/scrcpy-plus/pull/204) · `509e7677` | 在 dev.5 暂存目录保留原 14 项阻断，同时单列根签名器 AGPL 声明。待签名器替换或获授权后复核。 |
| [UiDriver 查询与输入](hdckit-migration.md) | [#205](https://github.com/MonsterXia/scrcpy-plus/pull/205) · `a776b2dc` | 候选回归 120/120。鸿蒙真机验证并发尺寸与布局读取；手势和文本经受控 RPC 验证。接续设备代理生命周期。 |
| [macOS 合并镜像菜单](desktop-context-menu-migration.md) | [#206](https://github.com/MonsterXia/scrcpy-plus/pull/206) · `0bd014c2` | 在合成页面上验证合并右侧及拆分后的原生菜单。实体键鼠、多屏和两路真机仍待验收。 |

### 两平台安装包与 CLI 的同提交复验

本次取桌面主干 `09bc59246a7e02761407a756165edc7da9e57489`，分别验证 Windows x64 安装器、macOS arm64 磁盘映像与平台无关的独立 CLI 包。源码包括以下已合入的组件。

| 组件 | 主干合入与证据 | 验证范围 |
| --- | --- | --- |
| Echo 资源与构建 | [#207](https://github.com/MonsterXia/scrcpy-plus/pull/207) · `6775a30d`，[#215](https://github.com/MonsterXia/scrcpy-plus/pull/215) · `ff70e6f6` | [设备归档准备](echo-migration.md)按固定哈希处理下载和中断恢复；[三个 Vite 入口](echo-vite.md)的 42 个生产输出与基线逐文件一致。 |
| Echo 端口映射输入 | [#216](https://github.com/MonsterXia/scrcpy-plus/pull/216) · `fdfe9284` | 新入口经[桌面弹窗](echo-migration.md)在英文浅色和中文深色下复验，设备应答来自夹具。 |
| Luna 表格 | [#217](https://github.com/MonsterXia/scrcpy-plus/pull/217) · `7c0f84ad` | [五处生产表格](luna-grid-migration.md)共验 20 个语言、主题和窗口组合。设备列表数据来自夹具，进程工具窗读取本机 Electron 进程。 |
| Electron 声明 | [#203](https://github.com/MonsterXia/scrcpy-plus/pull/203) · `09bc5924` | [安装验收](electron-runtime.md)比对两平台 Electron 及 Chromium 声明与各自分发原件。 |
| CLI/MCP | [#212](https://github.com/MonsterXia/scrcpy-plus/pull/212) · `4a4b2297` | [Zod emoji](cli-mcp-migration.md)已追到上游实现变更，并核对实际 tgz。 |
| 设备应用与运行库 | [#214](https://github.com/MonsterXia/scrcpy-plus/pull/214) · `131d2aed`，[#218](https://github.com/MonsterXia/scrcpy-plus/pull/218) · `e401c470` | [Hypium](hypium-device-agent.md) 1.1.0 的摘要与历史安装包相符，所查发行包列出的五个其他版本未与它匹配。[WDA IPA](wda-apple-materials.md) 内 Apple 模板和框架已对到 Xcode 16.4。这两项的再分发授权仍待核。 |

在该源码上执行 `npm run build:cli -- --metafile-dir <目录>`、`npm pack ./dist/cli` 和 `npm_config_offline=true npm run check:automation-package`。tgz 有 7 个文件，SHA-256 为 `c5e3bf765a5c85c2b0516dbb400e4fb8e97e2eb005a0daeaafe1c5f7e9023458`，与 #212 记录相同。离线安装后验证了 CLI schema、MCP 的 44 个工具及两入口的无服务应答。包内 LICENSE 与该提交根文件相同。

[联合 CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46848403574) 启用了 dev.5 升级检查和 Windows 中文界面测量。以下摘要来自安装后的 ASAR 和实际安装器。

| 平台 | 安装器 SHA-256 | 已安装 app.asar SHA-256 |
| --- | --- | --- |
| Windows x64 | `a97f5093cd5af831a84e6bc6f0513999e3928809f6ac5d997038285555f0b64d` | `b507151584dc531fcadb4ec3f5bae5c004d20771e2650de8c84ce2c3c4a86f1b` |
| macOS arm64 | `3c58a986bf19ad9caafa477300773c8a52ecbf653c75b0963a619c75727996d6` | `e5b1d00bf38b32f717562b338e892483aa2e244b9f08f5cb597f165821fef7b8` |

Windows 从 dev.5 升级后通过安装烟测。CI 附件含 100%、125%、150% 三档缩放的测量 JSON 及明暗主题的六张截图，三个 JSON 的提交号均与本轮源码一致。[Windows 安装作业](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46848403574/job/143348006326)

macOS 首次打包时，node-gyp 重建 usb 模块遇到网络连接超时。相同源码重跑后，arm64 DMG 打包、dev.5 升级和安装应用启动均通过，联合 CI 最终成功。两平台使用现行许可的 CI 安装包；正式签名、公证、实体设备和 MIT 发行收口仍按各自验收项跟踪。[macOS 重跑作业](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46848403574/job/143359598503)

## 分支与交付节奏

- 日常功能、修复、CI 和现有许可证下的开发构建继续走现有流程。涉及遗留模块的修复照常合入。该模块的迁移负责人在候选分支同步修复及其回归用例。
- 首批联合试验的候选提交见交接记录。已交付的组件可由对应 PR 和主干合入 SHA 定位。每个交付分支从最新 master 切出，例如 `codex/mit-hdc-ports`，只带入该组件的实现、必要声明、直接测试和说明。首批候选提交见下表。整条试验分支不作为合并单位。
- 一次 PR 解决一个可独立回退的行为边界。文件夹跨越多个功能时，按可调用接口切分。正常功能和迁移同时改到同一处，先保留主干最新行为，迁移分支更新契约和测试后再合入。
- 普通 PR 运行项目原有检查及受影响模块的验证。专门的 MIT 候选才做完整许可验收。最终切换前，根 LICENSE、桌面与 CLI 包元数据、发行页各自准确反映实际范围。组件状态独立更新，发布标签和旧制品保留原声明。
- 迁移 PR 出现回归，单独回退对应组件提交，恢复原调用路径与当时许可声明；后续主干功能继续交付。若涉及安装、配对、设置或缓存，先证明旧实现仍能读取新数据并完成中断清理。
- 每批合入后先保存复验证据和必要的制品哈希，再清理本批生成的重复安装包、解包目录、编译中间文件和临时测试配置。删除前确认归属及其他会话是否仍在使用，清理后核对可用空间。保留未合入改动、唯一真机记录和仍在使用的缓存；清理后从队列认领下一项可执行任务，优先复用现有工作树。结束使用后归档干净的独立工作树。

## 组件队列

“候选”表示实现位于支线，仍待从最新主干单独验收。“待开始”表示主干继续使用当前实现。后续在状态列登记 PR、合入 SHA、验证平台及遗留项。顺序优先考虑边界清晰、能单独回退的模块，iOS 长周期真机验证可以并行。

贡献者可在仓库 Issue 或草稿 PR 中认领表内组件，写明负责的接口、基线及验证平台。从最新 `origin/master` 切出组件分支即可开始。下表的本地候选 SHA 供维护者定位试验记录；需要接续候选代码时，由维护者在该组件的分支或草稿 PR 中交接。

共享 preload 已随 [#120](https://github.com/MonsterXia/scrcpy-plus/pull/120) 合入。窗口与 IPC 的后续工作从[当前进度](#当前进度)和[桌面构建输入](desktop-context-menu-migration.md)选择。

| 组件与边界 | 支线起点 / 主干状态 | 单独合入所需证据 |
| --- | --- | --- |
| 鸿蒙端口映射，`src/main/lib/hdc/port.ts` | [PR #115](https://github.com/MonsterXia/scrcpy-plus/pull/115) 已合入 `8e48309`，桌面 IPC 与 USB 真机已验收 | 桌面和自动化列出、建立、删除正反向映射；两台设备的结果隔离，断连、失败应答和清理行为与主干一致。只切换这一组 IPC。 |
| 共享 Electron preload | [PR #120](https://github.com/MonsterXia/scrcpy-plus/pull/120)，基线 `11c9e42`，候选 `4f0c36a`；[接口、回退与 macOS Electron 验收](shared-preload-migration.md)，已合入 `60dea04`（必需 CI 四项通过） | 从调用方列出完整桥接方法、参数与返回类型，核对事件退订、文件对话框、主题/标题栏和 F12 开发工具；覆盖已有窗口正常启动。 |
| 语言、日志、设置和主题 | 从 `11c9e42` 拆出候选 `d91fa1c`。[契约、验收与回退](shared-preferences-migration.md)，macOS 双语 Electron 与最终 CI 通过，[PR #118](https://github.com/MonsterXia/scrcpy-plus/pull/118) 已合入 `d4b4be2` | 旧语言设置仍可读，未知键、占位符、系统语言及手动切换可用。运行 i18n 检查和双语 Electron 验收。 |
| 图标与字体 | 从 `11c9e42` 拆出候选 `dd7ed2b`，[素材与解包验收](ui-assets-migration.md)。Windows x64 安装版在 100%、125%、150% 缩放和两种主题下通过字形与裁切检查，审查与合入记录见 [PR #122](https://github.com/MonsterXia/scrcpy-plus/pull/122) | 检查图标名与 CSS 的调用关系，复跑生成器；验证明暗主题、默认应用图标、Windows 中文回退字体。解包检查移除的 WOFF、TTF 及旧 SVG。 |
| 共享窗口、组件和样式 | 窗口管理器 [#127](https://github.com/MonsterXia/scrcpy-plus/pull/127) 合入 `6299559`，[窗口验收](shared-window-manager-migration.md)。公共弹窗 [#130](https://github.com/MonsterXia/scrcpy-plus/pull/130) 合入 `edf077d`，[交互验收](shared-dialog-migration.md)。应用日志终端 [#136](https://github.com/MonsterXia/scrcpy-plus/pull/136) 合入 `ae55c78`，[接口与验证](shared-log-terminal-migration.md)。文件与视频预览 [#137](https://github.com/MonsterXia/scrcpy-plus/pull/137) 合入 `a9d4d7e`，[实窗验收](shared-preview-migration.md)。“关于”窗口 [#139](https://github.com/MonsterXia/scrcpy-plus/pull/139) 合入 `e895698`，[实窗验收](shared-about-migration.md)。Electron 进程工具窗 [#140](https://github.com/MonsterXia/scrcpy-plus/pull/140) 合入 `42cdccd`，[接口与验收](shared-process-migration.md)。公共工具窗容器 [#142](https://github.com/MonsterXia/scrcpy-plus/pull/142) 合入 `45b1141`，[布局与许可](shared-tool-window-migration.md)。投屏工具栏按钮基线 `45b1141`，[调用边界、验收与回退](shared-toolbar-icon-migration.md)。[#145](https://github.com/MonsterXia/scrcpy-plus/pull/145) 已合入 `8e4b259`。macOS arm64 实窗已验，Windows 原生交互和物理设备按键待复验。 | 按窗口拆分管理器、终端、共用弹窗、文件预览等。用其各自调用方验证多窗口生命周期、焦点、取消、事件清理和两种语言。 |
| Echo 桌面与鸿蒙工具 | 桌面菜单 [#119](https://github.com/MonsterXia/scrcpy-plus/pull/119)：`11c9e42` → `bd33814`。macOS arm64 / Electron 45 双语菜单实测，两版 13 项契约通过。Windows 自绘标题栏交互待核。<br>桌面启动与退出 [#129](https://github.com/MonsterXia/scrcpy-plus/pull/129)：`bd33814` → `2bc299b`。macOS 验证重启、单实例、CLI 就绪及清理。<br>桌面配置入口 [#131](https://github.com/MonsterXia/scrcpy-plus/pull/131)：`2bc299b` → `3d39ac6`。macOS Electron 基线、候选、回退版共用同一隔离配置，真实 IPC 与磁盘读写通过。<br>闲置工作区 Copyable [#132](https://github.com/MonsterXia/scrcpy-plus/pull/132)：`3d39ac6` → `d3a43b9`。macOS 上两版的 39 个渲染产物哈希相同，两个现用复制按钮通过测试。<br>工作区面板偏好 [#133](https://github.com/MonsterXia/scrcpy-plus/pull/133)：`d3a43b9` → `10a2fb8`。macOS Electron 实测三组控件落盘并可回退读取。回退也恢复旧版布局权重 IPC 克隆限制。<br>HDC 进程读取 [#128](https://github.com/MonsterXia/scrcpy-plus/pull/128)，基线 `bd33814`。同步 `d3c7be6` 后，macOS arm64 的真实 Electron IPC 和 CLI 在同一台已授权 USB 鸿蒙设备上各读到 192 行，192 对 PID 与进程名吻合，两端均返回参数列。进程读取合入点为 `2a964a9`。<br>鸿蒙包名称枚举 [#134](https://github.com/MonsterXia/scrcpy-plus/pull/134) 以 `10a2fb8` 为基线，同步 `2a964a9` 后用同一台 USB 设备逐项比对，桌面 IPC 和 CLI 的全量 209 项、仅用户包 9 项均一致。960 组基线样例通过，合入点为 `93d0797`。<br>投屏帧图像加载器 [#135](https://github.com/MonsterXia/scrcpy-plus/pull/135)：`10a2fb8` → `9cb8605`。在 macOS Electron 45 通过 Chromium 验证 JPEG 解码、绘制、加载失败和取消。鸿蒙投屏取点 [#138](https://github.com/MonsterXia/scrcpy-plus/pull/138) 以 `ae55c78` 为基线。同步 `93d0797` 后，macOS arm64 用真实投屏画布操作同一台 USB 鸿蒙设备。竖屏两档均通过点按、跨标记拖动与释放，手机测试页确认落点，两档实测帧均为 542 × 1206。横屏及留白边界由基线对照覆盖，设备未切换横屏。12,900 组客户端观测及独立复核的 162,206 个等比半像素点与基线一致。各批单独回退对应 PR 即恢复原实现，详细证据见各 PR。 | 分开处理主进程生命周期/菜单、HDC 服务、工作区面板、投屏和输入。每次记录 IPC、设备上下文、并发/断连、会话释放和相应回归；采集、坐标与输入改动另用真机验证。 |
| USB iOS 配对与只读服务 | [PR #123](https://github.com/MonsterXia/scrcpy-plus/pull/123) 从 `c4ed44e` 拆出[已配对只读候选](ios-usb-paired-reads.md)，基线 `11c9e42`，已同步 `2a964a9`。macOS arm64 冻结助手已读应用、媒体和共享文稿；实物拔插后确认同一设备重连并复读成功。已合入 `55343a95`，Windows x64 已通过配对读取、物理拔插和同机复读，见 [#148](https://github.com/MonsterXia/scrcpy-plus/pull/148) 和[验收记录](ios-usb-windows-acceptance.md) | 验证设备选择、证书校验、拔插和重连、媒体与共享应用文稿路径。两平台已配对读取和同机拔插均有实测记录；首次信任、冷启动与续签另验。 |
| USB iOS 应用写入与清理 | [PR #125](https://github.com/MonsterXia/scrcpy-plus/pull/125) 从 `c4ed44e` 拆出[应用写入候选](ios-usb-app-writes.md)。macOS 真机安装/卸载、拒绝、取消及跨版本恢复通过；已接回只读组件合入提交 `55343a9`，同步主干 `93d0797`。已合入 `7ab82b2e`，Windows x64 已通过坏包拒绝、上传中断和双向暂存恢复，见 [#148](https://github.com/MonsterXia/scrcpy-plus/pull/148)；2026-12-04 补验的有效签名 IPA 安装、精确查询、卸载与清单比对均通过，见[验收记录](ios-usb-windows-acceptance.md#有效签名-ipa-2026-12-04) | 保留原恢复记录格式。首次信任、冷启动 Runner、签名与续签不属于本轮。 |
| USB iOS 首次配置、启动与工作区余项 | [#158](https://github.com/MonsterXia/scrcpy-plus/pull/158) 合入 `3a0738b9`。助手可通过已配对 USB 查询 iOS 17–26 上已挂载的个性化 DDI；首次挂载和未命中后的回退继续使用旧后端。[调用路径与验证记录](ios-frozen-device-services.md) | 在 Windows 和 macOS 真机复验已挂载、冷启动及拔插重连。继续分批迁移 DDI 挂载、RSD/CoreDevice/DVT、WDA、进程/日志/Web Inspector、签名与续签，保留首次信任、实际投屏和安装包自包含能力。 |
| 无线 AirPlay | [PR #126](https://github.com/MonsterXia/scrcpy-plus/pull/126) 已合入 `0ed39c72`，临时下线无线接收，基线 `d4b4be2`。114 项定向、双语桌面及 USB 基线证据见[组件记录](airplay-retirement.md)。该 PR 记录双平台干净安装及 dev.5 同目录升级结果。 | 独立确认产品入口、设备发现、自动化能力和构建资源一致；验证 USB iOS 仍可用。对干净安装和旧目录升级逐一检查原生接收器。 |
| 独立 CLI / MCP | [PR #121](https://github.com/MonsterXia/scrcpy-plus/pull/121) 核对[双入口、内嵌依赖及 tgz](cli-mcp-migration.md)，macOS dev.4/dev.5 互通已测，#126 合入后已重验 tgz。沿用 AGPL，自有授权及部分依赖片段条款待核 | 按实际打包输入查明各项贡献的授权或替换实现；测试 CLI/MCP 公共协议、错误及新旧桌面互通，并解开 tgz 核对两个入口和 notices。 |
| 原生资源与依赖 | [PR #124](https://github.com/MonsterXia/scrcpy-plus/pull/124) 已合入 `81d0c60`，基线 `ba77896`。已[复核 dev.5 原生材料](dev5-native.md)并记录双平台及 CLI 共 148 项。[Hypium 1.1.3 模拟器复验](hypium-device-agent.md#arm64-113-在-uitest-6023-上的实测)已验证 TCP 控制、布局、拖动与 JPEG 重开；保留输入法首用页阻断样例，基本模式下两次文本读回通过。 | 查明 HDC、Hypium、HOScrcpy、Android USB/libusb、WDA/签名器、Electron/FFmpeg 和 Windows 安装器插件的版本、构建来源和随包条款。需要替换时按单个后端验收；已明确的第三方许可保留署名及对应材料。 |
| MIT 安装包 | [PR #117](https://github.com/MonsterXia/scrcpy-plus/pull/117) 已合入 `ba77896`，基线 `11c9e42`。macOS arm64 打包回归 10/10、现有 dist 负向检查、双平台日常封装 CI 和独立复核通过。最终三份同源制品待验。 | 用同一源码版本审查两平台成品和 CLI tgz，核对源码清单、二进制哈希、嵌套依赖、许可证和声明后，才切换对应发行单元。 |

## 待处理的许可事项

以下任务按组件认领，基线为 `1bd0df6`（2026-12-01）。dev.5 的解包记录证明旧版分发过相应文件。关闭任务时，把组件 PR、验收提交、目标平台及成品内的文件或哈希填回本节。项目整体和两个发行单元的许可切换按下方[发行收口](#mit-发行收口)执行。

| 组件 | 待处理项 | 关闭条件 |
| --- | --- | --- |
| 桌面与共享窗口 | 桌面沿用 AGPL-3.0。[PR #162](https://github.com/MonsterXia/scrcpy-plus/pull/162) 合入 `33995242`，独立实现 `showContextMenu` 主进程端，基线 `87e36e54`。[Echo 与 electron-share 逐文件产物、既有合入点及 Windows 验收](desktop-context-menu-migration.md)已登记。renderer 菜单桥随 [#169](https://github.com/MonsterXia/scrcpy-plus/pull/169) 合入 `735eb461`，Windows 双语实窗已验证回调返回发起窗口。 | 按窗口或 IPC 验证独立实现、调用契约和已移除的路径。macOS 原生菜单已由 [#191](https://github.com/MonsterXia/scrcpy-plus/pull/191) 验证，物理点选仍待验收，见[菜单验收](luna-grid-migration.md)。Echo 其余代码与素材一并纳入[四项上游重写验收](#四项上游重写验收)。 |
| 独立 CLI / MCP | [PR #155](https://github.com/MonsterXia/scrcpy-plus/pull/155) 合入 `89874bf6`。实现 `77ddb9f` 补齐入包的 E.164 和 IPv4 两处书籍示例使用依据及两个原始回答的修订署名。Windows x64 重建、解包、43 项定向及候选双入口对 dev.3 安装版状态互通通过。[输入图、tgz 哈希与反向互通限制](cli-mcp-migration.md#152-后的内嵌片段复核) | tgz 沿用 AGPL-3.0。仍需自有代码和文档的改授依据及 datetime 改编的处置。[#221](https://github.com/MonsterXia/scrcpy-plus/pull/221) 替换了独立 MCP 中 Zod 生成 JSON Schema 使用的 Base64 正则，运行时校验继续使用 Zod。[#236](https://github.com/MonsterXia/scrcpy-plus/pull/236) 从独立 MCP 制品移除了未使用的 SDK provider 及其中完整 URI 和 URI-reference 表达式。emoji 的上游沿革与实际 tgz 已由 [#212](https://github.com/MonsterXia/scrcpy-plus/pull/212) 核对。快速 email 的规范修订及实际 tgz 已由 [#194](https://github.com/MonsterXia/scrcpy-plus/pull/194) 核对。反向复验需覆盖旧客户端重复使用 Windows profile 的 ACL 错误。 |
| iOS USB 冻结助手 | [PR #158](https://github.com/MonsterXia/scrcpy-plus/pull/158) 合入 `3a0738b9`，从 `87e36e54` 拆出独立查询（`6293b65`、`0aebc7b`），用于确认 iOS 17–26 上已挂载的个性化 DDI。Windows x64 环回 TLS、旧挂载回退与助手冻结已验。11 个锁定包均仍在本次 PYZ；真机待验。[调用映射、制品及回退记录](ios-frozen-device-services.md) | 独立实现或采用授权明确的替代后端，保留免配置体验。用干净环境重建两平台助手，核对锁文件、冻结 PYZ、随包源码和元数据，确认这些组件已退出。iOS 27.2.1 的版本分流、冻结助手和安装版首帧由 [#192](https://github.com/MonsterXia/scrcpy-plus/pull/192) 复验。17–26 的已挂载快速路径仍待真机正向验收。已合入的读写能力在 macOS 有真机证据，Windows USB 专项由 [PR #148](https://github.com/MonsterXia/scrcpy-plus/pull/148) 跟踪。 |
| iOS USB 助手依赖的许可冲突 | [两包溯源与 dev.5 复验](ios-helper-dependency-provenance.md)，基线 `87e36e54`，[PR #161](https://github.com/MonsterXia/scrcpy-plus/pull/161) 合入 `7705899d`。两端 PYZ 各有 6 个对应模块。`remotezip2==0.0.2` 的行为改动追到 MIT 上游 PR #29，现有 wheel 声明仍冲突。`pytun-pmd3==3.0.3` 的 fork 平台实现仍缺许可澄清；wheel 内 Wintun SDK 已与官方原件比对。 | 待冻结助手线裁去远端 IPSW 读取或改用明确来源，解除用户态 RSD 对内核 TUN 的导入；若保留原包需补齐对应授权。重建 Windows x64 和 macOS arm64 助手，复验调用、PYZ、散装文件及 notices 后关闭。 |
| iOS 签名与续签 | 根助手 0.1.0 仍声明 AGPL-3.0。基线 `87e36e54`，[PR #156](https://github.com/MonsterXia/scrcpy-plus/pull/156) 合入 `7b719e41`。实现 `f3f5920` 补齐 isideload 的 MIT 原文。已核对 dev.5 两端签名器、388 项 notices、分平台编译输入和动态导入，见[贡献来源、制品哈希及签装续签契约](ios-signing-migration.md)。 | 待根助手权利人明确授权或独立替换；macOS arm64 已由 [#188](https://github.com/MonsterXia/scrcpy-plus/pull/188) 验证替换库后重链接。继续补齐 Windows 链接映射和发行制品对应的重新链接材料，解包验证新 notices，在两平台专用设备验收签名、安装及真实七天续签。 |
| Windows iOS 媒体依赖 | [PR #154](https://github.com/MonsterXia/scrcpy-plus/pull/154) 已合入 `62eda296`，实现 `09273ba`。dev.5 的 avcodec 直接导入 libx264、libx265。Windows 冻结排除 PyAV 后，本地 NSIS 解包的 177 个助手 PE 均无这三类 DLL 导入，PYZ 无 av 模块。解包渲染器通过模拟输入的 PNG、H.264 解码和截图回退。[成品哈希、命令与回退](windows-ios-media.md) | 待 Windows x64 已信任 USB iPhone 实测 WDA 首帧、ReplayKit 连续画面、切回截图及拔插重连，记录验收提交。Electron 自带 FFmpeg 的供应商审核见[原生清单](dev5-native.md)。 |
| Android USB 分发 | [PR #160](https://github.com/MonsterXia/scrcpy-plus/pull/160) 已合入 `aad4ee87`，裁剪实现 `1f3f3c2`。Windows 组件包仅少三个示例。Windows x64 NSIS 和 macOS arm64 DMG 从 dev.5 升级后，安装目录的 ASAR 与 unpacked 均通过检查，保留目标 binding、libusb 核心及 notices。[验收提交、成品哈希与命令](android-usb-distribution.md) | Windows 已验证随包 binding 加载、空设备枚举和真实 ADB 服务查询。macOS arm64 组件包的两种 binding 加载、空目标及 ADB 查询已由 [#193](https://github.com/MonsterXia/scrcpy-plus/pull/193) 验证。macOS arm64 的已授权手机直连、外部 ADB 复用及物理拔插已由 [#198](https://github.com/MonsterXia/scrcpy-plus/pull/198) 验证，Windows x64 的对应真机验收仍待完成；libusb 核心继续按其 LGPL 条款处理。 |

**冻结助手的 11 个包**按[包元数据和历史 PYZ 清单](mit-migration.md#python-和原生库的逐项结果)核对。

| 许可证据 | 锁定的发行包 |
| --- | --- |
| `License-Expression` 为 `GPL-3.0-or-later` | `pymobiledevice3==11.57.1`、`pmd-net-addr==0.0.3`、`pmd-net-proto==0.0.3`、`pmd-pytcp==0.3.9` |
| 发行包标记 GPLv3+ | `developer_disk_image==0.3.0`、`ioregistry==0.0.6`、`ipsw-parser==1.9.1`、`opack2==0.2.0`、`pycrashreport==2.0.0`、`pygnuutils==0.1.1`、`pyiosbackup==0.2.4` |

无线 AirPlay 已在 [PR #126](https://github.com/MonsterXia/scrcpy-plus/pull/126) 从主干分发路径移除。最终两平台解包与升级检查继续验证 UxPlay / PlayFair 接收器没有重新进入制品。

## 一个组件如何从候选到主干

1. **定范围。** 在 PR 写清入口、调用方、旧实现来源、替换文件、用户可见行为及回退方法。若涉及共享文件，列出需要保留的其他调用路径。
2. **固定契约。** 在当前 master 记录已公开的 API、协议响应、旧数据、失败/取消与并发结果。用行为样例或测试定义需求，独立编写实现。记录复用材料的来源、版本及实际条款，新写的文件列明适用范围。
3. **在主干基线接线。** 只替换该组件的入口。确认普通桌面、自动化和打包路径使用同一份预期实现。只有该组件的全部调用迁移并验证后，才清理它的旧依赖、打包资源与声明。
4. **验证。** 记录基线与候选 SHA、命令、平台及结果。按影响面选择定向测试、全量测试、Electron 验收、解包或真机操作。模拟输入、已配对设备和首次安装分别记录。更换平台后重新验证原生路径。
5. **回并并观察。** 同步最新主干，重放这段时间的功能改动和缺陷用例，检查 diff 中的旧实现清理范围。按项目既有 PR 流程合入，填入合入 SHA。后续设备或升级回归可以通过回退该组件恢复；在表中更新状态和复现用例。

### 首批端口映射验收

首批交付分支 `codex/mit-hdc-ports` 已单独拆出 HDC 端口映射（`a75fde2`）及 MIT 许可文本（`6953930`），初始差异为两个文件。验收提交 `922d889` 补齐应答兼容性、回归和记录，已通过 [PR #115](https://github.com/MonsterXia/scrcpy-plus/pull/115) 合入。修订测试时同时覆盖直接通过桌面 IPC 的调用和带目标设备上下文的自动化调用。主干上的 iOS、AirPlay、图标、CLI 及打包入口均不属于这个批次。

```sh
node --test test/hdc-port-ipc.test.cjs test/automation-ports.test.cjs test/port-mapping-lifecycle.test.cjs test/automation-usb-ports.test.cjs
npm run build:main
```

桌面 IPC 和 CLI 已在同一台鸿蒙 USB 真机完成正反向回环，清理后原有映射保持一致。多设备隔离及断连由自动化测试覆盖。平台、命令和复验步骤见[组件验收记录](hdc-port-migration.md)。

## MIT 发行收口

- Echo、hdckit、Luna 和 Licia 须分别满足下表的重写条件。同一提交的两平台安装包及 CLI tgz 均须核对四者的实际输入与输出。
- 所有进入目标包的自有源文件和生成物可追溯至独立实现或明确授权。逐项保留第三方原许可、署名、源码提供及适用的重新链接材料。CLI 与桌面的输入图分别核对。
- 在目标提交的干净输出上构建 Windows x64 和 macOS arm64。主干提供 `npm run pack:mit -- --no-publish`，可以在打包前报告已知阻断项。最终还须解包检查 NSIS/DMG、ASAR 和 unpacked、原生库、冻结 Python 模块、IPA、CLI tgz 及更新附件。
- 对每个分发文件记录版本、哈希、来源、许可、随包路径与处置。核对容易漏掉的样例源码、旧缓存和编解码器；来源或许可尚待确认的条目留在对应发行批次。保留旧版升级、三平台设备能力及签名验收记录。
- 当对应发行单元的组件、依赖与成品都满足目标时，在专门的切换 PR 中调整根/包许可、notices、发行说明和元数据，复核最终附件与已验收内容一致。下一版作为第一份满足目标的版本登记。

### 四项上游重写验收

2026-12-01 用户将四项上游实现列为独立重写目标。基线 `87e36e54` 已合入部分 Echo 组件；[导入清单](../../vendor/manifest.json)和[根包依赖](../../package.json)仍列有 hdckit、Licia 和 16 个 Luna 包。各项最新合入范围和剩余验证见[当前进度](#当前进度)。

| 上游及负责人范围 | 关闭条件 |
| --- | --- |
| Echo 派生的应用代码、构建与素材 | 从[上游提交的 109 个条目及跨文件沿革](mit-migration.md#echo-文件沿革)逐项追踪改名、拆分、复制和旧子模块。覆盖 main、preload、renderer、鸿蒙工作区、构建脚本与配置、样式、图标和字体。对仍提供的行为记录独立实现、调用方、合入点及相应的桌面、设备或构建验证。素材记录新来源、生成输入和成品路径；已退役功能记录移除证据。 |
| hdckit 客户端 | 从 `Hdc`、`Client`、`UiDriver` 的公开入口及实际深路径导入梳理传输、目标选择、命令和 UITest。独立实现生产路径及本地超时、断连、并发与清理语义，替换旧 `dist/` 和 Licia 间接调用。在桌面 IPC、CLI、鸿蒙 USB 真机复验受影响行为。原生 HDC、Hypium 和 HOScrcpy 继续按[原生材料清单](dev5-native.md)核对。 |
| Luna 组件 | 按 16 个锁定包记录各自的调用者、组件间依赖和 Licia 导入。覆盖 React 包装、每包共享实现、SCSS、图标、CJS/ESM、类型及 CSS。独立实现现用控件与本地适配，按控件验证键盘、焦点、卸载、双语和主题；数据表另验行高与虚拟滚动。 |
| Licia 工具 | 从应用、hdckit、Luna 和构建/打包脚本追到具体模块及相互依赖，覆盖深路径导入、Node/browser 入口、类型与 fallback 实现。按使用方的行为契约分批替换，在生产构建和对应运行环境验证，检查 vendor 构建与 Vite 扫描生成的入口。 |

每批以公开接口、行为样例及本地回归确定契约，记录独立实现的来源。按[本地依赖构建说明](../../vendor/README.md)逐项核对上游源码、本地补丁和生成物。未使用的源码、备用实现或资源注明最后调用者及移除提交，结合干净安装后的依赖图、构建模块清单、安装包和 tgz 内容证明其已退出。仍需的实现和材料各自登记适用条款与 notices。

组件负责人回填基线、替换或移除提交、验证命令、平台、成品路径或哈希以及待补测项。保留 surunzi 的历史署名、上游提交、原版许可和现存第三方材料声明。在对应组件及发行单元通过验收后，再按实际内容更新中英文 README 的当前依赖说明与随包 notices。

### Echo 剩余范围与验收

来源以 Echo 的 `2b1439ff` 为起点，按 [109 项来源和跨文件沿革](echo-migration.md#109-项逐路径登记) 核对现行输入。已合入的实现及其测试按 [Echo 合入记录](echo-migration.md#近期合入记录) 查证。本节登记本轮结束时未开始的实现、待补来源和待验收项。最后一批鸿蒙截图事务为 [#303](https://github.com/MonsterXia/scrcpy-plus/pull/303)，合入 `a8cbc7e9`。后续维护需要另行启动。

审计在 `4c0fdf97` 取 `src/`、`script/` 和工作流中同时存在于上游树的 73 个同名文本路径，使用 `git blame -w -M --line-porcelain` 在本地核对，38 个可读，35 个缺少中间历史对象。来自上游边界的匹配可能是接口名称、兼容常量或格式。改名、复制、拆分和历史对象缺口继续对照源文件登记、正式构建输入和已合入的独立实现证据。

#### 尚未启动的实现与溯源

| 范围 | 剩余工作与验收条件 |
| --- | --- |
| 鸿蒙共享命令与设备缓存 | 核对 `hdc/base.ts` 的桌面有限命令、历史数组分隔符接口、HiLog 使用的 PID 名称缓存及 WebView 转发复用。沿实际调用方确认数组接口能否退出，再迁移仍调用的读写命令。与 UITest 驱动缓存一起复核设备键和 HDC 服务端点的作用域，验证输出、错误、禁止重复写入、断连和端口重用。 |
| 鸿蒙应用元数据与写入 | 核对 `hdc/bundle.ts` 的应用详情、离线数据和可选商店补全，保留逐应用结果与自动化的离线调用。启动、停止、清数据和清缓存应复用现行设备绑定及成功确认契约，验证命令失败、取消和未知结果。安装、卸载与成功后刷新信号继续分别验收。 |
| 鸿蒙主机生命周期与设备概览数据 | 核对 `hdc.ts` 的二进制选择、外部 HDC 终端、tracker 切换及可选退出清理。把 `getTargets` 的应用层枚举、不可用设备状态、部分失败隔离和 IPC 契约与已有 hdckit 发现实现分别登记。单列概览的属性、内核、内存和双格式分辨率解析，用精确字段名、无 `#` 的内核行、缺失字段和活跃服务切换复验。 |
| UITest 驱动获取与布局调用 | 核对 `hdc/uitest.ts` 冷启动和热缓存路径、布局读取取消、并行使用者及服务端口重用。将已经独立实现的 hdckit RPC、输入与采集租约对应到各调用方，验证取消后初始化、代理、转发及捕获资源的归属。 |
| 桌面概览与布局编排 | 核对 `Overview.tsx` 的设备字段、复制与页面编排，`Overview.module.scss` 和迁入 `Workspace.module.scss` 的样式。布局方面核对 `Layout.tsx`、其样式及 `renderer/main/lib/util.ts` 的剩余剪贴板调用。沿正常设备切换验证旧应答、宽窄窗口、两种主题和两种语言。已登记的布局树、属性、截图、XML 和命中计算继续沿各自记录验收。 |
| 工作区选设备、页面导航和通用样式 | 追踪 `renderer/main/App.tsx`、`store/index.ts`、旧工具栏、设置窗口及 `App.module.scss` 迁到 `Workspace`、`DeviceSwitcher`、`Panel` 和 `SettingsContent` 的路径。核对 `main.scss`、`components/common/loading.tsx` 的当前消费者，以及 `renderer/luna.scss` 中的选中、悬停和间隔行样式。保留平台可用性、旧偏好和窗口切换行为。 |
| 业务词典、类型及共享入口 | 核对 `common/langs/zh-CN.json` 的旧翻译及后续合并内容、`common/types.ts` 残留声明和实际 IPC。已替换的 [preload 合同](desktop-preload-migration.md)、`common/util.ts`、主题生成和启动入口按现有记录核对生产构建映射及安装版。沿实际消费者验证文案、运行时桥和退役路径。 |
| 鸿蒙投屏画布、工具栏与客户端 | 核对 `renderer/screencast/components/{Screencast,Toolbar}` 及样式、`ScreencastClient.ts` 的连接、帧流、输入和释放。沿 `ToolbarToggle` 与 `native-mirror/Toolbar` 追踪复制代码。保留已独立替换的页面会话、指针坐标和帧图像加载，实现和验证仍使用的其余行为。 |
| WebView 混合来源 | 核对桌面面板 TSX 和 SCSS 保留的页头、搜索、状态、焦点、键盘与布局接线，逐项注明来源或处置。保留实际转发归属、页面身份和 Android 专用入口的回归。构建映射与组件许可随来源验证更新。 |
| 发行工作流与包元数据 | 追踪 `package.json`、锁文件、`build.yml` 及拆出的 `update-acceptance.yml` 的旧发行语义。核对 `.gitignore` 对生成目录的处置及实际打包输入。按平台核对签装、产物及发布渠道。`build`、`pack`、设备资源准备和 Vite 各按已登记的独立实现与待验收证据追踪。 |
| 共享窗口与旧子模块 | `electron-share` 是单列来源。复核真实 Electron 输入中的共享 IPC、更新器、启动、窗口或 renderer 辅助层和样式，采纳已有替换记录；如仍带旧实现，注明对应上游提交及许可证。`icon-share` 与旧图标路径按素材来源、生成器及实际产物核对。 |
| 历史材料和成品内容 | 保留 Echo / surunzi 署名、旧版许可证、历史文档和赞助元数据。对品牌图标、SVG、默认图、字体及被移除的资源按生成输入、打包路径和校验值复核。用当前依赖图、Vite source map 和 ASAR 验证旧路径是否仍被复制或随包；对缺失的历史对象继续查证。 |

#### 已有实现仍需补验

| 验收 | 需补证据 |
| --- | --- |
| 鸿蒙与跨平台设备 | 真机复验进程清单和负载、终端首段输出与尺寸调整、断连与重开、两台设备上的 HiLog 暂停、恢复和重连连续性、前台应用、WebView 实际页面检查、端口映射弹窗与遥控按键、布局坐标和截图。端口后端已有 [#115 的 USB 回环证据](https://github.com/MonsterXia/scrcpy-plus/pull/115)。打开 HiLog 会清理设备日志，沿用可清理的测试设备。另验截图传输中拔插或 HDC 服务切换后的缓存与文件清理，以及投屏帧流、键鼠与剪贴板、快速关闭和两设备隔离。 |
| 桌面与系统交互 | 在目标平台复验物理键鼠、系统文件选择器、拖放安装、安装与卸载后的应用列表刷新、复制粘贴、多屏与原生菜单，覆盖中英文、浅深主题和窗口缩放。区分现有夹具、无头浏览器与真正的 Electron 安装版证据。 |
| 发行物和许可收口 | 使用同一源码提交重建 Windows x64 NSIS、macOS arm64 DMG 和 CLI/MCP tgz。回读 ASAR、解包目录和 tgz 的文件、依赖、旧资源指纹、来源与 notices。复验干净安装、卸载残留、升级、签名、macOS 公证与 Gatekeeper、发布渠道及与最终制品字节相符的更新元数据和 blockmap。独立记录 hdckit、Luna、Licia、设备助手、原生库与第三方材料。达到对应发行单元的关闭条件后再调许可声明。 |

## 交接记录

每个批次填写一行，链接到能重做验证的 PR 或维护记录。迁移负责人随该批次更新，无需日常功能 PR 重填整张表。

| 日期 | 组件 / 基线 | 已有证据 | 状态与下一步 |
| --- | --- | --- | --- |
| 2026-12-01 | Echo 鸿蒙 HiLog / `87e36e54` | [109 项来源、会话回归与 ASAR 署名](echo-migration.md) | [#159](https://github.com/MonsterXia/scrcpy-plus/pull/159) 合入 `34bd4eb9`。待用两台授权设备验证断连、关闭与重开。 |
| 2026-12-01 | 桌面右键菜单 / `87e36e54` | [主进程 IPC、来源映射与 Windows 原生菜单验收](desktop-context-menu-migration.md) | [#162](https://github.com/MonsterXia/scrcpy-plus/pull/162) 合入 `33995242`。renderer 菜单桥的后续合入与验证见 [#169](https://github.com/MonsterXia/scrcpy-plus/pull/169)。 |
| 2026-12-01 | hdckit 设备发现 / `87e36e54` | [设备列表、跟踪事件与 Windows 验证](hdckit-migration.md) | [#153](https://github.com/MonsterXia/scrcpy-plus/pull/153) 合入 `dc324072`。握手与连接层后续由 [#172](https://github.com/MonsterXia/scrcpy-plus/pull/172) 合入，真机拔插待验。 |
| 2026-12-01 | Luna 通知组件 / `87e36e54` | [组件契约、图标与 Windows 实窗验证](luna-migration.md) | [#163](https://github.com/MonsterXia/scrcpy-plus/pull/163) 合入 `e196a843`。本批覆盖通知组件及其样式。 |
| 2026-12-01 | Licia 平台检测与类型标签 / `87e36e54` | [六个模块、生成入口与常规及 fallback 回归](licia-platform-migration.md) | [#164](https://github.com/MonsterXia/scrcpy-plus/pull/164) 合入 `5282d0a5`。其他模块按调用方继续拆批。 |
| 2026-11-30 | 首批联合候选，基线 `61af919` | macOS arm64 开发构建、中英文 Electron 模拟界面通过。候选应用测试 1,399 项通过，Licia 两模式各 606 项通过、4 项 pending。USB 助手 50 项单测通过，已配对 iPhone 返回 261 个应用、14 个媒体根目录条目及可用 WDA。随后恢复 F12 桥接、拆分打包入口后相关测试 53 项通过。 | 代码位于独立支线。按首个批次隔离验证 HDC，Windows、USB 写操作及首次配置仍待真机验收。 |
| 2026-11-30 | 端口映射单组件分支 `codex/mit-hdc-ports` | 从该分支单独导出的源码执行当时的三组端口测试，40/40 通过。 | 该阶段结果已由下方真机记录补齐。 |
| 2026-11-30 | 主干恢复核对，基线 `61af919` | macOS arm64 使用完整 Xcode 工具链和现有未签名 WDA IPA 执行 `npm run build` 成功。暂存目录包含原 AirPlay 接收器与 USB 助手；运行 `SCRCPY_PLUS_NATIVE_TEST=1 node --test test/release-pack.test.cjs test/plus-airplay-native.test.cjs`，10/10 通过。 | 主干仅增加维护文档。未生成或发布新安装包，本轮未做 Windows 构建。 |
| 2026-11-30 | 鸿蒙端口映射 `922d889` | macOS 27.2.1 arm64、HDC 3.1.0b、HarmonyOS 7.0.0.111。六个桌面 IPC 和 CLI 各完成 32 字节正反向回环；两次清理后原有两条映射逐条一致。定向 42/42，全量应用 1,397 通过、2 跳过。 | [PR #115](https://github.com/MonsterXia/scrcpy-plus/pull/115) 已合入 `8e48309`。 |
| 2026-11-30 | 鸿蒙端口映射复审 `db9aa9b` | 独立审查确认六个通道、方向、错误及清理契约。注入重复派发时，新断言按预期失败。42 项定向通过，全量应用 1,397 通过、2 跳过。 | [PR #115](https://github.com/MonsterXia/scrcpy-plus/pull/115) 的四项必需 CI、WDA 构建和 Sourcery 复审全部通过。合入 `8e48309`。 |
