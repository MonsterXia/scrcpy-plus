# 安装版与自动化工具验收

[#506](https://github.com/MonsterXia/scrcpy-plus/issues/506) 需要同一个新版候选在 Windows x64 和 macOS arm64 上分别验收。1.0.5 是升级起点。预检包即使使用相同的版本号，也不能代替更新候选。

## 非发布预检与全新安装

同仓库 `codex/release-*` 准备分支的 [CI](../../.github/workflows/ci.yml) 先构建未签名 WDA，再分别运行 Windows 和 macOS 的非发布封装与安装。只在一次性托管 runner 上安装，Windows 使用临时目录，macOS 从 DMG 复制应用。PR 预检不发布安装包。正式候选还需对应的 Release Build 安装记录。

[安装版启动检查](../../script/smoke-app.mjs) 核对可执行文件、ASAR、版本和空白配置路径。托管检查还按[自动化步骤](../../script/lib/installed-automation.mjs)执行下列操作。

1. 在多端投屏页打开自动化，载入只读文字断言示例，从 JSON 编辑器读取脚本。没有选中设备或运行脚本。
2. 用已安装的 Electron 执行 ASAR 里的 `cli/index.cjs workflow validate`，经标准输入传入脚本。Windows 保留已过滤 Node 和 MinGW 的环境。
3. 在设置中测试内置 MCP，确认连接当前桌面并通过默认工具检查。再使用运行器的 Node 和 npm 将本次构建的独立包离线安装到另一临时目录。要求 CLI 和 stdio MCP 返回相同实例、已启动桌面的 PID 和版本，独立包版本也须匹配。macOS 同时对照已保留 tgz 的 SHA-256。
4. 检查应用正常退出和临时配置清理。Windows 复验覆盖安装、用户和全局卸载。macOS 在 HDC 成功退出后移除临时应用副本。日志记录源提交、安装器与独立客户端 SHA-256、签名检查和清理结果。

Windows 验收在桌面退出后调用安装目录中的 `hdc.exe kill`。文件缺失或返回非零退出码时，检查失败。全新安装和原位升级均要求 NSIS 卸载后整个安装目录已消失。原位升级检查先核对目录，再清理外层临时目录，避免漏报残留的 HDC 或其他资源。

## 从公开的 1.0.5 预检升级

在 [CI](../../.github/workflows/ci.yml) 的手动入口，将 `verify_105_upgrade` 填为预期的公开稳定版和 Beta 渠道版本，以空格分隔。例如，两个渠道最新版本均为 1.0.5 时填写 `1.0.5 1.0.5`。留空跳过此项。与旧版 `verify_dev5_upgrade` 分两次运行，避免改变全新安装的起点。

Windows x64 和 macOS arm64 两个打包作业从同一提交构建。源码仍为 1.0.5 时，[准备脚本](../../script/lib/upgrade-preflight.mjs)只在一次性托管工作区同步修改清单和锁文件中的应用版本，使用 `1.0.6-preflight.0` 编译桌面和独立客户端。已有更高版本时保留其版本号。Windows 使用未签名安装器，macOS 使用临时签名。此检查不上传桌面安装包、创建标签或发布版本。

全新安装、启动和清理成功后，复核安装包摘要，下载[公开的 1.0.5](release-1.0.5.md#公开附件)并按平台核对固定的 SHA-256。随后运行与正式验收共用的原位升级、重启、更新和卸载检查。升级后再用独立客户端连接当前桌面，要求客户端摘要与全新安装时一致。托管日志中的 `Non-publishing upgrade preflight` 列出两版摘要、客户端、检查项和清理结果。升级检查报错时也会记录已执行的阶段和清理状态。预检记录仅适用于这次构建，正式签名或重新封装后需重验。

验证更新窗口的“确定”“取消”和“打开发行页”时，脚本同时核对目标按钮收到一次可信点击、窗口正常关闭以及后续请求或跳转。macOS 有时先销毁窗口，导致 Playwright 收不到点击回执。只有捕获到对应点击且窗口关闭、没有崩溃时，才接受该次关闭。其他点击错误、超时和未点击就关窗均会失败。

## 真实候选的原位升级

使用[安装版更新验收](../../.github/workflows/plus-update-acceptance.yml)选择两次受保护 master 上手动完成的 Release Build。基线取 [1.0.5](https://github.com/MonsterXia/scrcpy-plus/actions/runs/50227384193)，候选版本须更高。两个平台使用同一组运行编号，填写实际公开稳定和 Beta 版本。新版验收保持 `candidate_check_only` 关闭。缺失或过期的制品不能用另一次构建的文件顶替。

[验收脚本](../../script/check-plus-packaged-update.mjs) 对照安装器、提交、SHA-256 和启动回执，摘录原发行作业的签名状态。检查同一临时配置在旧版退出、原位升级、新版启动及重启后的语言、主题、Beta 更新偏好、投屏缩放和置顶。1.0.5 的投屏设置按磁盘内容复核，另外加入一条合成设备别名与收藏记录，检查新版格式的保存和读取。不会由此推断真实手机的投屏、输入或重连结果。

升级到高于 1.0.5 的正式候选时，两端还要验证候选运行中 `macos-release-arm64` 提供的通用 CLI 归档。Windows 会额外取回同次运行的 macOS 制品。脚本按安装报告核对运行、提交、版本和归档 SHA-256，从归档取出两个独立入口与包清单，用 Node 启动 CLI 和 stdio MCP，要求两者返回同一桌面实例、版本与 PID。缺少归档或摘要即失败。预检仍分别使用各平台本次构建的独立包。

保留稳定版、Beta、离线、取消和恢复检查。新版还检查安装位置的自动化示例、CLI 和 MCP，以及本地下载夹具中的失败、重试和发布页交接。候选重启后，Windows 调用对应的 NSIS 当前用户卸载器，macOS 移除复制的应用。确认退出、卸载和临时目录清理后才允许 `report.json` 写入 `passed: true`。

## 无设备验证记录

2026-12-27 基于 `ea87d43c` 的 Windows x64 工作树，Node 22.22.2 的安装自动化、更新、CLI 包、配置隔离、USB 助手安装和发行工作流六个定向测试文件共 38 项通过。切换基线后本地组件的旧声明缺少日志查看器新接口，运行 `npm run build:vendor` 后类型、lint、词条、主进程、预加载和渲染构建均通过。

Electron 45 的独立 Doctor 和两次模拟空设备启动均正常退出，临时配置已移除。使用桌面验证技能的临时包和回环 HDC 边界，英文浅色、中文深色分别载入只读示例，用本地 Electron 和 `dist/cli/index.cjs` 校验，再点击 MCP 测试连接，均显示 9 个工具。独立临时 npm 包中 CLI 与 MCP 返回的实例一致，版本与 PID 均匹配本次桌面。两轮 tgz 的 SHA-256 均为 `305577e32836f0704a23a4b63a3b4e9742fe9173a472113199cf49eb4239df4f`。

12 月的检查仅覆盖本地运行和模拟环境。两平台安装版 ASAR 和从 1.0.5 升级的预检记录见下文。正式签名与真机投屏仍待验证。

## 两平台安装与升级记录（2027-01-02）

在一次性托管环境全新安装临时版本 `1.0.6-preflight.0`，清理后从[公开的 1.0.5](release-1.0.5.md#公开附件)原位升级。三轮都核对了起点安装包的 SHA-256。

- Windows x64 为 `81eb535cbbd592267a71a42d078f90d8e6ea97b77da24f9d010cafc1411d536c`。
- macOS arm64 为 `2692c439317c1e4a82e088e3bec07f5dcb2ae700883fb8d8391d4096b5571aa8`。

下表按构建列出预检版的摘要和安装日志。每个平台内，全新安装和原位升级使用同一份新版安装包与同一份独立客户端。

| 源提交 | 托管环境与日志 | 应用签名 | SHA-256 |
| --- | --- | --- | --- |
| [`a01a4509`](https://github.com/MonsterXia/scrcpy-plus/commit/a01a4509f50b6618fb13f724a1258c498f5ef1d7) | [Windows Server 2025 x64 (10.0.26100)](https://github.com/MonsterXia/scrcpy-plus/actions/runs/53262003152/job/164945232186) | `NotSigned` | 安装包 `6f88f91cb9efcff674df63ee9fc0a6e364a7f49c0d66c76b9469afcb732430d9`<br>CLI/MCP `18a962326a3e46e3fc30896899d20ee022fdd50276349957425da87b2d53ef51` |
| [`a01a4509`](https://github.com/MonsterXia/scrcpy-plus/commit/a01a4509f50b6618fb13f724a1258c498f5ef1d7) | [macOS 15.8.3 arm64](https://github.com/MonsterXia/scrcpy-plus/actions/runs/53262003152/job/164945232185) | `ad-hoc` | 安装包 `1dd4cf794522fe1d9da476df5d061593bc10d37c5069f232c0bb94329d94c3b4`<br>CLI/MCP `c94417bb08fb8bf9cbba1fa89aacbe73af7db9c979d51e6847aeb3ea68725170` |
| [`d5c7cfd3`](https://github.com/MonsterXia/scrcpy-plus/commit/d5c7cfd3c77b854c1c5438b4ded29aeae31c57b6) | [Windows Server 2025 x64 (10.0.26100)](https://github.com/MonsterXia/scrcpy-plus/actions/runs/53268552836/job/164964403222) | `NotSigned` | 安装包 `b8adf95421af97477fd6e9dbca034418d9645d214aec978fa9ba87a19be444e7`<br>CLI/MCP `18a962326a3e46e3fc30896899d20ee022fdd50276349957425da87b2d53ef51` |
| [`d5c7cfd3`](https://github.com/MonsterXia/scrcpy-plus/commit/d5c7cfd3c77b854c1c5438b4ded29aeae31c57b6) | [macOS 15.8.3 arm64](https://github.com/MonsterXia/scrcpy-plus/actions/runs/53268552836/job/164964403273) | `ad-hoc` | 安装包 `5b4916f9cf4e2342d6ba4f8001b600c05fa356818c93fefc66b9390ffe12360c`<br>CLI/MCP `c94417bb08fb8bf9cbba1fa89aacbe73af7db9c979d51e6847aeb3ea68725170` |
| [`1a1b5ff6`](https://github.com/MonsterXia/scrcpy-plus/commit/1a1b5ff6d117dd419e238fcfc292c515149f8898) | [Windows Server 2025 x64 (10.0.26100)](https://github.com/MonsterXia/scrcpy-plus/actions/runs/53277381525/job/164993405897) | `NotSigned` | 安装包 `8a0a6e6fa7dc2b596ce948ed7b04ca9edf084192ee146a3a5c45819a75e86997`<br>CLI/MCP `223fc2b965627b0dd2435dca6896a91244b2a11a91b218e9e3c2f4bb5ad9ae68` |
| [`1a1b5ff6`](https://github.com/MonsterXia/scrcpy-plus/commit/1a1b5ff6d117dd419e238fcfc292c515149f8898) | [macOS 15.8.3 arm64](https://github.com/MonsterXia/scrcpy-plus/actions/runs/53277381525/job/165005492487) | `ad-hoc` | 安装包 `4519c26ef7691ab022c433518662f5ad6e4459fe4dec58b0e4d658c062131111`<br>CLI/MCP `3480251ad84c5bfbfe8c7ae5c148715e8012ac79e8c34792d9df96e4ead4291e` |

在 `1a1b5ff6` 这一轮，GitHub 因 macOS arm64 运行器容量不足取消了前 2 次打包调度（[第 1 次排队](https://github.com/MonsterXia/scrcpy-plus/actions/runs/53277381525/job/164993405918)、[第 2 次排队](https://github.com/MonsterXia/scrcpy-plus/actions/runs/53277381525/job/165000447274)），均未执行构建。表中引用同一次工作流单独重跑成功的 macOS 作业和首次执行的 Windows 作业。两份回执的源提交相同。

两端均在临时工作区运行 Electron 45.0.0。多端投屏页的自动化示例、内置 CLI 校验、内置 MCP 的 9 个工具、独立客户端版本和桌面实例核对均通过。启动时检查英语、深色主题、磁盘中的 50% 缩放与置顶设置及一条模拟设备配置。基线启动时 Beta 更新关闭，升级与重启时为开启。稳定与 Beta 检查、离线、取消及恢复均通过，预检版另验了本地下载失败和重试。

全新安装检查覆盖 Windows 当前用户及所有用户的卸载。升级后复核当前用户卸载。macOS 移除了临时应用副本。两端均核对退出和临时目录清理。Windows 应用及安装器未签名，macOS 使用临时签名。两个平台分别打包独立客户端，摘要不同。三轮均未发布。正式候选仍需在同一批制品上重验，并按上文要求让两端读取同一个通用归档。

## Windows 安装版的三端 USB 记录

[#406](https://github.com/MonsterXia/scrcpy-plus/issues/406) 要逐台记录实际手机行为。上述 Windows 托管环境未接入手机。下表中的未测项无法从安装预检、Android 虚拟设备或历史 macOS 记录推断。

| USB 目标 | 手机系统与接入条件 | 发现与授权 | 投屏首帧与输入 | 拔插与恢复 | 停止与清理 |
| --- | --- | --- | --- | --- | --- |
| Android | 系统未测。需单独记录直连或本机 ADB 服务及 USB 调试授权 | 未测 | 未测 | 未测 | 未测 |
| 鸿蒙 | 系统未测。需记录 HDC 就绪、USB 连接模式与调试授权 | 未测 | 未测 | 未测 | 未测 |
| iPhone | 系统未测。需记录信任、开发者服务和所用 WDA 或广播路径 | 未测 | 未测 | 未测 | 未测 |

三台并行时单台拔线的影响也未测。取得授权后的核对方法如下。

1. 对照最终安装器 SHA-256、源提交、应用版本、签名状态和 Windows x64 系统版本。按[三端测试指南](../../test/device-regression/README.md)准备相同版本的检出、独立测试配置和 SP Check。将本地配置的 `app` 指向实际安装的可执行文件，`profile` 指向专用绝对路径。仅选择获准测试的设备。实机预检会访问设备，与 `--plan` 不同。
2. 分别记录设备系统、USB 来源、授权结果、首个可操作画面以及测试应用实际收到的点击计数或文字。脚本使用外部 WDA，按版本、配置路径和进程核对桌面与 CLI、MCP 连接。常规回归使用检出构建的客户端，内置客户端的安装检查另记。
3. 分开测试用户打开的投屏与自动化会话。记录断线时是否保留原窗口、恢复首帧或需要手动重开。核实旧输入没有重放，旧租约已结束。[Android 原位置恢复](../scrcpy-plus/android-usb-reconnect.md)有身份与首帧要求。`--replug` 只覆盖鸿蒙 HDC 场景。三台并行时，另记断开一台后其余两台各自的画面与实际输入结果。
4. 对照测试前后的会话、租约、端口、进程、应用清单和临时文件。逐格填入通过、失败或未测、原因和脱敏证据。保留失败及复测结果，省略设备标识、配对材料、用户路径和输入原文。

## 复验范围

归档两个平台的源提交、运行链接、安装器和客户端摘要、签名状态、启动及清理记录和 `plus-update-*` 报告。重新构建、重新签名或替换附件后，按新制品重跑全新安装、内置与独立客户端验证、升级、重启、更新取消和重试、卸载与清理。旧报告仅适用于原摘要。
