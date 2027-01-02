# 开发、构建与验证

路径相对仓库根目录。命令依据 `package.json`、`vite*.ts`、`script/*.mjs` 与 `.github/workflows/`；运行前以这些文件的当前内容为准。

## README 语言约定

仓库默认入口 `README.md` 为英文，`README_ZH.md` 为简体中文，两份文件顶部互相链接。修改功能说明、安装要求、命令或发行限制时同步更新两种语言，保持徽章、下载入口与命令一致。英文操作说明保留必要的中文界面标签，便于对应当前 UI；其余用户、构建和维护文档暂以中文为主。

## 先检查环境

修改用户可见文案或 UI 时，同时遵循[国际化流程](internationalization.md)。`npm run check:i18n` 检查中英文词典、占位符、引用和常见硬编码；已接入 lint 和应用测试。语言选择/第三方弹窗/启动顺序回归在 `test/i18n.test.cjs`，检查器回归在 `test/i18n-check.test.cjs`；静态通过不能代替双语布局验收。

```powershell
git status --short
node --version
npm --version
Test-Path node_modules
Test-Path resources/hdc
Test-Path resources/uitestkit_sdk
```

`src/share` 来源见 `vendor/manifest.json`。界面图标维护在 `src/renderer/icon`，生成器只依赖 Node。只有检出 v1.0.3 或更早 tag 才需要按该版本指南初始化子模块。

源码工具链支持 Node 22.22.2 或更新的 22.x、24.15.0 或更新的 24.x，以及 26 及以上版本。CI 使用 Node 22。`package-lock.json` 随仓库跟踪，日常安装使用 `npm ci`，postinstall 自动编译本地 HDC 客户端、工具库和 UI 组件。更改依赖时使用 `npm install` 并同时提交锁文件。Electron 固定为 45.0.0，标题栏依赖使用兼容它的 4.4.1 系列。

发行目录以根锁文件为基准生成与精简清单配套的 `dist/package-lock.json`，并执行 `npm ci --omit=dev`。应用类型检查运行 `npm run check:types`，由 CI 和本地验证共用。Scrcpy Plus 的安装版更新验收使用 `.github/workflows/plus-update-acceptance.yml`，输入两次成功的发行构建及稳定、Beta 期望版本。候选版还会通过本地夹具检查下载失败、重试和发布页交接。验收早于应用内下载功能的历史候选版时，勾选 `candidate_check_only`。两平台托管安装验证从投屏入口载入只读示例，检查内置 CLI、MCP 和独立包。升级前与样本清理前，验收脚本在确认桌面正常退出后停止安装目录中的 HDC。升级、重启、卸载和临时配置清理限一次性托管运行器，见[安装版与自动化工具验收](../../../../docs/maintenance/installed-automation-acceptance.md)。

根包的 npm overrides 用于开发和打包工具。`vendor/glob-legacy-api` 将 ASAR 与旧版 rimraf 的回调接口接到修复版 glob。Electron 原生模块重建使用支持 tar 8 流式 API 的 node-gyp，锁文件测试通过本地镜像验证空缓存下载和解包 Electron 头文件。修改解析规则后运行 `npm ci`、`npm audit`、`node --test test/desktop-production-lock.test.cjs` 和完整构建。发行清单省略这些开发期覆盖规则。

