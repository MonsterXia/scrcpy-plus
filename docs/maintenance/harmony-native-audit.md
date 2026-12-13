# 鸿蒙原生资源交付核对

## 仓内文件核对

2026-12-13，基线 `f872aef9`。用 `git ls-files vendor/harmony-host vendor/native-video` 清点 [22 个跟踪文件](../../vendor/README.md#鸿蒙原生材料)。其中 9 个属于主机 libusb，另外 13 个为下载清单、校验值、说明和第三方声明。官方 HDC、SDK 原配库、Hypium 代理及六个视频库均在构建时取得。

- **libusb 1.0.26。** 重取 [OpenHarmony 固定修订](https://github.com/openharmony/third_party_libusb/tree/db68b08abad0202c528766dc9eb9b8881d74e221)的 tar 包和两份配置头。仓内 ZIP 的 28 个 tar 成员和 2 个配置头逐字节一致，含与外置文件相同的 AUTHORS、COPYING。ZIP、脚本、说明和三份库的 SHA-256 均符合[清单](../../vendor/harmony-host/libusb/manifest.json)。[Windows 补丁复算](hdc-distribution-provenance.md#libusb-重建输入)包含修改者和日期。保留 LGPL-2.1-or-later 及配套材料。
- **鸿蒙声明。** 对照[代理 cJSON](hypium-provenance.md#内嵌-cjson)和[视频库参考文件](../../vendor/native-video/embedded-reference-notices.txt)列出的 11 个固定修订，5 份不同的许可原文与对应 Git blob 一致。Windows x64、macOS arm64 和 x64 的 SDK 缓存各有两件原件，大小与摘要均匹配。按三个目标在内存中生成[鸿蒙声明](../../script/lib/harmony-native-notices.mjs)，逐份核对 Windows 的 8 份、各 Mac 目标的 7 份正文及六库摘要。Windows 额外包含 Winpthreads 对照声明。[桌面声明](../../script/lib/vendor-notices.mjs)中的 HDC libusb 专属段另与源码 ZIP 核对。
- **验收边界。** HOScrcpy 的项目 MIT 文本保留上游未填的版权占位符。wheel 所附 Apache-2.0 和内嵌组件的参考许可均不足以单独确认各个 ELF 的授权范围。仍需核实 [SDK 拆分和重签](hdc-distribution-provenance.md#官方预编译-hdc)、[代理](hypium-provenance.md#生产代理的适用范围)及[六库](hoscrcpy-provenance.md#固定修订的许可对照)的实际构建输入、随包分发和设备复制。本轮未重新编译三库，也未验正式签名安装包或真机。

Windows x64、Node 24.24.0。下列检查确认 HDC 3.2.0f、13 个资源逐项匹配、另 4 个 libusb 文件通过专项检查。报告保留 `redistribution: unverified`。在 Windows 常规临时目录运行测试，67 项通过，2 项因依赖 POSIX 权限或 C 编译环境跳过。

```sh
node script/check-host-libusb.mjs resources/hdc
node script/audit-harmony-native.mjs resources win32-x64
node --test test/host-libusb.test.cjs test/audit-harmony-native.test.cjs test/device-archive-preparation.test.cjs test/native-video-resources.test.cjs test/native-video-archive.test.cjs test/build.test.cjs test/release-pack.test.cjs
```

## 主机 libusb 的声明与替换

2026-12-13，基线 `10fcf956`。Windows 和显式签名的 macOS 包继续使用 [libusb 1.0.26](../../vendor/harmony-host/libusb/libusb-README.md) 及其配套源码。开发版 macOS 原装 SDK 用的是 1.0.28，本节不将 1.0.26 的材料用于后者。动态库替换及修改说明参照 [LGPL 2.1 第 2、4、6 条](../../vendor/harmony-host/libusb-COPYING)，HDC 可执行文件和 SDK 的授权仍按[上游核查](hdc-distribution-provenance.md#官方预编译-hdc)单独跟进。

- [重建脚本](../../vendor/harmony-host/libusb/rebuild-libusb.py)在应用 Windows 根集线器清零补丁时，把项目名、变更日期和原因写入实际编译的 `windows_winusb.c`。标记在替换语句同一行，保留上游行号。源码 ZIP、三份库及其摘要不变，脚本摘要已更新到 [manifest](../../vendor/harmony-host/libusb/manifest.json)。旧 Windows 工作区需运行 `npm run init` 刷新材料。
- [安装检查](../../script/check-host-libusb.mjs)在现有完整摘要、Mac 签名和版本核验之外，遇到同级 `app.asar` 会核对源码 ZIP 内的 AUTHORS、COPYING 与 ASAR 的 HDC 专属声明。两者须与仓内参考原文一致，HDC 段须唯一。不能借用 [Android USB](android-usb-relink.md) 的另一份相同 LGPL 文本。无 ASAR 的 SDK 初始化目录仍只核对库、重建材料和 HDC 版本。
- 本机 Windows 已安装 dev.5 及 dev.7 Windows EXE、macOS arm64 ZIP 的解包资源，均通过专属声明和 ZIP 两个成员复核。其他样本信息见[历史成品表](android-usb-relink.md#历史成品和替换实验)。三者的 ZIP 都为 `e93f5d98f7612f2faf8808297a5c5589339c6a94570adb9f2d54dd0ef94ecf06`，重建脚本和说明仍为旧版 `bdb0de147bb0…`、`cf1e9fec03f7…`。两份 Windows DLL 相同（`a1c0de25859a…`），不含当前修复。Mac 的已签库 `b4076bd3c5d5…` 与仓内 arm64 原件按 LIEF 0.16.4 对照，UUID 相同，`__TEXT,__text` 摘要均为 `0941732e5d1e3e37ce3c170c3d6e2e14e377ea170be2a48e2cafc315ee421d33`。本轮未在 macOS 运行系统验签。

### Windows 替换验证

使用独立目录和 MSYS2 MinGW64 GCC 16.2.0，分别按基线和本次脚本从源码 ZIP 编译到**相同绝对路径**。前后两份 DLL 的 SHA-256 均为 `112a946726375613095ea7e7088e0170e1b60d92d71418cdcccd0082a824eca1`。另一个路径产物为 `710bc7e3e1a0611bc338bfdf5428f1fae2bc0babeb89454d63bfff41f9898985`，PE ImageBase 不同。将后者放在私有 HDC 副本旁，旧版和新 SDK 的 `hdc.exe -v` 分别返回 `3.1.0e` 和 `3.2.0f`。这验证了替换库的启动兼容性，未复现 [LLVM-MinGW 20250114](https://github.com/mstorsjo/llvm-mingw/releases/tag/20250114) 生成的随包 DLL。原 HDC 3.2.0f 和清单内 `08ffa236129f…` 的 DLL 在本轮临时 ASAR 装配中另通过安装检查。

复验时将 `$resources` 指向安装目录的资源子目录，`$compiler` 指向编译器绝对路径。只在新的临时目录测试版本，不接管现有服务。Windows x64、Node 24.24.0、锁定依赖，新增 Mac 索引回归前，以下五组测试共 49 项通过，1 项 POSIX C 编译夹具按平台跳过。下一步按发行工具链与同提交正式安装包逐一比对，补 macOS 重签、已加载模块路径和实体设备连接实测。

```powershell
node script/check-host-libusb.mjs (Join-Path $resources 'hdc')
$copy = New-Item -ItemType Directory -Path (Join-Path $env:TEMP ([guid]::NewGuid().ToString()))
python -B (Join-Path $resources 'hdc/rebuild-libusb.py') win-x64 $copy.FullName --cc $compiler
if ($LASTEXITCODE -ne 0) { throw 'libusb build failed' }
Copy-Item -LiteralPath (Join-Path $resources 'hdc/hdc.exe') -Destination $copy.FullName
& (Join-Path $copy.FullName 'hdc.exe') -v
node --test test/android-usb-sources.test.cjs test/host-libusb.test.cjs test/device-archive-preparation.test.cjs test/release-pack.test.cjs test/build.test.cjs
```

## 任务 D 设备组件复验

2026-12-13，基线 `10fcf956`，实现 `3833513d`、`f1e4195b`。**生产代理切换为华为云 ARM64 1.1.3，六个视频库和选择顺序不变。** 本轮在 Windows x64 验证了原件、初始化升级、装配与离线回放。拆分交付授权、正式安装包和真机仍待验。

| 验收项 | 本轮证据 | 待核实范围 |
| --- | --- | --- |
| [Hypium](hypium-provenance.md#内嵌-cjson) | 当前 wheel、缓存和暂存代理的 SHA-256 均以 `6a76d604` 开头。独立保留 wheel 许可，声明列出内嵌 cJSON 1.7.18 的版本参数及 MIT 原文。旧 ZIP 三个成员与两平台 dev.5 记录分别对照。 | wheel 的许可文件未逐项说明独立 ELF 及其内嵌材料的适用范围。需核准第三方随包分发与设备端复制。 |
| [HOScrcpy](hoscrcpy-provenance.md#sdk-与桌面部署对照) | 六个 ELF 在固定 wheel、SDK JAR、准备目录及历史两平台记录中匹配。核对了两个客户端的单库选择、传输及协议证据，补入 gRPC、OpenHarmony 对照署名和 libc++ 许可。 | 仍需逐库构建输入、第三方材料及适用通知，确认拆出随桌面分发、改名及复制到手机的依据。 |
| 设备和应用 | 本机 HDC 3.2.0f 在独立回环端口 29841 返回 `[Empty]`，hdckit 枚举 0 台，已关闭该服务。未发现可用的 DevEco 模拟器。 | 未在本提交运行模拟器、真机或正式安装包。历史 [1.1.3 模拟器](hypium-device-agent.md#arm64-113-在-uitest-6023-上的实测)及[视频真机](native-video-deployment.md)结果各限于原记录的版本和设备。 |

### 原件与回放

用 Windows x64、Node.js 24.24.0、npm 11.21.3、Python 3.13.5，独立工作树及专用 npm 缓存。先以 `npm version --json` 确认 npm 使用的 Node 版本，再运行 `npm ci --no-audit --no-fund` 和 `npm run init`。切换前已按锁文件安装，切换后依赖和锁文件未变。用 `npm run build:vendor` 重编 hdckit。`npm run init` 从华为云下载固定 wheel，将原有 1.1.0 三文件缓存换为 1.1.3 代理与许可。再次执行命中缓存。

1. 按[原 18 份清单](harmony-device-provenance.md#离线复验)及[补充的 28 份清单](hypium-provenance.md#离线复验)获取归档，使用 TSV 文件名。两个核验程序分别检查 18 和 32 份，其中 4 份重复。检查 74 条 wheel RECORD 和 dev.5 两平台摘要。另核对 9 份 cJSON 参考原件、[27 份头文件及配套资料和十份许可原件](hoscrcpy-provenance.md#复验)。内存翻转音频和 gRPC 头、LLVM 许可、SDK JAR、cJSON 头和仓内 cJSON 许可各一位，六例均被拒绝。
2. 设置下面的环境变量后，[代理安装测试](../../test/hdckit-agent-install.test.cjs)将历史 ZIP 和生产 wheel 中固定摘要的两份代理作为普通文件。Git for Windows 的 `usr/bin/sh.exe` 在临时目录执行 hdckit 生成的检查和发布命令，模拟 HDC 上传和 `pidof`。冷装、上传中断保留旧版、重试升级、发布应答丢失后重入、回退旧客户端不降级等测试通过。高层会阻止在同一 HDC 端点重放结果未确认的写入。缺少 Git sh 的 Windows 环境会跳过对应的 shell 用例。
3. [视频部署测试](../../test/native-video-deployment.test.cjs)分别调用实际准备器导入 wheel 和 SDK。冷启动还复用代理下载的 wheel，视频准备器拒绝被改动的归档及未显式指定为离线来源的 SDK。模拟前五项加载失败、第六项可用，逐项核对发送文件、远端校验路径、启动名称和清理顺序。这里的设备响应和帧均由夹具提供，未在主机上加载 ELF。用例中的第六项成功仅用于走遍六条分支。

只重放这两组测试需要 `uitestkit_sdk-1.1.0.zip`、`xdevice_devicetest-26.0.0.500-py3-none-any.whl` 和 `hosScrcpy-1.0.18-beta.jar`。在独立 PowerShell 终端中将 `$folder` 指向归档目录。

```powershell
$env:SCRCPY_PLUS_HARMONY_DEVICE_ARCHIVES = (Resolve-Path $folder).Path
node --test --test-concurrency=1 test/hdckit-agent-install.test.cjs test/native-video-deployment.test.cjs
Remove-Item Env:SCRCPY_PLUS_HARMONY_DEVICE_ARCHIVES
```

### 装配和回归

在独立目录用 `prepareArchive` 将同一固定 wheel 的 URL 指向本地文件，验证首次导入、过期文件替换和移除下载来源后的缓存复用。两种视频输入输出的十个文件逐项相同。用 [stageHarmonyResources 和 verifyStagedHarmonyResources](../../script/lib/harmony-host-resources.mjs) 装配 Windows 资源，[审计](../../script/audit-harmony-native.mjs)的 13 项通过，报告保留 `redistribution: unverified`。对暂存副本的七个 ELF 分别在偏移 4096 翻转一位，每次封装检查和审计都拒绝，恢复后再验通过。主机 USB 的四项内容由独立检查负责，本轮未复验。

在任务 D 的历史提交 `f1e4195b`，按当时的构建入口将 `vendorNotices(root)`、换行及 `harmonyNativeNotices(root, platform, arch)` 写入临时目录的 `THIRD_PARTY_NOTICES.txt`。用锁定的 `@electron/asar` 的 `createPackage`、`extractFile` 逐目标封装读回，核对整份文本与代理、视频的四项原文。下表仅为本次 Windows 上模拟目标的声明文件，通用声明改变后摘要会变化。

| 目标 | 字节 | SHA-256 |
| --- | ---: | --- |
| win32-x64 | 324380 | `8f66e3cdb83682035bf08923589bd5543c86651a210c613325dda2460532e246` |
| darwin-arm64 | 320784 | `4582af7507e93f284551081a3ecc31878c471fbf1742f2836127fe8753d3e309` |
| darwin-x64 | 320782 | `c09cc228925ce9a28d9fb9fb953ae81ee6c1fd5ffd42d765dd9830e47833eb7e` |

- 原件回放 53 项通过，包含上述两个测试文件中的常规用例。另跑 47 个定向测试文件，536 项通过、3 项因 POSIX 权限或 shell 条件跳过。覆盖控制、JPEG 与 H.264 切换、视频断线重试、设备变更和安装检查。Windows 使用 Git sh 和本地回环，限制 Node 测试并发为 4。
- [旧守护恢复](../../test/uitest-connection.test.cjs)通过实际控制类与模拟设备响应验证。替换文件缺失、摘要不符、后台预热或 8012 有其他客户端时不打断旧服务。前台确认空闲后才恢复所记录的进程、安装 1.1.3 并复用转发。再次连接不重装。同族较新补丁仍按版本复用，不能据此推断设备已有文件与随包文件逐字节相同。
- `node --test --test-concurrency=4 test/*.test.cjs` 通过 2,931 项、跳过 18 项。`node script/test-licia.mjs` 和追加 `--fallback` 各通过 606 项、4 项待测。各轮有重叠，不相加。
- `npm run lint`、`npm run check:i18n`、`npm run check:types`、`npm run build:main` 通过。Vite 6.4.6 产物含生产代理和六库的完整摘要，未包含旧镜像 1.1.0 摘要。三个投屏探针和模拟器探针仅通过语法检查。

下一轮在明确授权范围后，用专用真机分别验冷启动和已有服务，核对设备端实际摘要、触控、文字读回、布局、JPEG 重开、H.264 首帧和回退。用同一提交的两平台安装版验全新安装、旧版升级及回退，再验 USB 拔插和无线中断后重新连接、旧进程及端口和文件清理。记录系统、架构、UITest 版本与实际选中的库。

## 当前构建和安装

2026-12-13，基线 `94cc7ae0`。构建从三个资源目录读取清单中的普通文件，将核验过的字节写到干净的暂存目录。多余的本地缓存文件不会进入暂存。封装前核对三个目录的完整成员集合和 SHA-256。本轮把视频目录纳入和 HDC、Hypium 相同的[检查流程](../../script/lib/harmony-host-resources.mjs)，补入 [wheel 许可](../../vendor/native-video/xdevice-devicetest-LICENSE)。

- [Windows 安装检查](../../script/check-windows-install.ps1)在安装当前版本后执行审计和 libusb 核对，覆盖全新安装、用户更新及所有用户安装。作为升级起点的旧版使用自己的材料，跳过当前版本对照。
- [macOS 安装检查](../../script/check-macos-install.mjs)对从 DMG 安装或升级的应用运行 `--signed-hdc`，以初始化缓存的 HDC 为签名前原件。HDC 和 libusb 核验通过后才允许清理 HDC 进程。
- [安装烟测](../../script/smoke-app.mjs)另核对 ASAR 中的完整声明。主机线程库和视频库依赖的对照许可随声明交付。脚本通过不能说明再分发许可已核准。

2026-12-13，[官方 HDC 3.2.0f](hdc-distribution-provenance.md#官方预编译-hdc) 与旧代理 1.1.0 的组合已经在以下目标复验。重新装配 Windows x64、macOS arm64 和 macOS x64 的隔离目录。当时 Windows 审计 14 项并独立核对 4 项重建库材料，两个 Mac 目标各核对 15 项。三份临时 ASAR 声明读回均与生成文本一致，包含选中归档的 NOTICE 摘要及 HDC 和 libusb 许可原文。Windows 实测隔离端口服务及空列表。Mac 尚待运行[专项检查](../../.github/workflows/hdc-libusb.yml)。旧 `dist` 和正式安装包不在本轮验证范围内。

### 切换官方 HDC 之前

Windows x64 上用 Node 24.24.0 及锁定依赖，从原缓存取 HDC 和生产代理，用仓内重建的 libusb 及材料、华为云 wheel 的六个视频库组装隔离目录。通过构建暂存和封装前检查。原生审计报告 14 个文件完全匹配，另四个 libusb 文件按重建清单逐一验证。对临时副本的 `hdc.exe`、代理、一个视频库和 wheel 许可各翻转一位，封装检查与审计均拒绝。三目标声明均生成，只有 Windows 含 Winpthreads 对照原文。模拟安装脚本覆盖审计失败、清理顺序和升级路径。未在这次工作区构建同源签名包或测试实体设备。

本次本机开发缓存 `resources/hdc` 已更新为清单内的重建 DLL（`08ffa236129f…`）及三份材料，视频缓存已同步说明和两份许可。原 `dist` 不变。使用当前源码构建的主进程确认包含代理路径、预期摘要及不匹配时的拒绝逻辑。另将三目标各自的完整声明写入临时 ASAR 并解出，字节一致。下文和[早期缓存检查](hdc-distribution-provenance.md#直接来源与本机差异)保留旧状态。

## 历史基线

2026-12-12，`bd2aa676` 的 [HDC 构建来源核查](hdc-distribution-provenance.md)及[设备文件交叉比对](harmony-device-provenance.md)补入 Windows 旧缓存、临时装配结果和华为云发行包证据。各项验证范围见[核查表](mit-source-audit.md#复验范围)。

[只读脚本](../../script/audit-harmony-native.mjs)用当前源码固定的成员摘要核对缓存、暂存或已安装应用中的 `hdc`、`uitestkit_sdk` 和 `native-video`。初始化和构建校验的是签名前的输入。[安装验收](../../script/check-host-libusb.mjs)验证重建的 libusb 和材料，并运行 HDC 查询版本。这里补查重签后的 HDC 是否仍对应同一份镜像原件，以及设备代理、六个视频库和随附文件在交付后有无漂移、缺件或旧文件残留。

## 复验

使用与待验包相同提交的源码和已安装的 npm 依赖。第一个参数直接指向资源目录。检查期间保持目录静止。下列命令分别用于 macOS 暂存、Windows 暂存或安装、用 `--adhoc-sign` 或 `--release` 打包的 macOS 应用。Windows 例中的 `$RESOURCES` 为实际资源路径。

```sh
node script/audit-harmony-native.mjs dist/resources darwin-arm64
node script/audit-harmony-native.mjs "$RESOURCES" win32-x64
node script/audit-harmony-native.mjs "/Applications/Scrcpy Plus.app/Contents/Resources" darwin-arm64 --signed-hdc resources/hdc/hdc
node --test test/audit-harmony-native.test.cjs
```

保留原装配对的 macOS 包和开发缓存沿用第一种调用，按实际目录替换 `dist/resources`。Intel Mac 初始化兼容目标为 `darwin-x64`。签名模式需要在 macOS 上运行，最后一个参数取自同架构的初始化缓存或签名前的暂存目录。原件必须匹配固定的完整 SHA-256。默认模式不接受重签差异。

退出码 0 表示本次范围内的文件相符，1 表示发现差异或某项核对失败。这两种情况均输出 JSON。资源子目录不可读时，脚本将原因记入 `problems`，继续核对其余目录。HDC 原件能读取但摘要不符也返回 1。调用参数无效、资源根或基准读取失败时返回 2，仅向标准错误输出原因。基准包括 `--signed-hdc` 指定的原件，缺失、不可读、非常规文件或超过 16 MiB 均无法使用。

检查 `problems` 和 `files` 获取差异路径、原因和实际摘要。`archivePins` 记录预期 ZIP、默认 wheel 及离线 SDK 的 URL 和摘要。六个视频库的 `source` 和 `sdkSource` 分别列出两个来源中的路径。仅凭最终字节无法区分本次使用的归档。审计脚本不下载、解压、运行 HDC 或写入被验文件。`redistribution` 始终为 `unverified`。

## 比对边界

| 来源 | 比对内容 |
| --- | --- |
| [初始化归档](../../script/resources.mjs)和[成员表](../../vendor/harmony-host/members.json) | 复用 [harmonyMembers](../../script/lib/harmony-host-resources.mjs) 的平台映射。逐字节摘要核对 HDC、Hypium 1.1.3 及 wheel 许可。报告列出 wheel 内的确切路径。macOS 暂存还包括原装共享库。 |
| [HOScrcpy 清单](../../vendor/native-video/manifest.json) | 按长度及 SHA-256 核对六个 ELF。将交付的 manifest、README、HOScrcpy LICENSE 和 wheel 许可与仓内原件比对。两种归档的对照证据见[设备来源](harmony-device-provenance.md)。 |
| [重建 libusb 输入](../../script/lib/host-libusb.mjs) | Windows 和 macOS 重签模式将库和三份重建材料列于 `separateLibusbCheck`。本脚本只核对这四项的名称和普通文件类型，内容与加载验收由原有安装流程负责。 |

三个目录均要求名称和成员集合精确匹配，拒绝大小写别名、符号链接及多余子目录。其他资源目录、ASAR、可执行权限、设备加载和安装升级行为不在范围内。

重签时只从已核对的原件解析薄 64 位 Mach-O 的 `LC_CODE_SIGNATURE` 和 `__LINKEDIT`。签名起点必须不变，签名前所有字节均需相同，只有签名长度、段文件长度和按页取整的段映射长度按交付文件大小重新计算。再对实际路径运行系统 `codesign --verify --strict`，成功才记录 `signed-content`。签名者身份、公证及完整应用的签名仍按[发行流程](../../script/lib/macos-release.mjs)验收。

## 2026-12-12 本机证据

基线 `e0779695`，macOS 27.2.1 arm64，Node 22.22.3。实物来自已有缓存和历史应用。已核对 dev.7 标签 `889245ce` 至基线的镜像成员表和 HOScrcpy 清单、说明均无变化。

| 输入 | 观察结果 |
| --- | --- |
| 本机初始化缓存和 `dist/resources` | 两处各 14 个文件 SHA-256 完全相同。HDC 原件 4,353,312 字节，SHA-256 为 `b492a64a6d4ba8fc95f10d791b7a182d2c00b068763aa87b4fd0ae15dbdd05c1`。 |
| 已安装的 1.0.5-dev.7 | HDC 4,354,224 字节，SHA-256 为 `aa88cb2149f3390446b4581e3527fdb7261d513c6801c48aec93211197d5747f`。签名起点 4,301,296，内容配对与系统验签通过，其余 12 项完整摘要相符。 |
| 本地临时签名的 1.0.5-dev.6 | HDC 4,310,896 字节，SHA-256 为 `5d57aca8ef2396f98e55aaa73195f030b5f47ea1a46ca30437005986f6003e76`。签名起点相同，内容配对与系统验签通过，其余 12 项完整摘要相符。 |

dev.7 的 `libusb-README.md` 和 `rebuild-libusb.py` 对应旧标签，摘要与当前基线不同。上述结果只覆盖列出的供应方文件。未对本次基线重新打包。Windows、Intel Mac 和错误输入由[合成回归](../../test/audit-harmony-native.test.cjs)覆盖，仍待同提交两平台正式签名包、升级与真机复验。

[HDC](harmony-host-provenance.md) 的确切 SDK 和构建输入、[Hypium](hypium-device-agent.md) 1.1.0 对应的原始发行包、[HOScrcpy](hoscrcpy-device-libraries.md) 六个 ELF 的构建来源及各自再分发范围仍待确认。保留现有许可与声明。
