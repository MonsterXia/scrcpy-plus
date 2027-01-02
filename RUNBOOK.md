# Scrcpy Plus 跨平台改造（2026-11-03）

## 剩余工单的离线验收（2027-01-02）

[20 张开放工单](docs/maintenance/SOURCES.md#剩余工单的离线验收)已逐项核对。下表区分本轮新结果与沿用的既有证据。未接入实际手机，未启用系统摄像头，未使用正式签名或发布。各项仍保留需要硬件、系统权限或正式候选的验收。

### 投屏与自动化

| 工单 | 已核对 | 仍需验证 |
| --- | --- | --- |
| #406、#510 | [三端测试](test/device-regression/README.md)的默认、并行、iOS 稳定性和 Android MCP 四种计划均已离线生成。SP Check 测试包现在沿用 `ANDROID_PLATFORM`。用 35、36、36.1 各编出两个无签名版本，用 36 另验两份同证书开发包。复核[三端模拟的项目映射](docs/scrcpy-plus/automation/workflows.md)与 Android AVD 前台正反例。Windows [鸿蒙投屏恢复](docs/maintenance/screencast-orphan-recovery.md#windows-并发认领2027-01-02)已拦截同一记录的并发认领。 | 按[安装版记录](docs/maintenance/installed-automation-acceptance.md#windows-安装版的三端-usb-记录)完成三端 USB 回归。同批启动三端 SP Check、核对前台与 SPProof，另让一台前台不符。 |
| #426 | 复核[模拟 USB 与无线并存](docs/scrcpy-plus/android-wireless-mirroring.md)和[无线标签下的 AVD 投屏](docs/scrcpy-plus/android-avd-checks.md#投屏与重连)。后者实际显示首帧并收到点击，断开后旧标识失效。 | 使用已有 ADB 服务和同一手机的真实无线及 USB 连接，核对只操作指定传输，停止后原有连接保留。 |
| #490、#491 | [两台 AVD](docs/scrcpy-plus/android-avd-checks.md#中文输入与粘贴)交换分栏并读回提交、换行与表情。Windows、macOS 在[临时环境中](docs/scrcpy-plus/native-input.md#2027-01-02-复验)各通过 8 组模拟输入和 8 组系统剪贴板检查。三种粘贴路径分别核对唯一文本、两栏请求和可信事件数。 | 在安装版上使用实际系统输入法、物理键盘及原生菜单，对 Android 和 USB iPhone 核对独立和合并投屏。 |
| #492、#632 | 新增 Android USB 投屏的手机显示开关。两台 AVD 使用测试 USB 标签，完成[九轮合并投屏与显示恢复](docs/scrcpy-plus/android-avd-checks.md#两台模拟器合并投屏与显示恢复)。指定一台关闭显示后仍可点击，另一台保持原样。停止、退出和中断后充电亮屏设置恢复，断开时的组词和待返回粘贴均未重放。 | 核对实体面板、厂商限制、物理拔线与[同号替换](docs/scrcpy-plus/android-usb-reconnect.md)。恢复回执永久丢失时需用手机按键确认或重新投屏。 |
| #501 | [订单演示](docs/scrcpy-plus/android-avd-checks.md#从离线状态进入演示)在页面首个脚本执行前即离线，复测放大、叠加、拼图、模拟接入和拖放。退出保留原选择，13 个图片地址全部释放。 | 演示中插入真机，核对没有误发安装、投屏或输入操作。 |
| #636 | [两台 AVD](docs/scrcpy-plus/android-emulator.md#双实例关机与冷启动)分别验证执行和排队时关停、冷启动与旧选择失效。缩短模拟器请求的关键帧间隔后，受控视频积压下另一台仍能完成点击和断言。 | 在标准 ADB 上以桌面、CLI 和 MCP 混跑两台 AVD 与一台 USB 手机。观察低帧率下的恢复耗时和额外编码开销。 |

### 通知、相机与设备工具

| 工单 | 已核对 | 仍需验证 |
| --- | --- | --- |
| #646 | [Android 通知](docs/scrcpy-plus/android-notifications.md#android-16-虚拟设备验证)用两台 AVD 验证授权、拒绝、更新、移除、断开与隔离。另测前台异步撤权，诊断副本中两条等待发送的更新均未送达。 | 两台 Android 手机实际 USB 接入，核对系统授权、通知范围、撤权、断开与隐私。 |
| #647、#648 | [虚拟摄像头](docs/scrcpy-plus/virtual-camera.md)修复迟到帧和取消、撤权时的清理回执。Windows 用 DLL 和管道验证合成帧。两个 Mac 架构分别执行写入与扩展的合成帧测试。 | 重新部署独立组件。需具备签名与系统授权条件，复测会议软件取帧、占用、方向、撤权、断连、重启和卸载。 |
| #539、#540、#541 | 复算 [Android 两个应用](docs/scrcpy-plus/performance.md)的既有 AVD 收发增量和四个速率，复核[鸿蒙 VmRSS 模拟验证](docs/scrcpy-plus/harmony-performance.md)。修复 [iPhone](docs/maintenance/ios-performance.md)备用查询失败时丢失服务受限原因的问题。 | 对照授权设备的原始读数，核对厂商权限、应用切换、暂停、进程变化、断线及资源释放。 |
| #659、#660 | 复核[应用链接](docs/scrcpy-plus/app-links.md)已有的 HDC 模拟及 WDA 回环结果，区分请求、前台应用和页面断言。 | 用已注册测试链接的鸿蒙和 iPhone 应用验证实际落地、系统拒绝、浏览器回退与断连。 |

### 安装、升级与发行

- #505 的五项 Windows 签名与打包门禁测试通过，使用模拟签名结果。正式发行须在授权环境核对应用和安装器的签名、时间戳及发布者。
- #506 补强 Windows 的 HDC 退出和 NSIS 卸载检查。修复[独立 CLI 的视觉检查点](docs/scrcpy-plus/automation/workflows.md#在-ci-中检查指定基准)在本机时钟相差 1 至 2 毫秒时偶发的缺图误报。正式候选的双端升级验收要求同一份独立 CLI/MCP 归档。[非发布安装预检](docs/maintenance/installed-automation-acceptance.md#两平台安装与升级记录2027-01-02)从公开 1.0.5 升级到临时版本，两个平台分别构建客户端，验证重启、更新取消与重试、配置保留和卸载。
- #507 的 [macOS 附件检查](docs/maintenance/macos-release-ci.md)会拒绝安装验收后替换附件、改写回执和混入其他更新文件。正式版本和附件仍需确定。先对同批候选重验安装升级和真机项目，获得发布授权后再核对下载入口、稳定及 Beta 更新和回退。

## 设备接入、三端回归与产品演示（2026-12-30）

[本轮 30 张工单](docs/maintenance/SOURCES.md#设备接入三端回归与产品演示)的离线工作均已合入。24 张已关闭，6 张保留实机验收。整合时还修复了草稿保存后的焦点和分栏测试中的点击时序问题。Windows x64 上使用隔离的 Electron 配置、模拟设备、合成数据和 Android 虚拟设备。未连接真实手机。

### 本轮结果

- [无线 Android](docs/scrcpy-plus/android-wireless-mirroring.md)区分首次配对和连接。配对码提交后清空，连接时另行确认端口。用模拟 ADB 核对错码、超时、取消和重复设备。两台 [Android 16 模拟器](docs/scrcpy-plus/android-emulator.md)实际显示 720 × 1280 画面，分别控制和停止。模拟器同号返回后需要重新选择。两台 AVD 与一个模拟 USB 目标在桌面、CLI 和 MCP 完成八轮混跑。注入单机断线后，该实例取消，另外两路完成。
- [多机投屏](docs/scrcpy-plus/integration.md)在一块物理屏幕上划分两个逻辑显示区，核对窗口分配和模拟拔屏后的恢复。在两台 AVD 上分别读取合成选区，含空选区的八次比对均一致。测试未写入宿主剪贴板。复制入口仅面向常规 USB 投屏的 Android 11 及以上设备。
- [触点映射](docs/scrcpy-plus/native-input.md)按分栏、应用和方向启用，失焦、换机或检测到方向变化后需要重新启用。查询前台应用和发送输入之间的短暂切换可能无法观测。Android 和鸿蒙只比较宽高时无法识别 180° 翻转。
- [分栏拖放](script/check-merged-panes.cjs)先确认设备和目录。Android USB 目标为 `/sdcard/Download`，鸿蒙目标为 `/data/local/tmp`。中英文分别核对五个模拟目标文件，混合拖入未触发安装。厂商目录限制和相册收录待测。
- [应用链接](docs/scrcpy-plus/app-links.md)把系统回执、前台应用与页面断言分开显示。Android、鸿蒙和 USB iPhone 的测试使用模拟清单、命令输出和回环服务。链接步骤按平台预检，回执不明时不会自动重发。
- [测试环境和套件](docs/scrcpy-plus/automation/workflows.md)分别绑定部署映射、设备组合、数据集和视觉基准。模拟了平台缺失、同一设备重连、控件缺失和断线。两套环境运行同一套件，每张图 2,592,000 个像素。第一套未发现变化，第二套有 240,000 个像素发生变化。缺少基准时显示未完成。应用版本名相同的构建仍可能无法区分。
- [首页](docs/scrcpy-plus/home.md)、[设备工具](docs/scrcpy-plus/device-tools.md)、测试项目、[质量分析](docs/scrcpy-plus/quality.md)和 [AI 助手](docs/scrcpy-plus/automation/mcp.md)沿用已有配置。验证最近项目跳转、布局切换、返回失败步骤和双入口权限状态。[受限探索](docs/scrcpy-plus/automation/exploration.md)仅支持离线示例或接入导航协议的 USB Android 调试应用。需先设置允许访问的页面、步数和时限，再逐步确认。用离线示例核对到达指定页、耗尽步数和人工接管。
- [首次投屏](docs/scrcpy-plus/first-mirror.md)核对选择平台、授权、首帧、首次操作、断开与恢复。离线演示退出后不计作连接成功。[中文使用手册](docs/scrcpy-plus/user-guide.zh-CN.md)和[演示素材](docs/scrcpy-plus/showcase/README.md)区分开发构建与正式版。手册走查核对 64 处链接和 152 处界面用语。中英文各五张截图和 57.6 秒视频均取自 Windows Electron 窗口，设备响应和云杉湖步道页面为模拟。核对了第二步的三张检查点截图、模拟 iOS 在第三步的预设失败和实际导出的三步 JSON。

### 整合验证

核对了 30 张工单和两次跟进的 32 个合并提交。每份 PR 的最终提交均有独立审查记录，合入时 CI 通过。仅改文档的 #684 按规则跳过应用测试。其余 31 份均通过应用测试和两个目标平台的隔离 ASAR 审计。

- [整合提交 `f989c5c9`](https://github.com/MonsterXia/scrcpy-plus/commit/f989c5c9b7b4e7fad840a04dc777d35124643640) 与 #764 已审提交的文件树一致。[主干 CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52787367130/job/163391594984) 通过 5,248 项、跳过 7 项。Windows x64、Node 22.22.2 的 `npm test` 通过 5,235 项、跳过 20 项。两边均无失败或取消，工具库两轮各 606 项通过、4 项待测。另跑本轮改动的 86 个测试文件，1,375 项全部通过。
- 应用与构建脚本类型检查、lint、中英文词条、主进程、预加载及渲染构建通过。核对 42 个构建文件的摘要。离线 CLI 包验证了 44 个工具。对截至该提交改动的 40 份 Markdown 文件核对 244 处新增本地链接，其中 61 处包含章节定位。
- Electron 45 的 `npm run verify:desktop` 通过 17 个场景、46 个实例。另跑两项虚拟摄像头模拟、中英文产品截图和演示录制，共 5 个实例。两组共 495 对截图与无障碍快照，所有实例均正常退出，临时配置已清理。另用[链接调试脚本](script/check-app-links.cjs)核对三端双语的 6 个实例和 44 对截图与快照。未发现意外 HDC 命令。
- 曾复现保存 MCP 草稿后焦点丢失。[修复](https://github.com/MonsterXia/scrcpy-plus/pull/760)后连续三轮验证通过。分栏测试曾在点击生效前修改按键或滚动，[修复](https://github.com/MonsterXia/scrcpy-plus/pull/764)后用同样的 180 毫秒输入延迟复验通过。撤掉诊断后原命令连续通过三轮。整合版另用英文浅色和中文深色分别重跑 116 步分栏操作与 18 步媒体拖放，合计 408 张截图。
- [离线播放器](docs/scrcpy-plus/showcase/watch.html)验证了中英文各 14 条字幕、5 个章节及双语跳转。素材清单核对 119 个现有文件。完整发行构建还需由 macOS 从同一提交生成未签名的 `IOS_WDA_IPA`。本轮未验证正式安装包，未签名或发布。

### 保留的六项验收

- [#636](https://github.com/MonsterXia/scrcpy-plus/issues/636) 需用标准 ADB 服务连接一台 USB Android 真机与两台 AVD，核对混跑、逐台断开与重接。[#646](https://github.com/MonsterXia/scrcpy-plus/issues/646) 需在两台获授权的 Android 设备上部署[通知伴侣](docs/scrcpy-plus/android-notifications.md)，核对 USB 套接字、授权与撤权、通知更新和移除、正文隐藏及设备间隔离。
- [#647](https://github.com/MonsterXia/scrcpy-plus/issues/647) 和 [#648](https://github.com/MonsterXia/scrcpy-plus/issues/648) 的[虚拟摄像头](docs/scrcpy-plus/virtual-camera.md)已验证 Windows 原生构建、[macOS CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52763029521/job/163308346952) 和模拟的逐次同意与停止。Apple Silicon 仅交叉编译。仍需授权环境检查签名安装、注册与系统权限、会议软件取帧、物理断线、重启和卸载。本地裁剪隐藏的区域也可能进入摄像头输出。
- [#659](https://github.com/MonsterXia/scrcpy-plus/issues/659) 和 [#660](https://github.com/MonsterXia/scrcpy-plus/issues/660) 需在鸿蒙和 USB iPhone 的授权测试应用上验证真实链接注册、打开、拒绝、无匹配或浏览器接管、落地页和中途断线。

## 页面地图、投屏布局与离线检查（2026-12-30）

本轮 30 张工单均已合入主干并关闭。[逐项来源](docs/maintenance/SOURCES.md#页面地图投屏布局与离线检查)列出工单、验证入口、PR、独立审查和 CI。以下结果来自 Windows x64 上的模拟设备、合成数据和隔离 Electron 配置。未连接实际手机。

### 本轮核对

- [视觉检查](docs/scrcpy-plus/automation/workflows.md#逐处查看差异)按实际变化像素聚合区域，控件移动、内容变化和无法比较分别处理。批准替换时核对设备、步骤和基准修订。命令行按指定修订生成独立的视觉结果，检查相同、超限、缺图和无有效像素时的 JSON、JUnit 与退出码。
- [多机投屏](docs/scrcpy-plus/merged-video.md)在中英文界面核对换序、横排、竖排、网格、突出主画面、恢复布局及裁剪。缩略图不接收投屏控制。裁剪只影响显示范围，设备截图和录制仍可能包含完整画面。模拟转屏后，新的触摸尺寸未确认前不沿用旧坐标。
- [自动投屏](docs/scrcpy-plus/integration.md#功能入口)只为显式确认的稳定设备和组合保存一条本机规则。模拟重启时核对缺席、组合变化和连接更换。每次启动最多尝试一次，失败后不因重连重复投屏。
- [联合时间线](docs/scrcpy-plus/automation/workflows.md#对照多端运行时间线)按原运行和步骤定位三端结果、过滤后的日志、检查点、回溯画面及性能读数。模拟 Android 内存峰值为 67 MiB，定位到第 4 步。投屏绘制帧率只描述桌面上的显示，采样时刻相近不能证明性能变化由该步骤引起。
- [页面地图](docs/scrcpy-plus/automation/workflows.md#记录页面地图)只为指定连接和授权应用记录一次。英文浅色从首页到搜索、详情，再返回搜索。中文深色在模拟投屏中追加点击。设置 4 个预期页面后，[覆盖与异常](docs/scrcpy-plus/automation/workflows.md#核对预期页面的覆盖与异常)区分已访问 3 页、已验证 1 页、未覆盖 1 页和曾发生异常 1 页。断言重跑通过后，仍可从首页回到原脚本版本和失败步骤。
- [安装包分析](docs/scrcpy-plus/package-analysis.md)用合成 APK、HAP 和 IPA 检查声明、架构、压缩体积、重复内容及新旧版变化。比较要求格式相同且应用标识已知并一致。两侧 HAP 模块名都已知时还须一致。取消大文件读取后可继续使用原报告。没有安装或执行包内代码。
- [布局检查](.agents/skills/verify-scrcpy-plus/features/overview.md)复核文字裁剪、重叠、触点、名称、中英文布局及深色文字对比度。人工复核保留原判断。[预期入口](docs/scrcpy-plus/automation/workflows.md#核对预期入口)按项目控件核对，页面未到达、层级截断或控件重名时不能判定缺失。
- [回归规划](docs/scrcpy-plus/automation/workflows.md#规划回归测试)从版本说明和所选本机历史提供建议，需人工选择。[自动化请求详情](docs/scrcpy-plus/automation/mcp.md#核对最近的自动化操作)分列客户端声明和服务收到的请求，按匿名代号关联会话、画面及回执。清空需确认，旧调用的迟到回执不会恢复历史。
- [全局搜索](docs/scrcpy-plus/workspace-search.md)可定位子功能和离线说明。[兼容性清单](docs/scrcpy-plus/compatibility.md)区分既有真机证据、模拟验证、限制和未测。对[连接诊断](docs/scrcpy-plus/connection-troubleshooting.md)核对设备身份变化、重新检测和取消后的迟到结果。

### 整合验证

[整合提交 92195734](https://github.com/MonsterXia/scrcpy-plus/commit/921957349d9ce4744c11bbe093adec144183bc62) 的 Windows 测试使用 Node 22.22.2。`npm test` 应用 4,735 项通过、20 项跳过。[主干 CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52598166101/job/162756959296) 应用 4,748 项通过、7 项跳过。两端均无失败或取消，工具库两轮各 606 项通过、4 项待测。另单独运行本轮新增或修改的 75 个测试文件，789 项通过、1 项跳过。

应用与构建脚本类型、lint、中英文词条、三项桌面构建、44 个工具的离线包校验均通过。核对 42 个构建文件的摘要。`npm run verify:desktop` 通过 11 个场景，27 个实例正常退出并清理，280 对截图与无障碍快照齐全，无意外 HDC 请求。单独运行 [合并分栏验证](script/check-merged-panes.cjs)，英文浅色和中文深色均通过，核对 358 张截图及两次临时配置清理。

补齐真实设备后，优先复核快速转屏和热插拔、自动启动与信任状态、前台切换与层级读取时延、控件和原始画面的同步情况。完整发行构建还需要同一提交在 macOS 生成的未签名 `IOS_WDA_IPA`。本轮未验证安装、签名或发布。

## 部署回归、录制与视觉检查（2026-12-30）

工单 #618 至 #627 均已合入并关闭。另将桌面验证中的模拟投屏窗口改为共享对话框。逐项改动、独立审查与 CI 见[维护来源记录](docs/maintenance/SOURCES.md#部署回归录制与视觉检查)。本轮在 Windows x64 上使用隔离的 Electron 45 配置、合成安装包数据、模拟设备和样例画面，未连接手机。

### 验收结果

- [部署与版本比较](docs/scrcpy-plus/automation/deployment.md)复核了两台升级、一台仍在旧版的情况。旧版没有收到脚本请求。比较两次历史记录时，先确认同平台配对，再区分新增失败、持续失败、恢复通过和未测，未安装或重跑应用。
- [工作流](docs/scrcpy-plus/automation/workflows.md)的严格模式会在首次输入前拦下没有适用断言的设备。坐标风险示例中按钮移动 200 像素，改用控件后点击命中新位置。开启录制建议并采纳文字断言后，回放误入取消页被检出。推荐仅覆盖 Android 和鸿蒙，需人工核对。等待控件可点击或消失都不计作业务断言，空白或截断的层级不能证明目标消失。
- [画面对比](docs/scrcpy-plus/screen-comparison.md)按原编号切换三个检查点，关闭一组后其余组仍可复核。临时画面与失败截图共用 32 MiB。1080 × 2400 样例中移除 48 × 48 图标，全图未超过 0.1%，图标区域全部变化。另一组样例设置红色容差为 1 后滤掉 3,008 个微小色差，仍保留 771 个变化像素。
- [录制模拟窗口](.agents/skills/verify-scrcpy-plus/features/workflows.md)在英文浅色和简体中文深色下检查了 Tab、Shift+Tab、Enter、Esc 和关闭按钮。模拟点击映射到整数像素，鼠标和键盘各自只录入一次。主按钮的焦点框位于填充区外侧。改动仅影响桌面验证使用的临时窗口。

### 整合验证与后续

在[窗口修复提交](https://github.com/MonsterXia/scrcpy-plus/commit/2d1fb83edd5f265ad0c3a2c5277be1186f63af32)上，Node 22.22.2 的 `npm test` 应用 4,432 项通过、20 项跳过。[十项功能合入后的主干 CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52566400798/job/162646909643) 应用 4,445 项通过、7 项跳过。两处均无失败或取消，工具库两种模式各 606 项通过、4 项待测。改动涉及的 26 个测试文件单独运行通过 377 项，iOS 工作区的 51 项 Python 测试通过。两条开发分支曾遇到双进程恢复用例失败，单文件复测与全量重跑通过，初次失败原因未确定。

应用与构建脚本类型、lint、中英文词条、主进程、预加载和渲染进程构建通过。离线验证了 CLI 安装及 MCP 的 44 个工具。`npm run verify:desktop` 的 10 个场景均通过，18 个实例正常退出并清理，195 对截图和无障碍快照齐全，无意外 HDC 请求。

具备三端真机后，复核安装版本回读、连接变更、层级未报告的遮挡以及检查点新帧时延。完整发行构建仍需从 macOS 提供同一提交的未签名 `IOS_WDA_IPA`。本轮未验收安装包、签名或发布。

## 投屏断连、输入与安装版升级验收（2026-12-29）

本轮核对全部 13 张开放工单，合入 8 个 PR，修复了刷新无线清单后仍可使用旧 USB 传输、切换焦点时误发未确认的候选词、按住画面断线后首次点击失效和 iPhone 重连后收到旧采样的问题。改动、独立审查、CI 和临时安装包摘要见[维护来源记录](docs/maintenance/SOURCES.md#投屏断连输入与安装版升级验收)。本轮没有使用实体手机或正式签名凭据，未发布新版。

在 [`e03f9f24`](https://github.com/MonsterXia/scrcpy-plus/commit/e03f9f24390f6ae795fa63564ce0cc8ac00db2c6) 上完成整合回归。Windows x64、Node 22.22.2 运行 `npm test`，应用 4,346 项通过、20 项跳过。[主干 CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52538180991/job/162548894165) 应用 4,359 项通过、7 项跳过。两处均无失败或取消，工具库两种模式各通过 606 项、各有 4 项待测。本机 82 项定向测试通过。应用及构建脚本类型检查、lint、中英文词条检查、Android 服务、桌面与 CLI 构建均通过。iOS USB 流库离线构建成功，132 项 Python 测试通过。

### 模拟设备和桌面验证

Electron 45 使用隔离配置。`npm run verify:desktop` 的 10 个标准场景通过。加上中英文 USB 断连、iPhone 性能和本地偏好重启检查，共核实 21 个实例正常退出并清理，231 对截图与无障碍快照齐全。

- [Android 16 模拟器](docs/scrcpy-plus/android-avd-checks.md) 通过私有回环 ADB 服务分别使用 USB 和无线清单标签。测试覆盖 H.264 首帧、设备重选、中文与多行输入、项目启动及离线演示期间接入。按住画面时断开，原窗口恢复后的首次点击曾经失效。修复后，旧控制器取消自身未结束的单指触摸，应用收到一次取消，恢复后的首次点击使计数从 1 变为 2。先松手再断开时没有收到取消。进程被强制终止时，不能保证取消送达。
- [三端项目](docs/scrcpy-plus/automation/workflows.md) 分别通过桌面、独立 CLI、MCP 的 `phone_test` 和 `phone_replay` 运行。在模拟场景中故意让鸿蒙的前台应用不匹配，该端断言失败并跳过后续等待，另两端通过。批次结束后逐台确认租约已释放。
- [鸿蒙](docs/scrcpy-plus/harmony-performance.md) 和 [USB iPhone](docs/maintenance/ios-performance.md) 分别使用模拟读数 33,280 KiB 和 34,078,720 字节，两种语言的趋势图均显示 32.5 MiB。迟到的 128 MiB 样本未入图，恢复后从 8.0 MiB 另起一段。[Android 网络](docs/scrcpy-plus/performance.md#查看网络用量)复核了固定样例和已有模拟器记录。

[输入验证](docs/scrcpy-plus/native-input.md) 在 [Windows x64](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52526155631/job/162538274970) 和 [macOS arm64](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52526155631/job/162538272538) 各通过 8 组，覆盖独立窗口和合并分栏、中英文、Android 和 iPhone。两端使用实际 Electron、模拟 USB 会话和内存剪贴板。组合事件由 Chromium 调试协议和页面测试代码驱动，未操作系统输入法的候选窗口或实体手机。

### 安装与发行检查

[升级预检](docs/maintenance/installed-automation-acceptance.md) 在一次性 Windows x64 和 macOS arm64 环境中分别完成全新安装、从公开 1.0.5 原位升级、重启、卸载与清理。升级后核对了语言、主题、Beta 偏好、缩放、置顶和合成设备记录。两端均验证只读示例、内置 CLI、9 个 MCP 工具及独立客户端。临时版本为 `1.0.6-preflight.0`，Windows 未签名，macOS 应用为临时签名。仓库版本仍为 1.0.5。

- [#505](https://github.com/MonsterXia/scrcpy-plus/issues/505) 用已签名的 Node.js 副本验证 Windows SDK SignTool 和项目校验器，另核对无签名样本。发布者或版本错误、签名与声明不符、文件被修改等六个反例全部拒绝。未检测到已就绪的正式签名环境。详见[Windows 发行流程](docs/maintenance/windows-release-ci.md)。
- [#507](https://github.com/MonsterXia/scrcpy-plus/issues/507) 复核[公开的 1.0.5](docs/maintenance/release-1.0.5.md#公开附件)。16 份附件的大小及 SHA-256 匹配，EXE、ZIP 和 DMG 同时符合更新清单中的 SHA-512。Windows EXE 的 Authenticode 结果为 `NotSigned`。macOS 的正式签名和公证状态来自原验收报告。Windows 主机通过[更新检查器](script/check-release-source.mjs)复测两个目标平台，各自的稳定版和允许 Beta 路径均回退到公开发行页并返回 1.0.5。

### 验收范围与剩余工单

- [#406](https://github.com/MonsterXia/scrcpy-plus/issues/406) 需在 Windows x64 实际安装版上同时接入获授权的 Android、鸿蒙和 iPhone，记录断开一台时其余设备的行为，逐台确认退出及清理。本次针对该项只检查了[设备验收计划](test/device-regression/README.md)。
- [#426](https://github.com/MonsterXia/scrcpy-plus/issues/426) 和 [#492](https://github.com/MonsterXia/scrcpy-plus/issues/492) 仍需在同一手机上验证 USB 与无线并存、拔插、身份冲突，以及停止投屏后原连接是否保留。
- [#501](https://github.com/MonsterXia/scrcpy-plus/issues/501) 还要在离线演示期间接入手机，验证样例与真实目标隔离。
- [#490](https://github.com/MonsterXia/scrcpy-plus/issues/490) 和 [#491](https://github.com/MonsterXia/scrcpy-plus/issues/491) 待在 Windows 和 macOS 上用系统中文输入法、菜单和剪贴板核对 Android 与 USB iPhone 上收到的文字。
- [#510](https://github.com/MonsterXia/scrcpy-plus/issues/510) 用三端 SP Check 在同一批次中启动、核对前台并等待 `SPProof`，再让一端进入错误的前台应用。模拟已通过，仍待三机同测。
- [#539](https://github.com/MonsterXia/scrcpy-plus/issues/539) 待比对 Android 的 UID 计数及速率。[#540](https://github.com/MonsterXia/scrcpy-plus/issues/540) 与 [#541](https://github.com/MonsterXia/scrcpy-plus/issues/541) 分别需要鸿蒙 `VmRSS` 和 USB iPhone `memResidentSize` 原始读数，并核对切换进程、权限限制和断开时的清理。
- [#505](https://github.com/MonsterXia/scrcpy-plus/issues/505) 等待授权的 Windows 签名环境及正式成品。
- [#506](https://github.com/MonsterXia/scrcpy-plus/issues/506) 在候选确定后以同一批真实附件复验两平台安装与升级。
- [#507](https://github.com/MonsterXia/scrcpy-plus/issues/507) 待核对手机证据、确定版本和发行范围、取得正式授权，再发布已验证的附件并复核更新入口和回退办法。

## 投屏恢复、进程采样与工作流验收（2026-12-28）

两批 8 张工单共合入 9 个 PR，其中一项补充修正了复现报告的复制提示。[#523](https://github.com/MonsterXia/scrcpy-plus/issues/523)、[#524](https://github.com/MonsterXia/scrcpy-plus/issues/524)、[#531](https://github.com/MonsterXia/scrcpy-plus/issues/531)、[#535](https://github.com/MonsterXia/scrcpy-plus/issues/535) 已关闭。其余四项已通过离线验证，仍待授权手机复核。各项测试、独立审查和 CI 见[维护来源记录](docs/maintenance/SOURCES.md#投屏恢复进程采样与工作流验收)。

主干 [`bc29323b`](https://github.com/MonsterXia/scrcpy-plus/commit/bc29323bf4b670c654ca4d012ad9e54d3c63f055) 在 Windows x64 上使用 Node 22.22.2 验证。`npm test` 应用测试通过 4,311 项，跳过 20 项，失败与取消均为 0。工具库两轮各通过 606 项，各有 4 项待测。另有 522 项定向测试通过。类型、lint、双语词条、桌面与 CLI 构建均通过。使用锁定依赖离线构建 iOS USB 流库后，Python 协议与生命周期测试 131 项通过。

Electron 45 使用临时配置、模拟设备与隔离剪贴板。`npm run verify:desktop` 的 10 个标准场景全部通过。计入下列专项后，共核对 272 对截图与无障碍快照，33 个实例全部正常退出。

- [Android USB](docs/scrcpy-plus/android-usb-reconnect.md) 用模拟清单和合成画面核对等待、取消和首帧前禁用输入，另一台设备仍可操作。主进程用例核对合并分栏保留和旧会话清理。
- [鸿蒙](docs/scrcpy-plus/harmony-performance.md) 和 [USB iPhone](docs/maintenance/ios-performance.md) 复用趋势图。向两个渲染组件分别提供合成的 33,280 KiB 和 34,078,720 字节，均显示 32.5 MiB。暂停时取消读取，恢复后从 8.0 MiB 另起一段，迟到的 128 MiB 未写入。另在中英文界面复核了 Android 原有的性能趋势和网络视图。
- 重置工作流窗口会取消布局对比、撤销日志分析授权并使未保存的预览失效。已保存的视觉结果可查看，直到明确删除。该场景只读取设备清单，未发送触摸指令或调用外部模型。
- 手动操作草稿补全后以待填变量代替输入。通过本地工作流接口导出再导入三份脚本，核对分享文件不含原始输入、设备键、本机组合和问题来源。另用一份脚本在英文界面导出项目，换全新中文配置导入，重新绑定后才运行。复制复现报告时按序给设备编号，普通报告仍含设备键。

### 仍需授权手机复核的项目

- [#426](https://github.com/MonsterXia/scrcpy-plus/issues/426) 验证已连接的无线 Android 首帧、输入、断开重连，以及单独停止投屏后原连接是否保留。[#492](https://github.com/MonsterXia/scrcpy-plus/issues/492) 实际拔插 USB，核对 60 秒等待期、原窗口和分栏恢复、其他设备可用和身份冲突时重新选择。确认旧手势不会重发，安装、声音、录屏和自动化租约不会自动恢复。
- [#540](https://github.com/MonsterXia/scrcpy-plus/issues/540) 对照鸿蒙同一进程的 `VmRSS` 原始读数。[#541](https://github.com/MonsterXia/scrcpy-plus/issues/541) 核对 USB iPhone 系统版本、开发者服务和 `memResidentSize` 原始列。两端都要记录实际指标、权限限制、切换和断连清理。

本轮未使用实体手机、正式签名成品或新版安装包，未发布。

## 多端投屏与离线工作流验收（2026-12-28）

截至主干 [`d2ffc6cd`](https://github.com/MonsterXia/scrcpy-plus/commit/d2ffc6cd2dc60230b94bcd787011ad39d74b15b4)，本批覆盖投屏、项目脚本、问题报告、MCP、性能测量和交付检查。对应测试、送审提交、独立审查结论及各 PR 的实际 CI 结果见[维护来源记录](docs/maintenance/SOURCES.md#多端投屏与离线工作流验收)。

在 Windows x64 上使用 Node 22.22.2 对同一版本运行 `npm test`，应用测试通过 4,201 项、跳过 20 项，失败和取消均为 0。工具库两种加载方式各通过 606 项、各有 4 项待外部夹具。应用与 Vite 类型检查、lint、中英文词条检查、桌面端和 CLI 构建通过。Electron 45 的 10 个隔离场景均通过，15 个实例全部退出，163 对截图与无障碍快照齐全。

用两份脚本复测[项目分享](docs/scrcpy-plus/automation/project-files.md)，确认导出保留显式选中的应用与控件映射，去掉本机组合和问题来源，导入不触发设备操作。在英文界面导出后，使用全新的中文配置导入并手动绑定变量，核对了 13 对截图与无障碍快照，4 个实例均正常退出。Ubuntu 上也用 Windows 导出的示例重新绑定变量并通过模拟执行。

Android 16 隔离模拟器上，[启动复测](docs/scrcpy-plus/android-launch.md#修复后复测2026-12-28)命中目标文字的冷启动耗时 8,581 毫秒，普通打开耗时 2,899 毫秒。有画面但目标不存在时仍超时。[网络采样](docs/scrcpy-plus/performance.md#uid-网络用量验证记录)在两个各自独占 UID 的测试应用中与系统收发计数一致。模拟器和临时凭据均已清理。

本批未使用实体手机或正式签名凭据，也未发布版本。以下是仍需补充的验收。

- [#490](https://github.com/MonsterXia/scrcpy-plus/issues/490)、[#491](https://github.com/MonsterXia/scrcpy-plus/issues/491)、[#501](https://github.com/MonsterXia/scrcpy-plus/issues/501)、[#510](https://github.com/MonsterXia/scrcpy-plus/issues/510)、[#539](https://github.com/MonsterXia/scrcpy-plus/issues/539) 的软件改动已合入。需复核中文输入与粘贴、演示时接入手机、三端 SP Check 同批启动及授权设备的网络采样。
- [#505](https://github.com/MonsterXia/scrcpy-plus/issues/505)、[#506](https://github.com/MonsterXia/scrcpy-plus/issues/506) 的签名与安装检查已合入。正式签名成品以及从 1.0.5 升级到同一新版候选的 Windows、macOS 安装验收仍待具备相应环境。
- [#406](https://github.com/MonsterXia/scrcpy-plus/issues/406)、[#426](https://github.com/MonsterXia/scrcpy-plus/issues/426)、[#492](https://github.com/MonsterXia/scrcpy-plus/issues/492)、[#540](https://github.com/MonsterXia/scrcpy-plus/issues/540)、[#541](https://github.com/MonsterXia/scrcpy-plus/issues/541) 仍需设备或原始读数验证。发布任务 [#507](https://github.com/MonsterXia/scrcpy-plus/issues/507) 另待候选和发行条件就绪。

视觉历史、跨平台布局、手动复现草稿和日志辅助分析的进展分别见 [#523](https://github.com/MonsterXia/scrcpy-plus/issues/523)、[#524](https://github.com/MonsterXia/scrcpy-plus/issues/524)、[#531](https://github.com/MonsterXia/scrcpy-plus/issues/531)、[#535](https://github.com/MonsterXia/scrcpy-plus/issues/535)。

## 桌面验收与鸿蒙概览（2026-12-27）

[#487](https://github.com/MonsterXia/scrcpy-plus/pull/487) 统一了九处桌面验收的临时配置。两个鸿蒙概览脚本也使用同一配置入口，分别检查故障恢复和断连重连。空闲统计区分后台设备发现和页面概览读取。Windows x64 上的 [13 个测试文件](docs/maintenance/SOURCES.md#桌面验收与鸿蒙概览)共通过 172 项，类型、代码和双语检查通过。

[#488](https://github.com/MonsterXia/scrcpy-plus/pull/488) 的四轮隔离模拟通过。两轮重连分别验证了自动恢复和手动恢复，另两轮覆盖了读取错误、超时和缺少品牌型号。完整复测通过 3,708 项，按平台或环境条件跳过 20 项。首次全量运行暴露的 Android 模拟上传超时用例已单独复现并改用上传事件触发。该文件 102 项测试通过，生产超时设置未变。

本轮没有接入手机。后续按[概览验收步骤](.agents/skills/scrcpy-plus-project/references/development.md#测试范围与验收)在授权设备上复核物理拔插和长时间空闲。保留每次结果，分别记录自动恢复与手动恢复。

## 桌面接口与本地包（2026-12-27）

主干 [`1139f148`](https://github.com/MonsterXia/scrcpy-plus/commit/1139f1482f52b8df916b238cd2c49928ae60e149) 已合入[12 项经过独立审查的修改](docs/maintenance/SOURCES.md#桌面接口与本地包)。应用通过 `@scrcpy-plus/hdc-client`、`@scrcpy-plus/utilities` 和 `@scrcpy-plus/ui-*` 使用本地包。[来源清单](vendor/manifest.json)保留上游提交和导入哈希，各包的 `LICENSE` 保留原始署名和许可。设备发现、工具设备、投屏选择和应用操作目标的含义见[术语表](GLOSSARY.md)。

Windows x64 上的 `npm test` 通过 3,690 项、跳过 20 项、失败 0 项。工具库两种加载方式各通过 606 项，各有 4 项待外部夹具。应用与 Vite 类型检查、代码检查和中英文词条检查通过。Electron 45 的 9 个桌面场景均通过，12 个实例全部退出，129 对截图和无障碍快照齐全。

本轮用模拟设备复测了发现失败、参数读取失败及两种断线重连。未接入手机、运行实际安装版或发布新版本。[#406](https://github.com/MonsterXia/scrcpy-plus/issues/406) 与 [#426](https://github.com/MonsterXia/scrcpy-plus/issues/426) 仍需真机，验收条件见下节。

## 设备目标、投屏与自动化（2026-12-27）

截至主干 [`e969f4d0`](https://github.com/MonsterXia/scrcpy-plus/commit/e969f4d0bacb0b4819a302169a8025f9257838f9)，[36 张桌面功能工单](docs/maintenance/SOURCES.md#桌面功能工单)中已完成 34 张，包括三端界面对比和一键 Bug 采集。[七项重构](docs/maintenance/SOURCES.md#设备与自动化重构)也已合入。执行文件操作和重跑工作流前会重新核对设备。Android 视频配置变化后，必须等新画面绘制完成才能发起触摸。桌面、CLI 和 MCP 现已共用工作流执行逻辑。

Windows x64 的 `npm test` 通过 3,611 项、跳过 20 项、失败 0 项。九个桌面场景均通过，12 个 Electron 实例正常退出，129 对截图和无障碍快照完整。设备、连接变化和视频源均为模拟。本次本地复测未覆盖安装包和真机，也未进行签名、发布或上传原始证据。

仍须用获授权的真机完成以下两项，按[设备回归指南](test/device-regression/README.md)分别记录。

- [#406](https://github.com/MonsterXia/scrcpy-plus/issues/406) 在 Windows x64 安装版上接入 Android、鸿蒙和 iPhone，逐端验证 USB 授权、首帧、输入、拔插恢复和清理，再核对多机并行时断开一台对其余设备的影响。
- [#426](https://github.com/MonsterXia/scrcpy-plus/issues/426) 接入本机 ADB 已连接的无线 Android，验证与 USB 并存时的目标选择、首帧、输入、掉线和重连。停止后应保留原有 ADB 连接。该工单仍待实现及真机验收。

## 鸿蒙 UITest 与旧采集清理（2026-12-18）

基于 `84b8a82d` 的后续修复。原窗口重连时，旧采集未清理会限制控制通道的初始化。若此时 UITest 握手也失败，客户端拿不到用于清理的通道，重试后仍无首帧。另外，USB 刚断开时原连接已无法确认停止，客户端会过早报告清理失败。

现在仅将需要新连接才能确认的停止操作标记为待核对，保留旧采集的清理责任。恢复时核对旧 JPEG 停止或原生采集状态，显式拒绝、窗口关闭或退出时未完成的清理仍会报告失败。遇到传输错误先重试一次只读握手。若连续两次失败，只在原桌面窗口仍由用户持有、设备及旧进程身份一致、旧 JPEG 会话独占且没有其他控制连接、原生投屏或未释放触摸时，允许对该旧会话恢复一次 UITest。核实原进程退出并确认新进程和控制通道后才继续。

在 macOS 独立测试窗口中用同一台鸿蒙 USB 真机验证。下表从首次 HDC 就绪计时，不含重新枚举和首次设备参数读取。每次都核实原窗口、原 WebContents、新文档、新连接代次和已绘制的新帧。

| 真机场景 | 就绪至重载 | 重载至新帧 | 就绪至新帧 |
| --- | ---: | ---: | ---: |
| 普通拔插，保留模式框 | 970 毫秒 | 1,596 毫秒 | 2,566 毫秒 |
| 随后选择「传输文件」 | 999 毫秒 | 1,456 毫秒 | 2,455 毫秒 |
| 拔插后模拟两次握手失败，恢复一次真实 UITest | 1,077 毫秒 | 6,772 毫秒 | 7,849 毫秒 |
| 随后选择「传输文件」，未再次重启 | 780 毫秒 | 2,133 毫秒 | 2,913 毫秒 |

首次故障演练使用的进程目录标识在重新枚举后不一致，保护逻辑拒绝重启，退出时两项清理未确认。该机无法读取 `boot_id`，因此改为核对 `uptime -s` 返回的有效开机时间，允许 1 秒取整差异。表中第三行在测试副本中模拟两次握手传输错误，其余检查和进程恢复均走实际代码。未复现系统自身挂起的原因。两轮成功验证均正常停止并退出，无清理告警。未安装应用、发送手机输入、改动设置或保存真机画面。

复审后又补充了开机时间命令退出状态和完整回执检查，跨连接无法核实开机标识时禁止补发 JPEG 停止。用真机只读确认时间回执及比较逻辑，并用模拟测试核对命令异常和两条恢复路径。未再次停止真机进程。

读取设备失败和首帧超时现在都使用公共投屏状态卡和「重试」按钮。Electron 模拟窗口在 280 × 500 下验证浅色、深色、中英文即时切换、鼠标和键盘重试，重试后均重新绘制 JPEG。见[验证入口](docs/maintenance/SOURCES.md#鸿蒙投屏恢复)。

主进程和渲染进程构建、类型、lint、国际化、桌面自检和多平台模拟投屏均通过。工作区已有的 Gradle 缓存影响第三方源码清单校验。保留缓存，在干净副本中逐文件核对本轮源码和测试摘要后运行全量测试。Node 通过 3,230 项，跳过 8 项 Windows 或 Chrome 用例，失败 0 项。Licia 两种模式各通过 606 项，各有 4 项待执行。后续可在 Windows 真机和多台鸿蒙同时连接时复核恢复与停止。

2026-12-26，在 `e443698e` 上单独复核这批改动。macOS arm64 干净工作树通过类型检查、lint、420 项定向测试及全量测试（Node 3,291 项通过，8 项跳过，Licia 两种模式各 606 项通过、4 项待执行）。主进程、预加载和渲染进程构建后，六个桌面场景及鸿蒙双窗口模拟验证均通过。设备读取失败和首帧超时两条路径都在重试后绘出新帧。此次未操作真机，上表为 12 月 18 日的记录。

## 鸿蒙 USB 快速恢复（2026-12-18）

[PR #389](https://github.com/MonsterXia/scrcpy-plus/pull/389) 通过[独立审查](https://github.com/MonsterXia/scrcpy-plus/pull/389#issuecomment-7833398841)和 [CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/50248878186) 后合入 `84b8a82d`。普通投屏窗口断线后，HDC 跟踪器每次确认目标唯一在线时触发参数复核。连续两次独立读取确认同一新连接就绪，立即重载原窗口，取消 1.0.5 中固定的 5 秒等待。无需等 Android 和 iOS 设备发现完成。共用同一查询只计一次。目标冲突、查询失败或再次断线会中断确认。保留 60 秒等待上限、旧输入与租约失效机制。自动化脚本主动重投仍按[原有流程](test/device-regression/README.md)核对连接稳定和测试页。

macOS 本地构建通过类型、lint、国际化和 375 项定向测试。Electron 桌面自检、多端投屏模拟和双语双主题鸿蒙双窗口验证通过。[来源与用例](docs/maintenance/SOURCES.md#鸿蒙投屏恢复)。

独立审查在 `3c20700f` 发现全平台查询可能采用稍后重连的同键设备。修订后保留各次查询的原始快照，在返回前排除断开和冲突的目标。内存模拟覆盖异型号接回、参数查询中出现重复键、等候 Android 时出现重复键，以及复审发现的补充查询已报告冲突但参数尚未返回的情况。四例在修订后均由 `apps.stop` 在写入前返回 `NOT_FOUND`，写入次数为零。以下真机计时来自修订前的窗口测试。

在一台鸿蒙 USB 测试机上，从普通设备行启动投屏。第一次拔插时两轮均触发重载，但都未收到新帧。独立窗口随后复现 UITest 控制通道初始化失败。经授权，测试副本在核实原进程身份、无其他控制连接和原生投屏后恢复一次 UITest，跳过测试模式设置写入。起始为 JPEG，保留 USB 模式框，先等原窗口出画面，再选「传输文件」。两次均核对原窗口、原 WebContents、新文档、新连接代次和新帧。全程未安装应用、发送手机输入或保存真机画面。

| 本轮实测 | 首次 HDC 就绪至重载 | 重载至新帧 | 首次 HDC 就绪至新帧 |
| --- | ---: | ---: | ---: |
| 拔线后重新插回 | 1,033 毫秒 | 1,631 毫秒 | 2,664 毫秒 |
| 选择「传输文件」后再次上线 | 379 毫秒 | 1,916 毫秒 | 2,295 毫秒 |

上述计时不含 USB 枚举和首次设备参数读取。第二次从窗口进入等待到新帧共 6,434 毫秒，帧数随后增至 25。两次掉线各出现一次旧采集清理未确认告警。首次恢复后曾出现原生视频启动超时，画面继续更新。主动停止后无剩余窗口或会话，退出码 0，关闭期间无新增告警。控制通道故障与断线清理告警的后续验证见[鸿蒙 UITest 与旧采集清理](#鸿蒙-uitest-与旧采集清理2026-12-18)。

## 1.0.5 正式发布（2026-12-18）

[Scrcpy Plus 1.0.5](https://github.com/MonsterXia/scrcpy-plus/releases/tag/v1.0.5) 已设为最新稳定版。首次在桌面正式版中对自有部分采用 [MIT 许可](NOTICE.md)，第三方材料和历史版本沿用各自条款。

[主干 `eed06e2d` 验收](docs/maintenance/release-1.0.5.md#主干重新验收)包含 [#383](https://github.com/MonsterXia/scrcpy-plus/pull/383)、[#385](https://github.com/MonsterXia/scrcpy-plus/pull/385) 和 [#386](https://github.com/MonsterXia/scrcpy-plus/pull/386)。正式构建、附加 CI、dev.7 原位升级均通过。Mac 应用和 DMG 通过签名与公证。Windows 安装器未签名，使用托管运行器验收。

- [普通窗口](docs/maintenance/release-1.0.5.md#普通窗口自动恢复与停止)在重接 USB 和选择「传输文件」后均自动恢复，主动停止后 15.7 秒仍空闲。USB 消失时有旧采集停止未确认告警。
- [三机回归](docs/maintenance/release-1.0.5.md#三机真机回归)通过 37 步，Android 单独清缓存因设备不支持跳过。鸿蒙首先释放，203 毫秒完成。[独立 JPEG 拔插](docs/maintenance/release-1.0.5.md#自动化脚本重投)通过 17 步。三台测试样本及会话清理均已核对。
- [验收记录 PR #387](https://github.com/MonsterXia/scrcpy-plus/pull/387) 经独立审查和 CI 通过后合入。已复核 [16 份公开附件](docs/maintenance/release-1.0.5.md#公开附件)和[线上更新](docs/maintenance/release-1.0.5.md#正式发布与线上复核)。dev.7 在稳定及 Beta 渠道都可发现 1.0.5。后续补测范围见[验收记录](docs/maintenance/release-1.0.5.md#后续)。

## 鸿蒙 USB 重连和停止投屏（2026-12-18，源码验证）

在主干 `803908be` 上继续排查[鸿蒙 USB 模式切换](docs/maintenance/release-1.0.5.md#鸿蒙-usb-模式切换)和[三机停止超时](docs/maintenance/release-1.0.5.md#多机布局)。此前真机选择「传输文件」时发生第二次 USB 枚举。正式包曾在连接稳定后由脚本重新投屏成功，当时尚未验证普通桌面自动恢复。

- 桌面窗口在断线后等待最多 60 秒。新连接持续就绪至少 5 秒且设备信息匹配后，尝试在原窗口恢复投屏。旧自动化租约、输入和关闭请求不会带入新会话。
- 鸿蒙 JPEG 停止回执丢失后，只有核实调试进程、控制连接和原生投屏占用后才允许补发一次停止。无法确认时保留清理责任并报告结果未知。原真机超时的具体原因仍未确认。
- 启动端断开日志管道时，已用子进程复现并阻止 `EPIPE` 被反复写回同一管道。现场卡顿缺少异常码，尚无法确认两者同因。
- [拔插脚本](test/device-regression/README.md)在两次确认原测试页可见后重新申请投屏，取帧和点击前核对连接代次。

独立预审发现，空白或截断的原生投屏套接字清单会被误判为空闲。两项新增用例均先复现失败。补发停止前改用完整的清单校验后，两项均通过，369 项定向测试通过。

本地隔离目录复用已准备的依赖，执行 `npm --ignore-scripts test` 跳过依赖重建。主测试 3,182 项通过，8 项 Windows 或 Chrome 相关用例跳过。Licia 两种模式各 606 项通过、4 项待测。`npm run check:types`、`npm run lint` 和差异格式检查通过。见[回归入口](docs/maintenance/SOURCES.md#鸿蒙投屏恢复)。

合入主干后已完成正式包复验，旧包失败记录保留。结果见[主干重新验收](docs/maintenance/release-1.0.5.md#主干重新验收)。

## 发行验收脚本（2026-12-18）

[macOS 重链接](docs/maintenance/android-usb-relink.md#macos-增量构建)在 1.0.5 正式签名客户端上已复验。Windows 原位升级脚本在托管运行器上等待桌面退出并清理随包 HDC。已通过本地单测、类型和 lint 检查。[#382](https://github.com/MonsterXia/scrcpy-plus/pull/382) 通过独立审查、CI、[双平台附加检查](https://github.com/MonsterXia/scrcpy-plus/actions/runs/50203901202)和 [dev.7 原位升级](https://github.com/MonsterXia/scrcpy-plus/actions/runs/50203921269)，已合入 `a6e1870f`。见[来源与适用范围](docs/maintenance/SOURCES.md#发行验收脚本)。

## 1.0.5 首轮验收（2026-12-18，历史记录）

[#381](https://github.com/MonsterXia/scrcpy-plus/pull/381) 经 Codex 独立审查和双平台 CI 通过后合入 `master`。首轮正式构建固定在合并提交 `7c354bc6`。[发行说明草稿](docs/releases/1.0.5.md)列出 MIT 适用范围、Echo 署名及第三方条款，历史版本条款不变。

[正式包验收记录](docs/maintenance/release-1.0.5.md)按构建来源区分签名成品、临时签名预检和真机证据。首轮暂停发布，当时公开稳定版为 1.0.4，预发布版为 1.0.5-dev.7。最终发布使用主干重建包。

## 鸿蒙与 iPhone 并排复测（2026-12-18）

[合并切回并排](docs/maintenance/device-regression-2026-12-17.md#鸿蒙并排窗口的取整)时，鸿蒙画面适配引起的单像素位移会使桌面误报独立窗口。修订版保留该轴的原点，通过 macOS arm64 临时签名客户端的双机 USB 回归和三机并排专项。[#383](https://github.com/MonsterXia/scrcpy-plus/pull/383) 通过独立审查和 CI，已合入 `803908be`。首轮签名包 `7c354bc6` 早于该修复。本轮签名包已包含修复。

## 三平台功能回归（2026-12-17）

[Android 与鸿蒙投屏保持亮屏](docs/maintenance/device-regression-2026-12-17.md#android-与鸿蒙投屏保持亮屏)已在 USB 真机上验证。Android 接电时由 scrcpy 管理亮屏，关闭后已核对接电策略恢复。鸿蒙使用临时计时心跳，静置投屏 350 秒仍亮屏，停投后心跳停止。两台手机均已确认停止投屏后自行熄屏。两端保留设置中的休眠时长，不模拟输入。后续需关注其他鸿蒙固件的命令支持和异常断开时的恢复。

[首轮独立审查补测](docs/maintenance/device-regression-2026-12-17.md#独立审查补测)覆盖 iPhone 在 WDA 写入前转屏、鸿蒙 JPEG 停止回执丢失后再次申请。两种时序均已通过本地可控连接复验。

基于 `9f358cc4` 的本地修复已通过 [10 项真机复验](docs/maintenance/device-regression-2026-12-17.md)，覆盖 Android、鸿蒙和 USB iPhone。鸿蒙拔插后需重新申请投屏，桌面进程可以保持运行。本轮未进行 Windows 实机或正式发行物验收。

[iPhone 投屏专项](docs/maintenance/device-regression-2026-12-17.md#iphone-投屏专项)已复现转屏误报与 WDA 连接泄漏。桌面端丢弃转屏期间方向不一致的截图，手机端释放断开的 TCP 连接。原窗口在 Runner 退出、USB 拔插后均自动恢复。构建 2 两组共 48 次转向通过，含 12 次左右横屏直接互转，截图模式和 ReplayKit 连续视频各持续验证超过半小时。用户重启手机后在系统共享面板确认新图标生效。整机重启后单独启动 Runner 首次超时、第二次成功，后续复现时需核对启动过程。

[投屏专项审查补测](docs/maintenance/device-regression-2026-12-17.md#投屏专项审查补测)覆盖排队输入、取帧时刻及外部 IPA 构建号。发现方向、逻辑尺寸或截图比例变化后立即停用旧输入，绘制新画面才恢复。模拟转屏、丢帧、滚轮累加和解码回退时松手，均无误写，后续输入可用。第三轮修订后 USB iPhone 短测初始内容校验失败一次，清理后用相同判定标准复跑 12 步通过，已确认系统共享停止。后续若再次出现，核对初始焦点、计数和摘要是否一致。独立复审及 CI 状态见 [PR #379](https://github.com/MonsterXia/scrcpy-plus/pull/379)。

修复提交为 `44918898`。[桌面验证技能](.agents/skills/verify-scrcpy-plus/SKILL.md)和[三端回归指南](test/device-regression/README.md)提供独立入口。新环境可先运行 `npm run verify:devices -- --plan`。真机统一使用仓库内的 SP Check，安装前必须确认测试包名空闲。签名配置、生成包和证据仅在本机保留。[最终三机联测](docs/maintenance/device-regression-2026-12-17.md#跨机器复用验证)通过 37 步，小米单独清缓存因设备不支持跳过。鸿蒙真机 JPEG 拔插专项 17 步均通过。后续继续观察 USB 设备读取未结束时的退出行为和投屏释放超时。

[修复 PR #377](https://github.com/MonsterXia/scrcpy-plus/pull/377) 经独立复审通过后合入 `eae6d108`。[验证工具 PR #378](https://github.com/MonsterXia/scrcpy-plus/pull/378) 的[审查补测](docs/maintenance/device-regression-2026-12-17.md#验证工具审查补测)覆盖 WDA、共享投屏、Android 用户及报告中断。首次联测出现 WDA 无响应并保留失败报告。经确认单独恢复 Runner 后改为最后接入 iPhone，三机复跑通过 37 步，跳过 1 步，三台应用清单均已恢复。继续跟踪长时间运行时的 WDA 中断。交互运行时用 `q` 加回车在当前步骤完成后取消。Ctrl+C 可能打断清理，详见[取消与中断复验](docs/maintenance/device-regression-2026-12-17.md#取消与中断复验)。更换检出后先重建桌面、CLI 和 SP Check。复审和合入状态见对应 PR。

## MIT 主许可迁移（2026-12-15）

**截至 12 月 15 日，源码主许可为 [MIT](LICENSE)，当时的桌面组合应用按 [AGPL-3.0](LICENSES/AGPL-3.0.txt) 分发。** [根目录声明](NOTICE.md)列出自有实现、[两批外部原创贡献](docs/maintenance/external-contributions.md)、图像与商标的授权范围，以及 Echo 等上游材料和第三方组件的适用条款。

| 里程碑 | 本轮已验证 | 下一步 |
| --- | --- | --- |
| [一、公开源码以 MIT 为主许可](docs/maintenance/mit-runbook.md#里程碑一-公开源码) | **已完成 8/8。** [#369](https://github.com/MonsterXia/scrcpy-plus/pull/369) 已合入 `aa9a812d`。GitHub 识别为 `MIT License` / `MIT`，许可文件与[根许可](LICENSE)一致。[署名、图像及第三方例外](NOTICE.md)已登记，见[复验证据](docs/maintenance/mit-runbook.md#源码与声明复验)。 | 新增第三方材料或更改授权范围时同步索引、署名和测试。 |
| [二、完整桌面产品发行](docs/maintenance/mit-runbook.md#里程碑二-桌面产品) | [#372](https://github.com/MonsterXia/scrcpy-plus/pull/372) 登记了[鸿蒙分发范围](docs/maintenance/harmony-native-audit.md#项目方确认)。[#374](https://github.com/MonsterXia/scrcpy-plus/pull/374) 已合入 `3689c570`。[双平台开发包安装检查](docs/maintenance/mit-runbook.md#主干复验)通过，项目方已确认 [XCTRunner 的分发范围](docs/maintenance/wda-apple-materials.md#xctrunner-项目方确认)。本机已验证 [Runner 使用项目名称和图标](docs/maintenance/wda-distribution-provenance.md#scrcpy-plus-名称与图标)。 | 在双平台安装包和真机上复验新版 Runner，单独提交桌面许可切换。用同一提交的 Windows x64、macOS arm64 安装包和 CLI tgz 完成[六项发行验收](docs/maintenance/mit-runbook.md#mit-发行收口)。 |

[六项任务](docs/maintenance/mit-runbook.md#六项并行任务)列出剩余工作。[交接记录](docs/maintenance/mit-runbook.md#交接记录)列出 #362 至 #367 的独立审查、合入提交和主干 CI。

### 任务 E · iOS Runner

CI 与 Release Build 的共享 WDA 作业已改用 Xcode 27.2。[本机和 CI 复验](docs/maintenance/wda-apple-materials.md#xcode-272-构建复验)确认 IPA 不再携带 `Testing.framework` 和 `libXCTestSwiftSupport.dylib`，仍含 Apple `XCTRunner`。新版 Runner [最低安装版本为 iOS 17.0，通过 USB 自动启动需 iOS 17.4](docs/scrcpy-plus/ios-usb-wda.md#系统要求与升级)。桌面构建和 CLI 打包回归共 26 项通过，独立 CLI 包的两份随包说明与源码一致。两平台安装检查和独立审查见 [PR #374](https://github.com/MonsterXia/scrcpy-plus/pull/374)。

2026-12-15，本地未签名 IPA 的应用和测试插件显示为 `Scrcpy Plus`，广播扩展显示为 `Scrcpy Plus Broadcast`。已替换上游图标，新增打包校验。[本地构建与检查](docs/maintenance/wda-distribution-provenance.md#scrcpy-plus-名称与图标)晚于 #374。下一步核对两平台安装包内的 IPA、声明和图标，再在真机复验首次签装、旧绑定升级、主屏幕与广播选择器、动态库加载和 USB 投屏。

### 任务 F · Android 与桌面运行库

[#366](https://github.com/MonsterXia/scrcpy-plus/pull/366) 已合入 `03175640`。[Android 重建](docs/maintenance/android-delivery-audit.md#逐文件标记和重建)与两平台 dev.7 服务端一致。已补逐文件标记和 USB 源码附件，在 Windows 验证重链接、替换库与安装器插件。历史成品仍缺新材料。[任务 F 交接](docs/maintenance/android-delivery-audit.md#任务-f-交接)记录本地提交和回归。[#371](https://github.com/MonsterXia/scrcpy-plus/pull/371) 已合入 `40f57e8c`，Windows 改用[安装辅助脚本](docs/maintenance/nsis-distribution.md#windows-候选包移除-stdutils)和[系统 D3DCompiler](docs/maintenance/electron-runtime.md#windows-候选包使用系统-d3dcompiler)。[开发构建的安装与升级检查](https://github.com/MonsterXia/scrcpy-plus/actions/runs/49118935998)通过，未包含 #372 新声明。下一步在同提交完整包复验安装、升级残留、提权重启、卸载及不同显卡投屏。历史包的授权问题仍单独跟踪。桌面组合许可未变。

## 鸿蒙主机与设备资源核查（2026-12-13）

**任务 C 的分发范围已由项目方确认。** [#363](https://github.com/MonsterXia/scrcpy-plus/pull/363) 引入的 [HDC 3.2.0f](docs/maintenance/hdc-distribution-provenance.md#api-26-原件与源码对照) 覆盖 Windows x64、macOS arm64 和 x64。本次核对三组 SDK 原件及五份源码归档，补入静态组件对照署名。确认覆盖当前 HDC 和静态组件拆分随包、替换 libusb 及 macOS 重签。重建库继续按 LGPL 单独检查。见[确认范围及验证结果](docs/maintenance/harmony-native-audit.md#项目方确认)。

### 任务 D 鸿蒙代理与视频

**任务 D 的分发范围已由项目方确认。** [#365](https://github.com/MonsterXia/scrcpy-plus/pull/365) 引入的 [Hypium 1.1.3](docs/maintenance/hypium-provenance.md#生产-wheel-与交付资源复验) 和[视频六库](docs/maintenance/hoscrcpy-provenance.md#启动代码与-protobuf-接口)与华为云固定 wheel 一致，含内嵌组件的随包分发、改名、设备复制和加载均在确认范围。已补 musl 署名，双目标隔离 ASAR 通过。

任务 C、D 的[发行验收](docs/maintenance/harmony-native-audit.md#本轮交付复验)仍需同提交正式签名成品的安装升级和真机 USB、转发、控制、投屏及断连恢复。本机未检出华为 USB 设备。

### 切换前的核查

基线 `94cc7ae0`。按[来源记录](docs/maintenance/SOURCES.md)核对 HDC 三个平台的候选构建输入、Hypium 生产代理与替代版本，以及 HOScrcpy 六库的来源。新增 Windows 线程库及视频库内嵌组件对照声明。移除 hdckit 重复代理。视频默认使用华为云 wheel，保留原 SDK 离线导入，六库逐字节不变。旧缓存重跑 `npm run init`。三类目录均纳入[封装和安装检查](docs/maintenance/harmony-native-audit.md#当前构建和安装)。

Windows x64，Node 24.24.0，隔离副本按锁文件安装。定向测试 74 项通过、8 项跳过。`npm test` 应用测试 2,915 项通过、25 项跳过，Licia 两种模式各通过 606 项、4 项待测。lint、国际化、类型检查通过。隔离装配和四个篡改样本通过预期检查。尚未重建 HDC，未验同提交双平台正式安装包、签名或真机。后续三类供应商二进制的[分发确认及复验](docs/maintenance/harmony-native-audit.md#项目方确认)已单独登记。

旧镜像核查已定位 [HDC 5.0.3 两份清单的差异](docs/maintenance/hdc-distribution-provenance.md#可复验的构建输入)，仅两行顺序变化，445 个项目修订一致。此结果仅适用于切换前的候选来源。`npm run build:main` 通过，产物包含生产代理的固定摘要及拒绝逻辑。独立复审核对了显式代理路径、安装审计失败处理与升级检查。三种目标的临时 ASAR 声明写入及解出比对通过。

## 两批历史贡献的 MIT 授权（2026-12-12）

基线 `94cc7ae0`。维护方确认 [#87 与 #109](docs/maintenance/external-contributions.md) 的原创部分已获 MIT 改授授权。七对提交的文件树逐一匹配。根许可及随包声明已纳入这两批贡献并保留署名。桌面组合包仍按 AGPL-3.0 分发，接下来核准[原生交付材料](docs/maintenance/mit-source-audit.md#本次处置)并复验两平台正式成品。

Windows x64 隔离副本使用 Node 24.24.0 及锁定依赖。构建和打包预检测试 39 项通过。实际清单生成的声明中，两批贡献的署名与完整 MIT 正文位于同一段。`npm test` 应用测试 2,912 项通过、25 项跳过，Licia 两种模式各 606 项通过、4 项待测。lint、国际化、类型及差异格式检查通过。本轮未构建正式安装包。

## 自有实现许可与签名器重构（2026-12-12）

来源核查 [#357](https://github.com/MonsterXia/scrcpy-plus/pull/357) 和共享重写 [#358](https://github.com/MonsterXia/scrcpy-plus/pull/358) 已合入，基线为 `c1078a43`。[#359](https://github.com/MonsterXia/scrcpy-plus/pull/359) 已在 `94cc7ae0` 合入，按维护方授权调整[根许可](LICENSE)。自有实现、[独立 CLI/MCP](docs/maintenance/cli-mcp-migration.md) 和 [iOS 签名器主包](docs/maintenance/ios-signing-migration.md)采用 MIT。桌面组合应用仍按 AGPL-3.0 分发。

在 `029f6878` 上补充[设备品牌文字及断线处理](docs/maintenance/echo-asset-provenance.md#设备列表的第三方图案)。Windows x64 干净导出叠加变更，按锁文件安装，应用测试通过 2,912 项，跳过 25 项。Licia 两种路径各通过 606 项、4 项待测。lint、国际化、类型检查及三路生产输入核对通过。签名器在 Linux x64 和 Windows x64 Release 离线测试各通过 20 项，桌面端模拟测试 47 项通过。用真实 Cargo 数据、模拟原生编译分别运行双目标打包预检，均只报告 `desktop (AGPL-3.0)`。这是自动预检范围，未授权发行。未验证真机签装、双平台正式安装包、签名及公证。详见[当前进度](docs/maintenance/mit-runbook.md#当前进度)。

## MIT 迁移 Echo 共享入口与样式重写（2026-12-12）

基于 `bd2aa676`，已在工作区[独立重写 7 个共享文件](docs/maintenance/echo-shared-runtime.md)，同步生成桌面声明。152 项定向测试、类型、ESLint、国际化及三路生产构建通过。Windows Electron 下 8 组布局对照一致。随后[清理 4 个非运行时文件](docs/maintenance/echo-shared-runtime.md#四份非运行时文件清理)及两个无生产调用的组件。原样快照匹配数降至 0，清理前后 41 个生产输出逐项相同。已随 [#358](https://github.com/MonsterXia/scrcpy-plus/pull/358) 合入，后续处置见上方最新记录。

## MIT 迁移 USB 助手原生传输（2026-12-12）

[#349](https://github.com/MonsterXia/scrcpy-plus/pull/349) 将[开发者镜像](docs/maintenance/ios-ddi-images.md#接入与冻结复验)与[原生 USB 流](docs/maintenance/ios-usb-stream.md#构建与实物)合并验收。原转发层可能在取消后补发数据，因此两项随同一 PR 交付。合入点 `73880b57`。[签名器来源](https://github.com/MonsterXia/scrcpy-plus/pull/354)与[安装清点](https://github.com/MonsterXia/scrcpy-plus/pull/355)也已合入。Windows x64 和 macOS arm64 的[开发安装包](docs/maintenance/ios-frozen-inventory.md#两平台干净安装与升级结果)均未检出历史 11 个受限 Python 根或两份冲突版本，另一次 dev.5 升级通过。已配对 iOS 27.2.1 真机通过进程查询和 Safari 启动。该批次的桌面及签名器仍阻止 MIT 候选打包。下一步补真实冷挂载、旧设备、升级回退和同一发行提交的正式成品复验，继续核准历史来源与发行材料。根许可不变。

## MIT 迁移来源核查（2026-12-12）

基线 `bd2aa676`。[来源核查表](docs/maintenance/mit-source-audit.md)记录 HDC、Hypium、HOScrcpy、WDA 和关联交付材料。六个视频库在华为云 wheel 中均找到相同字节，生产代理与取得的同名旧版不同。HDC 镜像和 WDA 的实际构建材料已核对，授权与随包声明仍有缺口。Windows 补丁重放兼容性已修复，干净导出的 Android 101 个文件均匹配。定向 Node 30 项通过、2 项按平台跳过，WDA Python 15 项通过。下一步核准或替换原生文件和标识、补声明并复验同提交正式包。根许可不变。

## MIT 迁移开发者镜像（2026-12-12）

基线 [#348](https://github.com/MonsterXia/scrcpy-plus/pull/348) 的 `fc0bd117`。Runner 改用[本地镜像服务与票据客户端](docs/maintenance/ios-ddi-images.md#接入与冻结复验)。macOS arm64 助手的受限导入根由 6 个降到 3 个。已验证 iOS 27.2.1 真机已挂载路径，冷挂载只经合成服务测试。下一步替换 USB 隧道的 TCP 实现，补测多版本冷挂载、Windows、安装版与升级回退。

## MIT 迁移旧版 iOS 连接（2026-12-12）

在 [#346](https://github.com/MonsterXia/scrcpy-plus/pull/346) 上整合[旧版 Instruments 握手和 RSD 身份校验](docs/maintenance/ios-developer-lockdown.md#旧版连接集成复验)。iOS 13.7 仅经本地模拟，iOS 27.2.1 真机通过进程查询和 Safari 启动。macOS arm64 冻结助手仍有 6 个受限导入根。下一步替换镜像挂载和用户态 TCP，补旧机、冷挂载及双平台安装版验证。

## MIT 迁移 RemoteXPC（2026-12-12）

普通 USB 服务目录和 iOS 26 启动改用[仓内 RemoteXPC 和原始服务流](docs/maintenance/ios-xpc-route.md#组合与实物)。macOS 冻结 PYZ 为 2,387 项，受限导入根仍为 6 个。Python 258 项及 Node 定向 137 项通过，iOS 27.2.1 三次进程查询和 Safari 启动通过。下一步替换镜像及其传输、早期 TLS 与 TCP，补 iOS 26、冷挂载、Windows 及安装版验收。[签名器材料](docs/maintenance/ios-sign-notices.md)及 [WDA 符号裁剪](docs/maintenance/wda-apple-materials.md)已合入，正式发行验收待完成。

## MIT 迁移开发者 USB 连接（2026-12-12）

基于 `99ac6bcc`。[进程服务](docs/maintenance/ios-dtx.md)已随 [#337](https://github.com/MonsterXia/scrcpy-plus/pull/337) 合入。工作区与 Runner 的常用开发者服务现接入[配对 USB 连接与 RSD](docs/maintenance/ios-developer-lockdown.md#集成复验)。macOS arm64 冻结实物有 6 个受限导入根，iOS 27.2.1 验证进程和 Safari，另有一次只返回 PID 和名称。审查修复了失败或错序回复仍可能打开端口的问题，恢复服务受限时的只读降级。Python 195 项及 Node 定向 129 项通过。下一步替换 RemoteXPC、镜像与 TCP 后端，补测旧系统及 Windows。

[鸿蒙原生资源](docs/maintenance/harmony-native-audit.md)、[助手清点](docs/maintenance/ios-frozen-inventory.md)、[Electron](docs/maintenance/electron-runtime.md)、[WDA](docs/maintenance/wda-apple-materials.md)和 [Android 服务端](docs/maintenance/android-delivery-audit.md)的核验工具已合入。验收范围见各专题，授权与正式发行仍有待核实事项。

## MIT 迁移 iOS 进程连接（2026-12-12）

[#335](https://github.com/MonsterXia/scrcpy-plus/pull/335) 已合入 `9c11adf8`。[DTX 会话](docs/maintenance/ios-dtx.md)与 [iOS 26 启动](docs/maintenance/ios-core-launch.md)接入工作区和 Runner。macOS 冻结实物确认旧 DVT、DTX 和 CoreDevice 子包均退出。iOS 27.2.1 真机进程读取保留用户应用绑定。复审修正并发重启和错误提示，重建后再次读取进程并启动 Safari。Python 163 项、Node 定向 129 项通过。下一步推进镜像、配对开发者连接和 RSD，补 iOS 26、冷挂载、Windows 和安装版验证。

## MIT 迁移配对 USB 隧道（2026-12-12）

[#334](https://github.com/MonsterXia/scrcpy-plus/pull/334) 已合入 `e0779695`，主干测试和 lint 通过。新[USB 隧道](docs/maintenance/ios-usb-rsd.md)替换旧代理，macOS 冻结实物排除 opack2 与 pytun-pmd3，iOS 27.2.1 真机进程查询连续两次有用户应用绑定。Python 123 项、Node 定向 128 项通过。后续工作见 [MIT 进度](docs/maintenance/mit-runbook.md#当前进度)，Windows、安装版和冷挂载未验。

## MIT 迁移：USB iOS 工作区与冻结助手（2026-12-12）

以 `master` 的 `56eb1481` 为基线，工作区候选已替换日志记录解码、Web Inspector、Instruments 进程命令及进程配套的安装代理查询。macOS arm64 重建的助手不再包含 `pycrashreport`、`pygnuutils`、`ipsw_parser`、`remotezip2`。此前已排除 `pyiosbackup`。当前助手仍有 7 个受限导入根和 1 个声明冲突包；锁文件、根包、CLI/MCP 和签名器许可未切换。见 [MIT 进度](docs/maintenance/mit-runbook.md#当前进度)及[冻结实物](docs/maintenance/ios-frozen-audit.md#集成候选)。

[PR #334](https://github.com/MonsterXia/scrcpy-plus/pull/334) 首轮审查发现安装代理 EOF 和列页半帧超时两项阻塞，已补修。Python 112 项、Node 定向 128 项和 i18n 通过。iOS 27.2.1 配对 USB 真机通过日志、进程、唤起 Safari 和公开测试页 DOM 读取；修复后重建助手复验进程及网页。全量回归、复审与合入状态见 PR。下一步替换 DDI、RSD 和 DTX 传输及 CoreDevice，处理[签名器材料缺口](docs/maintenance/ios-signing-migration.md#mit-4-签名器现状)，补 Windows、冷挂载、WDA 重启与安装版验收。本批不发布版本。

## 全量代码审查（2026-12-12）

[PR #332](https://github.com/MonsterXia/scrcpy-plus/pull/332) 针对 `40db0801` 登记的 32 项问题均已修改，含 4 项 P1、19 项 P2 和 9 项 P3。复核时又补上 HDC 首次跟踪失败、应用页拖放用户切换、ADB 并发断开和旧诊断文件混入安装包的回归。[修复 PR #333](https://github.com/MonsterXia/scrcpy-plus/pull/333) 首轮独立审查另复现了未派发输入锁定共享会话、安装授权前失败阻止续期两项问题，均已补修。见[逐项修复与验收记录](docs/maintenance/code-review-2026-12-12/fixes.md)。[审查总表](docs/maintenance/code-review-2026-12-12/README.md)保留原始复现，[清单](docs/maintenance/code-review-2026-12-12/coverage.tsv)的 3,971 个 Git 文件和 704 个归档成员已对照固定提交核验。

应用测试 2,807 项通过、4 项 Windows 专用测试跳过，Licia 两种模式各 606 项通过、4 项待定，Python 70 项、Rust 10 项通过。lint、国际化、类型检查通过。Windows x64 libusb 已交叉重建并验证可复现。macOS arm64 增量构建、临时签名打包、应用启动与退出、包内 iOS 助手启动和离线 CLI/MCP 检查通过。

下一步用正式签名包检查安装和升级，在 Windows 本机补跑 HDC、NSIS 和 USB 测试，在真机核对多用户安装、重连、文件恢复、触控、ReplayKit 旋转、WDA 暂存与续期。以上现场项目尚未验收。

## 开发预发布 v1.0.5-dev.7（2026-12-11）

[v1.0.5-dev.7](https://github.com/MonsterXia/scrcpy-plus/releases/tag/v1.0.5-dev.7) 已于 2026-12-11 12:53:13（UTC+8）公开。以 `8a99f671` 为功能基线，经[独立审查](https://github.com/MonsterXia/scrcpy-plus/pull/329#issuecomment-7608950034)和两平台安装检查后，由 [PR #329](https://github.com/MonsterXia/scrcpy-plus/pull/329) 合入。标签与发行构建均固定为 `889245ce`。16 项附件通过草稿下载及公开回读，Beta 指向 dev.7，稳定 Latest 仍为 v1.0.4。已释放发布锁，历史公开版本均保留。[说明、摘要与验收记录](docs/releases/prereleases.md#v105-dev7)

Windows 首次验收报 NSIS 退出码 1，超时清理时仍有 HDC 进程。两次原位升级复验在旧版退出后显式停止了托管机上的 HDC。下一步定位默认服务状态下的安装失败和验收停滞，补测真实 Windows 当前用户及全机安装、UAC 取消、应用内跨版本自动重启和真机矩阵。此次仅在独立操作分支调整验收脚本，未改动已签发的安装包。

## 应用内更新独立审查与深色适配（2026-12-11）

独立审查确认旧版 electron-updater 的差分下载可能卡住取消，Windows NSIS 可能抢在退出清理前启动，macOS 安装错误可能在原窗口关闭后丢失。全量下载已使用可中止的请求。Windows 等待退出清理、重算缓存文件的 SHA-512，并在确认安装器进程启动后退出。安装交接出错时可以重开更新窗口，仍可前往所选发布页。复审未发现新的阻塞问题。

更新窗口使用应用自身的主题，标题栏、正文、按钮、进度轨道和图标同步切换。macOS arm64 本地打包版复现了系统偏好与应用相反的两种组合，验证了窗口打开时切换深色、浅色和跟随系统。隔离 Electron 验收也覆盖稳定和 Beta 通道、离线恢复、下载失败重试、发布页交接以及原窗口关闭后的原生安装报错。使用两个本地签名的测试版本再验原位更新、自动重启和设置保留。候选安装版验收默认包含下载失败场景。

应用回归 2,678 项通过、6 项跳过，Licia 两种模式各 606 项通过、4 项待定。生产构建、macOS 本地打包、lint、国际化、类型检查和 `git diff --check` 通过。

发起 PR 前的复审补齐了 macOS 原生交接期间的退出顺序。隔离的本地签名测试包在 Squirrel 关闭所有窗口后模拟交接失败，能重新显示发布页入口，关闭提示后从原路径重新启动旧版。定向回归覆盖原生交接期间的默认退出、重复错误，以及恢复过程中从 Dock 或第二个实例激活应用的情况。

[PR #328 打包补跑](https://github.com/MonsterXia/scrcpy-plus/actions/runs/48695890874)发现两个宿主工具链问题。macOS 在空缓存下载头文件时触发 node-gyp 12 与 tar 8 的接口不兼容，升至 node-gyp 13.2.0 并保留 tar 8.1.7 后，通过了官方头文件的空缓存安装、隔离镜像回归及 `npm audit`。Windows 的 Visual Studio 2026 为旧 Nsis7z 项目回退到 v100，重建时现明确传入所选 MSBuild 对应的 VC 工具集。四个 MSBuild 大版本的本地映射检查通过。两平台实际打包和 dev.5 原位升级证据在 [PR #328](https://github.com/MonsterXia/scrcpy-plus/pull/328)跟踪。

PR 复审修正 Windows 提权交接。现在退出前核对当前路径与 NSIS 的全机安装登记，显式保留全机或当前用户安装范围。全机更新在 NSIS 启动前完成提权，由 `elevate.exe` 的退出状态确认启动结果。取消或启动失败时显示恢复窗口，关闭提示后结束旧进程以完成重启。定向测试覆盖两种安装范围、并存、查询失败、提权成功、取消和重启。现有 macOS 测试再次验证原窗口销毁后仍可从恢复窗口打开发布页，界面测试补齐待安装状态下按 Enter 不派发动作的断言。

Windows 原生验收仍需覆盖当前用户和全机安装、UAC 取消及自动重启。macOS Developer ID 正式发行包需复验升级。发包和安装版验收步骤见[开发与验证](.agents/skills/scrcpy-plus-project/references/development.md)。

## 依赖安全修复（2026-12-11）

以 `c359ac65` 上 GitHub Dependabot 的 44 条开放告警为基线，逐条比对两个锁文件。npm 占 38 条，iOS 签名助手占 6 条。修订后的版本均已移出告警范围，含 2 条严重和 26 条高危。GitHub 侧的关闭状态需在默认分支合入后复查。

桌面构建采用 Vite 6.4.6、esbuild 0.25.12、cross-spawn 7.1.2 和 tar 8.1.7。ASAR 3 和 rimraf 2 通过回调适配器调用 glob 14.0.9。根目录 `npm ci`、`npm audit`（0 项）、类型检查和 lint 通过。独立 PR 工作树的应用测试 2,668 项通过、6 项跳过，Licia 两种模式各 606 项通过、4 项待定。并行编译时有 3 个 HDC 时序用例超时。停止编译后，72 项定向测试及全量测试复跑通过。

签名链共用 RustCrypto RSA 0.10.0，IPA 处理使用 zip 9.9.0。本地维护的四个 crate 及来源位于 [forks](native/ios-sign/forks/)。额外核对 RustSec 后，更新了 serde_json、url 和 Curve25519。对锁文件中 371 个注册表包的 OSV 检查仅返回 chrono 的停止维护通知。使用测试密钥验证了旧密钥和配对记录兼容性、CSR 与 Mach-O CMS 签名，SRP 协议向量通过。Windows 安装和 iOS 真机签装待验收。

合并前的开发工作区在 macOS arm64 完成生产构建和 DMG 打包。只读挂载 DMG 后，核对包内签名器与源码包构建产物一致。在解包后的源码中替换签名库，以离线模式重新链接并通过协议冒烟测试。Node 22.12.0 下的 10 项依赖与资源缓存回归通过。

## 预发布流程更新（2026-12-11）

取消公开预发布的数量限制。后续发布按[预发布流程](.agents/skills/scrcpy-plus-project/references/development.md#预发布流程)完成草稿与更新通道验收，版本说明、附件摘要和验收记录继续统一追加到[预发布记录](docs/releases/prereleases.md)。

## 应用日志按钮与 Windows 审查复核（2026-12-11）

应用日志的导出按钮统一为「保存结果」／“Save results”，贡献指南区分了复制到剪贴板与选择文件位置。Windows 复核修正 Licia 声明测试的路径匹配，并补齐 Nsis7z 重建工具缺失时的诊断。全量 Node 回归 2,653 项通过、20 项跳过，含 4 项 Windows 专用 HDC 用例。原生安装与真机验收继续按[全量审查总表](docs/maintenance/code-review-2026-12-10/full/README.md#待现场验收)跟踪。

## 预发布归档与保留（2026-12-10）

11 份开发预发布说明已合并到[预发布记录](docs/releases/prereleases.md)，中英文 README 的下载区列出保留版本。GitHub 已将 `v1.0.5-dev.0` 至 `v1.0.5-dev.4` 的公开说明合并到 [v1.0.5-dev.6](https://github.com/MonsterXia/scrcpy-plus/releases/tag/v1.0.5-dev.6)，并移除这五条 Release 与 67 项附件。发布历史段落中的版本与验收结论对应当时的状态。

当时远端回读确认公开预发布为 `v1.0.5-dev.6` 和 `v1.0.5-dev.5`，保留 Release 的附件 ID、大小和摘要一致，Git 标签引用一致，稳定 Latest 为 `v1.0.4`。生产更新源在线检查的四组 Windows x64／macOS arm64 场景通过，稳定选中 `v1.0.4`，Beta 选中 `v1.0.5-dev.6`。

## 应用内更新（2026-12-10）

「检查更新」现在可下载匹配的 Windows NSIS 安装包或 macOS 更新 ZIP。下载可取消，失败可重试，完成后需点击「重启并安装」。旧发行包和安装失败可通过发布页处理。进度条用缓动过渡，首次收到百分比时淡出等待动画，跟随系统的「减少动态效果」设置。

macOS arm64 打包版使用隔离配置和本地测试更新源，验证了中英文、深浅主题、平滑进度及减少动态效果，也验证了下载取消、失败重试和安装错误回退。使用两个本地签名的测试版本完成原位升级，确认从同一路径自动打开新版并保留设置。实际 DMG 和 ZIP 的 SHA-512、尺寸、blockmap 与 ZIP 中应用的代码签名通过核对。全量应用测试 2,672 项通过、6 项跳过，Licia 两种模式各 606 项通过、4 项待定，生产构建、lint、i18n 和类型检查通过。

下一步在 Windows x64 安装版复验 NSIS 原位升级和自动启动，并用正式 Developer ID 签名发行包复验 macOS 升级。发布附件见 [构建指南](docs/build-guide.md#编译检查与打包)。

## 主干合入后复核（2026-12-10）

已拉取 [PR #322](https://github.com/MonsterXia/scrcpy-plus/pull/322) 的合并提交 `0ec20a66`，[主干 CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/48504859088) 通过。本轮在该提交上修复鸿蒙投屏文档取得其他连接采集会话的问题，将原有三个 Nsis7z 修正接入 Windows 打包，并补齐插件的独立编译、路径缓冲、进度计算及解压失败上报。上述 CI 对应拉取的基线。本轮修复的独立审查与 CI 见 [PR #323](https://github.com/MonsterXia/scrcpy-plus/pull/323)。

本机 87 项采集与打包定向回归通过。锁定的 NSIS 编译器生成双层测试安装包，按构建时的摘要核对外层 6 个插件及内层 5 个插件。Windows 原生 MSBuild、完整安装升级卸载和鸿蒙物理拔插仍待现场复验。步骤与整仓验证见[设备记录](docs/maintenance/code-review-2026-12-10/follow-up/devices.md#dev2-21-鸿蒙采集会话未绑定窗口选定的连接代际)、[安装器记录](docs/maintenance/code-review-2026-12-10/full/archives.md)和[审查总表](docs/maintenance/code-review-2026-12-10/full/README.md)。

## 全仓问题续查（2026-12-10）

第一轮 31 项和第二轮最初登记的 41 项均已落实到工作区。补查设备代际、源码依赖、旧协议、构建和测试后，新增修复及源码补丁见[全量审查总表](docs/maintenance/code-review-2026-12-10/full/README.md)。总表附逐文件记录、覆盖校验命令、本机测试结果及待现场验收项。[PR #322](https://github.com/MonsterXia/scrcpy-plus/pull/322) 的独立审查发现鸿蒙投屏重试仍引用旧连接，已补修并通过 24 项定向测试。该修复已随 PR 合入，真机及安装版验收继续按专题跟踪。

## 全仓代码审查（2026-12-10）

以本地 `master` 的 `428f31e9` 为基线，登记的 31 项均已在工作区实现修复。HarmonyOS 同键替换会撤销旧连接代际，打开 HiLog 不再清除设备日志，iOS 安装结果未知时保留暂存并提示核对。

本机应用回归 2,585 项通过、6 项跳过，Lint、应用类型检查、macOS 完整构建和独立 CLI/MCP 包验收通过。后续补三项 P1 的真机验证、Windows 安装版与外置盘，以及双平台安装更新工作流。详见[全仓审查 Runbook](docs/maintenance/code-review-2026-12-10/README.md)。

## Android 与鸿蒙文件管理（2026-12-10）

侧栏「设备 → 文件」支持目录浏览、单文件上传和下载、新建文件夹、重命名普通文件及确认删除。Android 默认使用 `/sdcard`，鸿蒙默认使用可写的 `/data/local/tmp`，另提供「文档」快捷入口。同名目标保留，删除目录限空目录。入口、IPC 和权限范围见[集成说明](docs/scrcpy-plus/integration.md#android-与鸿蒙文件管理)。

macOS arm64 的真实 Electron 与 USB 设备验收使用 Android 13（M2007J1SC）和 HarmonyOS 7.0.0.111（PSN-AL00）。通过隔离的合成文件夹验证浏览、新建、上传、防止覆盖、重命名、下载字节完整、拒绝非空目录删除及测试文件清理。文件选择对话框通过固定测试路径接入。鸿蒙文档目录可读，新建目录被设备拒绝。三个桌面生产入口构建、lint 和双语明暗主题 Electron 界面检查通过。全量测试 2,512 项通过、6 项跳过，Licia 两种模式各 606 项通过、4 项待定。完整 TypeScript 检查仍报主干已有错误，诊断与基线一致。

独立审查后改用硬链接或排他创建保护设备同名文件。连接在打开选择对话框之前固定，HDC 有歧义的路径在命令派发前拦截，无硬链接卷走无覆盖复制。上传取消仍会核对并清理本次暂存。Android 13 共享存储拒绝原子无覆盖重命名，鸿蒙调试目录限制执行外部程序，因此当前重命名限普通文件，避免覆盖目录。

两台 USB 真机重新通过单文件上传、同名拒绝、重命名、下载字节核对和清理。回归模拟验证同名竞争及还原、同 key 连接替换、HDC 路径拦截、取消后暂存清理及无硬链接回退。复验 lint、双语明暗主题和生产入口构建通过，应用测试 2,519 项通过、6 项跳过，Licia 两种模式各 606 项通过、4 项待定。

PR #321 复审后，设备端排他复制失败只清理确认归属本次操作的输出，输出身份或清理结果无法确认时保留完整暂存并提示位置。「概览」和「文件」的选择器按系统分组，选项只显示设备名称，同一系统可列出多台设备。复审和 CI 结果见 [PR #321](https://github.com/MonsterXia/scrcpy-plus/pull/321)。

新增审查补齐了传输取消、最终写入和暂存恢复。设备同名时选择器提示确认设备，菜单仍只显示名称。桌面下载用硬链接或系统无覆盖重命名发布。macOS APFS 现场验证保留并发创建的目标文件，可写 exFAT 和 FAT32 卷不支持这两种方式时保留校验后的副本并提示路径。回归覆盖非空目录、传输停止无法确认及切换设备后的恢复提示。

后续补验 Windows 外置盘安装版、物理断连、大文件传输及发布期间取消。上游 M4-3 指定日志路径的权限仍待验证。

## HarmonyOS 投屏停在旧帧（2026-12-08）

状态为排查中。用户报告 nova 15 的手机画面已经更新，桌面投屏仍停在旧帧，操作后恢复。保留当前 `1.0.5-dev.6` 投屏会话，对照手机直截屏、桌面 Canvas 已呈现帧和 HDC 视频连接收包。现场正常静止时可持续约一分钟无新包，随后系统时钟更新能正常送达并绘制。已用真实 Electron 和合成 H.264 逐帧验证默认、优先硬件和优先软件三种解码偏好，十帧均在各自下一帧送入前输出。当前样本未复现持续的画面分歧。

真机 HiLog 显示原生扩展最终采用 `repeatInterval: 0`。当前传入的 `100` 被已选库拒绝，仍需验证合法间隔对故障的实际影响。手机端参数与桌面解码策略暂无变更。下次卡帧时保持画面原样，同步采样手机画面、Canvas 和视频连接，定位漏帧环节。采样仅保留统计。

## HarmonyOS 原生投屏断流后无法重开（2026-12-08）

nova 15（PSN-AL00，HarmonyOS 7.0.0.111）实测旧 HDC 转发已丢失，但原生投屏进程仍监听视频套接字。设备拒绝读取 `boot_id`，此前的清理逻辑每次重试都因无法确认身份而中止。现在旧转发消失后，在同一 HDC 端点复核扩展名、PID 和启动时间，并由设备端在终止前再次检查。真机回收验证确认旧进程和临时库已移除，其他 HDC 转发保留。

新增回归复现 `boot_id` 读取被拒、旧进程存活、转发丢失后重开，并补查终止前命令被替换的情况。`npm test` 的应用测试 2,500 项通过、6 项跳过，Licia 两种模式各 606 项通过、4 项待定。macOS arm64 本机打包和安装通过，首次打开和关闭窗口后重开均取得 542 × 1206 的实机画面，确认投屏窗口持续运行。后续补验物理 USB 拔插和 Windows 安装版。

独立审查和 Sourcery 复审补齐恢复边界。没有 `boot_id` 时，单凭空进程表不能释放旧会话。实际停止回执丢失或临时库移除失败时，在经进程身份核对的同一代路由上重查后收尾。其他端口仍转发视频或终止前有 Unix socket 连接时保留旧进程。验证执行生成的设备命令，覆盖同 PID 被替换及连接出现的情况。

## 检查更新与 Android 日志修复（2026-12-08）

GitHub API 限流时，若公开发行页恰好有 10 条记录且省略分页控件，更新器会请求下一页确认列表结束，再读取选中版本的元数据。更新弹窗按标题栏下方的可用高度布局，底部按钮完整可见。Android 日志界面使用中英文词条，关闭自动换行时堆栈预览占一行，支持换行查看及原样复制和导出。

macOS arm64 Electron 实测覆盖两个发布通道的 `403` 回退、恢复联网后重试、`dev.5` 检出 `dev.6`、更新弹窗五种状态，以及 Android 模拟日志持续刷入和语言切换。独立审查补充了发行页目录与卡片一致性，以及堆栈首尾空白和预览宽度的回归。后续在含修复的安装包中复验 Windows 与 Android 真机。审查、CI 和合入状态见 [PR #319](https://github.com/MonsterXia/scrcpy-plus/pull/319)。

## 1.0.5-dev.6 开发预发布（2026-12-07）

已于 2026-12-08 01:15:13（UTC+8）公开为[开发预发布](https://github.com/MonsterXia/scrcpy-plus/releases/tag/v1.0.5-dev.6)。准备 [PR #317](https://github.com/MonsterXia/scrcpy-plus/pull/317) 通过独立审查和 CI，以 `f124773d` 构建 Windows x64、macOS arm64、独立 CLI/MCP 和两平台签名器重链接包。14 项附件通过草稿下载和公开回读，两平台通过实际安装、原位升级、AirPlay 清理、签名器配对和更新检查。稳定 Latest 为 `v1.0.4`。下一步补验 USB iPhone、Android 与鸿蒙真机，继续跟踪签装续签和长期运行。[发行记录](docs/releases/prereleases.md#v105-dev6)

## iPhone 设置弹窗与签名说明（2026-12-05）

恢复投屏后自动收起空闲的恢复弹窗，正在执行的准备操作继续处理。正常投屏时从工具栏打开「iPhone 设置」仍可管理账号。登录表单和折叠的「管理 Apple ID」上方说明了 Apple ID 的签名用途。本机版已通过 USB iPhone 出图检查，准备操作与恢复并发的情况另由回归测试验证。见 [验证记录](docs/maintenance/ios-usb-wda.md#iphone-设置弹窗与签名说明2026-12-05)。

## USB iPhone 滚轮后的截图刷新（2026-12-05）

截图模式在滚轮得到确认后立即安排下一次取帧，包括视频回退与回执重叠时。滚轮和自动化坐标操作完整复核当前屏幕尺寸与方向。普通拖动从松手到画面变化实测 320–344 毫秒，仍受 XCTest 整段提交限制。复测记录和验收范围见 [输入延迟记录](docs/maintenance/ios-usb-wda.md#滚轮和自动化输入延迟2026-12-05)。

## MIT 重构进度核对（2026-12-04）

以远端 `master` 的 `d2c80a8c` 为准。Echo 已登记的应用源码重写全部合入，Licia 456/456 个公开模块已换为仓内 TypeScript 输入，Luna 16/16 个包的独立实现及双平台安装资源核对已有记录。hdckit 的主要主机路径已迁移，最新 UITest 仍待鸿蒙真机复验。桌面和独立 CLI/MCP 沿用 AGPL-3.0。下一步处理 iOS 冻结助手、原生制品来源和签名器声明，补齐设备验收后，在同一候选提交上核对 Windows x64、macOS arm64 与 CLI tgz。见 [MIT 迁移当前进度](docs/maintenance/mit-runbook.md#当前进度)及[待处理的许可事项](docs/maintenance/mit-runbook.md#待处理的许可事项)。

## USB iPhone 投屏拖动响应（2026-12-04）

连续短滑动最多暂存一次，上一条已确认且后续动作仍新鲜时才发送。截图模式在投屏手势得到确认后主动更新画面。基线实测、验证范围和 WDA 的跟手限制见 [USB iPhone 拖动响应](docs/maintenance/ios-usb-wda.md#桌面拖动响应2026-12-04)。

## Echo 鸿蒙 UITest 驱动与采集归属（2026-12-04）

按实际布局、尺寸与捕获入口重写驱动获取。设备或服务失效时撤回普通请求，已发操作继续通过原会话核对回执与释放。[#311](https://github.com/MonsterXia/scrcpy-plus/pull/311) 合入 `ee69f693`，独立审查与 [CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/47340570920) 通过，Windows 定向回归 625 项通过、9 项按平台跳过。真机冷启动、物理拔插和安装版的验收边界见 [UITest 批次](docs/maintenance/echo-migration.md#鸿蒙-uitest-驱动与采集归属)。

## Echo 鸿蒙主机、枚举与概览数据（2026-12-04）

以远端 `622e369d` 为行为基线，重写桌面 HDC 主机选择、跟踪器、应用层设备枚举以及概览字段读回。Windows 181 项定向回归和主进程生产构建通过。真实 HDC 服务切换、设备字段样本与安装版待验，见 [Echo 批次记录](docs/maintenance/echo-migration.md#鸿蒙主机枚举与概览数据)。

## Echo 鸿蒙命令、应用、日志和 WebView（2026-12-04）

桌面与自动化沿各自的入口使用重写的鸿蒙命令与设备会话。WebView 的选择绑定到本次设备连接，断开时只撤回其会话。已知同地址 HDC 服务换代时终止旧截图传输。验证与真机待验见 [鸿蒙工具批次记录](docs/maintenance/echo-migration.md#鸿蒙命令应用日志和-webview)。

## Echo 首轮收口与验收入口（2026-12-04）

首轮最后一批鸿蒙截图事务 [#303](https://github.com/MonsterXia/scrcpy-plus/pull/303) 已合入远端 `master` 的 `a8cbc7e9`。各批合入点见 [Echo 近期合入记录](docs/maintenance/echo-migration.md#近期合入记录)。续批实现和当前验收入口见 [Echo 剩余范围与验收](docs/maintenance/mit-runbook.md#echo-剩余范围与验收)。

## Echo 工作区、概览、布局及 renderer 共享入口（2026-12-04）

重写设备选择、工作区导航和加载状态。概览与布局绑定到各自选中的设备，保护过期读回和剪贴板操作。业务 IPC 类型、中英文业务文案、共享缩放与主题样式按现有消费者复核。见 [工作区和 renderer 记录](docs/maintenance/echo-migration.md#工作区概览布局及-renderer-共享入口)。

## Echo 共享主进程、更新器和发行工作流（2026-12-04）

共享 IPC、窗口状态存取和发行准备已按现行调用方重写。应用更新器负责配置更新源及发布通道。发行工作流按当前版本核对并选取附件，同步保留现有签装与安装检查。验证范围见 [共享主进程、更新器和发行工作流](docs/maintenance/echo-migration.md#共享主进程更新器和发行工作流)。

## Echo 布局树与属性重写（2026-12-03）

以 `7868a337` 为行为基线，独立替换布局树、属性面板及其样式，更新组件 MIT 声明。Windows 定向测试 27/27，初始候选全量应用 2,232 项通过、15 项跳过。通过 renderer 生产构建、变更文件 ESLint、i18n 和 notices 读回。Tree 与 Detail 的 4 项组件用例在基线和候选均通过，两版生产 renderer 也通过 Chrome 无头双语、双主题的宽屏和紧凑布局检查。独立审查范围及设备、安装版待验项见[批次记录](docs/maintenance/echo-migration.md#布局树与属性)。

## Echo 鸿蒙交互 Shell 与桌面 WebView 枚举

[PR #293](https://github.com/MonsterXia/scrcpy-plus/pull/293) 合入 `78b3e86e`，重写两条仍在使用的 Echo 派生入口，同时修复 Windows Electron 测试退出时的临时配置清理。接口、合成验证和待补设备验收见 [Echo 专项记录](docs/maintenance/echo-migration.md#鸿蒙交互-shell-与桌面-webview-枚举)。其余 Echo 路径仍按来源清单继续核对。

## Licia 基础类、运行时内省与宿主重写

末批独立重写 28 项；完整候选通过 456 项清单和公开入口验收。远端进度以 `node script/licia-migration-status.mjs --ref scrcpy-plus/master` 为准。见 [Licia 专项记录](docs/maintenance/licia-functions.md#基础类运行时内省与宿主28-项)。

## Licia 格式、命令行与资源编解码重写

本批独立重写 30 项；进度以远端 master 为准。见 [Licia 专项记录](docs/maintenance/licia-functions.md#格式命令行与资源编解码30-项)。

## Licia 平台、存储和网络重写

本批独立重写 26 项；进度以远端 master 为准。见 [Licia 专项记录](docs/maintenance/licia-functions.md#平台存储和网络26-项)。

## Licia 扩展文本、时间和 Node I/O重写

本批独立重写 36 项；进度以远端 master 为准。见 [Licia 专项记录](docs/maintenance/licia-functions.md#扩展文本时间和 Node I/O36-项)。

## Licia 对象、集合与数据结构重写

本批独立重写 37 项；进度以远端 master 为准。见 [Licia 专项记录](docs/maintenance/licia-functions.md#对象集合与数据结构37-项)。

## Licia 异步函数与字节工具重写

本批独立重写 30 项；进度以远端 master 为准。见 [Licia 专项记录](docs/maintenance/licia-functions.md#异步函数与字节工具30-项)。

## Licia 浏览器能力与 DOM 重写

本批独立重写 25 项；进度以远端 master 为准。见 [Licia 专项记录](docs/maintenance/licia-functions.md#浏览器能力与-dom25-项)。

## Licia 数值、文本和排序重写

候选替换 49 个旧输入；若合入则累计 244/456，剩余 212 项。原有公开入口、类型、常规和 fallback 契约及复验见 [Licia 专项记录](docs/maintenance/licia-functions.md#数值文本和排序49-项)。

## Licia 查询、集合、翻译与搜索重写

候选再替换 24 项，基于 `48a101fd` 累计 195/456 个 TypeScript 输入；这 24 项在合入前不计入远端进度。验证见 [Licia 专项记录](docs/maintenance/licia-functions.md#查询集合翻译与搜索24-项)。后续继续数字、文本、排序及浏览器工具，并逐批审查和合入。

## Licia 状态机迁移（2026-12-03）

基于 `20838966` 恢复并核对了本地草稿中的 `State` 实现。旧版和候选版的 6 项契约测试均通过，覆盖动态转换及 Promise、Tween 调用。常规和 fallback 构建通过 Node、Chrome 与 TypeScript 消费检查。后续按组件继续核对 Licia 依赖，详见[状态机验证记录](docs/maintenance/licia-events.md#state)。

## Licia URL、输入、浏览器能力与运行时重写

以已合入 PR #270 的远端 `master`（`e6fbabf8`）为基线，分批替换 18 个旧输入；本批源码为 162/456 个 TypeScript 输入，294 个旧输入。合入前不计入远端进度。公开类型、CommonJS 深路径和环境索引保持兼容。新增计数命令 `node script/licia-migration-status.mjs --ref scrcpy-plus/master`。验证范围和后续批次见 [Licia 专项记录](docs/maintenance/licia-functions.md#url输入浏览器能力和运行时18-项)。

## Licia 存储、日志和类构造重写（2026-12-02）

基于远端 `master` 的 `e78338a1` 替换 6 项；本批源码为 144/456 项已重写，仍有 312 项旧输入。保留深路径与类型，Class 不再用动态求值生成构造器。Windows 全量回归、两种上游测试、Chrome 的 Class 深路径 CSP 契约和三套生产构建通过。见 [Licia 批次记录](docs/maintenance/licia-functions.md#存储日志和类构造6-项)，继续处理 URL、键盘和浏览器依赖。

## Licia 日期、文本和运行时工具重写（2026-12-02）

基于远端 `master` 的 `8ab7c681` 替换 29 项；本批源码为 138/456 项已替换，仍有 318 项旧输入。常规和 fallback 各与旧版对照 3,945 组输出或异常，保留生成入口和类型。Windows 全量回归、Chrome 浏览器用例、lint/i18n 和三套生产构建通过。见 [Licia 批次记录与待办](docs/maintenance/licia-functions.md#日期文本集合和运行时辅助函数29-项)；下一批从存储、事件和日志依赖继续。

## Licia 集合、回调、对象赋值和路径重写（2026-12-02）

基于远端 master `236b88be` 完成 30 项迁移，累计 109/456 个 Licia 输入已替换。常规和隔离 fallback 分别与基线对照 10,376 个结果或异常，只有本批 30 项对应的构建文件变化。Windows 应用测试 1790 通过、6 项平台跳过，Licia 常规和 fallback 各 606 通过、4 项外部夹具待测；三个生产构建和 lint/i18n 通过。范围、契约和复验见 [Licia 专项记录](docs/maintenance/licia-functions.md#集合回调对象赋值和路径30-项)。未做真机、Electron 实窗或安装包验收。

## hdckit 显式停止和四个 Licia 工具重写（2026-12-02）

基于 `ab0aa5e5` 重写 [UiDriver 显式停止](docs/maintenance/hdckit-migration.md#uidriver-显式停止守护进程)和 [Licia 的 `className`、`escape`、`fileSize`、`toNum`](docs/maintenance/licia-functions.md#classnameescapefilesize-和-tonum)。基线和候选的 14 项契约均通过（含隔离浏览器的数组识别 fallback）。Windows `npm test` 应用 1778 项通过、6 项平台跳过；Licia 常规、fallback 各 606 项通过、4 项外部夹具待测。主进程和 renderer 生产构建、lint/i18n 通过。未改变自动恢复、设备进程归属或跨会话清理策略，未操作真机或安装版。

## hdckit 启动准备与代理写入重写（2026-12-02）

基于 `ec38377f` 拆分 UITest 守护进程的启动准备和代理替换写入。保持设备命令顺序、后台重启限制、错误传播和端口发布时间不变。Windows 上新旧实现的 13 项定向测试均通过，完整 `npm test`、主进程生产构建和 lint/i18n 通过。实现范围和验证见[批次记录](docs/maintenance/hdckit-migration.md#uidriver-启动准备与代理写入)；资源归属及真机验收仍待办。

## hdckit 命令回执与进程清单重写（2026-12-02）

基于 `10c16800` 完成本地实现：拆分 UiDriver 的设备 shell 回执与 daemon PID 清单解析，保留失败语义并防止多行 PID 被拼成多条设备命令。无真机定向回归 178 通过、2 个平台跳过；生产主进程构建和 lint/i18n 通过。Windows 换行和路径断言已修复；完整 `npm test` 应用 1751 通过、6 跳过，Licia 两种模式各 606 通过、4 待测。未发布；设备端代理写入、启停资源归属与真机验收继续待办。见[实现与验证记录](docs/maintenance/hdckit-migration.md#uidriver-设备命令回执与进程清单)。

## MIT 并行组件验收（2026-12-02）

本轮从 `0a0c8667` 拆出的 9 个组件 PR 已合入。各项合入提交、实测平台、复验命令和待补设备见 [MIT Runbook 的并行批次合入记录](docs/maintenance/mit-runbook.md#2026-12-02-并行批次合入记录)。桌面及独立 CLI/MCP 继续沿用现行许可。

## 纯文档变更的 CI（2026-12-01）

自动 CI 按整个 PR 或整次 `master` push 判断文件用途。纯说明文档和截图只运行轻量文档检查；包含代码、工作流、打包输入或验收 JSON 时执行原有检查。手动安装包验收沿用已有输入。路径及命令见[构建指南](docs/build-guide.md)。

Windows 本机已通过 `node --test test/ci-docs.test.cjs`，覆盖分叉分支的比较范围、混合变更、打包输入、跨目录重命名、不可比较的提交及冲突标记。独立审查指出分类器自身的改动也必须经过单测，工作流现已在执行分类器前检查这一条件，并使用故障脚本验证。最终提交的独立审查与 GitHub CI 结果在 [PR #165](https://github.com/MonsterXia/scrcpy-plus/pull/165) 核对。

## Windows 单测与自动化目录权限（2026-11-30）

已复现并修复上一轮记录的 34 项 Windows 失败。Windows PowerShell 子进程从 Node 继承模块搜索路径时，`Set-Acl` 会因权限模块类型数据冲突而无法加载。改为通过 .NET 写入目录 ACL，继续只授权当前用户 SID。Android 工作区测试按平台生成 `file:` URL。CLI 测试为 Windows 权限初始化预留时间，并通过进程 IPC 触发实际 CLI 信号处理器，验证退出码和 HTTP 请求清理。

Windows 本机定向测试 38 项通过、1 项平台跳过。`npm test` 应用测试 1474 项通过、5 项平台跳过、0 项失败，Licia 两种模式各 606 项通过、4 项待执行。lint 与国际化检查通过。回归已读回真实目录和凭据 ACL，并覆盖带空格和 Unicode 的 profile。安装版服务和真实 Windows 控制台 Ctrl+C 仍待验收。范围见[自动化验收记录](docs/scrcpy-plus/automation/acceptance.md)。

## PR 单测与发包预检（2026-11-30）

普通 PR 只运行 `npm test`。同仓库的 `codex/release-<版本>` 发包预备 PR 额外运行 Windows x64 和 macOS arm64 的打包、安装与启动检查。`-evidence` 发布归档和 `-operations` 发布操作 PR 只运行单测。合入 `master` 后继续运行单测和 lint。固定版本的安装包更新验收从 Actions 手动触发。

本地已用 GitHub Actions 的工作流解析器和表达式求值器验证语法、10 种触发场景及 WDA 失败传递。lint 通过。Windows 上 `npm test` 有 1435 项通过、34 项失败、5 项跳过，失败清单与未修改的 `42cdccd8` 基线一致。单独执行 Licia 两种模式，各 606 项通过、4 项待执行。`42cdccd8` 的 [Ubuntu 单元测试](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46439906546/job/141921816236)已通过。

[PR #143](https://github.com/MonsterXia/scrcpy-plus/pull/143) 已在 Ubuntu 单测通过后合入 `1e6a49a5`。该 [PR CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46442047975) 只为单测分配 runner。合入后的 [master CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46442536922) 只为单测和 lint 分配 runner，WDA 与两项打包检查均跳过。下一次发包预备 PR 按[构建指南](docs/build-guide.md)核验两平台的实际打包、安装和启动。

## MIT 迁移开发支线（2026-11-30）

主干继续按现行许可开发、构建和测试。独立重写按组件验收、按组件合入；首批候选与验证记录可由长期 Runbook 的 PR 和合入提交定位。鸿蒙端口映射的 42 项定向测试已通过，桌面 IPC、CLI 与鸿蒙 USB 真机验收完成，已通过 [PR #115](https://github.com/MonsterXia/scrcpy-plus/pull/115) 合入主干（`8e48309`）。无线 AirPlay 的临时下线和升级检查见[组件记录](docs/maintenance/airplay-retirement.md)。USB iOS 助手及日常桌面打包继续工作，MIT 安装包单独验收。

从[MIT 迁移当前进度](docs/maintenance/mit-runbook.md#当前进度)选择下一批组件或平台验收。Echo、hdckit、Luna 和 Licia 的范围与关闭条件见[四项上游重写验收](docs/maintenance/mit-runbook.md#四项上游重写验收)。桌面、CLI/MCP、iOS 助手及 Android USB 的其余工作见[待处理的许可事项](docs/maintenance/mit-runbook.md#待处理的许可事项)。旧版本的来源、哈希及制品内容见[许可与安装包清单](docs/maintenance/mit-migration.md)。

## Echo 桌面构建暂存

以 `7868a337` 为行为基线，重写桌面发行清单、构建素材选择及 npm 调用目录。Windows 候选通过 24 项构建及封装参数夹具，含基线也通过的目录联接回归。实际安装包及封装配置另行验收。见 [Echo 专项记录](docs/maintenance/echo-migration.md#桌面构建暂存)。

## 1.0.5-dev.5 开发预发布

功能基线为 master 的 `0ebfac3`。[开发预发布](https://github.com/MonsterXia/scrcpy-plus/releases/tag/v1.0.5-dev.5) 已公开。Windows x64 和 Mac Apple Silicon 的发行包及独立 CLI/MCP 包已验证。12 项附件回读核验和公开后的 8 个更新渠道场景通过。见[本版说明](docs/releases/prereleases.md#v105-dev5)。

## 鸿蒙端口映射 MIT 迁移（2026-11-30）

首个组件已通过 macOS 桌面六个 IPC 通道与鸿蒙 USB 真机验收。桌面及 CLI 各完成一次正反向连通验证，分别精确清理两条临时规则，原有映射完整保留。42 项定向测试通过。复审补强了重复派发检测。最终提交 `db9aa9b` 通过独立审查和全部 CI，[PR #115](https://github.com/MonsterXia/scrcpy-plus/pull/115) 已合入主干。复验方法和适用范围见[组件验收记录](docs/maintenance/hdc-port-migration.md)。

## CLI 和 Agent 文档（2026-11-30）

当前代码提供 44 个 CLI/MCP 协议操作，另有 CLI 本地启动命令。USB iPhone 工作区接入应用、进程、设备日志、WDA 截图与布局、媒体目录、共享文稿及 Web Inspector。Android 和鸿蒙可读目录及前台可检查网页的 HTML。USB Android 增加正向和反向 TCP 映射，USB iOS 增加正向映射。各操作的前提及结果格式见[平台矩阵](docs/scrcpy-plus/automation/capabilities.md)和[完整命令表](.agents/skills/scrcpy-plus-automation/references/commands.md)。独立客户端包同时包含 CLI、MCP 和 Agent skill。

macOS arm64 使用本轮 CLI、独立测试服务和已安装的设备助手连接同一台 USB iPhone，读取 261 个应用、Safari 元数据、前台应用、506 个进程、14 个媒体根目录条目及 1 MiB 有限日志。临时创建回环正向端口后，WDA 状态返回 HTTP 200，随后精确删除并确认映射列表为空。Android 真机通过现有桌面 ADB 通道验证目录读取脚本，根目录有 30 项。另通过已有 ADB 服务，为同一台 Android 创建正反两个临时 TCP 映射，从主机经过手机回到测试服务，收到原样返回的数据，随后核对两条映射均已移除。鸿蒙真机通过本轮处理器和实际 HDC 连接，默认目录 /data/local/tmp 有 246 项。此次 Android 和 iPhone 都返回 0 个可检查页面。

验证包括主进程与 CLI 构建、ESLint、国际化、真实 Electron 模拟设备会话、独立 npm 包安装与 MCP stdio 工具枚举。全量应用测试 1388 项通过、2 项跳过，Licia 的两种构建各 606 项通过、4 项待执行。全仓 TypeScript 与 HEAD 同有 51 条源码诊断。本轮安装、卸载和终止应用使用模拟设备验证。后续用测试 IPA 和已开启调试的页面验收应用写入和三端 DOM，并在 Windows 真机验证 USB 转发。

独立审查后补充了以下回归。USB iPhone 断连时取消在途操作，退出时等待 IPA 暂存清理。Android 在读取 WebView 清单后再次确认前台应用与页面所属进程。USB 反向映射可与其他工具创建的含空格套接字共存，删除期间拔线也会释放本机中继。iPhone 端口映射支持单向结束发送后继续接收另一端的数据。iOS 日志采集从设备确认订阅开始计时，本轮用更新后的助手与实际 CLI 验证，成功达到设定的 64 KiB 输出上限。

## Echo WebView 面板

以 `7868a337` 为行为基线重写 WebView 面板的行数据、轮询和选择。Windows 定向 63 项通过，含实际主进程发现处理器与 Luna 网格的夹具。只有唯一且有效的页面 ID 能启用操作。鸿蒙检查器连接本次发现的本地转发端口，并要求 WebSocket 路径与选中页面一致。Android 继续使用独立检查器 IPC。混合来源的面板及样式沿用现行许可证，真机检查继续验收。见 [Echo 来源与复验](docs/maintenance/echo-migration.md#webview-面板)。

## CLI 合并窗口截图（2026-11-28）

`mirrors capture --output comparison.png` 保存当前可见合并窗口的 PNG，`--output -` 输出原始图片。MCP 的 `mirrors_capture` 返回内联 PNG。命令复用已打开的合并窗口，无需选择设备或取得会话 lease。用法见[命令参考](docs/scrcpy-plus/automation/cli.md)。

macOS arm64 使用真实 Electron 合并窗口、三个独立渲染的模拟设备分栏和实际 CLI 二进制传输验证。输出 1220 × 934，包含原生标题栏、三个栏头、两处分隔和按 Android、HarmonyOS、iOS 排列的画面；另一个同名窗口遮挡合并窗口时，截图仍取自合并窗口。改变第三栏后再次采集，标准输出的 PNG 反映了新颜色。关闭合并窗口后命令返回不可用。Windows 整窗像素与真实设备对比待验收。

## Echo 鸿蒙投屏画布、客户端与工具栏（2026-12-04）

基于 `622e369d` 独立替换鸿蒙投屏的帧归属、画布挂载和工具栏操作。Windows 全量应用测试 2,294 项通过、15 项跳过，独立审查复验 191 项定向测试及无头 Chrome。实窗、物理设备与安装版验收见 [Echo 专项记录](docs/maintenance/echo-migration.md#鸿蒙投屏画布客户端与工具栏)。

## Echo 鸿蒙独立截图事务

以 `78b3e86e` 为实现基线，桌面 `screencap` 与自动化 `screen.snapshot` 共用同一有界截图事务。最终 Windows 定向回归 126 项通过、1 项 POSIX 专用跳过，涵盖实际批处理进程树、HTTP、CLI 和 MCP。主进程生产构建和 i18n 通过。真机截图、拔插和服务切换待验，见 [Echo 专项记录](docs/maintenance/echo-migration.md#鸿蒙独立截图事务)。

## USB iPhone 工作区（2026-11-28）

桌面侧栏已接入以下七项。验证设备为通过 USB 连接、已信任电脑的 iPhone，系统版本为 iOS 27.2.1。

| 步骤 | 已实现 | 本轮真机结果 |
| --- | --- | --- |
| 1. 应用 | 列出、筛选、启动、选择已签名 IPA 安装、确认卸载用户应用 | Electron 工作区显示 261 个应用。普通应用启动、安装和卸载仅用测试数据验证。 |
| 2. 截屏 | 采集、预览并保存 PNG | 取得 1170 × 2532 PNG；本地保存流程通过渲染器测试。 |
| 3. 日志 | 实时读取、筛选、暂停、继续和清空 | 收到设备日志，真实内容仅保留在内存中。 |
| 4. 进程 | 列出和筛选进程，核对 PID 与用户应用归属后可确认结束 | 工作区读取到 654 个进程；可结束的归属筛选及 PID 变化有回归测试。 |
| 5. 布局 | XCTest 元素树、截图边界、从截图或元素列表选择 | 采集 261 个元素。截屏与布局验证结束后，已有签名 Runner 的临时进程已停止。 |
| 6. 网页 | Safari 及可检查 WKWebView 的页面列表、只读 DOM、手动刷新 | 发现 1 个 Safari 页面，读到 32,768 字符显示上限。独立应用的 WKWebView 待真机验收。 |
| 7. 文件 | 在原终端位置提供媒体目录及共享文稿浏览 | 媒体根目录返回 14 项。6 个支持文件共享的用户应用文稿目录均可打开，当时均为空。 |

本机应用测试 1360 项通过、2 项跳过；Licia 两种构建各 606 项通过、4 项待执行。44 项原生助手测试、ESLint、国际化检查及主进程、预加载、渲染器构建均通过。真实 Electron 配合模拟数据走通了七个面板的中英文流程，另用独立桌面测试实例读取了上述真机应用、媒体与进程。全仓类型检查仍有既有诊断，和基线比较未新增诊断。

独立审查后，主进程在 USB 断开时取消对应 iPhone 的截图和布局请求。一次性截屏会话清理失败时，投屏窗口仍可显示恢复步骤；建立新会话前会核实旧会话已释放。Windows 和 macOS 通过关闭控制管道取消设备助手，允许助手先关闭上传句柄并移除本次 IPA 暂存文件。回归覆盖上传过程中取消，两个平台的包构建均执行设备服务及网页检查测试。

PR 复审又覆盖了硬拔线和慢布局。上传前按设备持久登记本次暂存文件，同一台 iPhone 再次连接后确认清除。WDA 会话按顺序执行请求，布局读取期间的轮询与关闭均等待该请求结束。iOS 17.0–17.3 提供只读进程列表，并对需要 17.4 USB 开发者服务的操作提示版本限制。网页检查在接收层限制单帧和请求总字节数。Windows 门禁捕获到接近 Unix 纪元的本地日志时间二次转换失败，现直接保留设备库返回的本地时间及毫秒。复审意见、修复和 CI 结果见 [PR #111](https://github.com/MonsterXia/scrcpy-plus/pull/111)。

下一轮真机测试使用专用测试 IPA 覆盖安装、启动、结束进程、卸载，并在 Windows 的 USB 设备服务上复测。详见[集成说明](docs/scrcpy-plus/integration.md)。

## Echo renderer 设置状态（2026-12-04）

以 `58028670` 为基线独立重写主工作区的 `Settings`。同一组含新增竞态回归的 20 项定向测试在基线和候选均通过。改写通过 renderer 生产构建和变更文件检查，独立审查后由 [#300](https://github.com/MonsterXia/scrcpy-plus/pull/300) 合入。契约、许可、回退和验证范围见[批次记录](docs/maintenance/echo-migration.md#renderer-设置状态)。

## 工作区图标、Android 拔线与 macOS 更新窗口（2026-11-27）

侧栏采用随主题切换的产品标识，“开始投屏”使用屏幕播放图标。Android 直接 USB 传输断开后，清理逻辑释放原生句柄，避免重复关闭 ADB 写入流导致失败会话滞留。会话移除后，工作区清除对应的停止失败提示。

macOS 更新窗口由系统独立拖动，并跟随发起窗口显隐和关闭。系统负责裁切圆角。arm64 临时签名安装版已通过严格验签。原生鼠标轨迹实测，窗口位置与指针的中位偏差由约 36 个屏幕点降至 1 点以内。检查中和结果窗口均已在深浅外观下截图核对。

Android 回归使用真实 Tango ADB 实现模拟断连，覆盖旧连接释放及同序列号重连。审查回归额外覆盖写入流已关闭而断连通知迟到、主窗口隐藏时重复检查更新及运行时置顶切换。CI 与合入状态见 [PR #110](https://github.com/MonsterXia/scrcpy-plus/pull/110)。Mi 10 Ultra 真机拔插仍待验证。

## Windows Android 已被 ADB 识别但应用不显示（2026-11-25）

用户报告先连接并发现鸿蒙、拔出鸿蒙再接安卓后，Windows 上 ADB／Android Studio 可识别手机，而应用设备列表没有该设备。基于 master `63e44b9` 的源码检查确认：原发现入口只查询直接 USB，本机 ADB 兼容只在已经枚举到 USB 设备、连接返回 ACCESS/BUSY 时触发，无法补齐 USB 枚举缺失的设备。

已在源码中并行发现直接 USB 与本机已有的 `127.0.0.1:5037` ADB 服务。常规序列号合并去重，两种来源保持 `android:<serial>` 标识，优先按 transport ID 复用服务；服务不可用时回到同一设备的应用内 USB 协议实现；保留未授权／离线状态，服务不存在不影响 USB，服务无响应三秒后关闭自身 socket。不启动、停止或重连外部 ADB 服务。此入口不覆盖 TCP 地址、mDNS、模拟器或自定义 ADB 服务端口。入口职责见[集成说明](docs/scrcpy-plus/integration.md)。

本机 macOS 无真机回归：`npm test` 退出 0，应用测试 1342 通过、2 跳过；Licia 生产与 fallback 各 606 通过、4 pending。后续按用户复现路径补充了鸿蒙拔插切换、优先本机 ADB、服务退出后回退 USB 与设备标识稳定性，相关定向回归 61 项全部通过（覆盖外部 ADB 离线记录不覆盖活跃连接及审查修复）；`npm run lint`、最终修改文件 ESLint、`npm run build:main` 和 `git diff --check` 通过。首次全量检查的两个 CLI/MCP 失败来自本地缺少更新后的 MCP 包，按锁文件执行 `npm ci --ignore-scripts --no-audit --no-fund` 后复测通过，依赖清单和锁文件未改。

独立审查确认并修复外部 ADB 状态覆盖活跃 USB、重复序列号及 Android 自动化启动状态检查；已补充 socket 关闭、超时上限和真实 Tango 正向视频／控制通道验证。异常 ADB 查询写入诊断，未运行的可选服务保持安静。最终 CI、审查和合入状态见 [PR #109](https://github.com/MonsterXia/scrcpy-plus/pull/109)。

下一步：构建包含本次修复的 Windows 安装包，在用户 Windows 电脑保持 ADB／Android Studio 可识别手机时，验证刷新列表、单次显示设备、投屏触控及拔插恢复。尚未构建 Windows 新包，也未完成 Windows 真机验收，不将源码检查当作现场根因已证实。

## 1.0.5-dev.4 开发预发布规划（2026-11-25）

已核对 dev.3 至 master `83270de` 的变更、当前公开版本及双平台发行流程。[dev.4](https://github.com/MonsterXia/scrcpy-plus/tree/v1.0.5-dev.4) 已公开，稳定 Latest 为 v1.0.4。双平台安装启动、Mac 签名与公证、12 附件校验及线上更新源验收均已通过。见[发行证据](docs/releases/1.0.5-dev.4-evidence.json)。见[开发预发布计划](docs/superpowers/plans/2026-11-25-release-1.0.5-dev.4.md)。

## iPhone USB 从界面启动投屏（2026-11-25）

在 iOS 27.2.1 真机上复现了「检查并自动准备」返回通用错误。设备已有有效签名，旧版通过普通 USB 挂载开发者镜像时收到 `RSDRequiredError`。设备助手现在遇到此错误会在启动 Runner 的同一条 RSD 隧道内完成挂载。

macOS 临时签名覆盖安装后，在「多端投屏」勾选 USB iPhone 并点击「启动所选 1 台」，独立窗口自动进入 ReplayKit 模式。两次采样取得 780 × 1688 的新画面，帧序号从 646 增至 682。此次使用已有设备绑定，覆盖的是已配置 iPhone 的再次启动。Windows 真机和新设备首次签名流程未在本轮复测。

## Android 独立窗口常驻投屏工具（2026-11-25）

已用临时签名包覆盖本机安装，并在 Mi 10 Ultra 上实测。右上角按钮空闲 3 秒后仍可见，距右边缘 8 个逻辑像素，点按在下方展开四个操作。分别从系统设置点击返回和主界面，均回到原小米桌面。手机 AudioService 记录到对应的音量加、减请求，当时媒体音量读数保持为 0。开合面板前后窗口尺寸和会话 ID 一致。中英文 Electron 布局检查覆盖 340 和 900 逻辑像素宽度、macOS 右侧及 Windows 左侧，Windows 实机待验。

独立审查复现了 Android 画布截获 Tab 与 Shift+Tab 导致键盘焦点无法移到工具栏的问题。修复后在中英文、两种窗口宽度和两种平台布局的 8 个 Electron 模拟场景中，从画布按 Tab 会发送设备键码 61，Shift+Tab 可聚焦工具按钮，Enter 展开，Tab 进入操作区，Esc 收起面板。回归测试也覆盖启动中和断开连接时从画布聚焦工具按钮，并检查只有运行中的会话会接收 Tab。本轮未重新操作真机。

## Android 工作区与投屏改动独立审查（2026-11-25）

基线为 `4c060b2`。审查修复了多用户设备上的 APK 安装范围、应用详情回退和前台进程归属。Shell 现在同步 Android PTY 行列，取消授权、安装或设备读取时清理各自持有的连接。相关回归覆盖授权仍在等待、多个使用者共享 ADB、上传中止、安装命令发送前后取消、迟到的进程和终端缩放。PR 复审还复现了原生 USB 超时后重连、投屏关闭时清理 APK 暂存文件，以及应用详情请求取消后继续部署助手的问题，已补充对应修复和回归。共享 ADB 上取消正在启动的投屏时只关闭该投屏拥有的通道，每次启动使用独立的服务端文件和 socket 名称。Tango 回归覆盖上传、进程启动、连接和首帧元数据等待时取消后重试。

本轮本机使用模拟设备完成双语 Electron 工作区和自动化会话验收，独立安装的 CLI 与 MCP 均列出 40 项操作。真机记录对应下方注明的构建。下一步用多用户 Android 真机复核安装与 WebView 归属、终端缩放和安装中断。最终提交的全量测试、打包及独立复审记录见本轮 PR。

## CLI 与 MCP 工作区覆盖（2026-11-25）

CLI schema 与 MCP tools/list 已从 35 项扩展至 40 项。Android 七个设备工具页面均有自动化入口，USB iOS 可直接查概览。新增独立截图、Android 前台 WebView 枚举和三项桌面窗口布局/聚焦操作。应用、进程、布局、有限日志、单次 shell 复用已有命令名。参数、设备格式及剩余 GUI 范围见[能力矩阵](docs/scrcpy-plus/automation/capabilities.md)和[命令参考](docs/scrcpy-plus/automation/cli.md)。

本机通过 main/CLI 构建、lint（含 i18n）、独立客户端包安装与 MCP stdio 40 项一致性检查。应用测试 1309 通过、2 跳过。新增回归覆盖平台路由、取消前后设备写入、APK 暂存、有限 Logcat、窗口操作及 CLI/MCP 图片交付。真实 Electron 配合模拟设备的原有会话/截图/输入闭环通过。全仓类型检查仍有 WebUSB 类型等既有诊断。下一步在新版桌面服务上验收新增命令的真机行为，包括独立截图、WebView、Logcat 和专用测试 APK。

## 独立投屏窗口常驻工具按钮（2026-11-25）

本机已用临时签名版覆盖安装。macOS 上使用 nova 15 真机，指针离开 3 秒后右上角仍显示双滑杆按钮，距右边缘 8 个逻辑像素。实际鼠标点击展开下方工具面板，再次点击收起，窗口尺寸和投屏会话 ID 均保持稳定。Electron 已用中英文界面检查鸿蒙和 USB iPhone 工具组件在 340、900 逻辑像素宽度下的左右对齐。Windows 位置使用平台样式验证，Windows 实机待验。

## 合并投屏拆分后窗口闪烁（2026-11-25）

在 macOS 上将 MatePad Pro 与 nova 15 从合并切回独立窗口后，旧版的两个窗口在 240 次 WindowServer 采样中交换前后顺序 82 次。修复了拆分时重复激活窗口、原生焦点通知再次激活镜像文档的问题。本机临时签名安装版连续切换三轮，每轮拆分后采样 240 次，两个窗口始终可见，前后顺序交换均为 0 次，两路真机会话 ID 全程一致。

## 多台同系统设备的投屏标题（2026-11-25）

合并栏头已分两行显示设备名和型号／系统。本机安装版已恢复 MatePad Pro 与 nova 15 合并投屏，两台设备的名称、型号与 HarmonyOS 均完整可见。中英文 Electron 布局测试覆盖 237 和 600 逻辑像素栏宽。

本机临时签名版重启后已恢复两路鸿蒙投屏。独立窗口和合并分栏实测均显示「HUAWEI MatePad Pro · WEB-W00 · HarmonyOS」和「nova 15 · PSN-AL00 · HarmonyOS」。窄栏悬停可查看完整标题。相同设备名与型号的编号分配已通过回归测试。

## 安卓菜单与 APK 拖入安装（2026-11-24）

已在 macOS 桌面端连接小米 M2007J1SC（Android 13）验证应用、截图、终端、Logcat、进程、布局和 WebView 七个侧栏入口。DevTools 成功读取真机测试页标题，连续刷新 12 次均能列出该页。投屏期间可截图，关闭投屏后仍可读取进程。临时应用已卸载并确认移除。其他机型与桌面系统的真机覆盖待补。见[菜单验证](docs/scrcpy-plus/evidence/android-workspace-tools-2026-11-24.json)及[投屏拖入 APK 安装与升级验证](docs/scrcpy-plus/evidence/android-apk-drop-2026-11-24.json)。

## 本地改动独立审查与交付（2026-11-20）

本轮基线为 `d6fd13c`。已复核 WDA 进程替换条件、并发准备、会话归属，以及合并窗口的输入和工具栏。修复了主机 USB 探测失败可能触发重启、启动期间未识别其他客户端会话、准备与恢复重叠、后续轮询暴露内部错误，以及全屏切列后的键盘焦点和截图回退后的模式选择。USB 在 ReplayKit 重试期间断开时，立即关闭旧传输，同机重连等待清理结束。对应回归见 iOS 设备 helper、准备状态机、原生窗口与投屏工具栏测试。

[PR #104](https://github.com/MonsterXia/scrcpy-plus/pull/104) 的独立复审复现了登录排队期间取消仍可能提交凭据。窗口现只中止手动调用的等待，已在窗口与准备管理器的组合回归中确认自动投屏可继续启动；清理已启动的后端时保留会话状态；界面忽略取消前的迟到结果。原失败用例已加入原生窗口和登录界面回归。复审也确认了独立镜像的自定义标题栏收不到宿主状态的问题，现已将全屏、最大化和焦点事件发给实际镜像文档，并在拆分窗口时同步当前状态。

本机无设备验证包括 Python 18 项、Rust 5 项、双语 Electron 登录与投屏界面、真实 Electron 视图重挂和全屏焦点，以及模拟工作区的 8 组、104 个显示样本。下列历史真机记录对应各自列出的本地安装包。最终候选的复审、两平台打包与合并状态以本次 PR 为准；当前候选的真机长稳、Windows 实机交互和真实七天续签仍待验收。

## 按鸿蒙样式统一投屏工具（2026-11-20）

鸿蒙恢复紧凑的图标工具栏。USB iPhone 的主屏幕和设置使用图标，视频／截图模式与鸿蒙画质共用同一个下拉框。临时签名版已安装到本机，在三机合并窗口验证了截图模式点开文件夹、切回 780 × 1688 的 ReplayKit 视频及返回主屏幕。见[真机与双语界面验证](docs/maintenance/evidence/harmony-style-mirror-tools-20261120.json)。

## 合并投屏工具面板（2026-11-20）

鸿蒙和 USB iPhone 的展开面板共用 iPhone 风格的文字按钮、边框和状态区。临时签名安装版已在三机合并窗口中同时展开两栏对照。中英文、深浅色和两种窗口宽度下，两端按钮的实际样式和尺寸一致。见[验证记录](docs/maintenance/evidence/unified-mirror-tools-20261120.json)。

## 合并窗口紧凑标题栏（2026-11-20）

本机临时签名安装版已在 Mi 10 Ultra、nova 15 和 USB iPhone 的合并窗口验证。可见栏头从 60 缩至 32 个逻辑像素。鸿蒙和 iPhone 共用原 iPhone 双滑杆图标，使用原生鼠标分别展开、收起两栏工具成功。见[本机验证记录](docs/maintenance/evidence/merged-compact-header-20261120.json)。

## 合并窗口输入、工具栏和边距（2026-11-19）

三台真机共用原投屏视图，独立、并排与合并之间切换可保留会话。临时签名版已安装到本机。左右和底部贴边，相邻设备之间保留 12 个逻辑像素。实测鸿蒙和 iPhone 栏头工具可以点击，小米解锁时可拖动列表。最终版挂起专用 WDA 后，原会话在 70.5 秒恢复 ReplayKit，随后从合并窗口横拖翻页、点开文件夹成功。详见[测试范围和签名摘要](docs/maintenance/evidence/merged-live-controls-20261119.json)。

## WDA 重启后恢复 ReplayKit（2026-11-19）

临时签名安装包已在三台设备合并投屏时验证。挂起专用 WDA 后，iOS 短时仍报告旧的屏幕采集，首次广播启动超时。应用自动重试，约 66 秒后原桌面会话恢复 780 × 1688 的 ReplayKit H.264。后续五次采样均呈现新帧，点击 iPhone 画面可打开「实用工具」，点击后编码帧数继续增加。见[真机验证记录](docs/maintenance/evidence/ios-replaykit-recovery-20261119.json)。

## USB iPhone 专用 WDA 卡死恢复（2026-11-19）

本机临时签名版在三机合并投屏期间实测。挂起已绑定的 iPhone Runner 后，原会话于 11.2 秒检测到断连，48.2 秒内重新呈现画面，合并窗口点击可打开手机文件夹。该轮恢复使用 WDA 截图回退。见[真机记录](docs/maintenance/evidence/ios-wda-auto-recovery-20261119.json)。

## 开发版 iPhone 启动与密码提示（2026-11-19）

后续本机正式包已验证：安装包与 app 均已公证，替换时保留原配置，已安装 helper 能恢复原 Apple ID 授权。手机允许开发者后，从已安装应用的 USB 会话取得两张非过期 780 × 1688 帧（序号 81、194）。此次追加的 Mobilerun 信任指引已通过双语 Electron 模拟界面、iOS 专项测试和 lint。按用户要求，含新指引的本机版本随后改用 ad-hoc 签名，跳过公证，打包后已替换并启动。已安装 app 通过 deep/strict 验签，替换前后 10 个配置及签名数据文件摘要一致，已安装的签名助手读回有效 Apple ID 授权。首轮采样未满足同一代帧序递增的断言，重测在同一 USB 投屏会话、同一代取得两张 780 × 1688 新鲜帧（序号 12、47）；验证会话已释放。产物仅供本机使用。

已在连接的 iOS 26.4.2 验证新版组件安装、CoreDevice 启动时手机确认 XCTest 自动化、WDA 身份及桌面新鲜帧（780 × 1688）。桌面准备弹窗区分开发者信任、手机锁屏密码确认与服务超时；准备和关闭共用长圆角操作区。详见[桌面准备记录](docs/maintenance/ios-desktop-provisioning.md)。未替换正式版；其他系统版本、重启后的再次冷启动和长时间视频稳定性仍待验证。

## 本机旧版本清理（2026-11-19）

按用户授权将旧 Scrcpy Harmony/Plus 应用、应用备份、旧发行包及 dev.3 重复副本共 154 项移入废纸篓（逻辑大小约 20.45 GiB，尚未清空废纸篓）。仅保留日常 dev.3 应用及一套 12 项最新发行附件；当前配置、签名凭据、源码与验证记录保留。剩余应用版本、签名、运行状态及最新附件摘要复验通过；先前应用备份路径已随本次清理移走，配置备份仍保留。见[清理证据](docs/maintenance/evidence/old-versions-cleanup-20261119.json)。

## 1.0.5-dev.3 本机更新（2026-11-19）

按用户授权将日常 Scrcpy Plus 从 dev.2 更新到公开 dev.3，旧应用和完整配置已备份。替换前后 74 个配置文件一致；安装后正式签名、公证票据、Gatekeeper、隔离启动检查及原配置正常打开主窗口均通过，核心设置和已存签名/客户端数据保持一致。应用留在运行状态；本轮未执行真机投屏验收。见[本机证据](docs/maintenance/evidence/dev3-local-install-20261119.json)。

## 1.0.5-dev.3 发行（2026-11-18）

**2026-11-18 18:14:43（UTC+8）已公开 1.0.5-dev.3 Pre-release，Latest 保持 1.0.4。** PR #102 四项门禁全绿后正常合入，固定源 `229c39b` 完成两平台 Release Build；Mac Developer ID 签名、app/DMG 公证、Gatekeeper 及两平台安装启动通过。12 附件重下载、公开后固定 ID/摘要回读和 8 场景线上更新源检查通过。来源、证据与仍待验收设备范围见[发行记录](docs/releases/prereleases.md#v105-dev3)。

## Echo 桌面封装配置

Echo 封装批次以 `4a6448e3` 为基线，完成独立的桌面打包配置与调度，保留签名、公证、许可与资源校验及 Windows 模板清理。基线和改写均通过 17 项契约测试，改写通过全部 27 项定向回归。真实安装包、签名、公证与发布由正式发行流程验收。[Echo 封装记录](docs/maintenance/echo-migration.md#桌面封装配置与调度)

## macOS CI 自动签名与公证（2026-11-18）

状态：PR #100 经独立审查、四项必需检查后合入；主干首次 Release Build 已完成自动签名、公证、Gatekeeper、最终更新元数据及安装启动检查。下载后的 DMG/app 签名、票据、Gatekeeper 和 YAML/blockmap 复验也通过。普通 PR CI 保持不变；手动 Release Build 使用仅允许 master 的 macos-release environment。5 项 Secret 已配置，不含凭据的设计、使用方式、验证状态与下一步见 [CI 分发签名](docs/maintenance/macos-release-ci.md)。

## 公共弹窗与底部操作（2026-11-18）

桌面弹窗、抽屉和升级窗口的底部操作共用组件，开发与审查入口见[通用 UI 样式规范](.agents/skills/scrcpy-plus-project/references/ui-style.md)。本地独立审查发现的悬停对比度与 iPhone 设置关闭后的焦点恢复均已修复并复验。应用测试 1249 项通过、2 项跳过，lint 与 renderer 构建通过。Electron 使用模拟设备完成中英文、深浅主题四种组合的应用卸载确认与取消验收。后续 PR 复审、CI 和合入状态以 PR 为准。

## iPhone 集成 PR 审查（2026-11-18）

用户授权独立审查、创建 PR、复审及 CI 全绿后合入。首轮确认的账号互斥、窗口取消、预约恢复、签名私钥保留、WDA 缓存及后台启动机制问题已修复，完整本地构建与整批独立复审已通过、无剩余 P0–P2；交付进入 [PR #97](https://github.com/MonsterXia/scrcpy-plus/pull/97)，最终 CI/复审/合入结果以 PR 为准。详情、门禁与下一步见[审查记录](docs/maintenance/ios-provisioning-review-20261118.md)。

## 投屏加载态统一（2026-11-18）

状态：**源码与 renderer 构建完成，实际双语视觉/真机验收待补。** 按用户截图，将鸿蒙加载条和 AirPlay 连接提示统一到 Android/iOS 共用圆角卡片；抽出共享组件、主题与动效。50 项定向回归、lint/i18n、renderer 构建通过。本地 file URL 预览被工具策略拒绝，未绕过；未重打安装包。下一步与边界见[维护记录](docs/maintenance/mirror-loading.md)。

## iPhone 桌面准备与续签（2026-11-17）

2026-11-18 布局修复：删除左上角常驻「iPhone 设置」，入口移至右上角工具面板；中英文实际界面、11 项定向测试、lint/i18n、renderer 构建通过，新 app/ZIP 正式签名、公证和解压验签通过。实时投屏仍未通过：用户重启后 WDA 启动超时，已安装且 profile 有效，但服务不可达。下一步定位启动超时后补真机画面验收；旧 DMG 未更新，见[本轮记录](docs/maintenance/ios-desktop-provisioning.md#2026-11-18-移除挡住画面的设置按钮)及[证据](docs/maintenance/evidence/ios-toolbar-20261118.json)。

2026-11-18 续测：应用内登录、授权恢复、签名安装、打包程序启动及 Home 控制通过；使用测试时钟触发的真实重签/重装/启动通过。修复大资源清单误拒和 AlreadyMountedError；旧 iloader 证书经用户明确确认后撤销。ReplayKit 重启后首次回退、重试成功；干净环境/实际七天到期/Windows 仍待验收，arm64 新候选 app/DMG 正式签名、公证、票据和 Gatekeeper 均通过，该阶段正式签名验证窗口可用；后续启动故障见下条。

状态：**macOS 集成登录、签名安装、启动和受控真实续签已验证；arm64 公证候选已生成。干净环境、真实七天到期、Windows 与重启后首次视频可靠性仍待验收。** 用户明确选择内置组件并授权直接实施。新增独立签名与设备 helper、应用内登录/2FA/团队选择、自动准备和续签调度、精确 bundle 身份及会话预约恢复。原有 standalone 验证不当作集成验证；详情与待办见 [集成记录](docs/maintenance/ios-desktop-provisioning.md)。

## iPhone 首次连接缺口（2026-11-17）

状态：**免费签名→安装→CoreDevice 启动真机验证通过，产品自动准备尚未实现。** 用户亲自登录免费 Apple ID、确认签名安装并完成手机信任；在 iPhone 13 / iOS 26.4.2 核对 LocalProvision 和 7 天 profile，修正验证 IPA 的 XCTest Bundle ID 与 AppleDouble 元数据后安装成功。DVT XCTest 启动路径握手停滞，CoreDevice 启动成功；现有桌面包 ReplayKit 画面与 Home 控制通过。启动未调用 Xcode，但开发者镜像已预挂载；干净环境准备、断线重启和自动续签待验收。见 [首次连接记录](docs/maintenance/ios-first-connection.md)、[调研与实测](docs/maintenance/ios-apple-id-signing-research.md) 和 [阶段证据](docs/maintenance/evidence/ios-apple-id-validation-20261117.json)。

## Plus 正式品牌图标（2026-11-18）

三版统一矢量资源、应用内替换与 macOS Icon Composer 打包已完成；完整构建、lint/i18n、12 项双语窗口主题切换、透明边缘/ICO、macOS 26/27 原生渲染、候选包签名及隔离启动通过。图标测试程序括号错误导致的 JS 弹窗已修复并加入启动前语法检查。已备份并更新日常安装，安装后签名/启动检查、Dock/Finder 实际浅→深→浅及着色样式通过，Finder 退出应用后仍能切换；已恢复原系统外观设置。Windows/旧系统安装及全局透明样式仍待验收，其他工作区运行包保持原状。详情、证据及下一步见[品牌图标记录](docs/maintenance/app-brand-icon.md)。

## macOS 正式分发签名（2026-11-17）

状态：**本机 arm64 候选正式签名、公证、Gatekeeper 与 DMG 复制安装启动验收完成。** 候选源码 `a5175fe` 的 app 与独立 DMG 均获 Apple `Accepted` 并装订票据，Gatekeeper 均返回 `Notarized Developer ID`。未替换公开 Release 或安装版，该次本机任务未配置 CI secrets（后续配置见上方 CI 条目）；其他 Mac 下载与真机投屏未在本任务验收。验证证据、安装包位置和下一步见 [分发签名记录](docs/maintenance/macos-distribution-signing.md)。

## 仓库改名与更新源迁移（2026-11-17）

状态：GitHub 仓库已改为 `MonsterXia/scrcpy-plus`，本地 origin、更新源、发布目标与当前入口文档已同步。恢复更新及预发布菜单，保留 Plus 配置和应用标识；按用户要求不兼容旧 Harmony 自动更新/配置迁移。测试、完整构建及六组线上元数据检查通过，Electron 双语更新与下载链接验收通过。源码未提交/推送，未发布或替换安装版；详情与下一步见 [迁移记录](docs/maintenance/scrcpy-plus-rename.md)。
状态：GitHub 仓库已改为 `MonsterXia/scrcpy-plus`，本地 origin、更新源、发布目标与当前入口文档已同步。恢复更新及预发布菜单，保留 Plus 配置和应用标识；按用户要求不兼容旧 Harmony 自动更新/配置迁移。原工作区测试、完整构建、六组线上元数据及 Electron 双语更新/下载链接验收通过。已从最新 master 独立提取迁移变更，保留 1.0.5-dev.2；独立分支应用 1167 pass / 2 skip、Licia 两模式各 606/4、lint/i18n 通过，独立审查无阻断问题。按后续授权改为仅支持 macOS arm64（保留 Windows x64），移除 Intel Mac 构建和必需检查。交付及最终四项 CI/合入状态见 [PR #93](https://github.com/MonsterXia/scrcpy-plus/pull/93)；未发布或替换安装版。详情与下一步见 [迁移记录](docs/maintenance/scrcpy-plus-rename.md)。




## 1.0.5-dev.2 发行执行（2026-11-17）

**2026-11-17 09:19:33（UTC+8）已公开 dev.2 Pre-release，Latest 保持 1.0.4。** PR #91 经独立审查、五项 CI 全绿后正常合入；固定源 e26c06b 完成三平台 Build/安装启动、补丁 WDA 未签名编译、公开前 162 场景和 15 附件重下载校验。公开后三平台再验证 162 场景通过；本轮没有替换日常安装。来源、签名报告、失败记录和未验收真机范围见[发行记录](docs/releases/prereleases.md#v105-dev2)。

## 1.0.5-dev.2 发行规划（2026-11-16）

PR #90 已经独立审查、五项 CI 全绿后正常合入 `b328246`；[最终证据](https://github.com/MonsterXia/scrcpy-harmony/pull/90#issuecomment-6916559409)。按用户要求完成[下一开发版计划](docs/superpowers/plans/2026-11-16-release-1.0.5-dev.2.md)，拟为 Scrcpy Plus `1.0.5-dev.2` Pre-release，稳定 Latest 保持1.0.4。计划覆盖更名后的独立配置、三平台同源安装与更新验证、CLI/MCP附件、15项附件重下载校验和公开复验。当前只完成规划，版本/tag/Release均未变；补丁后Runner编译、签名真机矩阵仍需按计划补验。

## iOS PR 交付（2026-11-16）

用户授权独立审查、PR 和 CI 通过后合入。新上下文审查确认的清理丢响应、媒体端口监听两项问题已修复并复核，另排除桌面包中的 WDA 缓存。最终应用 1156 pass / 2 skip，Licia 两模式各 606/4，lint/i18n 通过；独立审查 98/98，无遗留问题。Xcode 27.2 许可阻止补丁后 Runner 编译，签名和控制真机验收仍待办。门禁与最终交付见[PR 记录](docs/maintenance/ios-pr-2026-11-16.md)。

## USB iPhone 概览（2026-11-16）

状态：**实现、自动回归及真机信息读取完成。** 概览选择器新增 USB iPhone，排除 AirPlay；使用系统 usbmux/lockdown 读取公开信息，无需 WDA 签名或开发者模式，未知字段不猜测。选择持久化/轮询保留，iOS 禁用鸿蒙工具。真实 Electron + 当前连接 iPhone 已验证选择、iOS 版本/构建/型号/架构显示；未执行 WDA 截图或点击，未更改设备开发者模式。应用测试 1152 pass / 2 skip，三项构建、lint/i18n 通过；TypeScript 与既有 55 项诊断一致。见 [维护记录](docs/maintenance/ios-overview.md)。用户随后授权更新安装版：完整构建/arm64 打包、签名及安装后 smoke 通过，旧应用与配置已备份；已打开 `/Applications/Scrcpy Plus.app` 并选中真实 iPhone 概览，保留供用户查看。下一步仍是 WDA 签名与开发者模式配置。


## iOS USB WDA + ReplayKit（2026-11-16）

运行状态更新（2026-11-17）：按用户要求执行完整 `npm run build` 并启动最新源码开发版；退出旧安装版，改用现有 Scrcpy Plus 用户配置，中文界面已确认同时发现 HarmonyOS、Android 和 USB iPhone。未替换 `/Applications/Scrcpy Plus.app`。

状态：**代码与自动验证完成；2026-11-17 iPhone 13 真机签名安装、PNG 截图、点击/Home、ReplayKit 基本播放及截图/视频切换通过。** 按用户确认先交付代码：独立 USB iPhone 会话、PNG 截图、点击/手势/文字、可选 ReplayKit H.264。AirPlay 仍只读。应用 1147 pass / 2 skip，Licia 两模式各 606 pass / 4 pending，lint、三项应用构建、WDA+扩展未签名构建通过；TypeScript 55 项既有诊断无新增。真实 Electron 验证使用模拟设备 IPC，未声称真机已跑通。独立审查四项问题已修复并复核。

用户反馈的 iOS 顶部冗余区域已移除：画面与 Android 同样贴边，Home/视频控件收进 Harmony 风格的「⋯」浮动工具栏；21 项专项、lint、renderer 构建和双语 UI 通过，当前开发版真机窗口已生效。

随后修复运行中错误提示撑高画面、只读轮询单次失败停止和 Runner 重启后旧会话清理阻塞；1157 pass / 2 skip、lint、main/renderer 构建及双语 UI 通过，当前真机截图/Home 恢复。原始 WDA 传输中断原因仍待定位，证据见[恢复记录](docs/scrcpy-plus/evidence/ios-usb-wda-2026-11-17/recovery.json)。

再次定位到 GUI 高频滚轮/移动事件塞满输入队列及丢失抬手事件；已串行派发、合并事件、保留释放，输入错误改为底部提示和显式重连。1164 pass / 2 skip、lint、main/renderer 构建和双语 UI 通过；当前开发版真机截图及 ReplayKit 模式的滚轮后数字点击通过，无新增输入错误。复测前 WDA 再次 EPIPE，重启专用 Runner 后恢复，服务中断根因仍未解决；详见[输入恢复证据](docs/scrcpy-plus/evidence/ios-usb-wda-2026-11-17/input-recovery.json)。

状态卡片和工具入口已按反馈优化：短标题/说明、折叠准备清单、统一主按钮；USB iOS 工具图标移到右上角并保持可见。12 项回归、双语双主题宽窄窗口 8 组 UI 验证及 renderer 构建通过，当前开发版真机窗口已生效；[设计验证](docs/scrcpy-plus/evidence/ios-usb-wda-2026-11-17/status-design-ui.json)。

USB 拔插恢复已修复并完成一次用户真机拔插：旧视频 capture 404 不再阻塞已确认的清理；保留窗口并自动重建同一设备会话、恢复视频和输入。1173 pass / 2 skip、构建及专项通过；用户插回后无需重试，视频及计算器点击恢复。多次快速拔插/锁屏仍待验收；[拔插证据](docs/scrcpy-plus/evidence/ios-usb-wda-2026-11-17/usb-reconnect.json)。

概览现支持 USB iPhone：设备选择与持久化、只读基本信息、开始投屏入口及鸿蒙工具隔离已接通。1176 pass / 2 skip、lint、构建和双语双主题 UI 通过；当前源码运行版已显示真实 iPhone 信息并验证刷新。[概览证据](docs/scrcpy-plus/evidence/ios-usb-wda-2026-11-17/overview.json)。

使用与准备见 [iOS USB 文档](docs/scrcpy-plus/ios-usb-wda.md)，状态、失败记录及下一步见 [维护记录](docs/maintenance/ios-usb-wda.md)，[证据](docs/scrcpy-plus/evidence/ios-usb-wda-2026-11-16/verification.json)。首次启动的联网签名验证失败在手机联网后恢复；新增[真机证据](docs/scrcpy-plus/evidence/ios-usb-wda-2026-11-17/verification.json)。下一步验证长时间视频、旋转、锁屏与拔插。自动化租约已释放，GUI 开发版及 WDA 留给用户，未更新安装版。
状态：**代码与自动验证完成，签名和真机验收待办。** 按用户确认先交付代码：独立 USB iPhone 会话、PNG 截图、点击/手势/文字、可选 ReplayKit H.264。AirPlay 仍只读。应用 1147 pass / 2 skip，Licia 两模式各 606 pass / 4 pending，lint、三项应用构建、WDA+扩展未签名构建通过；TypeScript 55 项既有诊断无新增。真实 Electron 验证使用模拟设备 IPC，未声称真机已跑通。独立审查四项问题已修复并复核。

使用与准备见 [iOS USB 文档](docs/scrcpy-plus/ios-usb-wda.md)，状态、失败记录及下一步见 [维护记录](docs/maintenance/ios-usb-wda.md)，[证据](docs/scrcpy-plus/evidence/ios-usb-wda-2026-11-16/verification.json)。下一步待签名账户与真机就绪后，依次验证截图/点击、连续视频、旋转与拔插。未更新安装版。


## 多端投屏交互重设计（2026-11-16）

状态：**源码实现、自动回归、Electron 模拟界面及本机安装更新完成。** 按用户批准的第二轮第一张实现分组设备列表/勾选批量启动，深浅模式共用布局、仅颜色不同；已有会话独立排列/打开/停止，iOS 单列接收器。追加把侧栏设备选择器移入概览，支持 Android/Harmony；按平台限制鸿蒙工具，安卓元数据复用投屏连接或临时只读连接。修复五秒发现轮询将同设备新对象误判为切换而清空概览的闪烁，保持真正切换/断连与异步过期保护。

应用测试 1116 pass / 2 skip、lint/i18n、三项构建通过；tsc 55 项既有诊断（前次 57 项，本次无新增）。真实 Electron 45 + 模拟 IPC 验证双语/双主题/960 与 1280 宽度、主题几何一致、批量/排列/停止隔离、双平台概览与连续两次五秒轮询不重读；独立审查两项生命周期问题已修复并复核。详见[维护记录](docs/maintenance/mirror-workspace.md)和[验证证据](docs/scrcpy-plus/evidence/mirror-workspace-2026-11-16/verification.json)。用户随后授权更新本机：完整 build/arm64 打包、deep/strict 签名、38 个打包代码文件对照及安装后 smoke 均通过；已备份旧应用和 67 个配置文件并替换 `/Applications/Scrcpy Plus.app`，保留设置。已打开供用户试用，实际观察到 Android/Harmony 概览信息及移入页面的选择器。下一步收集用户试用反馈、验证视频连续性与跨平台，不将字段显示或模拟 IPC 当全面真机验收。

本轮已提交 [PR #89](https://github.com/MonsterXia/scrcpy-harmony/pull/89)，用户授权审查和 CI 通过后合入。新增修复聚焦自动化会话时的 GUI 所有权、临时 Android 连接清理失败后的重试；最终检查与合入状态见 [PR 交付记录](https://github.com/MonsterXia/scrcpy-harmony/pull/89#issuecomment-6912315624)。本机试用包先于这两项修复，后续按需更新。

## 即时语言切换（2026-11-16）

本地实现和 Electron 双语切换已验证：语言保存后同步主窗口、已打开工具窗口、菜单和表头；不刷新窗口，保留未保存输入和模拟会话。设置落盘成功后才广播，失败保留旧配置。lint/i18n、三项构建通过，tsc 与 HEAD 均 57 项既有诊断，无新增。完整测试应用 1110 pass / 2 skip，Licia 两模式各 606 passing / 4 pending；证据见[维护记录](docs/maintenance/instant-language.md)。用户随后授权更新本机：完整 build/arm64 打包、签名及已安装 smoke 通过，已备份并替换 `/Applications/Scrcpy Plus.app`，保持原配置并启动到设置页供用户试用。下一步补用户试用反馈、真机视频连续性及 Windows/Intel Mac；未公开发布。

## Agent 自动化长任务（2026-11-16）

状态：**Android/Harmony 核心真机及本机 Codex MCP 宿主已验收，剩余平台矩阵待补。** 真机验收源码 `1f48fbd`，分支 `codex/agent-automation`。安卓失败实测为 ADB 占用 USB，精确释放/手机授权后恢复，补明确双语提示；Codex实际发现35工具，两端PNG、Harmony XML、独占及GUI共享lease释放通过，并修复窗口销毁后的延迟保存/显示回调。全量应用1094pass/2skip、Licia各606/4、lint/fullbuild、安装包、Electron模拟通过，tsc既有诊断不变。已补专用HAP同版本覆盖/启动/停止；既存数据保留。见[安卓恢复与Codex验收](docs/maintenance/agent-automation-android-codex-2026-11-16.md)；此前[Harmony清理17轮回归](docs/maintenance/agent-automation-device-acceptance-2026-11-16.md)保留。当前只保留源码构建双端GUI投屏，MCP lease=0，日常版按授权关闭、未替换；目标USB留给Plus，不重新交回ADB。iOS暂缓；Windows、HAP首次/升级及清空卸载、物理旋转/完整断连与长期矩阵待补，当前聊天热加载单独未验证。入口：[spec](docs/superpowers/specs/2026-11-16-agent-automation-design.md)、[计划](docs/superpowers/plans/2026-11-16-agent-automation.md)、[维护状态](docs/maintenance/agent-automation.md)、[验收交接](docs/scrcpy-plus/automation/acceptance.md)。已创建 [PR #88](https://github.com/MonsterXia/scrcpy-harmony/pull/88)，独立审查三项问题均修复并复核，源码 `d687855`；全量1106pass/2skip、lint/build/包检查/Electron模拟通过。[最终门禁与合入状态](https://github.com/MonsterXia/scrcpy-harmony/pull/88#issuecomment-6910516962)及[交付记录](docs/maintenance/agent-automation-pr-2026-11-16.md)追踪最终门禁与合入。未发布或替换安装。

## 上游更新与标准分支交付（2026-11-05）

用户明确授权：使用个人 GitHub 账号 zjkzjk，将当前多平台功能通过 PR 正常门禁合入 MonsterXia/scrcpy-harmony 的 master，不建立长期 Plus 分支。已保留本地成果并无冲突合入上游 c533636，包含截图隐藏与主窗口反馈样式修复。CI／手动 Build 补齐固定 SHA 的 Java/Android 和原生工具链；安卓编译改为跨平台 Java 参数文件。Mac arm64 完整源码后端与发行目录构建、965 项应用测试、Licia 两模式各 606 passing / 4 pending、lint/i18n 通过。上游 UI 探针首轮因旧预览接口不匹配失败，补齐 getDevices 后通知四场景和截图导航 24 场景通过。PR CI、审查和合入尚待远端结果，不绕过门禁；实时结果记录在 [PR #87 交付状态](https://github.com/MonsterXia/scrcpy-harmony/pull/87#issuecomment-6653565015)，包括最终 head、五项 CI、复审及合入 SHA。见 [同步证据](docs/scrcpy-plus/evidence/upstream-sync-2026-11-05/verification.json)。


## 独立的鸿蒙工具／投屏设备选择（2026-11-05）

实现双状态：target 仅用于鸿蒙工具与原 HDC 入口，mirrorTarget 用于多端投屏；侧栏只显示鸿蒙，投屏页显示全平台。各自持久化、刷新和断开恢复，保留旧共享 Android／iOS 选择到 mirrorTarget，并清除主进程旧 target；选择投屏目标不改变工具面板或其目标。已移除之前按安卓选择禁用侧栏的逻辑与临时能力提示。全量 963 项应用、Licia 两模式各 606 passing / 4 pending、lint/i18n、渲染构建通过；最终迁移清理补改后 11 项刷新／迁移专项再次通过。中英文隔离 Electron 验证安卓和 iOS 投屏目标与鸿蒙工具同时选中、会话保持、旧九种启动排列组合。本机新版已启动，现场暂只识别安卓，确认工具选择不被分配为安卓；双真机工具操作尚未重测。证据见 [独立选择](docs/scrcpy-plus/evidence/independent-device-selection-2026-11-05/ui.json)。

## 非鸿蒙设备的工具提示（2026-11-05）

选中 Android／iOS 时增加常驻说明：侧栏设备与调试工具仅支持鸿蒙，引导使用多端投屏；可用鸿蒙设备提供一键切换，无可用设备则提示连接及允许调试。禁用导航项提供原因 tooltip 和 aria-describedby。沿用设备选择，不停止已有投屏。20 项导航／国际化专项、lint/i18n、渲染构建通过；中英文 960／1280 宽真实 Electron UI 验证提示显示和一键切换，模拟会话保持；已刷新本机主界面，Android 选择下提示和快捷按钮已出现。此轮未重新验证真机投屏。见 [UI 证据](docs/scrcpy-plus/evidence/harmony-tool-hint-2026-11-05/ui.json)。

## 多端投屏独立导航（2026-11-05）

已实现并刷新本机主界面：左侧独立「多端投屏」彩色入口与专属三屏 SVG 图标，选中描边；窄侧栏显示图标与 tooltip。下方保留鸿蒙设备切换和八项工具入口，继续沿用原能力限制；保留 devices 路由兼容旧配置。17 项导航／国际化专项、lint/i18n、渲染构建通过。隔离 Electron 两种语言各验证 960／1280 宽、明暗主题四种组合，图标和按钮无溢出；原九种启动排列组合继续通过。仅刷新本机主界面加载新 UI，现场会话列表为空，未据此宣称新一轮真机投屏验收。见 [UI 证据](docs/scrcpy-plus/evidence/multi-mirror-navigation-2026-11-05/ui.json)。

## 组合窗口隐藏与刷新（2026-11-05）

本地修复并启动验证：组合模式隐藏参与的单端窗口，延迟 ready-to-show 也不能重新弹出；关闭或切换模式恢复窗口与后台节流策略。同步全尺寸 PNG 和跨端等待改为原尺寸异步 JPEG 0.95，每端最多一项导出、独立最新帧缓存，66ms 轮询，临时失败保留上一帧。957 项应用、Licia 两模式各 606 passing / 4 pending、lint/i18n、主进程和渲染构建通过。Mac 安卓＋鸿蒙检查两端均更新，10 秒图像加载分别 27／11 次（不是视频 FPS），取图 IPC p95 约 0.9ms；模式切换保持源窗口 ID，组合模式只显示一个投屏窗口。用户已滑动确认两端流畅。长期稳定性、iOS 新实现及其他平台仍待验证。见 [验证记录](docs/scrcpy-plus/evidence/merged-refresh-2026-11-05/verification.json)。

## 三星 USB 断连恢复（2026-11-05）

状态：macOS 本地修复与实际拔插验证完成。修复断连清理读取失效描述符、释放异常跳过原生 close，以及已有错误会话无法重试的问题；端点读取超时可继续等待并可关闭。首次保留 usb 3.2.1 的拔插复测仍失败，随后固定至 usb 2.19.1/libusb，补充端口标识、端点超时兼容与许可证。最终用户再次实际拔插三星，应用未重启即恢复真实画面，鸿蒙窗口继续运行，安卓＋鸿蒙合并视图两栏正常且无附加控件。955 项应用测试、Licia 两模式各 606 passing / 4 pending、主进程构建、lint/i18n 通过。原生层具体故障原因未定位；Windows、长期反复拔插待补，iOS 新模式按用户要求稍后验证。见 [验证记录](docs/scrcpy-plus/evidence/samsung-usb-reconnect-2026-11-05/verification.json)。

## 启动模式与排列模式（2026-11-05）

新增三种启动范围（单端当前设备／安卓＋鸿蒙／全部三端）和三种排列（独立／并排／合并），选择后「按模式启动」，只调整当前会话时「应用排列」，保留并排与合并快捷按钮。按会话 deviceKey 过滤范围，iOS USB 入口归一至接收器；未选中的连接继续运行。合并视图动态显示 1／2／3 栏，iOS 有选中时保持最右侧，切换范围恢复排除源窗口的后台绘制策略；处理旧合并窗口延迟关闭的竞态。949 项应用、Licia 两模式各 606 passing / 4 pending、9 项专项、lint/i18n、三端构建及中英文各 9 种组合通过。真实安卓／鸿蒙窗口九种范围排列检查保持会话 ID，结束恢复用户双端合并选择；iOS 会话已关闭，当前新模式未补测 iOS 真机，既有三端证据继续保留。见 [verification.json](docs/scrcpy-plus/evidence/start-layout-modes/verification.json)。

## 三图单框合并（2026-11-05）

在「并排排列」右侧新增「合并排列」，打开单一合并窗口；用户指定 iOS 在最右侧，顺序为 Android／HarmonyOS／iOS，顶部仅系统名称，无设备描述或工具控件。按平台读取三个已有窗口的原始视频 Canvas，使用 PNG 保留截图细节，完成一次刷新后延时 400ms；请求合并去重并校验合并窗口 sender/mainFrame，缺失单路不影响其他列，关闭恢复源窗口后台渲染策略。三台真机合并出图已验证：896×1920、640×1416、498×1080，三列真实图片均加载，正文仅 AndroidHarmonyOSiOS。943 项全量、Licia 两模式各 606 passing / 4 pending、最终顺序的 4 项专项、lint/i18n、三端构建、双语入口 UI 均通过。合并窗口保持打开供截图，见 [live.json](docs/scrcpy-plus/evidence/merged-view/live.json)。

## 三端同时投屏与截图排列（2026-11-05）

已复现安卓窗口已销毁、USB 清理停在 stopping 时再次启动 focus 报错。修复为有限读取期限、空闲超时重试、等待读写完成后释放接口，不再等待可能挂起的 clearHalt；销毁／停止中的会话先完成清理再重新创建。新增「启动全部投屏」「并排排列」，保持各设备独立会话。用户同时连接三台后真实验证安卓 896×1920、Mate 80 1280×2832、iOS 498×1080 同时出图且均 running；单独关闭重开安卓后鸿蒙／iOS 窗口 ID 不变，三窗口并排无重叠，保持运行供截图。应用 939/939、Licia 两模式各 606 passing / 4 pending、20 项专项、lint/i18n、main/preload/renderer 构建及双语 UI 通过。仅保存像素统计；证据见 [live.json](docs/scrcpy-plus/evidence/three-platform/live.json)。

## iOS 真机 AirPlay 验收（2026-11-05）

用户此前从音乐卡片选择音频输出，RTSP 完成配对但未建立镜像视频。引导改用控制中心「屏幕镜像」（两个重叠矩形）后用户确认出图，精确匹配 iOS 会话的真实 Canvas 为 498×1080、2124 种抽样颜色、无解码错误，H.264 原生视频链路通过；同时安卓会话运行。接收器保持打开。已补充双语入口提示及不输出请求头／密钥／媒体内容的协议阶段日志，2 项原生 RTSP／重启回归、lint/i18n、renderer 构建及资源哈希验证通过。iOS 反向控制未实现。证据见 [live.json](docs/scrcpy-plus/evidence/ios-airplay-2026-11-05/live.json)。

## 安卓投屏精简与用户验收（2026-11-05）

用户确认鸿蒙操作、安卓投屏及两端触控正常，要求安卓与鸿蒙保持简洁一致。已移除常驻返回／主屏幕／任务按钮和文字输入栏，正常连接时隐藏重复的设备名／状态区，设备名移至窗口标题；保留 Canvas 触控、滚动、键盘与比例适配。只重新打开当前三星窗口，真实视频 896×1920 出图，Canvas 填满标题栏以下区域，footer/input/header 均不存在、按钮数 0。4 项 renderer 输入／帧／适配回归、lint/i18n、renderer 构建通过。证据见 [live.json](docs/scrcpy-plus/evidence/android-clean-window-2026-11-05/live.json)。

## Mate 80 真机投屏复验（2026-11-05）

用户选择先验证鸿蒙。当前运行的 Plus dev.1 通过真实 HDC 识别 Mate 80 ready；首次及关闭重开后均实际绘制 1280×2832 画面、无错误提示，显示区域约 372×823 CSS px，比例一致。首次状态面板确认 H.264；第二次编码未抽样，仅确认真实像素绘制。只记录尺寸／颜色统计，不保存手机画面或注入触控／文字；反向控制尚未实测。安卓按用户要求继续等待。证据见 [live.json](docs/scrcpy-plus/evidence/harmony-mate80-2026-11-05/live.json)。

## 原生投屏窗口与设备选择（2026-11-05）

修复 Android/iOS 固定窗口比例带来的大黑边：解码尺寸驱动窗口适配，计入工具栏／标题栏／留白，布局换行时重新计算，拖动窗口保持视频比例；使用容器可用高度防止底部控件截断，并使用当前主题背景色。新增投屏页直接可见的设备列表，避免已发现的 Mate 80 被当前 AirPlay 选择遮蔽。真实 HDC 与应用 IPC 均识别 Mate 80 ready，投屏页可选择；11 项窗口／输入回归、lint/i18n、三端构建和双语 UI 通过。真实 Electron 横／竖屏几何验证剩余边距均低于 1 CSS px；尺寸为合成数据，不代表安卓真机已复验。自动化测试图解码探针缺少 VideoDecoder，失败单独保留。三星当前未连接，手机画面／重连待用户接回。证据见 [window-fit](docs/scrcpy-plus/evidence/window-fit/live.json)。

## dev.1 上游同步（2026-11-04）

已同步至上游 master `507a8be`（包含 v1.0.5-dev.1 固定源码 `c4bf7cf` 及发行证据），本地分支 `codex/scrcpy-plus-dev.1` 跟踪 origin/master，版本为 `1.0.5-dev.1`。保留全部 Plus 未提交改动，合入商店空响应图标缓存、Mate 80 UITest 复合版本与协议族兼容、外部活动 daemon 保护；未提交或发布 Plus 发行包。应用 934/934、Licia 两模式各 606 passing / 4 pending、lint/i18n、Mac arm64 完整构建及双语 Electron UI（模拟设备 IPC）通过。Android 黑屏实际 Canvas／重连验收仍等待用户接回手机。来源、产物与证据见 [dev1/integration.json](docs/scrcpy-plus/evidence/dev1/integration.json)。下方各阶段历史计数保留原验收范围。

开发版代码已实现，运行环境／真机验收待补：以指定鸿蒙分支为基础，已将 Android ADB/scrcpy 和 iOS AirPlay 改为源码集成，删除外部工具启动与路径配置；新增应用内窗口、直接 USB/usbmux 协议及 AirPlay Node-API worker，鸿蒙会话继续按窗口绑定。源码模式已通过 912 项应用回归；补查修复连续手势抬起、并发首次授权密钥发布及清理失败重试。源码构建条件、未支持项与验证边界见[集成说明](docs/scrcpy-plus/integration.md)。下文为继承的上游历史，不代表 Plus 已发布或通过对应验收。

2026-11-04 本机验证：macOS 27.2 arm64 完整源码构建和 dist 依赖安装通过；Electron 45 官方运行时、六个鸿蒙视频库均完成哈希核验。实际启动修复 plist 浏览器导出导致 iOS 枚举报错；双语 UI（模拟 IPC）及真实设备发现／AirPlay 接收窗口启停通过，当前无连接手机。已提供 `npm start` 本地运行，Windows／其他系统打包及手机视频／控制验收待后续。证据见 [mac-local](docs/scrcpy-plus/evidence/mac-local/live.json)。

2026-11-04 安卓黑屏排查：日志复现 USB 读取取消及接口独占失败，三星设备曾返回真实 H.264 配置和视频帧；已修复 node-usb 默认一秒读取超时、原生接口未释放及并发关闭顺序，主进程重编译、16 项设备／窗口回归和 lint/i18n 通过。最终真实 Canvas 画面与重复连接尚未验收；用户暂用设备处理其他问题，等待接回安卓后继续。

# Scrcpy Harmony 分阶段维护 RUNBOOK

## UI 修复合入与本地替换（2026-11-04，不发布）

用户授权合入截图切页与主窗口通知两项修复，要求独立审查及正常 CI/PR 门禁后替换本机。实现 `4cd74d8` 已独立审查通过，无 P1/P2；版本保持 `1.0.5-dev.1`，不创建 tag/Release。门禁、合入及安装完成状态以 [PR #86](https://github.com/MonsterXia/scrcpy-harmony/pull/86) 的最终交付记录为准；来源、备份与验证要求见[交付记录](docs/maintenance/ui-polish-delivery.md)。下方“未发布/未替换”保留修复阶段语境。

## 主窗口通知仍为旧样式（2026-11-04）

状态：**源码修复与构建产物 Electron 验证通过，未发布或替换安装版**。原 `MainFeedback.module.scss` 仅作为副作用导入，生产构建未保留规则；改用显式主窗口作用域的普通 SCSS，并统一通知卡片、状态图标、阴影、堆叠与长文案换行。中英文/深浅色真实刷新提示、已有确认框取消与作用域隔离通过；全量应用 907/907、Licia 两模式各 606 passing / 4 pending、lint/i18n 通过。记录和截图见[通知样式专项](docs/maintenance/main-feedback.md)。下一步随修复 PR/CI 交付并补安装包验证。

## 截图页切换残留（2026-11-04）

状态：**源码修复与本机 Electron UI 验证通过，尚未发布或替换安装版**。Luna 图片的 `transition: all 0.3s` 延迟了继承的隐藏状态；已限制为尺寸、位置和旋转动画。旧代码真实渲染复现约 300ms 残留，修复后双语/深浅色/两种宽度的 24 个切页场景逐帧通过，截图与视图状态保留。验证、测试首轮失败及交付边界见[专项记录](docs/maintenance/screenshot-navigation.md)；下一步提交 PR/CI 与后续安装包验收。

## 1.0.5-dev.1 开发预发布与本机替换（2026-11-03）

状态：**20:05:46（UTC+8）已公开pre-release，本机已替换并验证；公开前后在线复验通过**。修复PR #83及准备PR #84经五项CI与正常门禁合入；固定源c4bf7cf三平台Build、两条升级路径公开前后各72场景及14附件重新下载校验通过。包含图标空响应和UITest版本/协议兼容修复，补充外部异族活动daemon保护。旧应用及93个配置文件备份后安装dev.1，实际关于版本、5项原设置和当前nova15投屏/重开通过；Mate80为此前补丁验证，完整离线图标/长期矩阵保持待办。证据及发布后状态见[发行记录](docs/releases/prereleases.md#v105-dev1)。

## Mate 80 投屏启动失败（2026-11-03）

状态：**本地修复、提交、安装与 Mate 80 实际出图/重开验证完成**。设备已有代理返回复合版本标记，旧解析拒绝初始化；现支持复合标记，并按协议系列选择兼容代理。修复提交 `c1e9499`，43 项专项、900 项应用测试、Licia 两模式、lint/i18n、完整构建和 arm64 打包通过。已备份旧应用及 91 个配置文件并替换本机安装，5 个既有设置保持不变。仍为本地 1.0.5-dev.0 修补构建，未推送或发布；跨平台真机、并行外部工具及长期矩阵待验收。证据与后续范围见[专项记录](docs/maintenance/mate80-screencast-start.md)。

## Echo 独立截图面板（2026-12-04）

以 `7868a337` 为行为基线独立重写工作区截图面板与样式。Windows 定向回归 28 项通过，生产 renderer、lint/i18n 和 notices 检查通过。Headless Chrome 在双语、双主题及两种窗口宽度下通过 8 项生产页面验证。真实设备、Electron 实窗及安装包验收待办。见[本批来源与验证记录](docs/maintenance/echo-migration.md#独立截图面板)。

## 应用图标缺失（2026-11-03）

状态：**商店空响应导致后续应用图标丢失已在源码修复，本地图标优先仍待实现。** 真实Hello World空响应被误判为服务故障并触发全局冷却；现按包缓存未收录结果，后续bilibili图标查询/真实图片下载恢复。49项专项、lint/i18n及主进程构建通过。当前设备HAP/资源索引读取被拒绝，系统图标API需要权限。用户追加安装授权后，已将31bf35d本地修复构建替换安装，签名/配置保留、实际bilibili图标和投屏恢复通过；公开dev0未改动。证据、能力边界与后续路线见[专项记录](docs/maintenance/app-icon-missing.md)，M1-3保持进行中。

## 1.0.5-dev.0 开发预发布与本机替换（2026-11-03）

状态：**18:34:24（UTC+8）已公开pre-release，本机已替换并启动验证**。[PR #81](https://github.com/MonsterXia/scrcpy-harmony/pull/81)经五项必需CI及正常保护门禁合入6026dfc；固定源2f5b84e完成三平台Build/安装启动、公开前1.0.4→dev0实际升级36场景及14附件重新下载核验，稳定Latest保留v1.0.4。本机原1.0.4-dev.2完整备份后替换dev0，严格签名、关于版本、深色标题栏/下拉箭头、原有配置保留验证通过。公开后复验首轮arm64旧1.0.4取消窗口等待超时；保留失败后，同源重跑三平台36场景全部通过。详细来源、失败与复验结果见[发行记录](docs/releases/prereleases.md#v105-dev0)。下一步继续未验收的人工平台/DPI/IME、真机写入/重连及长期运行矩阵；Windows未签名、Mac为ad-hoc且无公证，历史1.0.1/1.0.2失败保持记录。

## 1.0.5 全量 UI 重构（2026-11-03）

状态：**UI-1～6实现及UI-7本机候选/五项必需CI交付完成；发行人工矩阵保持待验收**。用户批准“轻量桌面工作台”并明确“不用和我确认，推进直到最终”；投屏和升级界面保留现有设计。入口：[设计](docs/superpowers/specs/2026-11-03-v1.0.5-ui-design.md)、[交互草图](docs/design/1.0.5-ui-preview.html)、[七阶段路线](docs/superpowers/plans/2026-11-03-v1.0.5-ui-roadmap.md)、[连续执行计划](docs/superpowers/plans/2026-11-03-v1.0.5-ui-completion.md)。

已交付八个设备页、应用级设置和三个独立工具窗口的统一工作台设计，修复深色预览标题栏、下拉箭头和最终审查三项问题。验证、提交、截图与未验收矩阵见[连续实施证据](docs/maintenance/v1.0.5-ui-completion.md)；UI-1完整测试的历史证据见[阶段一](docs/maintenance/v1.0.5-ui-phase1.md)。真实设备概览读取及刷新已通过，其余模拟设备交互不代表真机通过。最终源码d717ece应用886/886、lint/i18n、完整构建、独立复核及本机DMG签名启动通过；[PR #81](https://github.com/MonsterXia/scrcpy-harmony/pull/81)五项必需CI通过。额外固定1.0.1/1.0.2历史升级验收失败已记录，不能宣称全部工作流绿色。该阶段之后用户明确授权门禁通过后合入、开发预发布和本机替换，最新交付及1.0.4升级证据见上方发行条目；人工平台/真机及历史升级基线修订仍待办。历史功能与长期运行待办保持原状态。

## 1.0.4 正式发行（2026-10-31）

状态：**2026-10-31 20:06:57（UTC+8）已正式发布**。[v1.0.4](https://github.com/MonsterXia/scrcpy-harmony/releases/tag/v1.0.4) 已设为 Latest，PR #79 合入后以固定源 `2cce9e1` 完成五项 CI、三平台安装启动、两条直接升级路径及公开前后各 63 场景的实际更新检查；14 附件重新下载核验通过。Windows 未签名、双 Mac 有效 ad-hoc，仍无 Developer ID/公证。用户确认沿用开发版已有真机证据，未补测物理换线及 2 小时活动/8 小时空闲，后续观察也未标记完成。完整证据与失败重试见[发行记录](docs/releases/1.0.4.md)。

## Beta Update 状态可见性（2026-10-31）

状态：**已随 1.0.4 正式版交付**。用户反馈菜单无法直观看出是否开启。基线 `ef387af`、分支 `codex/fix-beta-update-feedback`；Windows 实际点击确认配置切换正常，但共享样式将复选图标宽度设为 0，勾号不可见。修复保留所有菜单行统一图标栏、文字左对齐，并增加中英文开启/关闭状态。应用 793 passing / 1 平台跳过、Licia 两模式各 606 passing / 4 pending、lint、构建和双语深浅色 20 个实际菜单/重启状态检查通过；[PR #78](https://github.com/MonsterXia/scrcpy-harmony/pull/78) 经独立审查和五项必需 CI 后合入 `09fd66a`。证据见[专项记录](docs/maintenance/beta-update-feedback.md)。已纳入 1.0.4 正式安装包；三平台实际安装与更新窗口检查通过，完整 macOS 双语/主题原生菜单人工验收仍待补齐。本机日常安装未替换。

## 1.0.4-dev.3 开发预发布（2026-10-30）

状态：**已发布，跨平台真机矩阵待补齐**。PR #75/#76 经独立审查和五项 CI 后合入；固定源 `7cd2f952` 的三平台 Build、实际安装启动及双 Mac deep/strict 签名通过。Intel 首次 DMG 卸载占用失败，同源重跑通过；14 个附件重新下载校验后，于 13:24:32（UTC+8）公开 [dev.3](https://github.com/MonsterXia/scrcpy-plus/tree/v1.0.4-dev.3)，Latest 保持 v1.0.3。Mac 为有效 ad-hoc，仍无 Developer ID/公证；Windows 未签名。本轮未替换本机应用，物理跨电脑及内网 Windows 真机仍待验收。完整来源、审计、失败重试与范围见[发布记录](docs/releases/prereleases.md#v104-dev3)。

## 跨电脑投屏与商店加载独立审查（2026-10-30）

状态：**独立审查、修正及最终本机验证完成，交付/CI 状态见[修复 PR](https://github.com/MonsterXia/scrcpy-harmony/pulls?q=is%3Apr+head%3Acodex%2Fcross-host-capture-recovery)**。修复可选跨电脑预检阻断健康控制/JPEG、商店探针关闭/超时与清理误报两项问题。应用 789/789、Licia 两模式各 606 passing / 4 pending、lint/i18n 和完整构建通过；最终商店真机探针连接取消、离线刷新、网络恢复及退出清理通过。历史投屏矩阵保留原版本范围，本轮兼容分支以集成测试验证；Windows 现场和物理跨电脑切换仍待验收。详见[独立审查记录](docs/maintenance/cross-host-store-review.md)。

## 内网商店元数据失败回退（2026-10-30）

状态：**源码及 macOS 真机受控网络验证通过，Windows 包待现场验证**。为商店查询增加三秒总截止、真实取消、跨包/批次共享的三十秒失败冷却、请求合并与有限缓存，失败只保留简短诊断并继续返回本地应用信息。真机验证暴露的 HTTPS CONNECT 未取消问题补独立 Agent 信号后解决；两包首次 3.765 秒返回，离线刷新约一秒，恢复网络后同进程获得真实商店图标地址。未实现离线真实图标，未修改网络策略或发布新包；失败探针、最终回归统计与边界见[修复记录](docs/maintenance/app-store-fallback.md)。

## 跨电脑投屏残留恢复（2026-10-30）

状态：**源码修复与 macOS arm64 真机独立配置恢复通过，Windows 安装包待验收**。前台增加不依赖本机 journal 的受限回收，校验完整命令、已知库哈希、进程身份和无活动连接，重复检查并在设备上临杀前复核；后台与活跃会话保留。兼容真机 `Proto / State` 表头。实际外来残留已恢复，另完成配置 A 异常退出 → 无 A 记录的配置 B 自动恢复、三轮 H.264 绘制及活跃视频不被另一恢复检查终止。首轮表头失败、静止画面仅 JPEG 的失败断言均保留。全程不重启手机；交付见上方独立审查，尚未发布或在内网 Windows 包上复测。证据、最终回归统计与竞态限制见[修复记录](docs/maintenance/windows-cross-host-capture.md)。

## 1.0.4-dev.2 开发预发布（2026-10-29）

状态：**已完成发布，跨平台真机与长期矩阵待验收**。2026-10-29 21:34:23（UTC+8）已发布 [1.0.4-dev.2](https://github.com/MonsterXia/scrcpy-plus/tree/v1.0.4-dev.2)，包含 PR #71/#72 的 HAP 安装反馈与投屏残留受限恢复修复。发布准备 [PR #73](https://github.com/MonsterXia/scrcpy-harmony/pull/73) 已合入；tag/构建源 `dc03b253` 的五项 CI、同源三平台实际安装启动、14 个附件重新下载校验及公开后复查通过，Latest 保持 v1.0.3，旧预发布及附件保留。公开后生产更新逻辑六场景通过：稳定通道指向 1.0.3，Beta 指向 dev.2，并覆盖匿名 REST 403 的真实公共页面回退；范围见[在线报告](docs/releases/1.0.4-dev.2-online-provider.json)。签名限制、辅助 YAML 排除、artifact 下载 EOF 重试与审计见[发布记录](docs/releases/prereleases.md#v104-dev2)。下方及专项记录的“未发布”“待合入”保留其历史语境；此前 macOS arm64 专项真机证据不是本版三个安装包的新真机矩阵。下一步仍为跨固件、长期运行、物理拔插和 Windows/macOS x64 真机验收，未验证事项不标记完成。


## 桌面残留会话导致投屏失败（2026-10-29）

状态：**本机修复、最终安装包真机验证及本机更新完成，未发布**。确认旧 native 扩展跨桌面进程残留，阻止控制服务恢复；对本次无记录残留精确核验并清理，新增持久归属、前台受限回收和清理确认。722 项应用测试、Licia 两模式各 606 passing / 4 pending、lint、构建通过；开发构建真实强制退出后约 2.1 秒恢复，三轮重开通过；最终安装路径强制退出后约 1.8 秒恢复 H.264，原配置实际 UI 投屏正常。交付 [PR #72](https://github.com/MonsterXia/scrcpy-harmony/pull/72)；合入复审另修复合法反向转发被误判的问题，Sourcery 七条意见逐条核验，修复损坏记录、改名 PID、后台缓存复用和 guard 测试缺口，114 项定向回归及复审通过；数字 PID 极短竞态等限制据实保留，最终 CI/合入状态见 PR。来源、独立复审及未覆盖边界见[专项记录](docs/maintenance/screencast-orphan-recovery.md)。未发布 Release；历史控制恢复段落中的“未实现跨进程回收”描述当时状态，本轮仅对具备持久归属的新会话补齐。


## 安装修改独立审查（2026-10-27）

状态：**独立审查与修复完成，本机验证通过；提交/CI 状态以[PR #71](https://github.com/MonsterXia/scrcpy-harmony/pull/71)为准，未发布**。两个独立上下文分别审查生产链路/回归与验收证据；修复刷新误判、报告丢失、通知可见性检查不完整及 Windows 测试文件名/打包路径问题。应用 698/698、Licia 两模式各 606 passing / 4 pending、lint、完整构建通过；强化后的中英文打包真机矩阵各 15 项通过，负对照正确识别安装后未刷新。证据版本、复审范围与未验证边界见[审查记录](docs/maintenance/hap-install-review.md)。PR 初轮 macOS x64 暴露启动探针过早检查窗口可见性的竞态，已改为有期限的真实状态等待并保留失败断言。合入条件为最终五项必需 CI 全部通过，状态见 PR；Windows/macOS x64 HAP 真机验收仍待办。

## 拖入主窗口/投屏安装完整验证（2026-10-27）

状态：**当前 macOS arm64 修复、打包验证和本机安装完成，未发布**。用户反馈明确来自拖入，确认正在运行的旧应用缺成功提示；补统一窗口 drop、全屏通知归属、窄窗口长路径换行、大写 `.HAP` 临时副本，以及安装后的跨窗口列表刷新。688 项应用测试、Licia 两模式各 606 passing / 4 pending、lint、完整构建通过；同一打包应用中英文各 15 项（共 30 项）真实文件拖入场景通过。已保留旧版备份、更新 `/Applications/Scrcpy Harmony.app` 并验证实际启动/投屏，手机保留测试包 1.0.1。来源、失败探针记录、交付哈希与跨平台边界见[拖入专项](docs/maintenance/hap-drop.md)。M1-3 离线图标等无关待办保持不变。

## HAP 安装与覆盖升级验收（2026-10-27）

状态：**本机修复与验收完成，未发布**。用户提供 1.0.0/1.0.1 专用 HAP，显式使用 `hdc install -r` 并增加中英文逐包安装成功通知。真实 Electron 在 macOS arm64 / HarmonyOS 7.0.0.109 完成双语首次安装、1.0.0 → 1.0.1、同版本覆盖、卸载和自动刷新，其他应用集合不变，测试包已移除。678 项应用测试、Licia 两模式各 606 passing / 4 pending、lint 和完整构建通过。原代码本机未复现偶发覆盖失败，不声称全部原因已解决；数据内容保留、跨固件/平台仍待验证。M1-2 当前设备缺口补齐，M1-3 离线图标仍进行中。证据与下一步见[专项记录](docs/maintenance/hap-install.md)。

## 1.0.4-dev.1 开发预发布（2026-10-26）

状态：**已完成发布，设备与人工视觉矩阵待验收**。2026-10-26 21:33（UTC+8）已发布 [1.0.4-dev.1](https://github.com/MonsterXia/scrcpy-plus/tree/v1.0.4-dev.1)，包含 PR #65–#68 的更新检查、控制恢复、Beta Update 和国际化。发布准备 [PR #69](https://github.com/MonsterXia/scrcpy-harmony/pull/69) 已合入；tag/构建源 `1b8f4a9` 的独立复审、五项 CI、三平台实际安装启动和 14 个附件重新下载校验通过，Latest 保持 v1.0.3。证据、草稿读取恢复经过及下一步见[发布记录](docs/releases/prereleases.md#v104-dev1)。下方历史记录中的“未发布”和“待合入”保留其当时语境；下一步仍为跨固件、长期运行、物理断连和三平台人工双语视觉验收。

## 应用国际化与开发流程（2026-10-26）

状态：**实现与本机双语验证完成，最终审查/CI 以 PR 为准；尚未发布安装包**。修复英文指向中文字典，补齐 127 项业务和 67 项共享词条（含既有共享翻译），增加系统/English/简体中文选择并在用户重启后统一应用到菜单和窗口；同步 Luna 确认框与 HTML lang。国际化检查接入 lint/应用测试，项目 skill 新增[开发流程](.agents/skills/scrcpy-plus-project/references/internationalization.md)。隔离真实 Electron 的双语菜单、设置、跨重启持久化、更新卡与确认框通过，范围和后续验收见[专项记录](docs/maintenance/internationalization.md)。[交付 PR](https://github.com/MonsterXia/scrcpy-harmony/pulls?q=is%3Apr+head%3Acodex%2Finternationalization)。下一步完成最终提交独立复审、五项 CI 后合入；Windows/x64 人工双语视觉与发行包验收待办。

## Beta Update 与即时更新窗口（2026-10-26）

状态：**源码与本地验证完成，交付/CI 状态以 PR 为准；尚未发布安装包**。新增默认关闭并持久化的 Beta Update；开启后正式/预发布一起按版本号选择最新，保持不降级。按用户提供 GPT 参考图改为即时进度、可取消、同窗口结果卡和精确版本下载页。公开 API 限流备用路径、初始化前取消、父窗口最小化、不可适用版本及事件退订均已覆盖。验证证据与边界见[专项记录](docs/maintenance/beta-update-ui.md)，[交付 PR](https://github.com/MonsterXia/scrcpy-harmony/pulls?q=is%3Apr+head%3Acodex%2Fbeta-update)。跨平台实际人工交互和安装包发布仍待验收。

## 检查更新无反馈修复（2026-10-26）

状态：**已通过 PR #65 合入，发布待验收**。实际菜单复现本地构建被 electron-updater 跳过且无反馈，另有结果被投屏遮挡、未消费 Promise 拒绝及通道降级副作用。已修复本地检查、稳定通道/不降级、在途合并、菜单进度及当前窗口系统对话框；独立复审发现的置顶遮挡和 homepage 片段拼接问题均已修复。630 项应用测试、Licia 两模式各 606 passing / 4 pending、lint、完整构建通过；主窗口及置顶投屏窗口实际在线菜单检查均显示结果，未下载/安装。PR [#65](https://github.com/MonsterXia/scrcpy-harmony/pull/65) 独立审查另发现并修复 Windows 自定义菜单状态未刷新，两项新增回归及 15 项更新专项通过；最终 head `5df6243` 独立复审及[五项 CI](https://github.com/MonsterXia/scrcpy-harmony/actions/runs/40306999951)通过，合入提交 `53d7396`。原安装包未覆盖，证据见[专项记录](docs/maintenance/update-check-recovery.md)。

## 投屏控制超时现场恢复（2026-10-26）

状态：**本地修复及本机验证完成，跨固件和发布未完成**。交付 [PR #66](https://github.com/MonsterXia/scrcpy-harmony/pull/66)，已同步 #65 合入后的 master；最终审查、CI 和合入状态见该 PR。已补前台受限控制恢复、SDK 检查失败保护、三次失败上限及“重试投屏”。独立复审进一步修复部分连接表读取误判、SDK I/O 检查误判及 JPEG 预览清零重试次数三项；620 项应用测试、Licia 两模式各 606 passing / 4 pending、lint、完整构建及本地启动通过，复审无新增阻断。用户重新接入后，二次修订真机正常首图 5932 ms，受控控制故障后 6019 ms 出图并绘制 H.264；三次预览后失败/手动重试通过。首次复验因历史视频扩展占用而被拒绝，现场核对后仅清理残留进程再通过；跨进程残留的自动回收仍未实现。首轮 USB 数据另列如下。真实 USB 拔插后同进程重开首图 553 ms；受控阻断控制请求后真实 daemon 更换并于 5854 ms 出图，错误提示及手动重试也通过。设备拒绝 SIGSTOP，该实验不计成功；最初 SDK 内部阻塞点仍未知。未替换已安装应用或发布版本。证据、限制及下一步见[现场记录](docs/maintenance/screencast-control-timeout.md)和[脱敏数据](docs/maintenance/screencast-control-recovery.json)。

## JPEG 回退后恢复视频（已交付，跨固件待验收）

2026-10-25 03:27（UTC+8）已通过 [PR #63](https://github.com/MonsterXia/scrcpy-harmony/pull/63) 合入并覆盖 1.0.4-dev.0，tag/发行源 `91dbb57`；五项 CI、同源三平台安装启动及 14 个附件重新下载校验通过，Latest 保持 v1.0.3。新增静止回退后的自动一次升档和工具栏手动“切换到视频”，同一会话保持 JPEG 与输入可用，实际视频首帧绘制后交接，失败保留 JPEG。595 项应用回归及真机验证通过，独立复审无 P1/P2；受控连续运动自动/手动交接 14/25 ms。证据及边界见[专项记录](docs/maintenance/screencast-video-upgrade.md)和[发布记录](docs/releases/prereleases.md#v104-dev0)。跨固件、旋转、物理拔插和长期运行仍待验收。

## 1.0.4-dev.0 同版本覆盖（已完成）

2026-10-25 02:52（UTC+8）已按维护者要求覆盖原预览版及全部 14 个下载附件，保持版本号 1.0.4-dev.0。[PR #61](https://github.com/MonsterXia/scrcpy-harmony/pull/61) 已合入；源提交 `9b0da71` 的五项 CI、同源三平台 Build/安装启动及上传后全部附件重新下载校验通过。tag 已指向该修复构建，公开 Pre-release 与原地址保留，Latest 仍为 v1.0.3；旧安装用户需重新下载安装。证据与历史见[发布记录](docs/releases/prereleases.md#v104-dev0)，下一步继续跨固件及长期验收。下文“不发布”是此前修复阶段范围，已由本次明确授权取代。

## 静止画面投屏启动修复（2026-10-25）

状态：**待验收（本设备通过，跨固件待验证）**。交付 [PR #61](https://github.com/MonsterXia/scrcpy-harmony/pull/61)，分支 `codex/fix-static-screencast-start`，基线 `14234fc`。已确认静止时原生编码器启动但未输出首帧，桌面重复试库放大等待；现先显示实时 JPEG，原生沉默时保留 JPEG，并补齐交接及清理保护。应用 585/585、Licia 两模式各 606 passing / 4 pending、lint、完整构建通过，独立复审无 P1/P2。实际预览版首图 17419 ms，修改版首次 4885 ms、重开 289/275 ms；实测 H.264 交接、JPEG 后续更新和关闭清理，单独解包构建也通过启动及真机交接检查，详见[专项记录](docs/maintenance/screencast-static-start.md)。各提交五项必需 CI 以 PR 实时结果为准，合并前须全部成功；下一步为跨固件及长期验收，本轮不发布版本。

## 1.0.4-dev.0 开发预发布

已于 2026-10-25 发布 [1.0.4-dev.0 Pre-release](https://github.com/MonsterXia/scrcpy-plus/tree/v1.0.4-dev.0)，Latest 仍为 v1.0.3。tag/构建源 `0774a0b`，五项 CI、三平台实际安装启动及 14 个附件校验通过；发布准备经 PR #59 合入，完整证据和签名限制见 [开发预发布记录](docs/releases/prereleases.md#v104-dev0)。下一步收集跨固件、输入法和长期运行反馈，手机到电脑同步继续延期。下方“不发布”描述此前任务阶段。

## 本轮 PR #56 审查状态

投屏、初始化和工具栏变更已整理至 [PR #56](https://github.com/MonsterXia/scrcpy-harmony/pull/56)。独立审查发现的服务争用、退出无界等待、后台破坏控制会话三项已修复并经只读复审；首轮跨平台 CI 暴露的许可烟测期望遗漏也已修复。修复后本地应用 558/558、Licia 两模式各 606 passing / 4 pending、lint、Electron 8/8 通过。合入必须以最终 SHA 的独立复核及全部五项 CI 成功为前提，实时结果留在 PR；不发布版本。详见[审查与修复记录](docs/maintenance/screencast-pr56-review.md)。下一步仍为固件矩阵、物理拔插、长期性能验收，M2 其余状态不变。

本文件是后续维护的执行入口。初始基线为 2026-10-21 合入 PR #8 后的 `d672f8954d96ad3511527d074d312077fa8e4eee`；日期按 Asia/Hong_Kong。来源状态是当日快照，完整条目索引见 [维护来源记录](docs/maintenance/SOURCES.md)。

## 使用方式与完成标准

1. 从最早未完成阶段选择一项，在下方记录负责人、分支、基线提交和复现环境。没有目标设备时，可先做无设备验证，将真机验收保留为待办。
2. 读取来源正文/讨论并核对当前代码。上游开放 Issue 是报告，上游开放 PR 是候选方案；先复现或建立失败用例，再决定适配方式，不直接批量合入。
3. 每个独立问题使用小范围 PR。实现后执行与改动相关的检查，并等待该 PR 的必需 CI 检查通过；流程见 [开发与验证](.agents/skills/scrcpy-plus-project/references/development.md)。
4. 在本文件更新任务状态、证据链接和剩余限制。只有满足该项验收条件才标记完成；PR 合并但缺少设备回归时，标为“待验收”。
5. 若无法复现，记录版本、步骤、持续时间和观察结果；若缺少设备/权限，记录阻塞条件及下次动作。不要以“未复现”直接代替“已修复”。

状态采用：**待开始 / 进行中 / 待验收 / 已完成 / 阻塞 / 暂缓**。阶段可以按依赖拆分推进；阶段 4 的功能须单独确定范围。以下验收要求是待执行计划，不是已有测试结果。

## 迁移前基线与迁移记录（历史快照，2026-10-24）

迁移前恢复节点：**1.0.3**，以 `8087ac8` 为依赖源码迁移前功能基线，tag 固定至实际构建提交 `417e78f`。该版本的三平台发行与当时迁移状态见 [1.0.3 发布记录](docs/releases/1.0.3.md)。当前正式版为 **1.0.4**，已包含依赖源码迁移，验证证据见页首及 [1.0.4 发行记录](docs/releases/1.0.4.md)；下列历史记录不代表当前交付状态，真机待验收项仍按各专项记录列示。

2026-10-24：[依赖源码迁移](docs/maintenance/dependency-sources.md)实现与验证完成，交付 [PR #55](https://github.com/MonsterXia/scrcpy-harmony/pull/55)，开发版 1.0.4-dev.0。18 个本地包及共享源码可在本仓修改和编译；按用户长期二次适配要求补齐 Licia 原始源码、测试及本地生成链。最终源码五项 CI、干净安装、Windows 打包启动、源码修改后的开发验证均通过，独立复核无阻塞发现。应用 author/EXE CompanyName 为 MonsterXia，第三方署名保留。应用 457 项回归通过，Licia 两种模式各 606 项通过、同样 4 项外部夹具测试 pending；下一步按二次适配需求补回归及既有真机验收，本轮不发布迁移版。

- [x] 触控坐标映射修复已通过 [本仓库 PR #1](https://github.com/MonsterXia/scrcpy-harmony/pull/1) 合入；对应 [上游 PR #33](https://github.com/liriliri/echo/pull/33)。报告机型的剩余回归见阶段 2。
- [x] 项目导航、锁文件、Electron 45、Windows 构建及三个平台 CI 已通过本仓库 PR #2–#7 合入，详情见来源索引。
- [x] [PR #8](https://github.com/MonsterXia/scrcpy-harmony/pull/8) 完成 Scrcpy Harmony 更名、独立应用 ID、仓库链接和更新源配置。
- [x] PR #8 的 [CI 运行](https://github.com/MonsterXia/scrcpy-harmony/actions/runs/39611929271) 中，test、lint、Windows、macOS arm64/x64 打包安装启动检查全部通过。这不代表签名、公证、真机兼容性或线上更新已验收。
- [x] 2026-10-21 备份 PR、Issue、讨论、附件与 Git 历史后解除 fork。仓库仍为 `MonsterXia/scrcpy-harmony`，现有 8 个 PR 在解除后保留；原作者与 AGPL-3.0 许可证保留。

2026-10-24 文档同步：按当前源码更新中英文 README、构建指南、项目 skill 与维护参考，新增[仓库结构指南](docs/repository-guide.md)，明确原始源码、生成产物及 Licia 两种测试模式。文档相对链接和 npm 命令引用已核对，验证范围见[迁移记录](docs/maintenance/dependency-sources.md)；历史发行记录保留原版本布局。后续修改构建入口或依赖源码职责时同步这些入口，真机待验收状态不变。

## 阶段 0：维护入口与首次独立发布

目标：确保反馈入口可用，并建立可验证的独立发行流程。当前阶段状态：**已完成**。

| ID | 状态 | 工作项 | 验收条件 |
| --- | --- | --- | --- |
| M0-1 | 已完成 | 启用本仓库 Issues，核对 About、主页和反馈入口 | Issues 和新建反馈页面可访问；应用反馈菜单指向本仓库；GitHub About 的主页已改为本仓库 README。见 [验收记录](#m0-1-验收记录)。 |
| M0-2 | 已完成 | 准备首次独立 Release，确定新版本号 | 包元数据、锁文件、CHANGELOG 和 tag 一致；三个平台安装与启动检查通过；逐项说明签名、公证及真机验证状态；向用户说明旧 ECHO 配置不自动迁移。 |
| M0-3 | 已完成 | 验证实际更新检查与下载入口 | 使用两个明确版本的已打包应用和本仓库 Release，验证“有更新 / 无更新 / 网络或元数据错误”；Windows、macOS arm64、macOS x64 读取各自元数据并跳转本仓库 Releases。记录具体文件名和日志，不能只凭单测通过勾选。见 [实际验收记录](docs/maintenance/M0-3.md)。 |

操作入口：`package.json`、`script/pack.mjs`、`.github/workflows/build.yml`、`src/main/lib/updater.ts`、`src/renderer/main/App.tsx`。手动 Build workflow 只生成并上传 artifact，不创建 Release。更新功能当前提示用户打开 Releases 下载，不执行自动下载安装。


退出条件：反馈入口和首个独立发行版可用，线上更新检查有实际验证记录。发布前出现问题时保留诊断，修复后用新版本重新验收。

## Echo renderer 包安装与主窗口设置写入

基线为远端 `scrcpy-plus/master` 的 `7868a337`。候选在独立工作树中按现有调用契约重写 [renderer 工具入口](src/renderer/lib/util.ts)。原生文件选择器沿用 APK/HAP 过滤选项与多选 IPC 参数。拖放逐文件调用原生路径解析器，单个文件读取失败后继续处理。安装按输入顺序调用现有桥接，至少一项成功才返回成功。通知转义完整译文，安装桥接接收原始路径。设置入口写入 MobX 可观察值的快照，并等待原写入请求完成。

原有定向回归基线 51 项通过，扩充后的 [入口契约测试](test/hap-drop.test.cjs) 在基线 11 项通过。候选定向回归 56 项通过，覆盖拖放、应用刷新、preload 请求及设置写入。改动文件的 ESLint 和项目国际化检查通过。验证借用主工作区依赖，未重建共享产物。独立审查另有 67 项定向回归通过。真实 Electron 和设备验收另行记录。

## 阶段 1：设备与应用数据读取健壮性

目标：单个异常设备或应用不会使整个列表消失。当前阶段状态：**进行中**。

| ID | 状态 | 来源与工作项 | 验收条件 |
| --- | --- | --- | --- |
| M1-1 | 已完成 | [Issue #21](https://github.com/liriliri/echo/issues/21)、[PR #30](https://github.com/liriliri/echo/pull/30)：设备枚举异常隔离及版本字段兼容 | 同时存在有效设备和读取失败设备时，有效设备仍显示；缺失/不同格式版本字段不使整个列表失败；空列表与全部失败可诊断；连接、断开、重连通过目标设备验证。见 [验收报告](docs/maintenance/M1-1.md)及 [PR #16](https://github.com/MonsterXia/scrcpy-harmony/pull/16)。 |
| M1-2 | 已完成（本机验收） | [PR #31](https://github.com/liriliri/echo/pull/31)：逐应用处理 `bm dump` 失败 | 有效 JSON、错误文本、缺失主模块、命令失败混合输入时正常应用仍可见，结果与 bundleName 不错位；失败项有可定位日志；安装/卸载后的列表刷新正常。隔离与[并发刷新回归](docs/maintenance/M1-2-refresh.md)已通过；2026-10-27 用用户提供的专用 Hello World HAP 完成双语真实安装、升级、卸载与自动刷新，[证据与边界](docs/maintenance/hap-install.md)。其他固件/平台仍待扩展。 |
| M1-3 | 进行中 | [Issue #24](https://github.com/liriliri/echo/issues/24)、[PR #29](https://github.com/liriliri/echo/pull/29)：侧载应用名称与图标 | [PR #18](https://github.com/MonsterXia/scrcpy-harmony/pull/18) 仅使用 bilibili 验证名称与图标，见 [名称报告](docs/maintenance/M1-3.md)及[离线图标专项报告](docs/maintenance/M1-3-icons.md)。已补齐 Node/Chromium 双侧断网、两种视图、解码/哈希与刷新验证，但离线仍显示默认图标；HAP/资源索引读取被拒绝，无本地测试 HAP，不能标为完成。 |

代码入口：M1-1 为 `src/main/lib/hdc.ts` 的 `getTargets`；M1-2/3 为 `src/main/lib/hdc/bundle.ts` 的 `getBundleInfos`，UI 为 `src/renderer/main/components/application/`。

初始基线的 `getTargets` 使用整体 `Promise.all(...).catch(() => [])`；M1-1 的修订与验证见下方记录。M1-2 已将 `getBundleInfos` 改为逐应用命令和解析边界，安装/卸载验收仍待补。其代码已合并，M1-3 在该基线上独立推进名称读取，保留 M1-2 待验收状态；图标仍依赖线上信息。

退出条件：每项有真实代码路径的无设备回归测试、对应设备验收、通过的 CI 和合并 PR；若设备暂缺，停留在“待验收”。

## Echo 桌面端口映射弹窗重写（2026-12-04）

以 `7868a337` 为行为基线重写概览使用的端口映射弹窗及样式。两个概览工具使用打开时的概览设备键，切换目标后的首帧即隐藏。端口弹窗的生产 renderer 构建和无头 Chrome 双语双主题验证通过。真机、Electron 实窗及安装版待验。契约、许可和回退见[批次记录](docs/maintenance/echo-migration.md#桌面端口映射弹窗)。

## 阶段 2：投屏、长时间运行与连接回归

目标：补足实际设备和长时间运行证据。当前阶段状态：**进行中**。

| ID | 状态 | 来源与工作项 | 验收条件 |
| --- | --- | --- | --- |
| M2-1 | 待验收 | [#26](https://github.com/liriliri/echo/issues/26)、[#27](https://github.com/liriliri/echo/issues/27)：触控坐标修复后的机型回归 | 记录 Mate 80 / HarmonyOS 6.1.0.117 或实际替代版本，以及 1920×1080 横屏设备；验证四角、中心、拖动、缩放、旋转和断开重连。已有修复不等于这些机型已通过。 |
| M2-2 | 进行中 | [#22](https://github.com/liriliri/echo/issues/22)：长时间空闲后卡死 | 先记录可复现的等待时间、设备和访问过的面板；采集主进程/renderer 日志、CPU/内存变化；修复后运行至少原复现时长，并检查切换设备、关闭投屏后的监听/定时器释放。[适配器](docs/maintenance/M2-2-cancellable-transport.md)和[握手修复](docs/maintenance/M2-2-handshake-compat.md)后，概览内存/屏幕已有截止；[剩余元数据读取](docs/maintenance/M2-2-overview-deadlines.md)把 param/SP_daemon/uname 分别接入 10/15/10 秒预算，五条读取分别计时，没有统一概览截止。[完整 IPC 与恢复验收](docs/maintenance/M2-2-overview-live.md)已通过手机读取及 10 个合成故障场景；[枚举参数读取](docs/maintenance/M2-2-target-deadlines.md)接入逐设备 10 秒预算，host listTargets/初始化仍未限时，没有整个枚举统一截止。[物理断连及空闲记录](docs/maintenance/M2-2-physical-idle.md)保留三轮结果：第三轮自动恢复及 10 分钟空闲后读取通过，前两轮失败原因未定位。其他 base.shell/流式命令、原复现时长、负载和释放趋势仍待验收。 |
| M2-3 | 进行中 | [#12](https://github.com/liriliri/echo/issues/12)：特定应用投屏卡死或闪退 | 对比普通应用与抖音，记录应用/系统版本及捕获日志；区分捕获接口错误、客户端异常和受保护内容限制；错误时界面可恢复，正常投屏不回退。无设备生命周期复现、修复及边界见 [恢复报告](docs/maintenance/M2-3-recovery.md)；原应用问题与真机行为未验证。 |
| M2-4 | 进行中 | [#19](https://github.com/liriliri/echo/issues/19)：WebView 调试目标为空 | 精确 PID/socket 发现、并发隔离和 HTTP 失败边界见[发现专项](docs/maintenance/M2-4-webview-discovery.md)；renderer 卸载/隐藏后的迟到结果、失败恢复及选中目标更新已补[真实组件回归](docs/maintenance/M2-4-webview-lifecycle.md)。Pura 70 Pro / 5.1.0.150（API 17）及官方 Chrome 对照、空目标/断连恢复仍需真机验收。 |
| M2-5 | 进行中 | [#13](https://github.com/liriliri/echo/issues/13)：网络调试连接 | 明确系统版本、HDC 版本、配对与连接前提，比较命令行和应用设备列表；验证 USB/网络连接、断连重连及失败提示，记录不支持的系统范围。[基线证据与步骤](docs/maintenance/M2-5.md)、[刷新失败修复与 USB 故障注入记录](docs/maintenance/M2-5-refresh-failure.md)已归档；[端口弹窗读取生命周期](docs/maintenance/M2-5-port-mapping-lifecycle.md)已补隐藏读取、拒绝与迟到结果的真实组件回归。[物理 USB 三轮记录](docs/maintenance/M2-2-physical-idle.md)中断开清空均通过，第三轮概览自动恢复，前两轮失败仍待诊断；无线真机与授权失败仍待验收。 |

入口：`src/renderer/screencast/lib/ScreencastClient.ts`、`src/main/lib/hdc/uitest.ts`、`src/renderer/main/App.tsx`、`src/main/lib/hdc/webview.ts`、`src/main/lib/hdc.ts`。M2-4/5 应在 M1-1 后复验，避免把设备枚举失败误判为调试协议问题。

退出条件：每项具有复现和修复后证据，或明确的支持范围/无法复现记录与后续动作。CI 无设备启动检查不能替代本阶段。

最新补充：[重连分阶段诊断](docs/maintenance/M2-2-reconnect-diagnostics.md)在 `4f51498` 捕获到初次 ready 未就绪、约 1 秒后成功，自动恢复及 60 秒后读取通过。用户确认设备检测发生在 USB 弹窗选择“传输文件”之后，人工选择时间不计为概览命令阻塞；前两轮根因仍未确定，不能将一次未就绪或并行修复认定为原因。

## Echo 鸿蒙遥控弹窗

以 `58028670` 为行为基线重写概览的遥控弹窗及样式。Windows 定向 23 项通过，保留键码、当前设备、按键并发限制和错误提示。样式编译及 i18n 通过。详情与实机待验项见 [Echo 来源记录](docs/maintenance/echo-migration.md#鸿蒙遥控弹窗)。

## 阶段 3：显示适配与用户文档

目标：改善小屏显示并提供可照做的操作说明。当前阶段状态：**进行中**。

| ID | 状态 | 来源与工作项 | 验收条件 |
| --- | --- | --- | --- |
| M3-1 | 待验收 | [#28](https://github.com/liriliri/echo/issues/28)：小分辨率窗口和黑边 | 记录桌面分辨率、DPI、设备方向与窗口尺寸；检查最小窗口、工具栏、纵横比例和输入坐标；调整布局后重跑投屏坐标回归。 |
| M3-2 | 进行中 | [#32](https://github.com/liriliri/echo/issues/32)：中文字体锯齿 | 分开采集应用 UI 与设备投屏文字，记录系统缩放和显示器；确认问题发生于字体渲染还是捕获缩放，提供同条件前后截图。息屏诉求见 M4-4。 |
| M3-3 | 待验收 | [#14](https://github.com/liriliri/echo/issues/14)、[#20](https://github.com/liriliri/echo/issues/20)：用户与构建说明 | 已补[用户指南](docs/user-guide.md)和[构建指南](docs/build-guide.md)，区分 1.0.2 与 master、HiLog 保存与桌面诊断；Windows 干净构建及边界见 [M3-3 报告](docs/maintenance/M3-3.md)。[HiLog 在途记录后续](docs/maintenance/M3-3-hilog.md)补充暂停/关闭失效与查询失败恢复的无设备回归。[2026-10-23 发行版复核](docs/maintenance/M3-3-release-guide.md)确认 v1.0.2 与同步后 master `1f05c37` 的差异并更新指南。Electron 主进程必需；真机用户流程与 macOS 人工走读未验收，保留待验收。 |

入口：`src/main/window/screencast.ts`、`src/renderer/screencast/components/`、`src/renderer/main.tsx`、`README.md` 与开发指南。开发指南已经存在，但不能据此将普通用户操作文档标为完成。

退出条件：约定的分辨率/DPI 组合有验收记录，文档命令和截图与当期发行版一致。

## Echo 鸿蒙前台应用查询

基于 `78b3e86e` 独立重写 `getTopBundle` 的记录解析。原只读命令和 IPC 沿用，首个自带有效 PID 的非系统前台记录优先，缺失 PID 时仍保留已确认的前台名称。复审发现的无记录头扩展 PID 归属已修正。定向夹具 69 项通过、1 项 Windows 平台跳过，最终复审后由 [#302](https://github.com/MonsterXia/scrcpy-plus/pull/302) 合入，实际鸿蒙前台切换待验。见[专项记录](docs/maintenance/echo-migration.md#鸿蒙前台应用查询)。

## 阶段 4：新功能逐项评估

此阶段初始状态均为**待评估**，不因列入清单而自动承诺实现。每项先记录能力验证、权限、支持版本和最小范围，再安排独立实现与验收；无法支持时记录依据。

| ID | 来源 | 评估与验收方向 |
| --- | --- | --- |
| M4-1 | [#25](https://github.com/liriliri/echo/issues/25)：音频转发 | **暂缓（评估已记录，能力待验证）**：官方 AVScreenCapture 与 HarmonyOS API 26.0.0 新内录接口是候选，尚未建立普通调试授权下可分发的实际链路；权限/版本矩阵、架构缺口、同步/延迟/恢复范围及解除条件见 [能力评估](docs/maintenance/M4-1-audio.md)。未操作设备、未实现功能。 |
| M4-2 | [#23](https://github.com/liriliri/echo/issues/23)：电脑复制文本到设备 | 整体能力待验证、未验收；直接粘贴继续暂缓，固定坐标/单行入口不变。仅现有按钮等待、拒绝反馈、防重入及旧结果隔离已完成无设备回归、待最终审查，见[修复记录](docs/maintenance/M4-2-text-input-lifecycle.md)和[能力评估](docs/maintenance/M4-2-text-input.md)。 |
| M4-3 | [#15](https://github.com/liriliri/echo/issues/15)：文件下载 | **暂缓（评估已记录，路径权限与传输生命周期待验证）**：官方 file recv 与现有截图接收可作基础，日志路径仍受设备策略限制；文件选择、取消、同名保护、完整性与恢复缺口及解除条件见 [能力评估](docs/maintenance/M4-3-file-download.md)。未连接设备、未收取文件、未实现功能。 |
| M4-4 | [#32](https://github.com/liriliri/echo/issues/32)：连接后手机息屏 | 验证息屏后捕获与输入是否继续可用；区分熄屏、锁屏和黑屏效果，确定用户唤醒及断连恢复行为。 |
| M4-5 | [#16](https://github.com/liriliri/echo/issues/16)：与 AYA 合并、跨平台及多实例 | 先分别确定产品范围、平台和多设备需求；当前共享启动模块有单实例限制，不能将移除该限制视为完整多实例支持。 |

退出条件：每项有独立的“实施 / 暂缓 / 不支持”决定及依据；选择实施的项目另列验收条件和 PR，不与阶段 1 的缺陷修复混合。

## 历史事项与关闭复核

上游已关闭的 Issue #1–#11、#18 及 PR #17 保留在 [来源记录](docs/maintenance/SOURCES.md)，不自动加入当前缺陷队列，也不代表本项目已复测。出现相同症状时建立上述任务的新记录，并注明原条目。修复本仓库不等于关闭上游 Issue，不代替上游维护者修改其状态。

## 进度与交接记录

每次推进先更新阶段表中的状态，再在这里追加一条记录；证据优先链接到本仓库 PR、CI、可访问日志或仓库文件，避免只有个人电脑绝对路径。

### 2026-10-22 并行任务合入复核

以下为本轮最新交接；后文初轮测试数量和待审查说明保留为过程记录，当前集成结果以本节及各 PR 最终提交检查为准。

| 交付 | 独立审查与合入情况 | 剩余任务 |
| --- | --- | --- |
| [#19 用户与构建指南](https://github.com/MonsterXia/scrcpy-harmony/pull/19) | 独立复核与五项必需 CI 通过，已合并 | M3-3 待验收：真机用户流程与 macOS 人工走读；资源下载校验、HiLog 停止后的迟到日志属于后续生产改进。 |
| [#20 有限命令等待调查](https://github.com/MonsterXia/scrcpy-harmony/pull/20) | 独立复核与五项必需 CI 通过，已合并 | M2-2 进行中：先设计可取消 transport，再推进有限命令截止；生产超时及长期空闲真机验证未完成。 |
| [#21 应用并发刷新](https://github.com/MonsterXia/scrcpy-harmony/pull/21) | 独立复核与五项必需 CI 通过，已合并 | M1-2 待验收：缺可用于授权验证的 bilibili HAP，安装/卸载后的真机刷新未完成。 |
| [#22 投屏生命周期](https://github.com/MonsterXia/scrcpy-harmony/pull/22) | 独立复核与五项必需 CI 通过，已合并；补齐真实 UiDriver 异步 start/stop 等待及跨层回归 | M2-3 进行中：原报告场景、真实捕获异常与窗口关闭行为待验收。 |
| [#23 网络调试证据](https://github.com/MonsterXia/scrcpy-harmony/pull/23) | 独立复核与五项必需 CI 通过，已合并 | 两项失败 TODO 由 #26/#27 修复并转为正式断言；无线连接验收仍待办。 |
| [#24 音频评估](https://github.com/MonsterXia/scrcpy-harmony/pull/24) | 独立复核与五项必需 CI 通过，已合并 | M4-1 暂缓：产品范围、部署授权、SDK/设备能力与普通签名可分发性待确定。 |
| [#25 窗口与显示](https://github.com/MonsterXia/scrcpy-harmony/pull/25) | 独立复核与五项必需 CI 通过，已合并；104 个合成显示样本复核通过 | M3-1 待验收、M3-2 进行中：实际 DPI、多显示器、标题栏与设备字体仍需实测。 |
| [#26 刷新失败提示](https://github.com/MonsterXia/scrcpy-harmony/pull/26) | 独立复核与五项必需 CI 通过，已合并 | M2-5 进行中：受控 USB 故障注入不代替物理断连、无线连接或授权失败验收。 |
| [#27 参数错误识别](https://github.com/MonsterXia/scrcpy-harmony/pull/27) | 本次集成交付；按最终提交独立复核并通过五项必需 CI 后合并，状态见 PR 页面 | 与 #26 组合时保留部分成功、正常空列表和失败清理语义；概览共用读取器。 |

- 本地完整组合回归 **140/140 通过、0 TODO**，lint 通过。网络回归实际经过 hdckit、共享参数读取器及处理器，保留实际参数命令请求断言；没有用替身绕过新增读取器。参数修复及设备证据见 [专项报告](docs/maintenance/M2-5-parameter-errors.md)。
- 审查还修复了 TCP 测试夹具清理时的迟到连接竞态；持久回归、旧实现反向验证及初始化故障注入均已复核。显示验证补齐水平方向可见性断言。上述修订均在最终 CI 范围内。
- #27 合并前追加修复：概览读取明确失败时清空旧概览，避免加载结束后重新显示旧数据；真实 React 回归覆盖成功、失败清空、错误通知及再次恢复，先失败后通过。此修订必须重新通过最终 CI。
- M2-5 审查发现的既有 P2：`Store.refreshTargets()` 缺少刷新顺序保护。独立审查在 #27 前主干 `b1659ac` 与 #27 代码均复现“新请求清空后旧成功重新填回设备”和“新请求恢复后旧失败清空设备”；当轮未修复。后续请求序号修复与持久回归见下方推进记录。
- M1-3 仍进行中：bilibili 离线图标仍是默认图标，资源不可读且无本地 HAP。后续应用验证仅使用 bilibili，不记录内部应用信息。本轮整合未新增设备操作，也未发布新版本。
- 下一步优先补 M1-3 的授权资源读取路径；可并行推进 M2-2 可取消 transport 设计和剩余设备/显示验收。M2-4 及 M4 的其他条目维持原状态，不因本轮合并自动完成。

### 2026-10-22 无设备任务继续推进

- 用户指定优先修复设备刷新竞争。基线 `9f8ddcb`，分支 `codex/target-refresh-order`；按最后发起请求的序号阻止旧结果写入状态/选择/持久化，并抑制过期手动刷新通知。7 项真实 Store/工具栏回归先全部失败、修复后全部通过；完整测试 147/147、lint 通过，详见[专项报告](docs/maintenance/M2-5-refresh-order.md)。最终独立审查和五项 CI 通过后合并；M2-5 的真机验收仍未完成。
- 回收状态：[设备刷新 PR #28](https://github.com/MonsterXia/scrcpy-harmony/pull/28) 与 [HiLog PR #29](https://github.com/MonsterXia/scrcpy-harmony/pull/29) 均经独立审查、五项必需 CI 通过后合并，最新整合基线 `5dcc7bd`。HiLog 代次隔离修复暂停/关闭后的迟到记录，见[专项报告](docs/maintenance/M3-3-hilog.md)。
- M2-2 [有限命令可取消模块基础](docs/maintenance/M2-2-cancellable-transport.md)已由 PR #30 合并；[PR #32 概览内存查询接入](https://github.com/MonsterXia/scrcpy-harmony/pull/32)端口修订后专项 23/23，合入 master `bd3e3c9` 后组合全量 221/221、lint 和 build:main 通过。[独立审查](https://github.com/MonsterXia/scrcpy-harmony/pull/32#pullrequestreview-5615722771)已确认端口问题修复；最终组合审查、SHA 和合并状态见 PR 页面，[五项 CI](https://github.com/MonsterXia/scrcpy-harmony/pull/32/checks)按最终提交核验。仅在最终提交独立审查无阻断且五项 CI 通过后合并。base.shell 未全局迁移，M2-2 仍进行中，不以此替代真机或长期空闲验收。
- M2-4 [WebView PR #31](https://github.com/MonsterXia/scrcpy-harmony/pull/31) 经[独立审查](https://github.com/MonsterXia/scrcpy-harmony/pull/31#pullrequestreview-5615622602)及[五项必需 CI](https://github.com/MonsterXia/scrcpy-harmony/actions/runs/39793778948)全部成功后合并为 `bd3e3c914905e440c1b4f6897013873eb918cba9`。完整保留其精确 PID 匹配、请求隔离和 HTTP 总截止；M2-4 仍进行中，原机型、真实 socket/端口转发和实际调试页面仍待验收，见[专项报告](docs/maintenance/M2-4-webview-discovery.md)。
- 本轮不操作真机、不安装应用；侧载验证仍仅限 bilibili，离线图标及 HAP 缺失保持原有边界。

```text
日期 / 负责人：
任务 ID / 当前状态：
基线提交 / 工作分支：
设备、系统、HDC、桌面平台及版本：
复现步骤 / 预期 / 实际：
根因或评估结论：
改动与 PR：
验证命令、结果、CI 和设备证据：
未验证内容 / 阻塞条件：
下一步 / 验收人：
```

| 日期 | 任务 | 结果与证据 | 下一步 |
| --- | --- | --- | --- |
| 2026-10-21 | 维护基线 | PR #1–#8 已合并；PR #8 五项 CI 通过；fork 已解除；来源归档已核验 | 从 M0-1 或 M1-1 开始，更新此文件记录执行结果 |
| 2026-10-21 | M0-1：已完成 | Issues 已启用，About/主页已修正，Windows 应用反馈与关于窗口已核验；见下方记录 | M0-2：确定版本号并准备首次独立 Release |
| 2026-10-22 | M0-2 前置验证修复 | Codex 在基线 `5a1660a`、分支 `codex/macos-build-test-realpath` 上复现 macOS 临时目录路径别名导致构建测试误报：Node 22.22.3 / npm 10.9.8，`npm test` 为 12 通过、1 失败。测试 fixture 统一为真实路径；不改构建脚本和应用行为。修复后本地 13 项测试及 lint 通过；[PR #11](https://github.com/MonsterXia/scrcpy-harmony/pull/11) 的 [五项 CI](https://github.com/MonsterXia/scrcpy-harmony/actions/runs/39716524966) 全部通过，已合入 `b81c656` | 前置测试问题已完成；继续 1.0.2 发布准备。安装、真机及线上更新不由本地单测覆盖 |

### M0-1 验收记录

- 日期 / 执行者：2026-10-21 / Codex（按 MonsterXia 指令）。基线为 PR #9 合并提交 `be4b7d08f03c2e473f0949ab3222c578315e2b53`，工作分支为 `codex/m0-1-maintenance-entry`。
- 根因：应用反馈 URL 和包元数据已在 PR #8 切换到本仓库，但 GitHub Issues 仍关闭，About 的 Website 仍为上游站点。
- GitHub 设置已实际保存：[仓库 API](https://api.github.com/repos/MonsterXia/scrcpy-harmony) 核验 `has_issues: true`；About 描述为“Scrcpy Harmony：独立维护的鸿蒙 HDC 桌面工具，支持投屏、设备与应用管理。”；Website 为 `https://github.com/MonsterXia/scrcpy-harmony#readme`，与 `package.json` 的 homepage 一致。
- 浏览器验收：[Issues](https://github.com/MonsterXia/scrcpy-harmony/issues) 正常显示，新建反馈入口可访问。未为验证创建测试 Issue。
- 应用验收：Windows x64 本地打包的 Scrcpy Harmony 1.0.1（PR #8 应用代码，PR #9 仅改文档），使用隔离临时配置，通过 Playwright Electron 调用实际菜单回调。在 `shell.openExternal` 边界捕获到 `https://github.com/MonsterXia/scrcpy-harmony/issues`，并单独在浏览器验证目标可访问。“关于”窗口显示 `Scrcpy Harmony / Version 1.0.1`，无外链。临时配置已清理。
- 仓库改动：README 增加主页、反馈链接及反馈所需信息；来源记录保留历史快照并标明当前状态。本项无需修改已正确的应用 URL，也不涉及设备调用或共享子模块。
- 验证边界：菜单验证未调用操作系统默认浏览器；macOS 未在本次重新运行。此项不代表首次 Release、线上更新或设备功能已验收，M0-2、M0-3 仍待开始。

### M0-2 发布准备记录

- 日期 / 执行者：2026-10-22 / Codex（按 MonsterXia 指令）。基线 `5a1660ab585f6689e4de62eec4314b0768edf021`，工作分支 `codex/m0-2-first-release`。
- 开始时现场核验：本地与远端 master 一致、工作区干净；本仓库无 Release、无开放 PR，远端不存在 `v1.0.2`。本地 macOS 27.0 arm64、Node 22.22.3、npm 10.9.8；依赖、共享代码子模块和设备资源尚未准备。随后按锁文件安装、初始化固定子模块并下载构建资源。
- 版本选择：首次独立发行使用 `1.0.2`，接续继承的 `1.0.1`；同步 package.json、package-lock.json 和 CHANGELOG，计划 tag 为 `v1.0.2`。尚未创建 tag，不能将计划版本一致视为实际 tag 已验收。
- 发布材料：[1.0.2 发布清单与说明](docs/releases/1.0.2.md) 包含三个平台产物、更新元数据、旧 ECHO 配置边界及签名/公证/真机状态。保持现有手动 Build 只上传 artifact、不自动发布的行为。
- 改动与证据：[PR #12](https://github.com/MonsterXia/scrcpy-harmony/pull/12) 准备首次独立版本；版本一致性检查、lint、完整 build 通过，提交 `9a0b681` 的 [五项 CI](https://github.com/MonsterXia/scrcpy-harmony/actions/runs/39716730594) 全部通过（含三个平台安装与启动）。默认 macOS 临时目录下的测试误报由独立 PR #11 修复并合入 `b81c656`，本分支已同步；直接 npm test 为 13/13 通过，无需 TMPDIR 规避。本次边界及最终提交的 CI 入口见发布清单。
- 未验证 / 下一步：等待本次 PR 的全部必需 CI，通过后将合入提交作为候选发布源，运行 Build 并验收实际待上传产物，核对元数据及校验值后创建同源 tag 和 Release。签名、公证及真机状态逐项如实披露；M0-3 另行使用两个明确版本验证线上更新。M0-2 保持进行中，不提前标记完成。

### M0-2 实际发行产物验证推进

- 日期 / 执行者：2026-10-22 / Codex。基线 `e04942cc6d3cf776dfdd52891fc88e8997c83a61`，分支 `codex/m0-2-verified-release-artifacts`，M0-2 保持进行中。
- 核验：本仓库仍无 Release、无手动 Build 运行，远端不存在 `v1.0.2`。旧 Build 直接上传包，无法证明实际发行 artifact 已安装启动；PR CI 验证的是另一批构建。
- 改动：Build 对齐 CI 的三个 runner/架构，复用现有 Windows/macOS 安装启动脚本，通过后才上传本批安装包；同时上传源提交、安装包 SHA-256 与签名报告。macOS Gatekeeper、公证票据校验退出码如实保留；未签名不被记为通过。
- 首次实际验证：[Build 39723428883](https://github.com/MonsterXia/scrcpy-harmony/actions/runs/39723428883) 的 macOS 打包因空 `CSC_LINK` 被当作证书路径而未生成 DMG，新增安装检查正确失败、阻止上传。打包前移除未配置的空签名环境变量，非空配置保留；重新运行验证，不将首次失败当作通过。
- 验证与下一步：通过独立 PR 和必需 CI 后，从合入提交执行 Build；下载本次已验收产物核对版本、YAML、哈希和签名报告，再准备同源 tag 与 Release。实际 Build 结果和公开发布状态后续补入 [1.0.2 发布记录](docs/releases/1.0.2.md)。不把 workflow 配置完成视为发行产物已经验收。

### M0-2 首次发行验收记录

- 日期 / 执行者：2026-10-22 / Codex。基线 `51cc610a17e5c4d977da282c87496b5d4366eb75`；证据归档分支 `codex/m0-2-release-evidence`。M0-2 **已完成**，阶段 0 仍进行中，M0-3 尚待实际应用验收。
- 流程修复：[PR #13](https://github.com/MonsterXia/scrcpy-harmony/pull/13) 已合入；最终源提交 `1c545a7702547d8c53e31bcbfe7d76febc326cba` 的 [五项必需 CI](https://github.com/MonsterXia/scrcpy-harmony/actions/runs/39723562359) 与 [实际发行 Build](https://github.com/MonsterXia/scrcpy-harmony/actions/runs/39723571596) 全部通过。Build 在 Windows x64、macOS arm64 / x64 托管 runner 上安装并启动了随后上传的同一批安装包。
- 版本与发布：[Scrcpy Harmony 1.0.2](https://github.com/MonsterXia/scrcpy-harmony/releases/tag/v1.0.2) 于 2026-10-22 12:47（UTC+8）公开发布；实际 `v1.0.2` tag 解析为上述构建源提交，该提交已位于 master 历史中。package.json、锁文件两处根版本、CHANGELOG 版本章节一致。源码 tag 保留当时的准备记录，本节为发布后证据更新。
- 产物核验：三个 Actions artifact ZIP 的 SHA-256 与 GitHub digest 一致；三个 YAML 的版本、文件名、size、SHA-512 与安装包一致。按 YAML 指定名称将安装包和 blockmap 的空格改为连字符，未修改文件字节。Release 共 14 个文件，远端文件名、size、SHA-256 digest 全部与本地验收文件一致；公开下载检查见发布记录。
- 签名状态：Windows Authenticode `NotSigned`；macOS arm64 只有 linker ad-hoc 签名，严格签名校验及 Gatekeeper 均失败；macOS x64 未签名，Gatekeeper 拒绝。两种 macOS 均无 stapled 公证票据。已在 Release、README、CHANGELOG 与发布记录明确说明，未把安装启动成功当作系统信任通过。
- 配置边界：Release 明确旧 ECHO 配置保留原处、不自动迁移，Scrcpy Harmony 使用新的用户配置目录。
- 未验证 / 下一步：鸿蒙真机、长时间运行和用户从互联网下载后的系统信任体验未验收；M0-3 需要两个明确版本的已打包应用验证有更新、无更新、网络/元数据错误及 Releases 跳转。公开 YAML 可下载和哈希一致不能替代应用内更新验收。下一项为 M0-3。

### M0-3 实际更新检查推进

- 日期 / 执行者：2026-10-22 / Codex。基线 `b0bd16a9b05d10575065d4e3bf50f5336751c593`，分支 `codex/m0-3-packaged-update-check`。
- 方案：固定源码 `b81c6563e7502819142d651aad15a6b4d45f33bf` 的 Scrcpy Harmony 1.0.1 打包应用与公开 Release v1.0.2 原始安装包对照；原生 Windows x64、macOS arm64/x64 验证菜单、真实网络请求、IPC 提示和 Releases 外链。
- 错误场景在应用的更新网络会话中取消请求，不修改远端 Release、应用版本或更新结果；恢复网络后再次检查。现场结果待补，暂不标记完成。

### M0-3 验收记录

- 日期 / 执行者：2026-10-22 / Codex。基线 `b0bd16a`，分支 `codex/m0-3-packaged-update-check`；[PR #15](https://github.com/MonsterXia/scrcpy-harmony/pull/15)。M0-3 **已完成**，阶段 0 三项验收均完成。
- 版本：固定提交 `b81c656` 原样打包的 Scrcpy Harmony 1.0.1，与公开 v1.0.2 的三个原始安装包。每版实际 app.isPackaged、版本、原生架构和安装包 SHA-256 均已核验，未修改应用版本或替换更新器。
- 结果：验收提交 `2359c96` 的 [三平台实际运行](https://github.com/MonsterXia/scrcpy-harmony/actions/runs/39746252306) 全通过。Windows x64、macOS arm64/x64 各自读取正确的 YAML；1.0.1 检出 1.0.2 并经实际确认按钮调用系统 Releases 外链，1.0.2 提示无更新；两版均通过受控断网提示及恢复检查，共 18 个场景。
- 验证：同提交 [五项必需 CI](https://github.com/MonsterXia/scrcpy-harmony/actions/runs/39746252396) 全通过；本地 13 项单测、lint 和脚本语法检查通过。首轮 macOS x64 在卸载第二个 DMG 时失败，修订验收安装脚本后完整重跑；失败记录未被记为通过。
- 证据：[M0-3 报告](docs/maintenance/M0-3.md) 记录具体文件名、完整哈希、runner 环境、网络重定向、六份运行 JSON/应用日志及截图；原始 artifact ZIP digest 已复核。PR 最终提交检查结果见 PR 页面。
- 边界 / 下一步：系统外链调用成功，未检查默认浏览器页面内容；错误验收选择网络失败，未另测损坏 YAML。更新仍是提示用户手动下载；未扩大签名、公证、真机或长时间运行结论。下一项为 M1-1，按规则先核对上游报告和当前设备枚举路径。

### M1-1 推进记录

- 日期 / 执行者：2026-10-22 / Codex。基线 `e79de6e98c6cb81e9c1dba59578b63013ce34852`，分支 `codex/m1-1-target-isolation`。
- 来源核对：上游 Issue #21 与 PR #30 均仍开放，正文/讨论已读取（无评论）；PR 候选提交 `f8084bbb65eb63a0d759187882de155005936e36`。采用逐设备隔离方向，另补诊断和本仓库现有测试链，不直接合入上游测试脚本。
- 现场：macOS arm64，内置 HDC 3.1.0b；可枚举 nova 15 / PSN-AL00，软件版本 `PSN-AL00 7.0.0.109(SP6C00E105R3P3)`、API 26。设备标识不写入公开报告。
- 待执行：真实 getTargets 处理器失败回归 → 最小修复 → 单测/lint/build → Electron 与真机连接变化验证 → 五项必需 CI 和独立 PR。未验证前不标完成。

- 2026-10-22 初轮验证：新增 19 项真实 getTargets 处理器回归，修复前 16 失败、3 通过，确认异常设备会清空列表且 `OpenHarmony 4.1.0` 被截为 `4.1.`。逐设备隔离、字段防御解析与诊断加入后，完整 32 项测试、lint 和 build 通过。
- 真机已验证：本地 dist 在 Electron 45 启动，nova 15 的真实 HDC 参数、getTargets IPC、renderer 列表和当前选择一致，显示 `7.0.0.109 / API 26`；无页面异常并正常退出。USB 断开/重连仍待用户协助，不能用单测中的模拟状态替代该项。

### M1-1 验收记录

- 日期 / 执行者：2026-10-22 / Codex，用户协助 USB 拔插。基线 `e79de6e`，分支 `codex/m1-1-target-isolation`；[PR #16](https://github.com/MonsterXia/scrcpy-harmony/pull/16)。M1-1 验收已完成，本次归档提交须通过全部必需检查后合并；最终合并与检查状态见 PR 页面。
- 修订：真实 getTargets 处理器逐设备隔离失败，保留正常设备和顺序；兼容带/不带前缀及括号的点分版本，缺失/异常版本返回空字符串并记警告；空列表、枚举失败、逐设备失败和全部失败具有不同诊断。未改 IPC 契约或共享子模块。
- 回归：新增 19 项在原实现为 16 失败、3 通过，修复后全部通过；完整 32 项测试、lint、build 通过。应用代码提交 `3e7820b` 的 [五项 CI](https://github.com/MonsterXia/scrcpy-harmony/actions/runs/39750249252) 全部通过，最终归档提交检查见 PR。
- 真机：macOS arm64 / Electron 45 / HDC 3.1.0b / nova 15（PSN-AL00，7.0.0.109，API 26）。实际 USB 断开后 getTargets IPC、renderer 列表和选择清空，选择器禁用；重连自动恢复设备和选择，真实 changeTarget 计数递增，页面无异常，进程正常退出。见 [完整报告及证据](docs/maintenance/M1-1.md)。
- 验收脚本的异步等待与 Luna 禁用状态断言曾误判，已修正并保留失败记录；最终三阶段在同一应用运行中通过。设备标识已脱敏。
- 边界 / 下一步：真实异常设备混合、缺失和损坏字段由受控 HDC 回归覆盖；未宣称多台异常真机、Windows 真机或长期稳定性已验证。本次为未发布源码构建，公开 v1.0.2 未变。下一项 M1-2，先复现逐应用 bm dump 失败与结果错位问题，再做最小修复。

### M1-2 推进记录

- 2026-10-22 / Codex；基线 `b5759677bddcb812d9720bc452ead891c3dc0959`，分支 `codex/m1-2-bundle-isolation`。上游 PR #31 仍开放，候选提交 `9b7451d708257de1405033b9d9be0ef52d913ce5`，无评论或 review。
- 当前问题：整批 shell 和集中 JSON.parse 使单条失败阻断其他应用；批量输出分隔符也可能出现在合法字段中。采用逐应用命令与解析边界，结果始终绑定原包名；缺失主模块保留可展示数据并诊断。
- 先建立 19 项真实 bundle.ts + base.ts 路径的回归，旧实现 16 失败、3 通过；正在修复与验证。现场真机型号以最终运行报告为准；用户确认无现成测试 HAP，安装/卸载刷新验收保留待办。

- 最终验证：新增 21 项回归在固定旧实现为 18 失败、3 通过，修复后 21/21；完整 53 项测试、lint、完整 build 和最终主进程构建通过。
- 真机只读验收：实际 HUAWEI Mate 80 / VYG-AL30 / 7.0.0.109 / API 26、macOS arm64、Electron 45、HDC 3.1.0b。两个系统包与不存在包混合查询保留正确结果，后续查询恢复；应用面板加载与刷新均为 229 个应用，无页面异常、正常退出。见 [M1-2 报告](docs/maintenance/M1-2.md)及脱敏证据。
- 状态 / 下一步：M1-2 **待验收**；缺专用测试 HAP，尚未执行真实安装/卸载后的自动刷新。取得可移除测试包后按报告补测，再标记完成；本次只读刷新与模拟状态变化不能代替该项。公开 v1.0.2 未修改。

- 独立修复与证据归档：[PR #17](https://github.com/MonsterXia/scrcpy-harmony/pull/17)，最终提交的五项必需 CI 与合并状态见 PR 检查页。合并代码后仍保持 M1-2 待验收。

### M1-2 并发刷新补充

- 2026-10-22 / Codex；基线 `9e944ae27ad7cc4c656467257e3e84d8067dc2f8`，独立分支 `codex/m1-2-app-refresh`，[PR #21](https://github.com/MonsterXia/scrcpy-harmony/pull/21)。只修改应用面板刷新控制；不修改 HDC 命令层、不操作真机。
- 真实 React / MobX / Application / installBundles 路径的首批 12 项无设备回归：旧实现 11 失败、1 通过；独立审查后补充至 15/15，通过同步引用合并在途刷新请求、抑制重叠查询与失效结果，失败后恢复手动刷新。完整测试 81/81、lint 和完整 build 通过。独立审查、PR、CI 结果见[专项记录](docs/maintenance/M1-2-refresh.md)。
- M1-2 保持**待验收**。本轮仅补并发回归，不代表真实安装/卸载通过；仍缺可用于授权验证的专用 bilibili HAP。下一步由维护者审查 PR 并确认必需 CI，再准备测试 HAP 补真实操作与刷新验收；不自行合并或发布。

### M1-3 名称读取推进

- 2026-10-22 / Codex；从远端 master `009b3fb` 创建 `codex/m1-3-local-app-metadata`，上游 Issue #24 与 PR #29 正文、patch、讨论已读取。当前候选仅有模拟数据，不能直接证明资源可读。
- 按用户要求，本轮应用验证与归档仅使用 bilibili（`yylx.danmaku.bili`）。其 `label/iconPath` 为 `$string:app_name` / `$media:app_icon`，HAP 路径返回 Permission denied；`bm dump -n … -l` 实际返回“哔哩哔哩”。
- 最小修复：优先设备明文名称，资源引用通过设备支持的 `bm dump -l` 解析；旧系统、不合法输出和命令失败保留商店/包名回退。图标策略不变；列表按文本显示名称，避免 HTML 被解释。
- 验证：12 项新增回归在旧实现全部失败，修复后完整 66 项测试、lint、build 通过。Windows x64 / Electron 45 / HDC 3.1.0e / PSN-AL00 / 7.0.0.109 API 26，bilibili 在线与受控离线的真实 IPC、列表和刷新通过，页面无异常，正常退出。详见 [报告与证据](docs/maintenance/M1-3.md)。
- 独立提交与 CI：[PR #18](https://github.com/MonsterXia/scrcpy-harmony/pull/18)；应用代码 `b62b9a5` 的独立检出已重复完成上述本地与真机验证，最终五项必需 CI 见 [检查页](https://github.com/MonsterXia/scrcpy-harmony/pull/18/checks)。
- 边界 / 下一步：M1-3 保持进行中；线上商店本来就能识别本次样本，新增改善为离线设备名称。离线图标仍回退默认图标；设备返回发行属性 `app_gallery / release`，不能将本次样本当成 debug 签名侧载样本。继续研究无需提权的图标资源读取，另补非商店样本与旧系统真机验证；M1-2 仍需专用测试 HAP。
- 审查后续：共享 shell 的 `readAll` 无期限等待（包含新增名称命令）纳入 M2-2；安装完成但已有刷新未结束时，原 `refresh()` 会忽略新请求，纳入 M1-2 的并发安装/刷新回归。两项均未在本轮修复，不宣称覆盖。能力探测本批失败后回退、下批重试为刻意策略；搜索排除非匹配应用和在线图标仍被补全的断言已加强。

### M1-3 离线图标验证推进

- 2026-10-22 / Codex；同一分支继续推进，应用基线 `cccf486`。仅 bilibili；全新进程/配置的联网与受控离线对照、列表和图标视图、真实图片解码/哈希及刷新均已完成，见[专项报告](docs/maintenance/M1-3-icons.md)。
- Node HTTP(S) 与 Chromium 均经不转发流量的拒绝代理，分别确认探针失败和代理收到请求；离线图片哈希与默认资源一致。`verificationPassed=true` 仅代表验证完成，`offlineIconAcceptancePassed=false` 明确表示离线应用图标未通过。
- 实际 HDC 文件接收确认 HAP 与 resources.index 均无读取权限；设备帮助没有图标导出选项。用户确认没有本地 bilibili HAP。生产图标逻辑未改，M1-3 保持进行中；下一步需可读的该应用资源，或先验证有授权的设备图标接口。M1-2 保持待验收。
- 本地独立检出的 build、66 项测试、lint 通过；归档仅含指定应用字段和四张裁剪图，不保存设备 key、完整应用列表或原始运行日志。最终增量 CI 见 [PR #18 检查页](https://github.com/MonsterXia/scrcpy-harmony/pull/18/checks)。

### M3-1 / M3-2 合并显示工作线

- 2026-10-22 / Codex；基线 `9e944ae`，独立分支 `codex/m3-display`。来源 #28/#32 正文及评论已读取。M3-1 待验收、M3-2 进行中；见 [显示专项报告](docs/maintenance/M3-display.md)。
- 复现固定 500×640 最小窗口高于小工作区；限制创建/恢复后的边界，并允许 320×320，窄窗口使用两行工具栏。合成 Electron 最终 104 样本通过；窗口单测先失败后通过，完整 69 项测试及 lint、main/renderer 构建通过。原坐标测试和投屏客户端未修改。
- UI 字体与 JPEG 缩放链已区分，保留同条件前后截图，未开启未经证实的抗锯齿开关。没有真机、物理分辨率/DPI 修改或 HDC 操作。真实显示器、标题栏、原机型画面仍待验收；不把合成测试记作字体问题修复。见 [PR #25](https://github.com/MonsterXia/scrcpy-harmony/pull/25) 及[必需 CI 检查页](https://github.com/MonsterXia/scrcpy-harmony/pull/25/checks)；不自动合并或发布。
- 统一终审补验：fetch/merge 最新 master 仍为 `9e944ae`。增加 Canvas 左右边界（1px 容差），左右平移注入的 104 样本全部被拒绝；正常矩阵通过。280×400/100% 实测现有工具栏纵向 overflow 为 auto，滚轮至 scrollTop=28 后第三行缩放控件完整可达，10 控件逐个命中检查通过；因此未额外修改生产样式。跨显示器动态约束仍待验收，详见专项报告及更新后的脚本/证据哈希。
- 随后同步已推进的 master `92a0725`（合并提交 `e3fcac7`），保留并行任务全部状态与交接。按新锁文件安装后，完整 84 项测试、lint、main/renderer 构建、104 样本显示矩阵重新通过；最终显示证据更新为合并版本。
- #22 集成复验：按协调顺序固定同步 master `78f6057`（合并提交 `2ca4a0b`），完整保留 M2-3/M2-2 交接和架构记录。原显示脚本/fixture 无需修改，新客户端 104 样本全部通过；完整测试 117/117、lint、main/renderer 构建通过。最终显示归档替换为本次真实结果，客户端源码哈希更新；不以合成 transport 代表真实 IPC 或真机通过，未操作设备，不自行合并。

### M2-5 网络调试证据与验证准备

- 2026-10-22 / Codex；基线 `9e944ae27ad7cc4c656467257e3e84d8067dc2f8`；分支 `codex/m2-5-network-evidence`。M2-5 保持**进行中，真机待验收**。
- 已读取上游 #13、当前华为/OpenHarmony 官方文档和锁定 hdckit 0.12.1；具体来源、版本边界、应用链路和验收步骤见 [独立报告](docs/maintenance/M2-5.md)。
- 独立回环 fixture 使用实际 hdckit、getTargets、store 与工具栏代码：专项 3 通过、2 个执行失败的 TODO；全量 69 通过、2 TODO，lint 通过。严格模式复现两项失败：枚举失败仍提示成功、参数错误文本被视为空参数。生产代码未修改，修复方案留待协调独立任务。
- 无 HDC 可执行文件/真机操作；USB、网络授权/连接、自动恢复和投屏均未验收。[PR #23](https://github.com/MonsterXia/scrcpy-harmony/pull/23) 已进入合并审查；补充本次参数查询断言、初始化和晚到连接清理回归后，专项为 4 通过、2 TODO。[必需 CI](https://github.com/MonsterXia/scrcpy-harmony/pull/23/checks) 按最终提交核验；两项生产缺陷由独立 PR #26/#27 修复后再将对应 TODO 转为普通断言。

### M2-3 无设备恢复子任务

- 日期 / 执行者：2026-10-22 / Codex。基线 `9e944ae27ad7cc4c656467257e3e84d8067dc2f8`，分支 `codex/m2-3-recovery`，独立检出；M2-3 保持进行中。
- 读取上游 #12 正文/评论（均空）后核对源码；通过真实客户端事件路径复现销毁后重试、迟到启动/绘制、拒绝未处理和 URL 泄漏。范围及后续依赖见 [专项报告](docs/maintenance/M2-3-recovery.md)。
- 初始生命周期回归 10 失败/1 通过；修订及独立审查补充后 17 项生命周期、8 项坐标回归通过，全套 83/83、lint、renderer 构建通过。额外 TypeScript 检查与基线同为 28 条诊断，无新增；不得记为类型检查通过。
- 独立复审未发现新的范围内阻断问题。[PR #22](https://github.com/MonsterXia/scrcpy-harmony/pull/22) 保留待审查，五项必需 CI 的最终提交结果见 [检查页](https://github.com/MonsterXia/scrcpy-harmony/pull/22/checks)及 PR 验证说明。未连接真机、未操作应用，未验证原报告特定应用或受保护内容，不修改 M2-2 的 HDC 等待实现。
- 下一步：核对 PR 最终提交的必需 CI 后人工审查；后续按报告补真机捕获层/客户端层区分及窗口关闭验证，不能将本次受控测试作为 M2-3 整体验收。
- 合并前复审增量：确认 `uitest.ts` 未等待 hdckit 0.12.1 的异步 start/stop，原 bridge 替身没有覆盖此契约。获准后仅补两处 await；新增七项穿过真实 handler/UiDriver 方法的回归先全部失败、修复后通过，详见专项报告补充。此次增量等待重新 CI 和安排的独立复审；M2-3 仍进行中，未操作真机。

### M2-2 有限命令等待调查

- 2026-10-22 / Codex，基线 9e944ae，分支 codex/m2-command-timeout；独立 worktree。已核对 Issue #22 与锁定 hdckit 0.12.1，建立真实 base.ts → hdckit → 本地受控 TCP 的缺口用例。
- 结论：握手/ready 阶段缺少请求取消与连接所有权接口，外层 Promise.race 或 Connection.end 无法可靠清理；本轮 [PR #20](https://github.com/MonsterXia/scrcpy-harmony/pull/20) 提交测试与接口方案，生产代码不变；本地 74 项测试、lint、build:main 通过，独立审查问题已修正并复核，必需 CI 见 PR 检查页。详见[证据及交接](docs/maintenance/M2-2-command-timeout.md)。
- 下一步：独立评审可取消 transport 方案，再推进有限命令截止；长期空闲复现、CPU/内存、原复现时长与真机监听释放仍未验证，M2-2 保持进行中。
- 审查补充：已合入 master `ea53acc` 并保留 M4-1 交接；确定性复现 fixture 清理快照后的迟到 accept 会阻塞 server.close，先停监听并销毁迟到 peer，新增回归由失败转通过。初始化故障注入与独立复核通过；完整测试更新为 75/75，lint 通过，最终 CI 见 PR #20 检查页。只改测试清理，生产超时与真机验收仍未完成。

### M2-2 可取消适配器交接

- 2026-10-22 / Codex；分支 `codex/m2-cancellable-transport`，起点 `9f8ddcb`，已同步 master `5dcc7bd` 并保留 #28/#29 交接。新增独占 socket 的有限 shell 模块，显式总截止/AbortSignal，取消销毁并等待本地 close，不管理共享 HDC 服务。
- 旧 base.ts + hdckit 静默握手的截止断言确认失败；新模块专项 27/27、组合全量 185/185、lint、单模块 strict TypeScript 与 build:main 通过。独立审查无生产阻断，修正测试写入注入与握手阶段屏障并补确定性拆包。完整合约、验证命令和差异见[专项报告](docs/maintenance/M2-2-cancellable-transport.md)。
- 未接 base.shell/IPC，没有生产调用者；hello 恰为 16 字节、目标 32 字节及 16 MiB 限额等兼容性仍待真机验证。下一步选择有限只读调用接入并验证服务启动交接，再逐步扩展；M2-2 保持进行中，不宣称上游空闲卡死已修复。未操作设备/HAP、共享用户数据或发布版本；[PR #30](https://github.com/MonsterXia/scrcpy-harmony/pull/30) 保留待维护者审查，最终 CI 见[检查页](https://github.com/MonsterXia/scrcpy-harmony/pull/30/checks)。

### M2-2 内存查询首次生产接入

- 2026-10-22 / Codex；基线 `8f1becb`，分支 `codex/m2-memory-deadline`。仅 `hdc.ts/getMemory` 的 `cat /proc/meminfo` 改走已合并有限模块，与 Hdc.createClient 共用从 OHOS_HDC_SERVER_PORT 解析一次的端点，保留默认/非默认端口语义，非法范围明确拒绝；10 秒保守总截止尚未真机校准。失败拒绝，不回退无界 shell，不重试用户命令。
- 真实处理器/base/parameters/hdckit/finiteShell + 随机回环首批 13 项先 9 失败/4 通过，接入后通过；增加真实 React 概览超时清空及重试恢复后专项 14/14。真实时钟截止约 10 秒；最终全量 199/199、lint、build:main 通过。三个既有枚举夹具补新增 import 的禁止调用边界；过程失败与证据见[专项报告](docs/maintenance/M2-2-memory-deadline.md)。
- 主对话独立审查发现初稿固定 8710 覆盖环境端口（P2）。改为加载真实 Hdc.createClient 后新增 9 项端口回归先 6 失败/3 通过，修复共享解析后专项 23/23、全量 208/208、lint、build:main 通过；不把初轮内部复核视为最终审查结论。
- 交付 [PR #32](https://github.com/MonsterXia/scrcpy-harmony/pull/32)；主对话对 `2e7cd3e` 的[独立审查](https://github.com/MonsterXia/scrcpy-harmony/pull/32#pullrequestreview-5615722771)确认 P2 已修复，独立 45/45 通过，无剩余阻断；最终组合审查、SHA 和合并状态见 PR 页面，五项必需 CI 见[检查页](https://github.com/MonsterXia/scrcpy-harmony/pull/32/checks)。
- 最终组合：通过普通 merge 同步已合并 #31 的 master `bd3e3c9`，无 rebase/force push，两个工作项记录均保留；全量 **221/221**、lint、build:main 通过。此后仅更新交接文档；仅在最终提交独立审查无阻断且五项 CI 通过后合并。
- 前序参数/设备信息与后续屏幕查询仍未限时，服务启动保持原 hdckit 路径；终端/HiLog/投屏/写操作未迁移。协议严格度与预算需授权真机验收，M2-2 仍进行中。最终 SHA/PR/CI 由交付消息和 PR 正文承载，主对话完成独立 review、五项必需 CI 核验后统一合并；本分支不自行合并或操作设备。

### M2-2 握手兼容修复

- 2026-10-23 / Codex；基线 `8d1cfab`，独立分支 `codex/m2-handshake-compat`。主对话真机旧有限模块三次 4/2/2ms 在 handshake 拒绝，CLI 成功；脱敏 hello 长度 44、banner 匹配，定位为旧实现误限 16 字节。扩为仅 16/44，回复逐字节对齐锁定 hdckit，未知长度/截断仍拒绝，取消和端点不变；见[专报](docs/maintenance/M2-2-handshake-compat.md)。
- 新接受用例修复前 1 通过/1 失败；适配器 42/42、44 字节实际内存链路 23/23，组合 65/65、全量 265/265、lint、单模块 strict TypeScript、build:main 通过。所有本分支网络测试仅随机回环合成数据。
- 主对话 OS 临时诊断副本真机三次成功 162/158/162ms，仅作为诊断证据。正式候选 `f2e2f5ae091f28832fa642caacc39ea2f796a87a` 在 clean 工作树直接编译未修改的真实有限模块，单台授权手机内存读取三次成功 **170/159/178ms**；字段存在、total > 0、free <= total 且无明确错误，源码 SHA-256 见专报。未记录应用清单、原始 payload 或设备标识；仅验证有限模块与手机，不代表整个 getOverview、Electron IPC 或长期空闲验收。此次只补文档证据，不重复无关全量测试。
- 手机由主对话独占；[PR #39](https://github.com/MonsterXia/scrcpy-harmony/pull/39) 最终 `3a08f8d` 经独立审查、正式候选手机复测及[五项必需 CI](https://github.com/MonsterXia/scrcpy-harmony/pull/39/checks)核验，由主对话合入 master `19c0d2b6df25c2b2ffe7fb4d03363bf90824bf9e`，本分支未自行合并/发布。#35 此后才通过普通 merge 同步并恢复。
- 预算在负载下的校准、完整概览、断连恢复与长期空闲验收仍待办，M2-2 保持进行中。此前交接中的恰好 16 字节限制属于历史实现，以本轮源码和专报为准。

### M2-2 屏幕查询第二个有限接入

- 2026-10-23 / Codex；基线 `8d1cfabbc683a2664fd5f12d2ce89bb61e47f6a8`，分支 `codex/m2-screen-deadline`。仅 getScreen 固定 hidumper 命令接入 finiteShell，独立 15 秒总预算给 RenderService 查询留出余量，尚未真机校准；复用共享端点及原前序启动路径，不迁移参数/deviceinfo、写操作或长连接。
- 真实 getOverview/hdckit/finiteShell + 回环路径的屏幕专项先 13 失败/1 通过，接入后 14/14；抽取共用夹具，保留内存 23 项及环境端口语义，联合 37/37。五阶段截止、socket 释放、迟到输出、明确错误和再次刷新恢复通过；实际 15 秒截止约 15021ms。全量 264/264、lint、build:main 通过，详见[专项报告](docs/maintenance/M2-2-screen-deadline.md)。
- #39 合入后普通 merge 同步 master `19c0d2b`，保留握手协议及真机证据；共享 overview-fixture 从 16 改为合成 44 字节 hello。适配器/内存/屏幕组合 **79/79**、全量 **279/279**、lint、build:main 通过，实际屏幕截止约 15020ms；没有修改已合并的 finiteShell 生产实现。PR #39 内存真机结果不作为屏幕或完整概览验收。
- 主对话通过 TypeScript AST 提取未改 `getScreen` 及端点/预算声明，绑定真实 finiteShell 在单台授权手机读取三次，合法分辨率结果 **433/195/152ms**；未改实现或预算，未记录实际分辨率、设备 key 或原始输出。仅为源码函数提取+真机，不是完整 getOverview handler/Electron IPC 或长期空闲验收。源码哈希及 finiteShell 与 #39 同 Git blob、仅 CRLF/LF 导致本地哈希变化的证据见专报；此后只补文档，不重跑已通过的组合全量。
- 内存与屏幕预算分别计时，整个概览仍无总截止；协议兼容、预算、长期空闲及真机监听释放待验收，M2-2 保持进行中。最终 SHA/PR/审查/五项 CI 由交付消息和 PR 页面核验；仅在最终提交独立审查无阻断且五项 CI 通过后由主对话合并，不自行合并或发布。未操作真实 HDC、真机/HAP，不采集内部应用信息。

### M2-2 概览剩余元数据有限读取

- 2026-10-23 / Codex；基线 `a2ed5f8`（含 `427e255`），分支 `codex/m2-overview-deadlines`。仅概览 param get、SP_daemon -deviceinfo、uname -a 分别接入 10/15/10 秒截止，抽取共用参数解析；getTargets 保留旧传输。概览拒连直接失败，不再自动启动服务，初始化/枚举原启动路径不变；见[专报](docs/maintenance/M2-2-overview-deadlines.md)。
- 首批专项旧实现 32 失败/1 通过，接入后通过；补服务拒连/恢复后专项 34/34，含内存/屏幕/枚举组合 99/99，全量 347/347、lint、build:main 通过。合成回环覆盖三条命令五阶段截止、明确错误、截断/reset、socket 关闭及下一次恢复，不将基线真机结果直接归属本候选。
- 代码候选 `f48256a` 由主对话完成隔离完整 build / Electron45 / 真实 preload→IPC→getOverview→UI 真机复测：完整 IPC 13 次成功 1421–1719ms；五条查询明确错误/无响应共 10 场景均清空旧详情、结束 spinner、故障命令单次发送、后续查询不启动、socket 关闭并恢复 UI/IPC，页面错误和越界命令均 0。无响应总耗时 10035/15608/11045/11604/16657ms，含前置步骤。注入故障不等于物理断连；仅只读设备，无写入或内部应用采集，完整脚本/JSON 由主对话另立 PR 归档，见专报。
- 手机和 `script/check-overview-live.mjs` 由主对话独占，本分支未操作；候选后仅补文档。最终独立审查及五项必需 CI 按 PR 最终 SHA 核验后由主对话合并；预算校准、物理断连和长期空闲仍待验收，M2-2 保持进行中。

### M2-2 逐设备枚举参数有限读取

- 2026-10-23 / Codex；基线 `0bcbcca`，分支 `codex/m2-target-parameter-deadline`。仅 getTargets 的每设备 param get 复用 finiteShell、共享 parser/端点及 10 秒预算，保持并发、原列表顺序和单设备失败隔离；host listTargets、初始化和服务启动路径不变，没有整个枚举统一截止，见[专报](docs/maintenance/M2-2-target-deadlines.md)。
- 旧 ready/read 无响应回归 2/2 失败；新专项 13/13、枚举/刷新组合 54/54、全量 374/374、lint、build:main 通过。独立 git archive 无子模块检出中同组 54/54 通过。五阶段截止、socket/timer 释放、明确错误、截断/reset、全部失败及下次恢复均为合成回环验证。
- 普通 merge 同步已合并 #45 的 master `b918e2b`，保留端口弹窗生命周期与本轮枚举记录；组合全量 393/393、lint、build:main、build:renderer 通过。本轮枚举生产源码及专项测试未改，不将独立 `0bcbcca` 手机基线的重连现象归因于本次迁移。
- 无真机/HDC 操作；主对话独占的物理断连与十分钟概览空闲验证另行归档，不外推为本候选参数传输验收。最终 PR/SHA 由主对话独立审查并核验五项必需 CI 后合并，本分支不自行合并/发布；host 等待、多设备真机、负载预算仍待后续，M2-2 保持进行中。

### M3-3 用户与构建说明推进

- 2026-10-22 / Codex；基线 `9e944ae`，独立分支 `codex/m3-3-user-build-docs`。已读上游 #14/#20，并核对 v1.0.2、master、菜单与日志实现，补齐 README 导航、[用户指南](docs/user-guide.md)和[构建指南](docs/build-guide.md)。
- 独立 Windows x64 检出完成固定子模块初始化、锁文件安装、资源准备、66 项测试、lint、build 和 no-publish 打包；下载两次 TLS 失败及重试结果如实记录，见 [M3-3 报告](docs/maintenance/M3-3.md)。未修改生产代码、锁文件或工作流。
- M3-3 保持待验收：本轮不访问真机或设备应用，不安装/卸载应用；macOS 使用已核实历史 CI，未做本机人工走读。下一步按发行版指南验收授权、设备选择、投屏/输入及脱敏日志导出；PR 与 CI 结果集中记录在专项报告，不以文档或无设备测试替代这些验收。

### M3-3 HiLog 在途记录后续

- 2026-10-22 / Codex；基线 `9f8ddcb`，独立分支 `codex/hilog-inflight-lifecycle`。旧实现 10 项专项回归中 8 失败、2 通过，暂停/关闭或暂停→恢复后会发送旧记录，PID 查询拒绝未在 listener 内处理。
- 仅修改主进程 `hdc/hilog.ts` 的生命周期边界：旧回调失效、关闭解绑监听、迟到控制 IPC 无操作；当前记录的 PID 查询失败回退且后续可恢复。独立审查通过，合入 master `ddc1df4` 后专项 11/11、全量 158/158、lint、完整 build 通过，见[报告与证据](docs/maintenance/M3-3-hilog.md)。
- 不取消底层查询、不撤回已发送 IPC、不更改 renderer 清除边界；未访问设备/HAP，真机用户流程与长时行为仍待验收。独立审查、PR 和最终 CI 见专项报告，由主对话审查后整合。

### M3-3 发行版与用户 / 构建指南复核

- 2026-10-23 / Codex；基线 `8d1cfabbc683a2664fd5f12d2ce89bb61e47f6a8`，独立工作树与分支 `codex/m3-3-release-guide-audit`。只读 GitHub API 确认公开 Release 仍为 v1.0.2、tag 对应 `1c545a7`、14 个附件；未修改 README、代码、版本、Release、锁文件或 CI。
- 更新两份指南的核对基线、master 未发行行为、刷新失败反馈与 tag 构建说明；首次 M3-3 报告明确作为历史证据保留。源码及发行元数据核验、执行结果见[专项记录](docs/maintenance/M3-3-release-guide.md)。
- 独立依赖安装后全量 250/250、lint、main/preload/renderer 构建通过；本轮未重新下载设备资源或安装包，未执行完整资源复制 / 打包 / 安装启动，也未接触 HDC、真机或 HAP。M3-3 保持**待验收**。
- 同步 #39 / #35 / #37：普通 merge master `1f05c37a1b430673d53060dedd7f82442472b367`，无冲突，保留他项记录；指南增加屏幕读取截止及 WebView 刷新 / 选择生命周期边界。公开 Release 复核仍为 v1.0.2、14 附件。本轮仅文档增量核对，不重复全量测试或将其他任务的局部真机读取作为 M3-3 用户流程验收。
- 下一步：最终 SHA、增量独立审查、五项 CI 及合并状态以 [PR #36](https://github.com/MonsterXia/scrcpy-harmony/pull/36) 及其[检查页](https://github.com/MonsterXia/scrcpy-harmony/pull/36/checks)为准，由主对话核验；如期间发布新版本，先重新核对 Release/tag/资产及指南中的版本边界。真机用户流程和 macOS 本机人工走读仍需另行验收，不自行合并或发布。

### M4-1 音频能力评估交接

- 2026-10-22 / Codex；基线 `9e944ae27ad7cc4c656467257e3e84d8067dc2f8`，独立分支 `codex/m4-1-audio-assessment`。完成来源正文、当前官方 HarmonyOS/OpenHarmony/HDC 文档及锁定依赖/投屏路径的静态核对，见 [独立报告](docs/maintenance/M4-1-audio.md)。
- 结论为暂缓实现、待能力验证：存在经用户同意的设备端公共捕获候选，不等于现有 HDC/JPEG 投屏已具备音频；麦克风、内部音频、传输与系统/受限权限分别列明。API 26.0.0 新接口不推定兼容旧系统，未编造同步或延迟实测结果。
- 本轮仅本报告与本条记录，不修改生产代码/依赖；不连接真机、不安装 HAP、不录音、不访问媒体。普通签名部署、SDK/设备能力、应用捕获策略与分发仍待验证；当前仅 bilibili 后续侧载范围不能授权安装采集伴侣。
- 交付：[独立草稿 PR #24](https://github.com/MonsterXia/scrcpy-harmony/pull/24)，[CI 检查页](https://github.com/MonsterXia/scrcpy-harmony/pull/24/checks)。独立审查已完成，发现的官方链接问题已修正，评估文档无未解决阻断项；核验范围见报告，CI 以当前提交检查页为准。下一步：维护者先处理 G1/G2 的产品范围、授权部署、目标 API/SDK 条件；满足后另立探针与实现任务，不自动合并或发布。

### M4-2 文本输入能力评估交接

- 2026-10-23 / Codex；基线 `8d1cfabbc683a2664fd5f12d2ce89bb61e47f6a8`，独立分支 `codex/m4-2-text-input`。已读上游 #23（正文/评论为空）、真实工具栏/桥接/主进程与锁定 UiDriver，以及 Electron 45/OpenHarmony 官方资料，见[评估报告](docs/maintenance/M4-2-text-input.md)。
- 决定暂缓实现、先验证能力：现有路径使用 (0,0) 坐标，单行弹窗丢换行，toolbar 未等待/处理拒绝；主进程和 UiDriver 本身会等待并传播拒绝。七组合成文本通过真实封包保真检查；报告归档可重复脚本、版本和哈希，不将替身结果等同真实 IPC、剪贴板权限或设备通过。
- 本轮仅报告与本项 RUNBOOK 更新；没有生产代码修改、设备/HAP 操作、系统剪贴板访问或发布。M4-2 保持待能力验证、未验收。下一步先确认输入目标、结果未知与长度策略，再安排独立实现和授权真机验收。
- 初评提交 `aa8ab6e` 已由主对话以 OpenAI GPT-6 署名独立审查，无阻断；源码、primary 引用和附录哈希已核对，审查未重复探针。随后按队列普通 merge master `2465cb343e60a0e6059036b6962a776409e3f7fd`，完整保留 M4-3 及其他任务记录；核对文本工具栏、投屏客户端、类型/preload、uitest handler、share 子模块与依赖文件均未变。仅做文档差异/引用检查，未重复全量测试或探针。
- 最终 SHA、增量独立复审、五项必需 CI 与合并状态以 [PR #40](https://github.com/MonsterXia/scrcpy-harmony/pull/40)及其[检查页](https://github.com/MonsterXia/scrcpy-harmony/pull/40/checks)为准；初评审查不替代同步后的最终核验，由主对话统一审查整合，本分支不自行合并。

### M4-2 现有文本按钮异步修复

- 2026-10-23 / Codex；从包含指定 `427e255` 的最新 master `a2ed5f8eeb45e027f639e92d12f9b0140cfdff7d` 建立独立分支 `codex/text-input-lifecycle`，复用本任务隔离工作树及其独立依赖/输出。仅修复已有文本按钮，不新增剪贴板、多行或坐标功能，详见[修复报告](docs/maintenance/M4-2-text-input-lifecycle.md)。
- prompt/发送期间同步防重入并禁用按钮，await bridge、消费拒绝并显示通用错误；取消/空串不发送。target 对象替换和卸载使旧会话失效，旧 prompt 不发送、旧结果不通知或解锁当前操作；不自动重发，不声称取消已发写入。
- 真实组件/React/MobX/LunaToolbar 加受控桥接回归：旧实现 10 失败/4 通过，修复后 14/14；全量 327/327、lint、renderer 构建通过。首轮 CI 因未检出 share 子模块、夹具读取共享图标报 ENOENT；改为薄展示适配层连接真实 Luna 按钮，原候选无子模块快照先复现失败，再仅覆盖测试后专项 14/14、全量 327/327 通过，详见报告。生产代码与 CI 配置未改，不能将本地通过替代修订提交的最终 CI。未操作 Electron/HDC/手机或真实剪贴板，没有主进程、UiDriver、共享子模块或协议变更。
- `7f9e37e` 经主对话独立增量复审（专项及禁止 src/share 读取均 14/14），该提交五项 CI 全绿后，按队列普通 merge 已合入 #43 的 master `16449d83c75a3deb28e81877bd54fd607a031094`，无冲突并保留双方记录。文本生产代码/专项测试未变；合并后全量 **361/361**（文本 14 + overview 新 34 均在内）、lint、renderer 构建通过，未操作设备，未执行真机验证脚本。
- 整体 M4-2 保持待能力验证、未验收，直接粘贴仍暂缓；无回复时保持忙碌，目标语义、真实设备与跨平台反馈另行验收。最终 SHA、增量独审及五项 CI 见 [PR #42](https://github.com/MonsterXia/scrcpy-harmony/pull/42)及[检查页](https://github.com/MonsterXia/scrcpy-harmony/pull/42/checks)，旧 SHA 通过不代表本次合并提交通过；主对话 OpenAI（GPT-6）独审及最终五项必需 CI 通过后决定合并，本分支不合并或发布。

### M4-3 文件下载能力评估交接

- 2026-10-23 / Codex；fetch 后基线 `8d1cfabbc683a2664fd5f12d2ce89bb61e47f6a8`，独立分支 `codex/m4-3-file-download`。只读核对上游 #15、当前官方 HDC 文档、锁定 hdckit 0.12.1 发布包与现有 UI/IPC，见 [专项报告](docs/maintenance/M4-3-file-download.md)。
- 结论为暂缓：基础 file recv 存在，不等于 `/data/log/hilog` 普遍可读；官方 E005008 涉及敏感日志限制，沙箱 -b 也有调试签名/运行状态及版本条件。当前没有通用文件浏览/下载任务 IPC，接收包装未提供进度/取消/续传和完整性保证。
- 仅新增报告并更新本条目；未修改生产代码/依赖，未运行 HDC、连接设备、收取文件或安装 HAP，未发布版本。本地仅做文档和锁定源码核对；真机与跨平台下载验收均待办，M4-3 保持暂缓。
- 整合前普通 merge 同步 master `a8fea7c7831887e7072cb0a193edf31dba7a2f84`，保留其他工作项全部记录；复核截图接收、UI/IPC、锁定依赖和共享对话框未变。概览有限屏幕查询及握手兼容改进不覆盖 file recv 子进程，评估结论仍成立。仅做文档差异、引用和必要源码核验，未重复全量测试；最终 SHA 与五项 CI 见 [PR #38](https://github.com/MonsterXia/scrcpy-harmony/pull/38)。
- 下一步：主对话独立审查最终提交及五项必需 CI 后决定合入；PR/SHA/检查证据由交付消息与 PR 页面承载，本分支不自行合并。先确定 G1/G2 的授权路径和设备版本，再另行安排最小单文件范围及 G3–G5 验收，不自动启动 UI/传输实现或真机操作。

### Sourcery 超额度评论事件清理

- 2026-10-22 / Codex；用户授权仅删除 Sourcery 的超额度提示、保留正常审查，并明确使用 GitHub Actions 评论事件。独立分支 `codex/sourcery-quota-comments`；未创建定时任务。
- 新增 `issue_comment.created/edited` 工作流，按 Bot 作者、所属 PR 和完整额度通知模板筛选，删除前重新获取核对；无 checkout、无 PR 代码执行，仅任务级 `issues: write`。未知/混合正文保留，404 幂等，其他 API 错误可见失败。
- 本地专项 29/29 通过，直接执行实际 workflow 脚本，包含正常审查/指南/人类/其他机器人保留、正文追加意见、事件过期、错误传播。已核对 GitHub 官方事件和评论删除 API 文档；文档入口同步。
- 复核：对仓库实际 17 条 Sourcery 顶层评论只读执行相同脚本，仅匹配 PR #33 的 1 条新额度通知，16 条正常评论保留。提交 `804140a` 已获独立审查，无阻断；审查者复跑 29/29 并补验重复事件的 DELETE 成功/404 幂等。
- 状态 / 下一步：配置实现与本地验证已完成；默认分支上线及最终五项 CI 状态以 [PR #33](https://github.com/MonsterXia/scrcpy-harmony/pull/33) 为准。真实 Sourcery 评论事件删除尚未验收，后续以 [工作流运行记录](https://github.com/MonsterXia/scrcpy-harmony/actions/workflows/sourcery-quota-comments.yml) 和评论不存在为证据；不发布或伪造机器人测试评论。

### M3-3 中英文 README 整合

- 2026-10-22 / Codex；从最新 master `8de423e` 建立独立分支 `codex/readme-bilingual`，整合此前的 README 重写与双语改造。`README.md` 为英文入口，`README_ZH.md` 为中文，两者顶部互链；保留本仓库 Version、Platform、Downloads 徽章，移除上游 Logo 和展示图。
- 保留 master 已有的用户/构建指南、1.0.2 与源码构建边界、签名及旧配置说明；中文指南返回中文 README。维护者参考新增双语同步约定。本项不改变 M3-3 的待验收状态。
- 验证：独立检出使用 `npm ci` 安装锁定依赖，完整单测 250/250、lint 通过。两份 README 各 9 个本地引用目标存在，语言入口互通；命令块、外部 URL 和章节层级一致，npm 脚本名有效，Git 差异空白检查通过。独立只读审查无阻断发现，已采纳英文元数据表述修正。
- 合入方式：单独文档 PR，等待最终提交的 test、lint、Windows x64、macOS arm64/x64 五项必需 CI 通过并检查审查讨论后合入；PR 与最终 CI 证据以该 PR 页面为准。
- 下一步：按现有用户指南完成真机流程与 macOS 人工走读；本次不执行设备操作，也不将文档检查或无设备测试作为真机验收。
- 合入前按用户要求审查原工作区三处未提交代码：资源脚本只对常量路径增加白名单，未改变实际路径；主窗口全局阻断非白名单明文 WebSocket；WebView 点击处理强制将部分 WS 目标改为 WSS。独立审查及无联网路径/URL 复核确认这些补丁无需合并，后两者引入未经需求支持的连接策略变化。已按用户授权仅撤销这三处代码补丁，文档 PR 不包含它们。

### Sourcery 清理权限修复与真实运行验收

- 2026-10-23 / Codex；用户反馈新额度评论仍保留。[失败运行 39954302726](https://github.com/MonsterXia/scrcpy-harmony/actions/runs/39954302726) 已触发并匹配模板，DELETE 返回 403 `Resource not accessible by integration`；旧令牌只有 Issues 写权限，累计观察到 7 条未清理提示。
- 改为任务级 `pull-requests: write`，保持无 checkout、无 PR 代码执行和完整正文白名单。增加仅默认分支可用的单评论 ID 手动入口，用相同筛选规则补清历史记录并验证实际 Actions 令牌；自动事件仍只处理触发评论，没有定时或全量扫描任务。
- 回归测试先复现旧权限契约和缺失手动入口的失败，修复后专项 46/46 通过，涵盖正常/混合审查保留、跨仓库与普通 Issue 排除、非法 ID、非默认分支、过期正文及 403/404。
- 状态 / 下一步：本地实现与专项验证完成；本修复 PR 的最终 CI、合并和实际删除验收以 PR 页面及[运行记录](https://github.com/MonsterXia/scrcpy-harmony/actions/workflows/sourcery-quota-comments.yml)为准。合入后使用真实积压评论验证 Actions 删除和正常评论保持不变，未取得运行证据前不标记真实删除成功。

### 2026-10-23 本轮合入汇总

- 主对话已按顺序完成下列五个 PR 的最终提交独立审查（OpenAI GPT-6），并核验各自最终五项必需 CI：test、lint、windows-package、macos-package-arm64、macos-package-x64 全部成功后合并。以下为已交接证据汇总，未在 #40 重复运行测试或操作设备；最新主干为 `2465cb343e60a0e6059036b6962a776409e3f7fd`。

| 已合并 PR | 最终候选与 CI | 已验证范围及保留状态 |
| --- | --- | --- |
| [#39 握手兼容](https://github.com/MonsterXia/scrcpy-harmony/pull/39) | `3a08f8d`；[五项 CI 成功](https://github.com/MonsterXia/scrcpy-harmony/pull/39/checks) | 正式生产候选 `f2e2f5a` 的真实有限模块由主对话在授权手机读取内存三次，170/159/178ms；此后仅文档更新至最终候选。仅接受已核实的 16/44 字节 hello。M2-2 仍进行中，负载预算、断连恢复与长期空闲待验收。 |
| [#35 有限屏幕查询](https://github.com/MonsterXia/scrcpy-harmony/pull/35) | `26142da`；[五项 CI 成功](https://github.com/MonsterXia/scrcpy-harmony/pull/35/checks) | 主对话以 AST 原样提取 getScreen 及端点/预算声明，绑定真实 finiteShell，在授权手机三次成功，433/195/152ms。内存与屏幕预算分开，整个概览无总截止，M2-2 仍进行中。 |
| [#37 WebView 生命周期](https://github.com/MonsterXia/scrcpy-harmony/pull/37) | `4001f4a`；[五项 CI 成功](https://github.com/MonsterXia/scrcpy-harmony/pull/37/checks) | 同步 #39/#35 后组合全量 296/296，专项组合 109/109；隐藏/失败/切换与选择状态回归通过。M2-4 仍进行中，真实 WebView/Chrome 对照、断连恢复与 DevTools 加载待验收，现有 IPC 仍不可取消。 |
| [#36 发行版与指南](https://github.com/MonsterXia/scrcpy-harmony/pull/36) | `b6b0242`；[五项 CI 成功](https://github.com/MonsterXia/scrcpy-harmony/pull/36/checks) | 指南继续区分公开 v1.0.2 与 master，保留发行快照和构建边界；M3-3 仍待验收，真机用户流程与 macOS 人工走读另行安排。 |
| [#38 文件下载评估](https://github.com/MonsterXia/scrcpy-harmony/pull/38) | `25a8f1c`；[五项 CI 成功](https://github.com/MonsterXia/scrcpy-harmony/pull/38/checks) | M4-3 暂缓；基础 file recv 不证明日志路径可读，具体权限仍未知。先确定授权路径/版本，再另立传输与验收任务，未启动下载功能或设备操作。 |

- #39/#35 的手机证据严格限于有限模块内存读取、AST 原样屏幕函数读取；不外推为完整 Electron IPC、整个 getOverview、完整用户流程或长期空闲通过。归档不包含设备标识、原始设备内容或内部应用信息。
- [#40 文本输入评估](https://github.com/MonsterXia/scrcpy-harmony/pull/40)已完成最终 `800951e` 的 OpenAI GPT-6 独立审查和[五项 CI](https://github.com/MonsterXia/scrcpy-harmony/pull/40/checks)，合并为 `427e255`。这只完成能力评估；M4-2 的剪贴板、输入目标语义、结果未知处理、长度策略及授权真机验收仍待验证。

### 2026-10-23 完整概览验收与并行修复合入汇总

- [#43 概览剩余只读查询截止](https://github.com/MonsterXia/scrcpy-harmony/pull/43)最终候选 `b24597c` 已获 [OpenAI GPT-6 独立审查](https://github.com/MonsterXia/scrcpy-harmony/pull/43#pullrequestreview-5628639471)，[五项必需 CI](https://github.com/MonsterXia/scrcpy-harmony/pull/43/checks)成功后合并为 `16449d8`。独立回归 142/142，加三条新增命令的实钟超时/关闭/恢复 3/3；getTargets 和其他旧命令未迁移。
- 主对话独占手机，对正式生产候选 `f48256a` 完整构建执行真实 Electron preload/IPC/getOverview/UI 验收：完整读取 13 次成功、1421–1719ms；五阶段明确错误和无回复共 10 场景全部清空、关闭连接并恢复，页面错误与越界请求为 0。[完整报告、脚本与脱敏证据](docs/maintenance/M2-2-overview-live.md)随 [#44](https://github.com/MonsterXia/scrcpy-harmony/pull/44)归档，最终独立复审和 [CI](https://github.com/MonsterXia/scrcpy-harmony/pull/44/checks)以该提交检查页为准。错误由隔离代理合成，未做物理拔插；不采集应用清单、设备标识或原始日志。
- [#42 文本工具栏等待与结果隔离](https://github.com/MonsterXia/scrcpy-harmony/pull/42)最终候选 `3774ec4` 已获 [OpenAI GPT-6 独立审查](https://github.com/MonsterXia/scrcpy-harmony/pull/42#pullrequestreview-5628695843)，[五项必需 CI](https://github.com/MonsterXia/scrcpy-harmony/pull/42/checks)成功后合并为 `d2b4e93`。等待 IPC、通用失败反馈、防重入和旧目标结果隔离已修复；早期 CI 的无子模块夹具依赖已修正，独立专项及禁止共享源码读取的运行均 14/14，合并组合全量 361/361、lint、renderer 构建通过。未进行文本写入或剪贴板真机操作。
- 下一步：M2-2 保持进行中，补物理断连、负载预算与原复现时长的空闲/资源趋势；M4-2 完整输入目标语义和剪贴板能力仍暂缓。M1-2/M1-3 继续保留 bilibili HAP 缺失与图标权限边界。本轮不发布新版本，不将受控故障或无设备回归外推为这些待办已完成。

### 2026-10-23 物理恢复、10 分钟空闲与并行任务整合

- 主对话独占已授权 USB 手机，在生产基线 `0bcbcca` 完成三轮人工拔插；三轮断开均清空选择与旧详情，旧 key 概览在 10/9/11ms 拒绝。第一轮重连后的附加 IPC 失败，第二轮自动概览在脚本 25 秒窗口内未匹配，原因未定位。第三轮扩大观察窗口并等待自动页面读取后再探测，自动恢复通过、未使用手动刷新；实际空闲 600006ms，正常 tracker 轮询 594 次，业务命令未增长，之后概览 IPC 与实际页面刷新通过。21 组资源采样及全部失败记录见[报告和脱敏 JSON](docs/maintenance/M2-2-physical-idle.md)。这不是稳定性修复或长期无泄漏证明。
- [#45 端口弹窗生命周期](https://github.com/MonsterXia/scrcpy-harmony/pull/45)最终 `45ff5c1` 已获 [OpenAI（GPT-6）独立审查](https://github.com/MonsterXia/scrcpy-harmony/pull/45#pullrequestreview-5628971569)，[五项必需 CI](https://github.com/MonsterXia/scrcpy-harmony/pull/45/checks)通过后合并为 `b918e2b`。独立专项 19/19；隐藏不读、读取失败清空与迟到结果隔离得到真实组件验证，不改变端口写入语义。
- [#46 枚举参数有限读取](https://github.com/MonsterXia/scrcpy-harmony/pull/46)最终 `55f6679` 已获 [OpenAI（GPT-6）独立审查](https://github.com/MonsterXia/scrcpy-harmony/pull/46#pullrequestreview-5629063710)，[五项必需 CI](https://github.com/MonsterXia/scrcpy-harmony/pull/46/checks)通过后合并为 `e0c95ba`。独立相关回归 54/54、有限传输 42/42，无共享子模块快照 54/54；单条参数命令实际约 10013ms 截止并关闭连接，组合全量 393/393、lint 和构建通过。host listTargets/初始化仍无截止，不能声称整体枚举已限时。
- 合入上述两项后，生产源码等同 `e0c95ba` 的检出 `5e1b8ca` 重新构建并复测真实概览 IPC/UI：7 次成功、1522–1808ms，内存/屏幕四个受控故障均恢复；单独归档于上述报告。这轮未重复物理拔插与 10 分钟空闲，不能把旧基线证据自动外推到新提交。并行作者和独立审查均未操作手机。
- 下一步：优先定位物理重连前两轮的失败分类和累积等待；继续收集原复现时长及面板负载/监听释放证据。M2-2/M2-5 保持进行中，无线连接及授权失败待验收，M1-2/M1-3 仍受 bilibili HAP 缺失和图标权限边界限制。新增记录无设备标识、原始日志或内部应用信息，本轮不发布版本。

### M2-2 / M2-3 主进程关窗与捕获监听审计

- 2026-10-23 / Codex；基线 `4f514989`，独立分支 `codex/capture-close-lifecycle`。核对 renderer 销毁与真实窗口生命周期的既有边界，见[专项报告](docs/maintenance/M2-3-main-capture-close.md)。没有启动 Electron/HDC、连接设备或读取应用清单；所有传输和帧均为合成样本。
- 最小修复：直接 destroy 绕过 close 时，模块级窗口引用原先不清空，重开会访问已销毁窗口。把引用清理及主窗恢复移到 closed，保留原 close 销毁行为。回归先为 2 通过/3 失败，修复后 5/5；布局组合 8/8，全量 398/398、lint 和 build:main 通过。事件来自替身，不替代实际 Electron 验收。
- 捕获审计仍发现缺口：完成捕获关窗、迟到 start 回复和 stop 拒绝后均残留 1 个真实 UiDriver 监听；关窗未发 stop，重开可接收旧会话的合成帧。成功 stop 对照清零。`node script/audit-capture-close.cjs` 可重复观察；命令成功仅表示探测完成，不表示缺陷已修复。
- 状态 / 下一步：M2-2/M2-3 保持进行中。主进程没有跨 renderer 的 owner/session/顺序协议，不能直接在 close 增加 stop 并声称安全停止；须另行设计旧 owner 与新捕获隔离、迟到启动补偿和停止失败语义。本 PR 仅窗口引用修复、证据和文档，最终独立审查、五项必需 CI 与合并由主对话负责，不自行合并或发布。
- 整合前普通 merge 同步 #48 已合入的 master `ec1ab37`；仅 RUNBOOK 追加位置冲突，保留双方记录。投屏生产改动不变，组合专项 32/32、全量 407/407、lint 通过，合成捕获探针输出不变；最终候选的增量独审和五项 CI 见 [PR #49](https://github.com/MonsterXia/scrcpy-harmony/pull/49)。
- 最终 `d97ef0a` 已获 [OpenAI（GPT-6）独立审查](https://github.com/MonsterXia/scrcpy-harmony/pull/49#pullrequestreview-5629542447)，独立相关 40/40、无共享源码组合 29/29 和额外三项合成验证通过，基线回退再次复现 2 通过/3 失败；[五项 CI](https://github.com/MonsterXia/scrcpy-harmony/pull/49/checks)全绿后合并为 `12f714e`。下一步仍是捕获所有权与停止语义，不将窗口引用修复视为捕获清理完成。

### 2026-10-23 M2-2 概览 renderer 读取生命周期

- 真实 Overview/React/MobX/Luna 组件回归确认同 tick 重入重复请求、卸载/断连后旧失败通知，以及 StrictMode 废弃读取覆盖当前结果；新增 9 项在修复前全部按预期断言失败。仅修改 Overview 的请求会话和失效检查，当前失败继续清空详情、释放 loading 并允许手动重试。App 已有按 target key 重挂载保护；不把组件边界缺陷认定为前两轮物理重连失败的原因。
- 修复后专项 10/10（含既有失败刷新回归，运行时未初始化 src/share），全量 402/402，lint 和 renderer 构建通过；构建保留现有 Vite/Sass、licia eval 和 chunk 警告。[专项报告](docs/maintenance/M2-2-overview-lifecycle.md)记录复现、测试边界和下一步。全程合成数据，无 HDC/手机访问、设备应用清单采集或发布。
- 最终 `94d25c6` 已获 [OpenAI（GPT-6）独立审查](https://github.com/MonsterXia/scrcpy-harmony/pull/48#pullrequestreview-5629444647)，独立相关 44/44 和额外三项内存验证通过；[五项 CI](https://github.com/MonsterXia/scrcpy-harmony/pull/48/checks)全绿后合并为 `ec1ab37`。M2-2 继续进行中，原复现时长空闲、负载与物理失败根因仍待验证。

### 2026-10-23 物理重连诊断后续

- 主对话在 `4f51498` 使用新增的命令时序和固定响应分类完成一次人工拔插；自动恢复、断开后旧请求 10ms 拒绝、四次完整读取 2041/1424/1643/1650ms 均通过。观察 60012ms 后 IPC/UI 刷新正常。81 条 shell 记录均关闭，无部分帧、超限、记录丢弃或越界请求。实际就绪探针捕获一次目标未就绪，1016ms 后的下一次探针成功，后续五条概览命令完成。
- 用户补充接回时在手机 USB 模式弹窗选择“传输文件”，之后观察到应用检测设备，并确认前两轮失败时也一样；人工等待不应算作概览阻塞。没有精确选择时间；相同操作存在于成功和失败轮次，不能单凭此解释结果差异或作为设备通用前提。排查继续聚焦设备识别后的命令与页面时序，详见[诊断、脚本版本与原始脱敏 JSON](docs/maintenance/M2-2-reconnect-diagnostics.md)。
- 独立审查发现并修正诊断自身的两项问题：响应超限改为只停分类、继续透传；echo 的裸 `E000004` 分类与生产 ready 判定一致。分类与 framing 17/17，无原始响应或设备标识。实测仍对应保存的早期诊断脚本，最终修正仅无设备验证，不回填旧数据。
- 前两轮错误类别/阶段耗时未保存，不能事后确诊；此次未复现，M2-2/M2-5 继续进行中。下一次复现先核对人工 USB 模式选择、ready 与具体命令/页面阶段。并行 #48/#49 的修复有各自证据，不认定为物理失败修复；原复现时长、负载、捕获会话归属、无线与授权失败仍待推进。本轮不访问应用列表或 HAP，不发布版本。

### M2-3 捕获会话所有权与关闭释放

- 2026-10-23 / Codex；在用户授权下从 `e52021a` 继续修复前轮关窗审计缺口。主进程可信 sender/mainFrame 绑定随机 session、按设备串行真实 stop/start；帧含 sessionId/generation 直发原 frame。关闭、导航与崩溃立即失效并用公共 on/off 精确退订，迟到 start 在队列内补偿 stop，旧 token 不影响新会话。getUiDriver 同设备初始化合并，未用 driver.stop 冒充捕获清理。
- 四项新增缺陷回归先全部失败，修复后监听/旧帧投递均为 0；继续覆盖 stop 拒绝/不返回、跨 renderer/设备隔离、其他监听保持、非法 sender 和代次。方案、停止结果 stopped/released/obsolete 语义与边界见[实现报告](docs/maintenance/M2-3-capture-ownership.md)。原探针已升级为当前回归；报告不把本地释放当作远端停止。
- 父对话真实 Electron 无设备检查揭示 closed 早于 webContents destroyed，已按真实失败将释放提前到 BrowserWindow close/closed；[脚本、报告和哈希](docs/maintenance/M2-3-capture-electron.md)随本 PR 整合。未连接手机、读取 HAP/应用清单或运行 HDC，所有传输均为合成。
- 状态 / 下一步：仅完成局部无设备逻辑和 Electron 生命周期边界；M2-2/M2-3 保持进行中。无回复时同设备保持等待，不强制放行新捕获；真实手机停止/投屏、原始应用、长期资源趋势仍待验收。最终候选独立审查、五项必需 CI 与合并由父对话负责，本分支不合并或发布。
- 交付见 [PR #53](https://github.com/MonsterXia/scrcpy-harmony/pull/53)。实现候选 `4b62a1e` 已获 [OpenAI（GPT-6）独立审查](https://github.com/MonsterXia/scrcpy-harmony/pull/53#pullrequestreview-5630332932)，无阻塞发现；独立相关 60/60 与额外三项合成交错通过，整合全量 451/451、lint、三个构建及实际 Electron 8/8 均有归档证据。随后仅补本交接链接；最终提交仍须独立增量复审并通过[五项必需 CI](https://github.com/MonsterXia/scrcpy-harmony/pull/53/checks)才可合并，实际合入状态及提交以 PR 页面为准。此子项的实施和无设备验证完成，阶段的真机与长期验收边界不变。

### 2026-10-23 M2-4 WebView 目标元数据展示

- 真实组件及 Luna grid 回归确认带 favicon 的 title/faviconUrl 经 HTML 拼接解析，标题标签/实体改变显示且图标引号可产生额外属性。基线新增专项 1 通过/5 失败；只将 Webview 的该展示路径改为 DOM 元素、src 属性和文本节点分别构建，保留原图标 URL 语义，不扩展到浏览器 URL 安全策略。[专项报告](docs/maintenance/M2-4-webview-metadata.md)记录证据和边界。
- 修复后新增 6/6，生命周期组合 23/23，禁止共享源码读取时 23/23，全量 430/430、lint、renderer 构建通过；保留现有构建警告。全程合成标题/URL，无脚本执行、外部图片加载、设备/HAP 或真实应用信息访问。
- 下一步：最终提交独立 OpenAI（GPT-6）审查及五项必需 CI 后由主对话决定合并；M2-4 仍进行中，真实 WebView/Chrome 对照、断连恢复和 DevTools 加载未验收，不发布版本。
- [PR #51](https://github.com/MonsterXia/scrcpy-harmony/pull/51) 初始候选 `61026be` 已获 [OpenAI（GPT-6）独立审查](https://github.com/MonsterXia/scrcpy-harmony/pull/51#pullrequestreview-5629990151)，但早期 Ubuntu CI 被既有响应追踪 GC 测试阻塞，不能将本地通过写成首轮 CI 成功。[#52](https://github.com/MonsterXia/scrcpy-harmony/pull/52) 最终 `547147e` 已获 [OpenAI（GPT-6）独立审查](https://github.com/MonsterXia/scrcpy-harmony/pull/52#pullrequestreview-5630067210)，[五项 CI](https://github.com/MonsterXia/scrcpy-harmony/pull/52/checks)通过后合并为 `b755306eb4e388053a0eab2f8ee7321b316793dd`；本分支普通 merge 同步该修复，保留双方 RUNBOOK 记录，WebView 生产改动和专项测试不变。组合专项 41/41、全量 431/431、lint 通过；最终 head 的增量独审和五项 CI 待确认。

### 2026-10-23 响应追踪 GC 回归稳定性

- 基线 `e52021a`；[#51 的 Ubuntu Node 22.23.3 测试日志](https://github.com/MonsterXia/scrcpy-harmony/actions/runs/39972289079/job/120477822545)显示：响应追踪测试在 `disable()` 后单次 GC 的 `arrayBuffers < baseline + 1MiB` 断言失败。Windows Node 22.21.1 原测试 17/17 通过，未在本机复现该偶发失败。进程级 backing-store 计数不能独自证明解析器仍保留引用，没有证据要求修改生产模块。
- 仅调整测试：隔离子进程临时观察实际 16MiB 分配后立即恢复分配函数，分别记录 Buffer 与底层 ArrayBuffer 的 WeakRef；最多 20 轮事件循环/GC 检查两者可回收，跨轮次释放 `deref()` 的临时保活。停用后的 8 个 8MiB 输入亦验证对象和 backing storage 可回收，解析器仍保持存活。取消瞬时全局计数断言，没有扩大允许保留的数据量或删除释放覆盖。
- `node --test test/hdc-response-trace.test.cjs test/hdc-response-summary.test.cjs`：18/18；独立重复 30 轮全部通过（540 项测试）。故障注入分别强持有 partial Buffer、其 backing ArrayBuffer、后续输入 Buffer；三个子进程均在相应 20 轮回收断言以 exit 1 失败，30 轮共 90 次负对照均被捕获。`git diff --check` 通过；全程合成数据、Node 内置依赖，无设备/HDC/HAP 访问。
- 下一步：父对话补已有依赖环境的组合全量验证、独立审查和 Ubuntu CI。当前只证明对象引用可释放，不声称进程 RSS 立即下降、真机长期无泄漏或 M2-2/M2-5 完成；本分支不合并或发布。

### 2026-10-23 捕获修复整合与并行任务合入证据

- 捕获实现分支普通 merge `913cd7ff1996ca10dda740fca434a3e0416ae19f`，只在 RUNBOOK 追加位置冲突并完整保留双方记录；整合父对话真实 Electron 验收脚本。最终组合全量 **451/451**，禁止共享源码读取的捕获专项 **60/60**，lint 及 main/preload/renderer 构建通过；当前本地释放探针各监听/旧帧计数均 0。格式化后的生产源码在实际 Electron 45.0.0 八项检查全部通过，已更新脱敏 JSON 的实际源文件哈希。只验证无设备与 Electron 生命周期，不外推手机捕获停止，M2-2/M2-3 保持进行中。
- [#52 GC 回归稳定性](https://github.com/MonsterXia/scrcpy-harmony/pull/52)最终候选 `547147eff0466dd7cfc8c375fd1bc9ae09e4e417` 已获 [OpenAI（GPT-6）独立审查](https://github.com/MonsterXia/scrcpy-harmony/pull/52#pullrequestreview-5630067210)，[五项必需 CI](https://github.com/MonsterXia/scrcpy-harmony/pull/52/checks)成功后由主对话合并为 `b755306eb4e388053a0eab2f8ee7321b316793dd`。仅测试和记录变更，不证明 RSS 或真机长期无泄漏。
- [#51 WebView 元数据展示](https://github.com/MonsterXia/scrcpy-harmony/pull/51)同步 #52 后的最终 `9a1d726` 已获 [OpenAI（GPT-6）增量独立审查](https://github.com/MonsterXia/scrcpy-harmony/pull/51#pullrequestreview-5630129811)，[五项必需 CI](https://github.com/MonsterXia/scrcpy-harmony/pull/51/checks)全部成功，主对话合并为 `913cd7ff1996ca10dda740fca434a3e0416ae19f`。早期 CI 失败仍保留在原条目；M2-4 真机 WebView/Chrome 对照与断连恢复继续待验收。
- 捕获修复本身的最终独立审查与五项 CI 待 PR 核验，不沿用 #51/#52 的检查替代；本分支不自行合并或发布，未操作手机/HAP/应用清单。

### 2026-10-24 投屏帧率定位与无 Java 视频接入

- 用户反馈卡顿并明确选择 TypeScript/Node.js 复用现有运行时；分支 `codex/screencast-native-video`，基线 `1f0de37`。真机 JPEG 15 秒采样约 9.47–9.87 FPS，降低分辨率也未明显突破；独立发现并修复 UiDriver 合并缓冲区消费错误及 renderer 忙碌时丢弃最后一帧的问题，但这两处不能解释该轮持续约 10 FPS 的源端瓶颈。
- 增加 Node HTTP/2 + protobuf 有限解析的 H.264 通信和 Chromium WebCodecs 解码，复用原会话所有权、Canvas 与触控坐标。当前使用手机预先存在的兼容原生库，复制到随机会话名称启动，只清理自己的进程/转发/副本；无 Java/JAR/JRE，也未引入新的桌面依赖。资源缺失、运行/解码失败或只有配置没有可绘制帧时回退 JPEG。设计、证据与部署限制见[专项记录](docs/maintenance/screencast-video-design.md)。
- 最终真机使用生产 CaptureUiDriver/ScreencastClient：15013 ms 内输入/绘制均 516 帧，均为 **34.37 FPS**，无错误；缩放重启、新客户端重开和停止清理成功。约为早先 JPEG 的 3.5 倍，不能声称锁定 60 FPS或相同内容逐帧 A/B。只归档[统计 JSON](docs/maintenance/screencast-native-video.json)，不保存屏幕或设备标识。结束时本会话原生进程 0、fport 列表为空，手机原始库 MD5 保持不变。
- 新鲜上下文独立审查后修复三处重要异常边界：映射已消失仍阻塞清理、配置流没有首帧而反复启动、探针删除复用映射；补强探针明确验收原生流和缩放后的新帧。应用测试 **488/488**，lint 与 main/preload/renderer 构建通过，真实 Electron 合成生命周期 **8/8**。完整类型检查仍有既有依赖/CSS/Blob 声明错误，Vite 成功不等于类型检查通过；未运行五项远端 CI 或安装包验收。
- 状态/下一步：当前设备的流畅度改进已实测；M2-2/M2-3 的整体长期与重连验收保持进行中。兼容库的可追溯分发/干净设备安装、物理旋转和拔插、长期 CPU/内存/延迟以及跨平台包仍待验证。没有自动覆盖或下载手机库，其他设备缺少兼容库时保持 JPEG。源码和开发构建已更新；本轮不提交、推送、合并或发布版本。

### 2026-10-24 无 Java 原生库自动部署

- 用户要求继续支持没有预装库的手机。固定 HOScrcpy 官方 SDK 1.0.18-beta 归档和六个 ARM64 原生候选库的大小/SHA-256，Node 仅解压指定资源，构建只带 `.so` 与来源/许可文件，不带 JAR/JRE、不执行 Java。来源、流程与限制见[自动部署记录](docs/maintenance/native-video-deployment.md)。
- 正式应用检查 ABI/UITest 和本地资源，上传到独占会话名称并核验手机端哈希；候选失败确认清理后再尝试下一项。成功候选优先复用，停止后删除副本，不覆盖预装库。HDC 错误或进程/文件清理未知时保留 lease，不错误放行。全部不兼容时保留 JPEG 回退。
- 真机临时移走预装库后，自动选中 6.6-20260418 候选并得到 H.264：15004 ms 输入 34.19 FPS、绘制 **34.26 FPS**，无错误，缩放、重开、停止清理和原库恢复校验通过；见[脱敏统计](docs/maintenance/screencast-native-deployment.json)。此前含空格的资源路径亦通过。本测试不是恢复出厂，不等同于所有固件兼容。
- 新鲜独立审查的 HDC 错误误判、探针强制超时丢失恢复、残留 JAR 打包三项均修复并补先失败后通过的回归。应用 **501/501**，Licia 两模式各 **606 passing / 4 pending**，lint、完整 build、真实 Electron 合成生命周期 **8/8** 通过。资源在线下载和 dist 白名单核验通过；未运行远端 CI、安装包安装或 macOS 验收。
- 状态：本轮自动部署与当前设备验收完成，源码和开发构建已更新。下一步扩展固件矩阵，验证物理旋转/拔插、长期 CPU/内存/延迟与跨平台安装包；M2-2/M2-3 长期事项继续进行中。此前仅预装库可用的限制已解除，不将旧阶段描述当作当前行为。未提交、推送或发布版本。

### 2026-10-24 投屏默认窗口比例适配

- 用户反馈默认窗口黑边、需手动调整。根因是主进程固定/恢复窗口宽高，没有跟随实际视频比例；renderer 仅居中缩小 Canvas。新增首帧/比例变化的窗口适配 IPC，测量标题栏与工具栏占用，按当前窗口面积和显示器工作区计算尺寸；相同比例后续帧不反复调窗，保留最大化/全屏状态，低分辨率画面可按比例放大。
- 主进程三个回归与 HTML 全屏保护均先失败后通过；全量应用 **507/507**、lint、main/preload/renderer 构建通过，真实 Electron 合成生命周期 **8/8**。Windows 真机从 500×640 自动调整为 **803×422**，视频 803×360.875、容器 803×361，水平留白 0、垂直舍入差 0.125 像素；详见[验收与剩余边界](docs/maintenance/screencast-window-fit.md)。应用和投屏已为用户重新打开。
- 验收中旧 UITest stopCaptureScreen 回复挂起，使用驱动 stop 与应用 relaunch 后恢复；没有声称修复该独立连接问题。当前布局修复完成，物理旋转、多 DPI/跨显示器、macOS 与旧连接停止可靠性仍待验证。M2-2/M2-3 长期事项保持进行中，未提交或发布。

### 2026-10-24 首帧停止等待与控制连接恢复

- 用户要求修复前轮首帧挂起。运行态与源码确认：native 启动前发出 JPEG stop，普通 RPC 默认无截止，TCP end/error/close 和主动 end 均不拒绝等待者，因而阻塞设备队列。没有当时设备端日志，不声称已确定 SDK 丢失回复的内部原因。
- 配有 nativeVideo 且未尝试 JPEG 时跳过无关 stop，改用只读 getDisplaySize 显式准备控制服务；JPEG 尝试/停止未知继续保留状态。RPC 默认 10 秒、stop 回复 3 秒、TCP 连接 3 秒截止；断线/超时统一销毁旧连接、拒绝等待、清理计时器，下次重建握手。递增请求 ID 避免同一时刻相同命令覆盖；不自动重发结果未知的输入，不把超时视作设备已停。
- 定向 TCP 失败回归先失败后通过，真实静默 stop 约 3 秒结束，第二次重新握手成功；最终应用 **517/517**，Licia 两模式各 **606 passing / 4 pending**，lint、main 构建和真实 Electron 生命周期 **8/8** 通过。第一版省略 stop 后遗漏初始化、真机回退 JPEG 的失败记录保留；补准备后首次 **11.007 秒**、重开 **2.388/2.488 秒**均为 H.264，缩放重启约 **2.9/3.0 秒**成功。见[完整记录与脱敏统计](docs/maintenance/screencast-first-frame-recovery.md)。
- 状态：已修复本轮确认的停止无限等待和原生冷启动依赖，开发构建更新，应用/投屏保持打开并恢复原分辨率比例。首次初始化/兼容库探测仍较慢；HDC 准备总截止、物理拔插、跨平台与长期可靠性继续待验收。M2-2/M2-3 其余事项保持进行中，未提交或发布。

### 2026-10-24 初始化与兼容库探测提速

- 真机分段定位：10.933 秒链路中，控制准备 3.335 秒（含固定等待 2 秒），不兼容候选的无效轮询/清理约 4.234 秒。移除固定 sleep，自己的新 daemon 采用有限握手就绪重试；初始控制服务先验证并复用，失败才重建一次。退出候选连续确认后快速跳过；成功库提示按设备/ABI/UITest/固件/资源清单持久化，仍执行完整性校验与失败回退，无 Java。
- 最终应用 525/525，Licia 两模式各 606 passing / 4 pending，lint、main 构建和真实 Electron 生命周期 8/8 通过。完全重建且无兼容缓存的真机链路 5.591 秒；实际应用重启后可见首帧 2.334 秒、同进程重开 2.042 秒，均 H.264；最终 5 秒绘制约 38.98 FPS。版本查询与控制初始化并发试验曾导致误判，已撤回并保留失败证据。
- 状态：当前设备启动优化和开发构建验收完成，应用/投屏保持开启。新设备/新固件首次适配仍有探测成本，不能称所有场景秒开；首次安装控制 SDK、固件矩阵、物理拔插及长期可靠性待验证，M2-2/M2-3 其余事项保持进行中。详见[分段记录与真实应用验收](docs/maintenance/screencast-start-latency.md)。未提交、推送或发布。

### 2026-10-24 无缓存投屏后台准备

- 对当前选中且在线设备预先准备控制服务、探测并加载原生库；后台不请求视频帧。准备与前台捕获共用设备队列，点击途中复用待完成任务，成功后转移所有权。待用服务最多保留 60 秒，切换/断连/过期清理，不循环预热；接管前核对本会话进程，防止使用过期转发误连其他 socket 所有者。无新 renderer IPC，无 Java。
- 退出及应用重启等待准备和活动 capture 清理；共享 relaunch 改走 app.quit，主窗口真退出不再只隐藏。测试覆盖迟到准备、清理失败阻塞、接管后过期不误停、断连、退出等待和过期进程检查。
- 最终应用 538/538、lint、main 构建、真实 Electron 生命周期 8/8 通过；Licia 两模式本轮各 606 passing / 4 pending。真机强制重建且无缓存：后台 5.353 秒、接管至编码包 361 ms；最终实际应用无缓存预热后点击至可见画面 603 ms，H.264 约 38.59 FPS。60 秒过期后资源无残留，重开 2.048 秒；活动投屏中重启确认旧资源清理。见[完整记录与不同计时口径](docs/maintenance/screencast-preparation.md)。
- 状态：当前设备快开与资源生命周期验收完成，应用/投屏已打开；并非所有首次冷工作只需 0.6 秒。刚连接立即点击仍等剩余准备，其他固件、首次控制 SDK 安装、物理拔插、长期功耗及 HDC 准备总截止待验证。M2-2/M2-3 其他事项继续，未提交或发布。

### 2026-10-24 投屏工具栏默认隐藏

- 常驻工具栏改为右上角「⋯」按需展开，浮层不占画面高度、不引起窗口反复适配，窄窗口自动换行；保留原功能和异步文本输入保护。用户指出首版透明背景难辨，补充有底色的毛玻璃、清晰图标、边框和阴影。
- 定向测试 24/24、lint 与 renderer 构建通过；实际 Electron 验证 H.264、展开/收起画面矩形不变和 320px 窄窗口功能可见，开发构建更新。见[工具栏记录](docs/maintenance/screencast-toolbar.md)。当前 Windows 已验证；macOS、多 DPI 与 M2 长期事项仍待验证，未提交或发布。

- 同日工具栏视觉跟进：按用户进一步澄清，把整条面板作为统一毛玻璃表面，底色降低到浅色 64% / 深色 68%，模糊提高至 24px，内部工具栏透明、图标保持清晰。本轮 SCSS renderer 构建与实际 Electron 样式/截图检查通过，仍为 H.264；见上述工具栏记录补充，其他平台待验收。

### 2026-10-24 投屏工具栏延时收起

- 鼠标离开工具区 2 秒自动收起，返回取消；输入等待、选择框编辑、键盘操作保持展开，普通鼠标焦点不阻止收起，卸载清理计时器。
- 定向测试 28/28、lint、renderer 构建通过，实际 Electron H.264 验证收起不改变画面几何；移回取消经 DOM 事件和带事件追踪的原生输入复核通过。首轮原生输入未取消的差异保留在[记录](docs/maintenance/screencast-toolbar.md)，不外推为全平台验收。开发构建已打开，未提交或发布。

### 2026-10-24 投屏展开入口自动隐藏

- 面板收起后，右上角入口空闲 2 秒也隐藏，鼠标到右上角 48×48 区域时显示；保留键盘焦点入口。隐藏状态不接收指针，不用透明层遮住手机画面。
- 定向测试 30/30、lint、renderer 构建通过；实际 Electron 原生鼠标序列验证隐藏、角落唤起/停留、点击展开、两阶段收起与 Canvas 命中恢复。详见[交互记录](docs/maintenance/screencast-toolbar.md)。开发构建已打开，其他平台待验收，未提交或发布。

### 2026-10-24 投屏工具栏淡入淡出

- 工具栏和入口增加 160ms 淡入淡出；收起时立即禁用输入，面板完成淡出后隐藏；快速切换平滑反向，尊重减少动态效果设置。
- 定向测试 30/30、lint、renderer 构建通过；实际 Electron 采到两者淡入/淡出中间透明度，反向切换、inert、隐藏穿透和减少动态效果均验证。开发构建已打开；首帧探针超时后 Canvas 随后出现，本轮不作启动性能结论。详见[交互记录](docs/maintenance/screencast-toolbar.md)。未提交或发布。

### 2026-10-24 视频帧率提升与意外 JPEG 降级

- 原应用约 34 FPS，接收与绘制匹配且无解码积压；原生帧率请求从 60 调至 120，同分辨率实际应用 15 秒接收/绘制均 **60.12 FPS**，无流错误/解码重启。请求目标不代表实际 120 FPS，无 Java 或分辨率降低。
- 独立探针与用户打开应用时间重叠，实际出现 JPEG 约 10 FPS；最可能是固定视频 socket 争用，但旧日志丢失底层原因，不能声称已追溯确认。停止独立探针，后续只通过实际应用验证。修正一次流中断立即永久 JPEG 的逻辑：每客户端先重连一次 H.264，再次失败或真正解码不支持仍回退，并补原因日志。
- 定向回归 **80/80**、lint、main/renderer 构建和实际 Electron 合成生命周期 **8/8** 通过。实际应用中断自己的视频 TCP 连接后 **2695 ms** 恢复 H.264、generation 递增、JPEG 0；采样钩子/临时调试器已清理，更新的应用保持投屏。见[完整证据及失败记录](docs/maintenance/screencast-fps-tuning.md)。
- 当前设备帧率和一次中断恢复已验收；本轮未重跑全量/远端 CI，不代表物理拔插、长期功耗或所有固件通过。下一步继续这些边界验收，M2 长期事项仍进行中。未提交、推送或发布。

### 2026-10-24 工具栏入口移至标题栏

- 按用户截图将入口移到左上角标题栏，展开面板左对齐；保留毛玻璃、自动隐藏与过渡。入口 portal 脱离视频裁剪，唤起区域仅在标题栏内，不遮手机内容，保留其余拖动区。
- 定向 30/30、lint、renderer 构建通过；实际 Electron H.264 验证原生鼠标唤起/展开/两阶段隐藏、Canvas 几何不变及 320px 窄窗口。详见[工具栏记录](docs/maintenance/screencast-toolbar.md)。应用已更新并打开，调试器关闭。macOS、多 DPI 与系统级拖窗待验收，M2 长期事项未改变，未提交或发布。

### 2026-10-24 分辨率选择框样式与说明

- 投屏选择框使用可样式化原生 picker，与毛玻璃面板统一；小数显示改为百分比，增加原尺寸标注与宽高比例/H.264 档位取整说明，保持实际值和捕获算法。
- 定向30/30、lint、renderer构建通过；实际Electron检查深浅主题截图、展开时暂停收起，鼠标选择50%→1206×542、100%→2412×1084。已恢复100%并保持投屏，详见[工具栏记录](docs/maintenance/screencast-toolbar.md)。其他平台未验收，无提交或发布。

- 后续按用户要求只保留「原画 / 流畅」，对应1/0.5。加载旧比例时按原H.264档位映射，非法值默认原画；同档位不重启，实际切换只存规范值。新增配置兼容回归后定向33/33、lint、renderer构建通过，实际应用鼠标切换得到2412×1084/1206×542，最终保持原画H.264。记录同上；未重测FPS或其他平台，未提交或发布。

### 2026-10-24 投屏实时状态与控件对齐

- 展开工具栏显示实际H.264/JPEG和Canvas绘制FPS，每秒按实际间隔更新；首帧等待、generation重置、零帧及收起/卸载均处理，不添加捕获或IPC。状态与画质成组换行。
- 定向63/63、lint、renderer构建通过。真机H.264显示约60 FPS与独立绘制统计60.31 FPS一致，后续内容变为约30 FPS时如实更新；JPEG显示经无设备生产客户端回归，未强制真机降级。原生鼠标稳定窗口序列验证2秒/4秒隐藏及停采样，320px布局可用，保留早期resize合成序列差异。详见[工具栏记录](docs/maintenance/screencast-toolbar.md)。
- 按用户追加反馈修复Luna/Chromium双箭头叠加，统一28px高度与垂直中心；最终实际截图和几何核对一致。开发构建已打开；其他平台、长期性能与M2事项继续待验收，无提交或发布。

### 2026-10-25 投屏键盘与电脑到手机粘贴

- 交付进入 [PR #58](https://github.com/MonsterXia/scrcpy-harmony/pull/58)，实现提交 `04b9c74`。新上下文独立审查完整差异及依赖、定向 **104/104** 通过，未发现合入阻断问题。用户已授权五项必需 CI 全部通过后合入；最终提交 CI/合入证据以 PR 为准，下面“未提交”均为历史阶段。下一步跨平台/人工 IME 与签名助手事项不变。

- 用户要求独立审查后修复四项确认问题：剪贴板等待卡住输入队列、会话关闭/换代漏抬手、取消右键菜单后失焦、原生编辑菜单全选/删除未转发。应用 **578/578**、Licia 两模式各 **606 passing / 4 pending**、lint、三部分构建和实际 Electron 生命周期 **8/8** 通过；最后菜单类型调整后定向 **26/26** 再通过。完整类型检查仍被其他文件既有诊断阻挡，未标为通过。范围、真机证据及下一步见[独立审查记录](docs/maintenance/screencast-input-review.md)。

- 用户进一步要求删除工具栏 T：已移除按钮、弹窗状态及闲置 `inputText` IPC/桥接/类型；文本统一走键盘和融合粘贴。相关 **25/25**、lint、三部分构建、实际 Electron 生命周期 **8/8** 通过，真实应用确认无 T 且新键盘入口保留，已重开投屏。同步删除已移除弹窗专属测试，未重跑全量或重新操作剪贴板；见[工具栏记录](docs/maintenance/screencast-toolbar.md)。

- 后续按用户要求融合常规快捷键：Ctrl+C/X 成功后 Ctrl+V 使用手机剪贴板，电脑剪贴板文本变化后切换电脑来源；右键提供复制/剪切/自动粘贴和明确的电脑/手机粘贴入口。新增 6 项回归，最终应用 **585/585**、Licia 两模式各 **606 passing / 4 pending**、lint 和 renderer 构建通过；当前 Windows 真机验证常规复制/剪切粘贴、电脑文本切换、空电脑剪贴板及菜单来源回调，本次测试电脑剪贴板恢复成功。见[融合验证统计](docs/maintenance/screencast-input-fusion-verification.json)。实体手机直接复制和电脑重复复制相同文本仍需菜单手动指定，不等于实现手机到电脑同步；跨平台待验收。

- 后续用户明确授权清理 `dist/input-research` 临时文件、保留验证记录；路径/链接检查和 10 份 JSON/日志哈希核验完成，但删除命令仍被自动审批拒绝（仅返回 `blocked by policy`），清理未完成。实验文件约 393 MB 保留原处；记录与校验清单位置见下方验收文档。

- 点击手机输入框后直接打字，支持 IME 提交、方向/删除/选区快捷键、Ctrl+V 电脑纯文本粘贴；Ctrl+C/X 在手机内复制/剪切，Ctrl+Shift+V 粘贴手机剪贴板。全屏包含输入 textarea 并按容器适配 Canvas。会话所有权、取消、有限队列、10 秒截止及安全编码覆盖键盘和触摸顺序，输入正文不写参数日志。
- 最终应用 **579/579**，Licia 两模式各 **606 passing / 4 pending**，lint、main/preload/renderer 构建及实际 Electron 合成生命周期 **8/8** 通过。当前 Windows 真机验证选区替换、退格/Home/Delete、中文/表情/特殊符号粘贴、手机复制剪切与粘贴、全屏逐字符输入；已清空测试搜索文本，开发应用保持打开。详见[键盘与剪贴板记录](docs/maintenance/screencast-input.md)。
- 手机到电脑复制的原生助手被设备签名检查拒绝；用户确认无签名环境并明确暂缓，此项未完成、无辅助程序随包。下一步为已签名助手、macOS/其他固件、真实中文候选窗、多行与长文本验收。早期验收脚本未能恢复原电脑剪贴板，已说明并保留记录；生产粘贴不调用该测试 API。M2 长期事项未改变，未提交、推送或发布。

### 2026-10-24 Sourcery PR 字符上限提示清理

- 用户授权将 `Sorry @MonsterXia, your pull request is larger than the review limit of 150,000 diff characters` 也加入原超额度 Action；实际模板取自 PR #56 评论 `6386033835`。
- 在原 `sourcery-quota-comments.yml` 的整段正文白名单中增加第二种模板，数字上限可变；共用原作者/PR 校验、删除前重新读取与手动单 ID 入口，没有新工作流或定时任务。正常审查、带附加意见的混合正文及未知模板保留。
- 新增回归测试先在旧规则得到 4 项失败，再扩展规则后专项 55/55 通过；覆盖 created/edited、手动补清、不同上限、人类/其他 Bot/不同账号、混合正文及过期事件。`git diff --check` 通过。
- 下一步：本修复 PR 五项必需 CI 全部通过后合入；用默认分支 Actions 实际补清已有同类提示，核对正常评论正文哈希。最终合并与真实删除证据记录于本修复 PR，未以本地单测替代上线验收。

- 2026-11-17：USB iOS 新窗口默认 ReplayKit 视频，同窗口重连保留手动模式；真机自动视频已验证，1180 pass / 2 skip。后续持续验证长时间播放和拔插矩阵。见 [证据](docs/scrcpy-plus/evidence/ios-usb-wda-2026-11-17/default-video.json)。

- 2026-11-17：Android Studio 占用 USB 时复用本机 ADB；iOS USB 始终在线时恢复 WDA 会话的自动重连已通过真机故障注入。1189 pass / 2 skip，最终专项 56 pass。Runner 原始失效原因与长稳仍待观察，见 [维护记录](docs/maintenance/android-ios-connection-recovery-2026-11-17.md)。

- 2026-11-17：独立审查五项 iOS 生命周期/资源归属问题已修复；设备端 WDA 增加原子会话保护并重新签名部署。应用 1202 pass / 2 skip，Licia 两模式各 606 pass / 4 pending；后续 renderer 状态同步专项 15 pass。真机并发创建隔离通过，长期断线根因与完整故障矩阵待验收。详见[修复记录](docs/maintenance/ios-review-fixes-2026-11-17.md)。

- 2026-11-17：审查修复已整理为 [PR #94](https://github.com/MonsterXia/scrcpy-plus/pull/94)，同步最新 master 后保留 dev.2、四项必需 CI 和双 WDA 补丁。最终代码独立审查无剩余 P0–P2，应用 1211 pass / 2 skip，三部分构建及 WDA 未签名编译、双语 Electron 模拟验收通过；按用户授权待远端 CI/门禁通过后合入，结果以 PR 为准，长期设备矩阵继续待验收。

### 2026-11-30 Sourcery 额度提示链接变体

- Sourcery 在升级链接中新增 `placement=comment`，导致已触发的 [清理运行](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46435526084) 跳过通知。完整模板现接受原链接和带该参数的链接，继续核验机器人身份、PR 归属与删除前的正文。
- 使用同一匹配和复核逻辑通过 GitHub API 删除了 PR #116 至 #140 中的 18 条积压额度提醒。复扫未发现匹配项，95 条其他 Sourcery PR 顶层评论均仍存在。
- 专项测试 59/59 通过，新模板在旧规则下复现了失败。默认分支部署和真实事件回归待验证，合入后以工作流运行及评论不存在为准。

### 2026-12-12 Sourcery 通用超限提示清理

- [PR #339](https://github.com/MonsterXia/scrcpy-plus/pull/339#issuecomment-7649142814) 和 [PR #341](https://github.com/MonsterXia/scrcpy-plus/pull/341#issuecomment-7649133464) 出现月度审查行数耗尽提示。旧规则未识别。现按超限原因与可选的恢复或重试说明分别校验全文，允许额度、计量单位、周期和日期变化。继续复核机器人身份、收件人、PR 归属与删除前的原文，保留夹带审查意见的评论。
- 本地专项 84/84 通过，连同 CI 文档和发行工作流测试共 89/89 通过，actionlint 通过。逐日模拟 2026-12-01 至 2029-12-31，1,127 条纯通知命中，4,508 条反例保留。用 PR #336 至 #341 的 8 条 Sourcery 评论原文模拟新建、编辑和手动入口，均只命中上述两条，保留 6 条审查导读。
- [PR #347](https://github.com/MonsterXia/scrcpy-plus/pull/347) 已合入。2026-12-16 复查 #339、#341，以上两条提示均已不存在，两条审查导读仍在。

### 2026-12-16 Sourcery 免费开源额度与套餐提示

- [PR #375](https://github.com/MonsterXia/scrcpy-plus/pull/375) 的评论 `7757840225` 同时新增免费开源额度描述和套餐选项。[原清理日志](https://github.com/MonsterXia/scrcpy-plus/actions/runs/49708122475/job/153121696726) 确认正文未匹配。两处变化单独出现也会漏删。
- 现按审查超限原因和逐句说明校验，恢复、重试和套餐信息可独立变化。逐项核对计费链接，保留含额外意见的整条评论。触发条件、权限、单 ID 补清入口和删除前复核保持不变，见[开发与验证](.agents/skills/scrcpy-plus-project/references/development.md#sourcery-超额度评论清理)。
- 独立审查发现手动截取查询串会把双问号链接识别为有效。改为解析完整 URL，拒绝片段。专项 124/124 和 actionlint 通过。按新建、编辑和手动入口回放首批 153 条真实评论，三种入口均只命中 #375 的提示，保留 152 条导读。另模拟 1,492 条纯通知和 11,936 条反例，均符合预期。
- [PR #376](https://github.com/MonsterXia/scrcpy-plus/pull/376) 也出现同类提示。合入后由默认分支[清理工作流](https://github.com/MonsterXia/scrcpy-plus/actions/workflows/sourcery-quota-comments.yml)按 ID 补清已核对的提示，复扫确认提示不存在并比对保留评论的正文摘要。实际运行、复扫结果与独立审查证据见该 PR。