桌面候选版的自有部分采用 MIT，`stageDesktopPackage` 为完整构建与隔离检查复制 `LICENSES/MIT.txt`。随包声明单列 Echo 署名和 `LICENSES/AGPL-3.0.txt` 正文。自有实现（含独立 CLI/MCP、iOS 签名器主包）及 [#87、#109 的原创贡献](../../../../docs/maintenance/external-contributions.md)采用 `LICENSES/MIT.txt`，详见[根许可](../../../../LICENSE)。可用 `node script/check-cli-notices.mjs <tgz>` 对已有独立包复查成员和声明，检查时不执行包内代码。桌面声明还包括 Android 服务端署名、鸿蒙原生材料及 WDA 许可，核对范围见[来源记录](../../../../docs/maintenance/mit-source-audit.md)。

iOS 签名器的 `src/main.rs` 分发请求，协议读写、请求解析、账号、会话、交互确认、签装和错误映射分别由同目录模块处理。预制助手的 `build-info.json` 保存主包、许可和本地依赖的输入摘要，复用前与工作区和附件对照。本地 Rust 依赖位于 `native/ios-sign/forks/`，各目录的 `UPSTREAM.md` 记录上游来源和本地改动。更新时核对 `cargo tree --locked -i rsa --manifest-path native/ios-sign/Cargo.toml`，验证签名器测试及离线重新链接。

iOS 签名和设备助手的资源清单记录普通文件的摘要、框架符号链接及空目录。复用构建缓存、复制到发行目录和封装签名前都核对成员集合。WDA 压缩包只有在摘要校验成功后才替换本地缓存。CLI 独立包每次重建所带的自动化技能目录，以免旧文档随增量构建发布。

运行时 `IosHelper` 和构建共用 `script/ios-provisioning-resources.mjs`，始终校验成员类型、相对链接、空目录和 WDA 摘要，安装版允许签名后的原生文件摘要变化。`script/platform-backend-resources.mjs` 只把 Android 的 `scrcpy-server`、`SOURCE.json` 和 `LICENSE` 写入干净的暂存目录，封装和安装验收重验成员、服务端摘要及两份来源文件。Windows HDC 的重建脚本在解包后对 WinUSB 根集线器描述符表应用清零补丁，更新旧 Windows 缓存需重跑 `npm run init`。

Android 主机 USB 另由 `script/lib/android-usb-sources.mjs` 从根锁文件对应的依赖生成 `resources/android-usb-source.tar.gz` 和 `resources/android-usb-NOTICE.txt`，保留 node-usb 的 C++ 封装、两平台 libusb 输入及 node-addon-api 头文件。封装前和安装后核验附件。`script/check-android-usb-relink.cjs` 从附件重建并替换测试副本的静态库。设备端的[交付核验](../../../../docs/maintenance/android-delivery-audit.md)另从固定上游重放补丁，逐文件检查修改标记并比对完整服务端。

## 首次准备与启动

需要实际启动/构建时，在仓库根目录执行：

```powershell
npm ci
npm run init
```

`npm run init` 调用 `npm run resources`，运行 `script/resources.mjs`。Windows/macOS 优先复用校验通过的 `resources/hdc` 或 `resources/hdc-cache/<目标>`。两处均不可用时通过 curl 自动下载[固定版本的 OpenHarmony 官方 SDK Toolchains](../../../../vendor/harmony-host/sdk.json)。HDC 与配套 libusb 由 `script/lib/pinned-zip.mjs` 按成员大小和摘要提取。Windows 初始化及 macOS 显式签名封装使用项目重建的 libusb。Hypium ARM64 1.1.3 与视频共用华为云 xdevice-devicetest 26.0.0.500 wheel。初始化按完整成员路径、长度和摘要提取代理与 wheel 许可，视频准备器独立核验六库。SDK JAR 仅用于视频。设备归档与离线升级回放见[设备交付核验](../../../../docs/maintenance/harmony-native-audit.md#任务-d-设备组件复验)。仓内 HDC 客户端 的默认路径与开发版共用 `resources/uitestkit_sdk`，不再内置另一份代理。桌面和投屏探针显式传入路径与 `UiDriver.bundledAgentSha256`。若需离线准备 HOScrcpy，运行 `node script/native-video-resources.mjs --archive <路径>`，支持[清单](../../../../vendor/native-video/manifest.json)固定的华为云 wheel（默认下载源）和 SDK JAR。升级旧缓存重跑 init，单独使用探针前执行 `npm run build:vendor`。旧版升级基线按对应 tag 准备。[设备资源准备](../../../../docs/maintenance/echo-migration.md#设备资源准备)

开发需要两个终端：

```powershell
# 终端 1：编译并监听本地依赖、main/preload，启动 renderer Vite 服务
npm run dev
```

```powershell
# 终端 2：等本地依赖、main/preload 编译完成及 Vite 就绪后启动 Electron
npm start
```

`dev` 不负责启动 Electron；renderer 服务端口为 8080，Vite 配置关闭 HMR。`start` 从根 package.json 入口加载 `dist/main/index.js` 并打开 9229 inspector，确保 Electron 和更新器读取产品版本，不能直接以 JS 文件启动更新验收。本地依赖成功重编译会触发 Vite 重启并更新依赖预打包；等待就绪后手动刷新 renderer。主进程、preload 或其依赖改动后需要重启 Electron 才能载入新的构建。不要在同一检出并行运行会重写生成目录的 build/test/dev。

[虚拟摄像头组件](../../../../docs/scrcpy-plus/virtual-camera.md)不随桌面打包。`script/pack.mjs` 在 macOS 应用中声明相机访问用途。用 `bash native/virtual-camera/macos/build.sh .device-regression/camera-mac` 独立编译宿主与系统扩展并运行合成帧测试。输出目录需为新目录。[专用 macOS 工作流](../../../../.github/workflows/virtual-camera-macos.yml)仅在 PR 变更该原生目录或工作流自身时运行。Apple Silicon 和 Intel 作业各自检查通用构建，并在本机架构运行写入端和扩展测试，无需开发者凭据。

实际设备操作需要可用 HDC、已允许调试且可连接的鸿蒙设备；投屏/布局额外依赖匹配的 uitestkit 资源。HDC 默认使用内置资源；设置中的 `hdcPath` 可指定存在的可执行文件路径或字面值 `hdc`，后者依赖 PATH。桌面端启动和刷新时会根据 HDC 的 PID 记录和当前用户的服务进程识别本地监听端口；服务未通过参数指定端口时，根据该进程监听套接字的 HDC 握手识别控制端口，可复用 DevEco Studio 已连接的设备。服务切换端口时结束旧的鸿蒙投屏，可从刷新后的设备列表重新开始。显式设置 `OHOS_HDC_SERVER_PORT` 时以该设置为准。入口见 `src/main/lib/hdc.ts` 和 `src/main/lib/hdc/serverPort.ts`。

构建按[主机和代理清单](../../../../vendor/harmony-host/members.json)与视频清单验证并暂存 `hdc`、`uitestkit_sdk`、`native-video`。封装前重验成员集合、内容和 macOS 可执行权限。Windows 初始化时安装重建 libusb 和材料。macOS 保留原装签名配对，显式 ad-hoc 或发行封装在应用签名前换入重建库。安装检查调用[原生审计](../../../../docs/maintenance/harmony-native-audit.md)，再单独核验 libusb。macOS x64 保留初始化兼容路径，发行验收以 Windows x64、macOS arm64 为准。

桌面打包从实际 Electron 运行时保留许可原文。运行库源码索引、FFmpeg 补丁和重建示例由 `script/lib/electron-runtime-notices.mjs` 随包提供。Windows x64 的 afterExtract 只移除私有 `win-unpacked` 下摘要匹配的 `d3dcompiler_47.dll`。用 `script/check-electron-replacement.py` 的 `--probe-system-d3d` 验证系统加载和软件渲染。CI 的 `verify_electron_runtime` 可在两个发行平台复验共享库替换。安装位置和升级 Electron 时的核验方法见[运行库记录](../../../../docs/maintenance/electron-runtime.md)。

## 命令与作用

品牌应用图标的母版是 `script/lib/app-icon-design.mjs`；`npm run gen:app-icons` 使用作者机器的 Chrome（或 `BROWSER_EXECUTABLE`）生成已跟踪的 PNG/ICO/SVG 和 `build/ScrcpyPlus.icon`。它与界面字形的 `gen:icon` 不同，普通构建不需要 Chrome。修改分层后，在完整 Xcode 26+ 上执行 `node script/compile-mac-app-icon.mjs` 并提交 `build/mac-icon/`，显式 `DEVELOPER_DIR` 优先。electron-builder 同时嵌入 `Assets.car` 和旧系统 ICNS。可用 `SCRCPY_PLUS_PACK_OUTPUT` 指定独立的候选输出目录，启动检查使用同一个变量定位签名后库。验证命令与范围见[品牌图标记录](../../../../docs/maintenance/app-brand-icon.md)。

| 命令 | 作用 / 前提 |
| --- | --- |
| `npm run build:main` / `npm run dev` | 预处理同步生成 `dist/cli/{index,mcp}.cjs`。改动 `src/cli/`、`src/mcp/` 或 `src/automation/` 后用 `npm run build:cli` 更新入口并重连。桌面 ASAR 嵌入这两个入口和同目录依赖声明。`npm run verify:desktop -- mcp` 验证配置和子进程，`npm run verify:desktop -- workflows` 验证录制、编辑、脚本持久化和测试结果。 |
| `node --test test/automation-workflow-run.test.cjs test/automation-checkpoint.test.cjs` | 用模拟设备比较桌面、CLI 和 MCP 的执行顺序、取消、超时及租约释放，检查断言和检查点共享的截图预算。 |
| `node script/check-native-ime.cjs` | 构建渲染器后验证[投屏输入和粘贴](../../../../docs/scrcpy-plus/native-input.md)。本机只用内存数据。手动 CI 的 `verify_native_input` 还会使用并清空一次性 Windows、macOS 运行器的剪贴板。 |
| `npm run build:cli -- --metafile-dir dist/cli-audit` | 导出两个 bin 的 esbuild 输入图。`npm run check:automation-package` 核对 tgz 成员、许可、空缓存离线安装和 stdio，默认清理临时包。追加 `-- --keep-archive` 保留通过验收的同一文件。追加 `-- --desktop-profile <已运行桌面的测试配置绝对路径>` 可通过两个安装后的 bin 比对服务状态。独立包构建通过 ESM 重导出替换指定的 Zod 格式，并为仅提供工具的 MCP 服务选择 Node shim，嵌套许可和旧客户端互通见[组件记录](../../../../docs/maintenance/cli-mcp-migration.md)。 |
| `npm run build:backends` | 从源码构建 Android 设备端服务，刷新资源哈希。无线 AirPlay 已临时停用。CI 的可选 `verify_dev5_upgrade` 检查旧接收器在 NSIS 同目录升级及 DMG 整包替换后的清理。 |
| `npm run pack:mit -- --no-publish` | 候选命令禁止 `--publish`。它和普通 `pack` 都对 `npm run build` 生成的 dist 检查桌面许可、AirPlay、暂存 iOS 签名器和 USB 流库的根包声明，并从 USB 助手清单与实际暂存文件、目录名识别已知阻断项，通过后才调用封装器。完整验收还须解包同源的两平台成品和 CLI。 |
| `npm run build:vendor` | 从本仓源码编译 HDC 客户端、工具库和 UI 组件；不联网、不运行上游安装脚本；不等于完整类型检查 |
| `npm test` | 预先编译本地包，执行 `test/*.test.cjs` 应用回归，再运行工具库生产和隔离 fallback 两种 Node 测试模式 |
| `npm run test:utilities -- cloneDeep` | 预先编译本地包，再运行指定工具库模块测试；省略模块名运行全部可用 Node 测试 |
| `npm run test:utilities -- --fallback cloneDeep` | 在临时目录生成并验证指定模块的兼容实现，不改生产产物 |
| `npm run verify:desktop` | 构建 main、preload 和 renderer 后，按[桌面验证技能](../../verify-scrcpy-plus/SKILL.md)执行真实 Electron 与模拟设备场景。可加 `-- doctor`、`-- appearance`、`-- mcp`、`-- overview`、`-- mirrors` 或 `-- workflows`。 |
| `npm run build:test-apps` | 基于 [Android、iOS 和鸿蒙样本](../../../../test/device-apps/)构建 SP Check。用 `-- --unsigned` 只检查编译。Android 默认使用 Platform 35，可通过 `ANDROID_PLATFORM` 选择本机已安装的编译平台。按平台选择 SDK，本机签名材料不入库。 |
| `npm run verify:devices` | 先读[三端测试指南](../../../../test/device-regression/README.md)。`-- --plan` 离线查看。默认预检，显式 `-- --run` 才安装、操作、卸载测试应用。测试桌面以 `SCRCPY_PLUS_WDA_MODE=external` 使用已运行的 WDA，不准备或续签。单独传 `-- --run --platform ios --ios-stability` 验证 24 次旋转、状态事件和转屏后 30 分钟取帧。Android 的应用操作以预检用户为前提。多机自动化专项使用 `--run --workflows` 并显式指定至少两个不同的 `--platform`，只在 SP Check 内验证并行点击、断言、失败隔离和录制回放。更新后重建桌面、CLI 和样本。 |
| `npm run lint` | ESLint 检查 `src` 下 ts/tsx；包括内置共享代码 |
| `npm run build:main` | Vite 将主进程打为 `dist/main/index.js`，预先编译本地依赖并使用内置共享源码 |
| `npm run build:preload` | Vite 将 preload 打为 `dist/preload/index.js`，预先编译本地依赖并使用内置共享源码 |
| `npm run build:renderer` | Vite 编译 UI 到 `dist/renderer`，预先编译本地依赖并使用内置共享源码 |
| CI 签名器重链接附件 | 平台工具链用锁定源码生成打包用助手；安装验收将实际签名器与源码包配对，再从附件离线重建。见[组件记录](../../../../docs/maintenance/ios-signing-migration.md#发行构建的重链接附件)。 |
| `npm run build` | 顺序执行三个应用构建，再复制图标、设备资源及许可证，生成发行目录内的 package.json，并在 dist 内执行 npm 安装 |
| `npm run pack -- --no-publish` | 使用已经准备好的 dist，经 electron-builder 输出安装包到 `release/<version>/`。桌面入口与按平台选择的 USB 过滤规则放在同一个顶层 `files` 列表里，单独配置只含排除项的 `mac.files` 或 `win.files` 会将历史诊断目录和旧 CLI 包一并收进 ASAR。生产依赖收集时排除 Android USB 的三个 libusb 示例、测试树及 Windows/macOS 非目标预构建；Windows 和 macOS 安装验收用 `script/check-android-usb-package.mjs` 核对成品的 ASAR、unpacked、目标 binding 及许可文本。 |
| `npm run gen:theme` / `npm run gen:icon` | 重新生成主题或图标；详见架构参考的生成文件说明 |

三个 Vite 入口共用 `script/lib/desktop-vite.ts` 中的源目录别名。开发模式的 `browserVendorImports` 通过 `vendor/manifest.json` 和 `localPackage` 定位 UI 组件源码。改名后未登记的旧目录不参与预构建扫描，已登记组件缺少 `src` 时仍会报错。main/preload 各生成一个 CommonJS 入口，renderer 从本地 HTML 加载页面分块。先执行 `npm run build:vendor`，再用 `node --test test/desktop-vite.test.cjs` 复核各进程的生产输出图。
main 构建固定 `WS_NO_BUFFER_UTIL` 和 `WS_NO_UTF_8_VALIDATE`，让 `ws` 使用内置实现，避免把 Vite 为缺失的可选依赖生成的空模块当成可用编解码器。改动打包设置后运行 `node --test test/automation-webviews.test.cjs`，核对真实构建产物经设备流和本地转发端口读取 DOM。
main 的开发监听和生产构建都用精确别名将 `electron-updater` 的 `lazy-val` 引用重定向到 [自有缓存](../../../../src/main/lib/updaterLazy.ts)。Node 直接加载更新器会绕过该别名。升级更新器后用 `node --test test/desktop-vite.test.cjs test/updater.test.cjs` 核对打包后的配置和灰度 ID 读取，再复查交付清单。
已有生产 wheel 时，可用 `node script/verify-hypium-wheel.mjs <wheel> [resources]` 离线核对 RECORD、代理、六库和两处许可。对照 [项目方确认](../../../../docs/maintenance/harmony-native-audit.md#项目方确认)检查当前交付范围。变更 SDK、设备代理或视频清单后，按新文件重新核准，再更新 `script/lib/harmony-redistribution.mjs`。安装检查分别核对鸿蒙资源、重建 libusb 和桌面声明。

生产构建把实际模块、动态块、样式和资源写入 `dist/desktop-audit/`。发行目录完成 `npm ci --omit=dev` 后，按产物图、外置包及 `vendor/desktop-notices/reviewed.json` 核对原文并生成声明。打包前复查，安装后用 `script/check-desktop-notices.mjs` 核对 ASAR 和包外文件。普通 CI 用 `npm run check:desktop-notices` 装配两个目标的隔离 ASAR。它也运行 `script/check-ui-package.mjs`，比对渲染器、CLI 文件和 UI 组件署名，并检查是否混入旧图标字体。隔离装配不覆盖实际安装。更新依赖和复验方法见[桌面声明记录](../../../../docs/maintenance/desktop-notices.md)。

完整 `build` 会在生成的 dist 内执行安装命令，不能当作纯离线编译。三个 `build:*` 不负责下载或复制设备资源。Electron 45 的 npm 包在首次调用运行时按需下载二进制，单测和 lint 不触发下载；需要预先下载时运行 `node node_modules/electron/install.js`。

`build` 通过 Node 直接调用 npm 的 JavaScript 入口，不依赖 Bash；需通过 `npm run build` 启动以提供 `npm_execpath`。Windows 重建前应退出之前启动的应用，并检查其内置 HDC 服务是否仍占用 dist 中的可执行文件；必要时使用对应的 `hdc.exe kill` 停止该服务，避免复制资源时报 EPERM。

`npm run format` 使用锁文件中的 Prettier 和根包内的格式设置，会统一改写匹配的文件。`npm run gen:theme` 用本仓 Node 脚本从 `src/common/theme.json` 生成 TS 和 SCSS。

`npx --no-install tsc -p tsconfig.json` 检查应用源码；现有类型诊断见[源码工具记录](../../../../docs/maintenance/echo-source-tooling.md)。`npx --no-install tsc -b tsconfig.node.json` 检查三个 Vite 入口，并将声明写入本地缓存。

## 测试范围与验收

应用列表、标签与图标、商店回退、HAP 拖放和安装、Windows 更新菜单及 `smoke-app.mjs` 启动验收使用 `script/lib/desktop-probe-profile.cjs`。`desktopProbeOptions(profile, options)` 将临时目录的绝对路径同时传给 Electron 的 `--user-data-dir` 和主进程的 `SCRCPY_PLUS_PROFILE`。传入自定义环境时保留代理、HDC 端口和过滤后的 `PATH`。配置隔离只限定桌面数据目录，脚本仍可能发现设备或执行指定操作。涉及真实设备及安装包时，请按对应验收条件准备。

投屏性能验证脚本：`node script/check-native-video.cjs <报告.json>` 在真实 Electron 中使用生产 CaptureUiDriver/ScreencastClient 测量 H.264 输入/绘制，验证缩放重启和重开；`node script/check-screencast-stream.cjs <报告.json>` 对照 JPEG 原/修复 TCP 解析器。关闭主应用、只连接一台手机并保持动态画面；先运行 `npm run resources` 准备原生资源，H.264 探针与应用一样自动部署。可追加 `--without-preinstalled` 临时移走原有库以验证独立部署，脚本先写恢复记录，子进程 finally 与父进程超时恢复共用校验逻辑；恢复失败保留记录并报错。普通运行不移动原有库。两者只保存统计，不保存屏幕帧；复用的 HDC 转发不可被探针删除。无设备回归包括 native-video-protocol、native-video-stream、native-video-resources、native-video-archive、native-video-deployment、native-video-command、probe-backup、h264-decoder、uitest-stream、capture-sessions 和 screencast-lifecycle。实时采样不能替代长期性能/旋转/拔插验收，资源来源和兼容范围见 `docs/maintenance/native-video-deployment.md`，早期流接入记录见 `docs/maintenance/screencast-video-design.md`。

本地依赖回归见 `test/vendor.test.cjs`；工具库的原始用例位于 `vendor/packages/utilities/test/`，由 `script/test-utilities.mjs` 选择 Node 适用模块，在临时目录运行。生产/fallback 两种模式均明确保留 4 项外部夹具测试为 pending；浏览器/manual 用例保留但不自动运行。修改流程、排除原因及生成器边界见[工具库维护说明](../../../../vendor/packages/utilities/MAINTENANCE.md)，目录和构建职责见[仓库结构指南](../../../../docs/repository-guide.md)。

概览验收先完整运行 `npm run build`，关闭主应用，准备一台已授权的鸿蒙设备和本机已启动的 HDC 服务。两个脚本都使用独立的证据目录，通过 `script/lib/harmony-overview-session.mjs` 启动临时配置，核对 `userData`，再比较 `getHarmonyOverview`、带连接代次的 `getDeviceOverview` 和概览页。发现与详情分别走两个只读代理端口，均转至本机 `OHOS_HDC_SERVER_PORT`（默认 `8710`）。只有概览读取会收到下述模拟故障。

- `node script/check-overview-live.mjs <证据目录> [--all-stages]` 默认在内存和屏幕读取时分别模拟错误及超时。加 `--all-stages` 还会检查参数、设备信息和内核。失败后详情应清空，复制按钮应按字段可用性更新。品牌、型号和系统版本仍可来自设备发现。恢复后重新比较九个字段。历史验收见[完整概览记录](../../../../docs/maintenance/M2-2-overview-live.md)。
- `node script/check-overview-physical-idle.mjs <证据目录> [空闲秒数]` 只接入一台 USB 设备，默认空闲 600 秒，可选 60 至 3600 的整数。看到 `READY_UNPLUG_USB` 后拔出，等 `DISCONNECTED_VERIFIED_RECONNECT_USB` 再接回。须确认已清空设备和详情、同一设备拿到新连接代次，且旧代次请求被拒绝。`changeTarget` 次数仅供诊断。报告分别记录自动恢复和手动刷新恢复，须保留各次失败记录。

空闲期间不要操作应用。脚本区分 tracker 轮询、后台发现和概览读取，采样进程资源，最后复查 IPC 和页面刷新。报告记录阶段时序及最多 2000 条 shell 响应摘要，并标明丢弃数和分类状态。`output` 只表示收到输出。USB 模式弹窗的人工等待另计。报告本身无法证明发生了物理拔插，模拟结果须单独标注。有限时长的检查不能替代长期空闲验收。参见[物理断连及空闲报告](../../../../docs/maintenance/M2-2-physical-idle.md)和[重连诊断说明](../../../../docs/maintenance/M2-2-reconnect-diagnostics.md)。

`test/targets.test.cjs` 通过现有 esbuild/VM 测试方式加载真实 `hdc.ts` 并调用其注册的 `getHarmonyTargets` 处理器，只替换 HDC、Electron 和初始化副作用边界。覆盖逐设备失败、同步目标查找失败、版本格式/缺失值、显示字段归一化、空列表/全失败/枚举失败诊断及下一次刷新恢复。测试无需真机或真实共享模块初始化，不替代实际连接变化验证。

跨平台设备列表使用 `getDevices`，返回设备及各平台的发现错误。预加载层保留 `getTargets` 和 `getOverview` 两个旧别名，用于兼容既有调用方。

在本地完成 `npm run build` 后，枚举验收使用一台已授权的鸿蒙设备和本机已有的 HDC 服务。下列命令分别使用独立证据目录。

- `node script/check-targets-live.mjs <证据目录>` 核对原始参数、IPC 设备列表、概览页的当前选择和下拉选项。加 `--reconnect` 后，按提示拔出 USB，等到 `DISCONNECTED` 再接回。须确认同一设备消失后以新的连接代次出现。`changeTarget` 事件数只用于诊断。
- `node script/check-target-refresh-live.mjs <证据目录>` 在代理中模拟枚举失败，核对列表清空、错误提示和刷新恢复。
- `node script/check-target-parameters-live.mjs <证据目录>` 在代理中模拟参数读取失败，核对设备不可用状态和刷新恢复。

三个脚本均运行本地 `dist`，用临时配置和 `script/lib/harmony-discovery-proxy.mjs` 将 HDC 只读请求转到 `127.0.0.1` 的 `OHOS_HDC_SERVER_PORT` 端口（默认 `8710`）。`hdcPath` 指向临时空文件，脚本不启停 HDC 服务。概览详情用空对象代替，设备发现、IPC 与选择器使用应用实现。正常退出与代理关闭均纳入检查。核对 `report.json` 时注意故障注入和设备拔插的区别。枚举报告以 `DEVICE_n` 替换已识别的设备标识，失败时省略原始应用输出。对外分享前仍须检查报告和日志。

`test/bundles.test.cjs` 同时加载真实 `hdc/bundle.ts` 与 `hdc/base.ts`，调用已注册的 getBundleInfos 处理器，仅替换 HDC transport、在线元数据与 Electron 注册边界。覆盖混合命令失败/错误文本/坏 JSON、缺失主模块、分隔符碰撞、包名对应关系、在线失败回退及下一次刷新。模拟删除/重装不等于真机安装/卸载验收。

拖入专项：`node script/check-hap-drop-live.cjs <基础hap> <升级hap> <证据目录> --disposable [--executable <打包应用二进制>] [--language en-US]`。仅允许 `com.example.testhap` 专用样本，检查两包版本，先移除已有测试包以验证首次安装，最后保留升级版。使用真实 OS 文件支持的 Chromium 拖放、preload/IPC/HDC；覆盖主窗口内容/工具栏/概览、投屏普通/全屏、大小写/特殊路径、多文件部分失败、刷新期间及双窗口并发。无设备/不可读取文件由单测覆盖，物理断连和跨平台另验。仅保存统计与本地通知裁剪图，不保存手机画面；详见[拖入记录](../../../../docs/maintenance/hap-drop.md)。

拖入报告 `evidenceVersion: 2` 要求每次成功后发起并完成新的主窗口应用列表查询，逐条检查成功/失败/不支持通知插入时的显示样式、有效尺寸、窗口边界与全屏归属。刷新重叠场景暂扣一次真实清单响应，安装结束后释放并核对再次查询；不替换 HDC 返回值。`--negative-control-stale-refresh` 在已有升级包后屏蔽安装广播，预期退出非零且报告“no fresh list request”；不能把这轮 `passed: false` 计为业务验收失败。打包哈希从运行应用的 `app.getAppPath()` 读取，不假设 macOS 目录结构。Windows 路径样本避开非法尖括号，转义由 renderer mock 测试补齐。

Windows 中文字体与界面素材验收：手动 CI 勾选 `verify_ui_assets`，从安装后的应用以三个 Electron 缩放比例检查双主题文字，并上传 `windows-chinese-ui` 截图与测量数据。

安装/升级验收：完整 build 后运行 `node script/check-hap-install-live.mjs <hap> <bundleName> <证据目录> --disposable --upgrade-hap <较新hap>`（需要 `unzip`）。仅用于用户授权的可卸载测试包，真实执行双语首次安装、升级、同版本覆盖与卸载，验证成功通知、自动刷新和其他应用集合；默认拒绝已有测试包，显式 `--reset-existing-test-app` 才允许先卸载。文件选择及原生菜单选择由探针代选，设备/IPC 不替换。成功最终卸载测试包，失败可能保留已安装包；时间戳核对不等于数据内容保持验收。见[证据与边界](../../../../docs/maintenance/hap-install.md)。

完整 build 后可运行 `node script/check-bundles-live.mjs <证据目录>`：需要一台已授权鸿蒙设备，使用隔离配置验证真实正常包与不存在包混合查询、应用面板加载与手动刷新。脚本只读设备，不安装/卸载；保存运行与页面错误记录，并脱敏设备标识及非抽样包名。主模块源码 SHA-256 随报告保存，公开归档前仍需检查日志。

图标专项验证使用 `node script/check-bundle-icon-live.mjs <证据目录> [offline]`。启动时不挂载功能面板，再将应用选择范围限制为 bilibili；真实元数据处理器、HDC 与 renderer 保留。离线模式同时拒绝 Node HTTP(S) 和 Chromium 联网，并验证探针确实经过代理；检查两种视图的图片解码/哈希和真实刷新完成。报告中的 `verificationPassed` 与 `offlineIconAcceptancePassed` 分别表示验证步骤完成和离线应用图标通过，不能混同。只保存指定应用字段与裁剪面板，不收集完整应用列表、设备 key 或原始日志；不执行安装、卸载、提权。全新配置的冷启动结果不代表进程内热缓存切换已验收。

`test/screencast.test.cjs` 使用 Node 内置 `node:test`、`esbuild` 和 `node:vm` 加载真实 `ScreencastClient`。仅替换 Electron bridge、store、DOM Canvas 和图像加载边界，不需要启动 Electron、连接设备或准备 HDC 资源，也不依赖真实共享模块初始化。

`test/screencast-window-lifecycle.test.cjs` 验证真实主进程窗口模块关闭、直接销毁和重开；`test/capture-sessions.test.cjs` 验证 sender/frame/session 隔离、主进程每设备队列、本地精确退订、迟到 start 补偿、stop 拒绝及初始化去重，保留真实 HDC 客户端 捕获方法。`node script/audit-capture-close.cjs` 已升级为当前合成本地释放探针，要求关窗等边界监听及旧帧投递为 0；其成功不代表设备端停止。上述测试不依赖 `src/share`、Electron runtime 或设备。真实 Electron 无设备脚本、源码哈希与边界见 [Electron 验收](../../../../docs/maintenance/M2-3-capture-electron.md)，设计和剩余限制见 [捕获会话报告](../../../../docs/maintenance/M2-3-capture-ownership.md)。

当前 8 个用例覆盖：半尺寸帧到全尺寸触摸、请求 scale 与流尺寸不一致、全尺寸帧、请求 scale 改变而画面尚未改变、横竖屏尺寸更新、边缘释放的坐标夹取、首帧前无触摸、无效设备尺寸无触摸。用例数量可能随源码变化，以实际测试输出为准。

`test/build.test.cjs` 在带空格及 `&` 的临时路径中运行真实构建脚本，以 npm 替身验证发行目录、资源复制、元数据和子构建失败时立即停止；它不替代实际 Vite 构建、安装包生成及安装启动检查。

`test/updater.test.cjs` 验证三平台元数据通道、真实 AppUpdater 的自定义 Provider/不降级行为及 FileStore 写盘重读。`test/release-provider.test.cjs`、`test/release-page.test.cjs` 验证正式/预发布筛选、SemVer 顺序、完整分页、限流备用路径、取消和元数据 tag 一致性。`test/update-check.test.cjs` 验证即时进度、重复检查、初始化前取消/迟到结果/排空后重试、错误和不可适用版本。`test/update-download.test.cjs` 验证并行分段、取消与重新加载下载器后的续传、超时重试、整包回退、范围与摘要校验，以及 NSIS 更新器与签名检查回调、缓存的交接。`test/update-window.test.cjs` 验证父窗口恢复、尺寸及 IPC frame 权限；`test/update-view.test.cjs` 验证 React 初始状态竞态、键盘操作和退订；`test/update-menu.test.cjs` 验证 Windows 菜单刷新及 Beta 勾选状态。网络与窗口替身不能冒充实机/实际网络验收；隔离 Electron 在线与样式验证见 `docs/maintenance/beta-update-ui.md`。早期更新修复证据仍保留在 `update-check-recovery.md`。

| 修改类别 | 有意义的验证 |
| --- | --- |
| 仅项目文档/skill | 检查 YAML、引用路径、源码事实和按任务检索是否充分；无需启动设备 |
| 投屏坐标或事件逻辑 | `npm test`；涉及显示与设备行为时再做 Electron/真机验证 |
| renderer / preload / main 修改 | 有关单测、lint、对应 `build:*`；跨进程改动检查两端并在 Electron 中走通 |
| 资源或打包修改 | 确认资源存在，完整 build、pack，并在目标平台检查安装包 |

单测没有验证真实 JPEG 解码、Canvas 渲染、IPC 传输、HDC 连接或 UiDriver 的设备兼容性。真机投屏验收可覆盖：首次出图、点击/拖动/边缘释放、缩放和旋转、切换/断开设备、关闭重开窗口。仅改其中一项时按影响范围选择验收。

依赖、共享源码或设备不齐时，明确记录未能执行的检查及原因，避免把环境缺失归为业务代码失败，也不声称未运行的检查已通过。

## 投屏键盘验证

Windows 菜单状态回归：完整 build 后运行 `node script/check-beta-menu-live.cjs <证据目录>`，使用隔离用户配置、实际标题栏点击与生产 IPC，检查中英文/深浅色 Beta Update 的勾号尺寸、状态文字、所有非空菜单标签左对齐，以及两方向切换和重启持久化。输出仅菜单局部截图、布尔状态和构建摘要；不操作设备、不替换已安装应用。macOS 原生菜单需单独验收，不能以本探针代替。

定向回归：`node --test test/screencast-input.test.cjs test/screencast-input-main.test.cjs test/screencast-fit.test.cjs`。覆盖 IME 提交、局部焦点、纯文本粘贴、快捷键、自动粘贴来源切换、异步快照取消、会话与排队取消、文本安全编码和全屏尺寸；属于 JSDOM/模拟 HDC 检查。真机验收使用无提交副作用的输入框及合成文本，另验证普通 Ctrl+C/X→Ctrl+V、电脑复制新文本、电脑空剪贴板和右键显式来源。Electron 45 剪贴板备份若用于测试，需读取各 MIME 的内容并构造新的 ClipboardItem 才能 write；不能将 read 返回的对象直接交回 write。验收边界见 `docs/maintenance/screencast-input.md`。

## 打包与 CI

`.github/workflows/ci.yml` 依据整个 PR 或 `master` push 的差异选择检查。仅命中[文档路径清单](../../../../script/check-ci-docs.sh)时执行轻量文档检查，跳过应用验证。文档检查失败会使必需的 `test` 失败。其他普通 PR 运行 `npm test`，其他 `master` push 和手动 CI 运行单测和 lint。范围及打包输入例外见[构建指南](../../../../docs/build-guide.md)。

同仓库的发包预备 PR 使用 `codex/release-<版本>` 分支，例如 `codex/release-1.0.6-dev.0`。包含版本或其他非文档变更时，该 PR 还会构建 unsigned iOS WDA，并通过 `pack:mit -- --no-publish` 运行 `windows-package` 和 `macos-package-arm64` 安装启动检查。macOS 同时核对独立 CLI/MCP 的实际 tgz。发布证据归档使用 `codex/release-<版本>-evidence`。该分支、`-operations` 发布操作分支及 fork PR 均按普通 PR 处理。四项必需检查保留固定名称，未启用的任务由 Actions 报告为跳过。出包前确认预备 PR 最新提交的两项打包检查实际通过。

排查历史 dev.5 升级问题时，可通过手动 CI 显式开启 `verify_dev5_upgrade` 运行打包和升级检查。

`windows-package` 使用标准 Windows runner 和 Node 22，执行 npm ci（含本地依赖编译） → 通过 `npm run init` 下载设备资源→ build → pack → 验证非空的 NSIS x64 安装包、应用程序、app.asar、HDC 和 uitestkit 文件 → 安装与启动检查。通过 `npm run pack -- --no-publish` 禁止发布，不使用签名 secrets，也不上传安装包 artifact；任务超时为 35 分钟。

`script/check-windows-install.ps1` 仅允许在 GitHub 托管 Windows runner 上运行：静默安装到包含空格的临时目录（限时 120 秒），再执行 `script/smoke-app.mjs`。NSIS 可能替换同 app ID 的已有安装，因此不要在开发机上绕过此限制。启动脚本使用锁定版本的 `playwright-core` 驱动已安装的 Electron，无需下载额外浏览器；检查实际 exe/app.asar 路径、版本、隔离用户目录、主窗口可见性、React 初始化、preload/设备枚举 IPC、设置页、页面异常及正常退出。DOM 就绪可能早于原生窗口显示；通过 `script/lib/smoke-window.mjs` 最长等待 20 秒观察实际可见状态，不强制 show，超时或销毁仍失败。启动检查整体限时 90 秒，失败输出进程日志；CI 最后停止 HDC 服务。

本机已有安装时可单独运行 `node script/smoke-app.mjs "C:/path/to/Scrcpy Plus.exe"`，它使用临时用户配置并关闭自己启动的进程，不执行安装。macOS 可传入已安装应用的 `"/path/to/Scrcpy Plus.app/Contents/MacOS/Scrcpy Plus"` 路径。启动自动化依赖 Electron 的调试接口，不修改发行程序或模拟 IPC；它不替代真实设备投屏、签名/SmartScreen 和人工视觉验收。

`macos-package-arm64` 使用固定 `macos-15` ARM runner 完成依赖安装、资源下载、build 和 DMG 打包。当前 Plus 不支持 Intel Mac，不再运行 x64 macOS 构建。`script/check-macos-install.mjs` 挂载 DMG，将 `.app` 复制到临时目录后卸载镜像，验证包内资源和可执行权限，再运行共享的启动检查。此检查校验实际架构，使用隔离用户配置并在退出后清理配置及 HDC 服务；只读仓库权限、不发布、不上传 artifact、不使用签名或公证 secrets。它不验证 Developer ID 签名、公证或从互联网下载后的 Gatekeeper 放行。

`script/pack.mjs` 配置 Windows NSIS exe 和 macOS dmg。`.github/workflows/build.yml` 的 **Release Build** 仅手动触发，要求受保护的 `master`；Windows x64 与 macOS arm64 分为独立 job。Mac job 使用只允许 master 的 `macos-release` environment，时限 120 分钟，执行 `pack --no-publish --release`，强制 Developer ID、Hardened Runtime、app 与 DMG 公证及票据装订。任何凭据缺失、签名、公证、Gatekeeper 或安装启动失败都阻止该平台产物上传，不回退到 ad-hoc。`script/lib/macos-release.mjs` 在 DMG 装订后重建 blockmap，再交给 electron-builder 生成匹配最终字节的更新 YAML；安装检查再次核对 hash/size/blockmap，并输出 `verification-mac-arm64.json`。Windows 默认禁用签名。显式请求 `sign_windows` 时须通过受保护的 `windows-release` 环境，按 [Windows 发行签名与验收](../../../../docs/maintenance/windows-release-ci.md) 核验安装器、主程序、卸载器及更新摘要，结果写入 `verification-win-x64.json`。该 workflow 上传 Actions artifacts，不创建 GitHub Release；操作、Secret 名称和证据见 [CI 分发签名](../../../../docs/maintenance/macos-release-ci.md)。

Electron 45 的 macOS 最低系统要求为 macOS 13；升级后需在目标平台验证安装包及设备功能，单测和 lint 不代表完整运行兼容性。

运行时更新和打包目标共用 `package.json.publish` 的 `MonsterXia/scrcpy-plus` GitHub Releases 源。打包默认不上传，显式 `--publish` 才上传，`--no-publish` 优先禁止上传。Windows / macOS arm64 使用 `latest`；历史 macOS x64 元数据为 `latest-x64`，当前不再发布 Intel 构建；手动构建 workflow 显式 `--no-publish`，仅上传安装包、YAML 更新元数据和 blockmap 为 artifact，不创建 Release。正式发布时需将各平台安装包及配套更新文件放入本仓库相应版本的 Release。electron-builder 的 GitHub 更新 YAML 使用安全文件名（例如 `Scrcpy-Plus-...`），可能不同于本地带空格的安装包名；上传前按 YAML 的 URL 命名安装包和配套 blockmap，保持字节不变，并核对 size、SHA-512 和远端 SHA-256。无 Release 时检查更新可能报错，不能回退到上游。

## 预发布流程

1. 手动操作和发布任务共用仓库锁。通过 GitHub 创建引用 API 原子创建固定引用 `refs/heads/ops/prerelease-rotation-lock`，指向本次候选提交。仅创建成功的操作方继续。引用已存在时等持有方完成。中断后先确认原操作已停止，再接管并核对远端实际状态。
2. 持锁后核对候选标签、目标提交和草稿状态，验证安装包、更新元数据及附件的大小和摘要。验收通过后将候选公开为 Pre-release。公开预发布持续保留，正式 Release 和稳定 Latest 独立管理。
3. 发布请求失败或超时时，先回读候选状态。仍为草稿时根据失败原因决定重试或保留草稿。候选已公开时继续核验。远端状态无法判定时保留锁，恢复后继续核对。
4. 回读候选的标签、公开状态和附件摘要，核对下载入口和稳定 Latest，复测稳定和 Beta 更新通道。将本版说明、源码标签、附件摘要及验收证据统一追加到[预发布记录](../../../../docs/releases/prereleases.md)，记录发布结果后释放锁。

## 实际打包应用的更新验收

需要在正式签名前从 1.0.5 验证新版时，手动运行 [CI](../../../../.github/workflows/ci.yml)，在 `verify_105_upgrade` 填写空格分隔的公开稳定版和 Beta 渠道期望版本。它与 `verify_dev5_upgrade` 分开运行。只有一次性托管打包目录会在源码仍为 1.0.5 时临时使用 `1.0.6-preflight.0`。见[非发布升级预检](../../../../docs/maintenance/installed-automation-acceptance.md#从公开的-105-预检升级)。正式验收需要两次受保护的 Release Build。

M0-3 的 `.github/workflows/update-acceptance.yml` 是固定版本的实际更新验收：在三个原生 runner 上从固定提交打包 1.0.1，下载并核对公开 1.0.2 安装包 SHA-256，再使用 `script/install-update-check.mjs` 安装两版。安装器包装只允许 GitHub 托管临时 runner，不能在开发机绕过限制。该 workflow 仅从 Actions 手动启动。

`script/check-packaged-update.mjs <已安装程序路径> <1.0.1或1.0.2> <证据目录>` 使用隔离配置启动真实 app.asar，通过实际菜单回调触发检查；记录 `electron-updater` 网络会话的请求、重定向和最终响应，检查真实 IPC 驱动的提示并截图。网络错误通过取消该会话请求注入，之后恢复网络再检查；不替换更新器结果或应用版本。确认有更新时包装 `shell.openExternal` 记录 URL 并调用原方法，验收操作系统是否接受 Releases 跳转；不声称检查了默认浏览器页面内容。报告包含安装包哈希、运行版本/架构、JSON 和应用日志，CDN 临时签名查询参数不写入网络记录。本验收固定目标为 v1.0.2；发布后续版本后须显式更新对照版本、预期提示和安装包哈希，不能将旧断言继续用于新 Release。

## 当前验证基线与后续维护

2026-10-21 的 [PR #8 CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/39611929271) 已通过 test、lint 及 Windows/macOS arm64/macOS x64 的安装包、安装和启动检查；这是该提交的历史结果，后续改动仍需自己的检查。真实设备、签名/公证、线上更新检查及普通用户操作文档的待办见 [RUNBOOK](../../../../RUNBOOK.md)。

Release Build 中 Windows 签名作业仅在封装步骤使用 `windows-release` 环境的签名服务凭据。Mac job 从 `macos-release` environment 注入需要的步骤；App 专用密码存入 runner 临时钥匙串，打包使用 profile，结束后清理钥匙串。PR CI 没有 environment 或签名 secrets。理解打包时查看配置即可，不需要读取真实签名凭据。

## Sourcery 超额度评论清理

`.github/workflows/sourcery-quota-comments.yml` 在默认分支监听 PR 顶层评论的 `issue_comment.created/edited`。仅处理 `sourcery-ai[bot]`（Bot 类型）发给 `@MonsterXia` 的纯审查超限通知。匹配时保留段落边界，归一化段内空白、弯引号和加粗格式。

- 开头须明确表示审查额度用尽或该 PR 超过审查上限。允许免费开源、试用等套餐描述，以及不同计量值和周期。审查语境须来自超限原因或紧邻的跳过审查说明。
- 原因可以单独出现。后续每句话须完整匹配恢复时间、重试说明或套餐选项，这几类说明可组合和换序。支持英文日期（含月份缩写）、年-月-日及相对时长。纯文本套餐选项须附带重试时间。
- 套餐链接须指向 `https://app.sourcery.ai/dashboard/billing`，逐项核对链接文案、GitHub 来源、账号和超限用途（如 `rate_limit_hit`、`open_source_allowance_used`）。参数顺序不限，可带 `placement=comment` 和 `choose_plan=1`。遇到重复、未知或不符的参数保留整条评论。

普通审查、指南、引用、混合正文、其他作者、Issue 和无法完整识别的内容均保留。

工作流不 checkout、不执行 PR 代码，只授予任务 `pull-requests: write`；通过 `context.payload` 读取正文，删除前重新读取并核对作者、正文、评论 ID 和所属 PR。PR 评论删除需要 PR 写权限；仅有 `issues: write` 的旧配置曾在实际运行中返回 403。404 视为已删除，权限/其他错误使任务失败。自动事件只检查触发它的单条评论，不扫描全库。

历史提示可在默认分支手动运行同一 workflow，输入单个 `comment_id`。入口校验 ID、所属仓库与 PR，再执行相同的全文匹配及删除前复核。使用 `gh workflow run sourcery-quota-comments.yml --ref master -f comment_id=<ID>` 或 Actions 页面运行。遇到未识别的通知，先核对原文，补充纯提示和夹带审查意见的成对用例。GitHub API 不提供条件删除，GET 与 DELETE 之间仍有短暂竞态。

`node --test test/sourcery-quota-comments.test.cjs` 直接执行 workflow 中的真实 JavaScript，只替换 GitHub I/O，覆盖事件/手动入口、删除、保留、陈旧事件与错误处理。测试不发布模拟评论，也不冒充机器人。上线状态查看 Actions 的 `Remove Sourcery quota notices`；权限验收须使用实际 Actions 运行及评论不存在的证据，不能仅以单测通过或 workflow active 代替。

手动 CI 输入 `verify_usb_relink=true` 会在 Windows x64 与 macOS arm64 的安装目录复验 Android USB 的源码重新链接，构建参数和保留材料的方式见[组件记录](../../../../docs/maintenance/android-usb-relink.md)。

## 投屏启动分段计时

关闭现有投屏后运行 `node script/profile-screencast-start.cjs <report.json>`。探针调用生产控制/视频模块，`firstFrameMs/firstFrameCodec` 记录首张非配置图片（可能为 JPEG 预览），`readyMs` 记录 start 与编码选择结算时间；不含窗口加载和解码，真实 UI 首帧需另测。`SCREENCAST_PROBE_CACHE` 指向独立临时目录以检查跨进程兼容提示；`--reset-control` 主动重建控制服务，只在关闭其他 UITest 工具后使用。脚本遇到已有视频套接字拒绝执行；结束清理自己的副本、进程和新增转发。数据不保存屏幕及设备标识，证据见 `docs/maintenance/screencast-start-latency.md` 和 `docs/maintenance/screencast-static-start.md`。

静止场景实际窗口用 `node script/check-static-screencast-start.cjs <报告.json> [已安装程序路径]` 对照。默认测试本地 dist 三次打开，传入安装程序则测一次；使用临时配置和主进程 inspector，不保存屏幕。要求一台已解锁静止手机并退出其他投屏，明确断言 VideoDecoder 存在。浏览器自动化在本轮 Electron 环境改变了其可用性，不能将该条件下的纯 JPEG 样本当作原生对照。完全静止时 JPEG 也可能只发一张，持续更新需另做受控屏幕变化测试。

投屏准备探针支持 `--prepare`：仅建立待用服务，记录 `preparationReadyMs`、点击前取流次数、约 2 秒 CPU ticks，再记录请求至首个编码包时间。`--reset-control` 和独立 `SCREENCAST_PROBE_CACHE` 可测完全重建/无兼容记录路径；实际应用会对选中设备自动预热，需先等待其清理，避免争用。实际窗口首帧、60 秒 TTL、退出/重启及物理断连仍需分开验证。

## 控制超时恢复回归

`test/control-recovery.test.cjs` 验证记录进程身份、PID 复用、其他 TCP 客户端、未知清单及停止后确认；`test/capture-sessions.test.cjs` 验证旧 lease 失败后的单次前台恢复、拒绝恢复后继续保留 lease，以及初始化失败关闭连接；`test/uitest-connection.test.cjs` 验证安全 API 标签及 SDK 检查失败不更新。`test/screencast-lifecycle.test.cjs` 验证三次失败上限、无首图、手动重试及状态退订。上述为模拟边界测试；USB 实机和真实 Canvas/UI 证据单独见 [控制超时记录](../../../../docs/maintenance/screencast-control-timeout.md)。

安装探针最终化由 `script/lib/hap-report.cjs` 独立执行关闭、清理与设备查询；任何阶段失败仍尽力保存报告，状态查询异常写 `finallyInstalled: null`，保留原错误。仅明确的包不存在响应判为未安装，断连/非 JSON 响应不能推断卸载成功。`test/hap-acceptance.test.cjs` 覆盖这些故障及拖入验收断言。


## 桌面异常退出后的投屏恢复

`node --test test/native-video-ownership.test.cjs` 覆盖持久记录、真实双进程争抢、进程编号复用和认领者退出。Windows 还会在改名前暂停第一个进程，核对另一个进程只能处理其他会话，并验证权限失败保留记录和改名前退出可重试。`native-video-deployment.test.cjs` 覆盖设备 PID、启动时间、转发归属和不完整的套接字清单。实机恢复另按下文验收。

`check-static-screencast-start.cjs` 通过主进程 inspector 确认主窗口可见且文档已加载，再等待预加载接口就绪。当前构建用 `getHarmonyTargets`，仅当指定的安装版缺少该方法时才调用 `getTargets`。v1.0.4 只有旧列表。v1.0.5 和当前构建还要核对 `getDevices` 中的设备、就绪状态和连接代次。若旧预发布版提供双列表却缺失连接代次（如 `v1.0.5-dev.6`），脚本会停止并说明原因。视频重试在展开的投屏工具栏内根据中英文词条查找唯一可用按钮。

真实异常退出验收须先关闭其他实例、准备一台已解锁设备，再为两次命令设置相同的绝对临时目录 `SCRCPY_TEST_RECOVERY_PROFILE`（不要使用日常配置）：第一次追加 `--orphan-crash`，实际 H.264 绘制后强制结束本次测试进程并断言记录仍在；第二次追加 `--orphan-recover`，断言旧会话替换、新会话绘制以及正常退出后记录清空。两次均可在报告路径后指定同一安装程序路径。第二次必须执行；若中途失败，保留临时目录并按记录检查精确归属，不可按名称前缀批量清理手机进程。报告仅保存统计，不保存帧、设备标识或会话 PID。范围与限制见[专项记录](../../../../docs/maintenance/screencast-orphan-recovery.md)。

## 跨电脑投屏残留验证

`test/native-video-cross-host.test.cjs` 验证无本地 journal 的前台受限恢复和真实 sh/Git Bash 执行的终止前保护；`native-video-deployment` 同时覆盖 HarmonyOS socket 表头。完整 build 后，可先用独立绝对路径 `SCRCPY_TEST_RECOVERY_PROFILE` 运行 `check-static-screencast-start.cjs <A报告> --orphan-crash`，再不设置该变量运行 `check-static-screencast-start.cjs <B报告> --cross-host-recover`。B 必须无本机记录，检查真实恢复日志、H.264 绘制、独立进程恢复检查不终止活跃视频及正常退出记录清空。需要一台解锁且画面持续变化的手机；静止画面可能只有 JPEG，严格 H.264 断言应失败并保留报告。A 模式会强制结束自己启动的测试应用，须接着完成 B 恢复；不要同时运行其他投屏。该路径模拟缺失旧主机记录，不能代替两台物理主机/Windows 包验证。范围及失败证据见 `docs/maintenance/windows-cross-host-capture.md`。

## 商店元数据网络失败验证

`test/bundles.test.cjs` 验证真实元数据 IPC 的超时回退、冷却、请求合并、缓存和本地字段保持；`test/online-bundle-info.test.cjs` 通过真实 Axios/本地 HTTP 与 HTTPS CONNECT 验证底层取消。构建后运行 `node script/check-store-fallback-live.mjs <证据目录>`，需要单台已授权设备及 WPS/bilibili。探针只选择两包，真实 HDC/IPC/UI 保留，以本地代理模拟无响应，再允许固定真实商店 API；验证三秒请求截止、列表/刷新、连接释放和冷却后真实元数据恢复。等待约 31 秒冷却，不修改全局代理，不保存屏幕/原始请求；无响应阶段不读取真实图标，在线阶段图标 URL 成功不等于已验收图片解码。说明见 `docs/maintenance/app-store-fallback.md`。

商店探针使用 `script/lib/live-probe-lifecycle.mjs` 管理验证截止和资源归属：超时后不再推进验证，等待晚到资源后逆序清理；应用关闭必须确认子进程退出，强杀或清理失败均不能报告通过。120 秒为验证阶段预算，总运行时间还包括有限的启动等待与清理。最终报告在清理后写入，`test/live-probe-lifecycle.test.cjs` 覆盖这些失败边界。

macOS 无证书开发包可运行 `npm run pack:mit -- --no-publish --adhoc-sign` 重建临时签名。发包预备 PR 的打包检查使用此命令。Release Build 禁止临时签名。`check-macos-install.mjs` 对从 DMG 复制的应用执行 deep/strict codesign 验证，失败阻止打包验收。它仍不代表 Developer ID、公证或 Gatekeeper 放行。

本机正式分发可使用钥匙串中的 Developer ID Application 身份，通过 `CSC_NAME` 指定团队部分、`APPLE_KEYCHAIN_PROFILE` 指定已验证的 notarytool profile，并设置 `APPLE_TEAM_ID`，再运行 `npm run pack -- --no-publish --release`，不追加 `--adhoc-sign`。证书/私钥和公证凭据不进入仓库。打包成功仍须核对 Developer ID、stapler 和 Gatekeeper，并验证最终 DMG 中的 app；操作与证据见 [macOS 分发签名](../../../../docs/maintenance/macos-distribution-signing.md)。

### iOS USB 开发验证

`npm run build:ios` 在资源缓存未命中时通过 [ios-cargo.mjs](../../../../script/lib/ios-cargo.mjs) 统一指定主机目标并读取 Cargo 的 JSON 构建报告。本地签名器取 `bin` 的 `executable`，USB 流库取 `cdylib` 的 `filenames`。两者都按清单路径、目标名称和类型核对唯一产物，支持 `CARGO_TARGET_DIR` 和 Cargo 配置中的 `build.target-dir`。预制签名器仍按 `build-info.json` 校验。修改构建和缓存逻辑后运行 `node --test test/ios-build-cache.test.cjs`。

两平台设备助手使用 `native/ios-device/ios-device.spec` 冻结。使用精简的 `requirements.lock` 和独立 Python 3.13 环境。`notices.py` 核对服务源码、PYZ、标准库归档、原生扩展和元数据，再按冻结实物生成声明。旧设备库、旧镜像库、pyimg4 和 pmd 网络库不应进入交付目录。即使预置签名器，也须运行 `script/build-ios-usb-stream.mjs` 的 `buildUsbStream()`。流库核验通过后立即按原文件名复制到本次构建的 `build/ios-provisioning/publish-*` 暂存目录。`IOS_USB_STREAM_LIBRARY` 只向 PyInstaller 传入该副本的绝对路径，避免共享 Cargo 输出目录时拿到其他构建的库。测试源码前从项目根运行 `cargo build --release --locked --manifest-path native/ios-usb-stream/Cargo.toml`。安装验收使用助手的 `--check-usb-stream` 检查动态库及 ABI，不连接设备。两平台还用本次构建的 venv 对已安装目录与对应安装器运行 [冻结清点](../../../../docs/maintenance/ios-frozen-inventory.md#安装验收接入)，读取 CI 日志的 `Installed iOS helper inventory:` 记录。变更 spec 会使设备助手构建缓存失效。Windows 冻结助手时排除 PyAV 的 `av` 模块。WDA 截图由渲染器绘制 PNG，ReplayKit 的 H.264 由 WebCodecs 解码。解开 Windows 安装器的 `app-64.7z` 后，用构建 venv 执行 `python script/audit-windows-ios-media.py <解包根目录> <清单.tsv> --expect-no-pyav`，可核对实际 DLL 导入、PYZ 模块及逐文件哈希。

macOS arm64 的 PR 打包检查和 `Release Build` 均运行 `npm run check:automation-package -- --keep-archive`。脚本将验收通过的原文件移入 `release/<版本>/scrcpy-plus-cli-<版本>.tgz`。PR 不上传该包。发行时，`cli` 步骤输出的 `sha256` 通过 `CLI_ARCHIVE_SHA256` 传给 `node script/check-release-attachments.mjs mac-arm64`。摘要缺失或不匹配时不会输出上传清单。仅 macOS 作业上传该通用 tgz。两个桌面平台各自生成安装包、更新元数据及验证报告。

CI 与 Release Build 共用 [ios-wda-artifact.yml](../../../../.github/workflows/ios-wda-artifact.yml)。仅 WDA 作业使用 `xcode-27` 和局部 `DEVELOPER_DIR` 选择 Xcode 27.2。构建前运行 `npm run ios:wda -- check-sockets`，在 Mac 上编译固定源码中的监听器，交替验证 128 次正常关闭与 TCP 重置，核对断开回调和套接字计数。上传前运行 `validate_ipa.py <IPA> --require-branding` 和 `audit-wda-materials.py` 的 `--ipa-only --no-bundled-testing` 检查。检查失败会阻止两个平台打包。两平台共用 `unsigned-wda`，桌面包只带未签名 IPA 和助手，不带 WDA 源码或本机签名缓存。详见[构建与验收边界](../../../../docs/maintenance/wda-apple-materials.md#xcode-272-构建复验)。

`npm run ios:wda -- build --unsigned` 从 `vendor/ios-wda/manifest.json` 固定来源编译 WDA 和 ReplayKit 扩展；无需签名但不能用于真机安装。显式 `run --udid ... --team ...` 才签名启动，保持专用 Runner 运行。脚本用局部 `DEVELOPER_DIR`，不修改 xcode-select。`node script/check-ios-ui.mjs [证据目录]` 使用真实 Electron、生产 React/PNG/WebCodecs 与模拟设备 IPC 验证双语界面；不能替代真机。详见 [iOS USB 文档](../../../../docs/scrcpy-plus/ios-usb-wda.md)。

[WDA 清单](../../../../vendor/ios-wda/manifest.json)的 `branding` 固定两份显示名、两条广播提示、图标目录、自有 PNG 和广播扩展 Xcode 资源配置的摘要。`npm run build:ios` 在复用缓存前对本机编译、`IOS_WDA_APP` 和 `IOS_WDA_IPA` 生成的未签名 IPA 运行相同的名称与图标校验。修改图标时用 `npm run gen:app-icons` 从品牌母版生成，按[维护说明](../../../../vendor/ios-wda/README.md#runner-name-and-icon)更新源图和清单摘要。升级 Xcode 或更换源图时，先核对 Runner、XCTest、广播扩展三处资源、主图标引用及 PNG 内容，再更新 `native/ios-device/validate_ipa.py` 中的预期值。

桌面 `build` 重建生成的 `dist/build`，排除 `build/ios-wda` 源码及签名缓存，避免复用旧发行目录时携带本地 Runner/签名产物。桌面准备开发分支通过 `npm run build:ios` 单独生成并复制 `resources/ios-provisioning`；只携带 unsigned WDA 输入和自包含 helpers，不复制上述签名缓存。构建工具链、账号安全、会话预约、续签与未验收事项见 [桌面准备记录](../../../../docs/maintenance/ios-desktop-provisioning.md)。

线上更新只读验证：`node script/check-release-source.mjs <预期.json> [报告.json]` 使用生产 ReleaseProvider 查询 Windows x64、Mac ARM 的稳定与预发布元数据，不下载安装包；预期 JSON 必须显式提供 stable/prerelease 的 version 和 updateAvailable，发布变化后需重新确认这些预期，示例见 `docs/maintenance/scrcpy-plus-rename/expected-dev2.json`。Harmony 用户手动重装 Plus；不提供旧地址解析或旧配置迁移代码。仓库改名状态见 [迁移记录](../../../../docs/maintenance/scrcpy-plus-rename.md)。

Windows NSIS 随包声明由 `script/pack.mjs` 的 Windows extraFiles 从 `vendor/nsis` 复制到安装目录的 `licenses/nsis`。只在仓库保留历史 `StdUtils-*` 材料。私有模板引入 `script/nsis/installer-helpers.nsh` 处理参数和启动，可单独运行 `script/check-nsis-helpers.ps1` 做无安装检查。两层插件和内嵌应用包用 `script/check-nsis-package.py` 复核。来源及安装、卸载复验见[组件记录](../../../../docs/maintenance/nsis-distribution.md)。

Windows 打包会先从随包源码应用补丁，以 MSBuild 的 Release Unicode / Win32 配置构建 `scrcpy7z.dll`。最终产物钩子核对嵌入插件的 SHA-256，再为安装器写入 `.nsis7z.sha256`。正式发布的 Windows 验证 JSON 保留该值。[重建入口](../../../../vendor/nsis/rebuild-nsis7z.py)

Windows 打包通过临时 NSIS 模板和 System 插件实现 Shell 快捷方式操作。修改快捷方式逻辑时同步复验两种安装模式、AppUserModelID、升级和卸载，详见[NSIS 组件记录](../../../../docs/maintenance/nsis-distribution.md#winshell-替换)。
