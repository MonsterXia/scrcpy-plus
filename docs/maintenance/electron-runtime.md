# Electron 桌面运行库

## Windows 候选包使用系统 D3DCompiler

2026-12-13，基线 `c4ee17fb` 的本地工作树。Windows x64 候选包不再分发 `d3dcompiler_47.dll`。[微软说明](https://learn.microsoft.com/en-us/gaming/gdk/docs/features/common/packaging/packaging-framework-packages?view=gdk-2604)列出 Windows 10 自带此组件。[解包钩子](../../script/lib/electron-runtime-notices.mjs)仅在 Electron 45.0.0 私有 `win-unpacked` 目录核对普通文件、链接数与下文的固定 Redist 摘要，验证后移除该副本。路径、架构或文件变化会中止打包。保留官方 ZIP、开发版运行库、系统目录及 macOS 包原状。

- 在 [NSIS 最小样例](nsis-distribution.md#windows-候选包移除-stdutils)里对解出的 `app-64.7z` 运行下文的 `--installed`，报告为 `d3dCompilerDelivery=not-bundled`。官方 ZIP 摘要仍为 `ae53887a23bb640369c93dbd38c408a2af5c0deb86f2fa76c6c244cb444b7f47`。程序代码段、FFmpeg、两份上游声明与五份配套材料均匹配。包内说明见 [SOURCES.md](../../vendor/electron-runtime/SOURCES.md)。
- 本机 `--probe-system-d3d` 在三份独立配置下编译 WebGL2 着色器，三次均读回 `[0,255,0,255]`。RTX 5070 Ti 的 ANGLE D3D11 先加载官方 ZIP 内副本，再加载 `System32` 的 10.0.26100.10248，SHA-256 为 `0cf25282b3e88be18e08dde1033ad8ecbd6e238251a0e480cffce0c8e7b5b093`。强制 ANGLE SwiftShader 的第三次也只观察到系统副本。系统摘要仅记录现场结果。
- [安装验收](../../script/check-windows-install.ps1)要求旧版 dev.5 升级前存在应用副本，新装及升级后均无残留。待验同提交的完整产品、最低支持 Windows 版本、其他 GPU 和驱动、真实投屏视频及升级。强制软件渲染只覆盖该渲染路径，未模拟显卡故障时的自动切换。
- Windows 历史包复验在 `--installed` 后加 `--legacy-bundled-d3d`，只接受已登记版本的随包材料和原始 DLL。本机 dev.5 用历史模式通过，默认规则拒绝。下文 SDK 分发条件仍适用于评估历史包及未来恢复捆绑的提案。

## 任务 F · Windows SDK 与运行库复验（2026-12-13）

基线 `10fcf956`，Windows x64 build 26300、Node 24.24.0、Python 3.13.5、Electron 45.0.0。以下实物均为历史版本。新声明和重建脚本另在隔离目录验证。**发行方的 SDK 许可与下游协议仍待确认。** 下文描述候选改动前的生产包。

### Microsoft D3DCompiler 的范围

本次重新下载 [Microsoft.Windows.SDK.CPP 10.0.28000.2270](https://www.nuget.org/packages/Microsoft.Windows.SDK.CPP/10.0.28000.2270)，nupkg 的 SHA-256 为 `0a4887a64d1b17128f9ffd80032f20debabf943f34eea927aac00cc46cb32879`。其中 nuspec 要求接受许可，链接到[微软 SDK 条款](https://aka.ms/WinSDKLicenseURL)。[本次取到的 RTF](https://download.microsoft.com/download/0/F/F/0FF2B061-47DD-4F55-89B6-FD1D8C44F14D/sdk_license.rtf) 摘要与下方 `dd07eb17…` 一致。

- 第 2(a)(i) 条引用的 [REDIST 清单](https://learn.microsoft.com/en-us/legal/windows-sdk/redist)列出 Classic Windows 应用的 `Redist/D3D/x64/d3dcompiler_47.dll`，要求有效 SDK 许可及未改动的目标代码，排除 Universal Windows 应用。走这一路径时保留微软原件及原签名。包内 `c/bin/10.0.28000.0/x64/` 的同名 DLL 虽同为 4,753,864 字节，摘要为 `f290f7027426e42ede0a0487de394ce9e06bbc57db0525163f2e24220915169d`，不属于本次对照的 Redist 原件。Chrome 的 `dxcompiler.dll` 是另一组件。
- 对照第 2(a)(ii)–(iii) 条，发行方需要核实自身的 SDK 授权依据、应用增加的主要功能、有效版权标识、适用的安装程序限制、分销商和外部用户接受至少同等保护条款的机制，以及对微软的抗辩、赔偿等安排。还需复核平台限制、标识保留、商标和排除许可等约束。当前 [NSIS 配置](../../script/pack.mjs)与[随包说明](../../vendor/electron-runtime/SOURCES.md)未提供上述接受记录。上游带有 DLL、摘要相符、Authenticode 有效，均不足以替发行方作出承诺。该专有文件不随 Electron 或自有代码取得 MIT 许可。
- 当时的可选方案是停止附带这个 DLL，让受支持的 Windows 系统提供它。[微软对 SDK 副本的说明](https://learn.microsoft.com/en-us/windows/win32/directx-sdk--august-2009-)要求避免把 SDK 中的 DLL 放入系统目录。本次只将临时解压的 Electron 中的该文件改名，用[隐藏窗口探针](../../script/check-electron-d3d.mjs)分别编译 WebGL2 着色器、绘制一个绿色像素并读回 GPU 进程加载的模块路径。RTX 5070 Ti、ANGLE D3D11 两次均为 `[0,255,0,255]`，先加载解包目录的 `f5c95e91…`，后加载 `System32` 的 10.0.26100.9974（SHA-256 `81494adc53aae6a9b2cda729da5d20b0d15bffcb663dff7ae0242cab2e1f1a58`）。本次试验仅覆盖当时的主机环境，后续结果见本页开头。

### 实物、源码与替换

| 样本 | 本轮复核 |
| --- | --- |
| Windows 本机安装 `1.0.5-dev.5`，以及 [dev.7](https://github.com/MonsterXia/scrcpy-plus/releases/tag/v1.0.5-dev.7) NSIS 解包目录（安装器 SHA-256 `c0ee1d8e51b67cf6c90da8318ab35a9f3f815c1d4672ffae064cc9456fac5335`） | 分别用下表官方 ZIP 和更新前的四份重建材料校验，通过 Windows 原生句柄读回、EXE 两段、两份声明和 FFmpeg 全字节检查。DLL SHA-256 为 `cdf2b70f0f0a97c9840af1466dd86a90e564c98f6892d783635cf9c3b303d613`。D3DCompiler 同时匹配 SDK Redist 和官方 ZIP，dev.7 文件的微软 Authenticode 验签为 Valid。没有重新安装 dev.7。 |
| macOS arm64 dev.7 ZIP（SHA-256 `d7fe7cd32a365a87f46f8bf39563d4867dbcef8c2571b514444148800eaa3469`） | Windows 上从 ZIP 读回 Framework 45.0.0、两份声明、原四材料和 FFmpeg。两份声明与官方 ZIP 相同。成品库 `d99920b9…` 与下方既有 macOS 安装记录逐字节摘要一致，官方库仍为 `12a01fa5…`。本轮未在 macOS 重验签名、统一重签或解码。 |
| 新材料模拟暂存 | 从 Windows dev.7 复制 EXE、两个目标 DLL 及两份声明到隔离目录，调用实际 [retainElectronNotices](../../script/lib/electron-runtime-notices.mjs) 写入新四材料，通过带 SDK 与 FFmpeg 源码的完整检查。原 dev.7 按新摘要被拒于 `SOURCES.md`，未修改历史制品。 |

重新浅取 [Chromium FFmpeg](https://chromium.googlesource.com/chromium/third_party/ffmpeg/+/9db86ce5b5b454dfc96c435f9f0723012980c37f/)。[核验脚本](../../script/check-electron-replacement.py)按固定提交和树检查 11,114 个路径的 Git blob 可用性，校验 LGPL 原文、两份平台 HTML 中的 FFmpeg 声明与 `CREDITS.chromium`（SHA-256 `903a6faa336b60d419bc6eb2bcffe4ca8bd9446735e5de4fcc901c80e9f22327`），分别核对 Chrome `win/x64`、`mac/arm64` 配置的 GPL、NONFREE、VERSION3 开关为零。在私有副本应用随包补丁后 `BUILD.gn` 为 `52271b59775f510d3fcb03dfd1b694789d92508ce2a63dba63fe18497635e2c9`。核验读取指定修订对象，不采信本地未提交文件。保留对应源码归档时还须核实完整 GN 输入、相关依赖及实际提供方式。

MSYS2 MinGW64 GCC 16.2.0、make 4.4.1。原脚本只静态链接 libgcc，生成的 DLL 还从 `libwinpthread-1.dll` 导入 `clock_gettime64` 和 `nanosleep64`。开发机 Android SDK 路径中的同名 DLL 容易掩盖缺件。[新脚本](../../vendor/electron-runtime/rebuild-ffmpeg.sh)将工具链支持库静态链接进用于试验的共享 DLL，并用 objdump 检查导入表。替换库仅供本地验证，继续随包提供官方 Electron 的 FFmpeg。精简重建与完整供应商构建的差异和适用限制见下文。

从空目录重建 DLL（本次 SHA-256 `15637b5606bd6c65c9bbd5cc55a962a00e78ad45f8842e87c7d9db19bc68bc16`），仅导入 bcrypt.dll、KERNEL32.dll 和 msvcrt.dll。将探针进程 PATH 限为 System32 和 Windows 目录，在同一份临时官方运行库执行[渲染器解码](../../script/check-electron-ffmpeg.cjs)。官方 WAV、FLAC 和替换后的 WAV 均返回 8,192 帧单声道，首样本约 0.0625，替换后 FLAC 按配置返回 EncodingError。此次没有测试改动已签名安装包后的启动和更新。

### 复验方式

按[随包说明](../../vendor/electron-runtime/SOURCES.md)准备 Git 仓库和精简重建库。官方 Electron ZIP 摘要见下表。下载 [SDK NuGet 原包](https://api.nuget.org/v3-flatcontainer/microsoft.windows.sdk.cpp/10.0.28000.2270/microsoft.windows.sdk.cpp.10.0.28000.2270.nupkg)和前述 RTF。核验过程可离线运行，Windows 使用 PowerShell。

```powershell
python -B script/check-electron-replacement.py runtime.zip --installed "$env:INSTALL_DIR" --ffmpeg-source ffmpeg-src --windows-sdk sdk.nupkg sdk.rtf
python -B script/check-electron-replacement.py runtime.zip --probe-system-d3d
python -B script/check-electron-replacement.py runtime.zip ffmpeg-build/ffmpeg.dll
node --test test/electron-runtime.test.cjs
```

前一条安装检查只读，Windows 默认核验原始 ZIP 含有 D3DCompiler 且应用目录无同名文件，附加参数分别在报告中产生 `ffmpegSource` 和 `windowsSdk`。省略参数不能证明本地源码或 SDK 已验。macOS 仅附 `--ffmpeg-source`，原生签名检查仍需 macOS。两种替换探针仅在临时解压的官方运行库执行。历史定向 Node 3/3，内含 Python 12 项通过、2 项按 Windows 权限跳过，覆盖同名 DLL、条款漂移、Git 修订与补丁、声明和图形探针错误结果。正式验收须在同一提交的两平台成品复跑并保留输入与报告。

## 发行 ZIP 的许可原文

基线 `21dbe0fe`，Electron 45.0.0，electron-builder 26.15.3。在 macOS arm64 上验证两份官方 ZIP 的 SHA-256 与锁定 npm 包的 `checksums.json` 相同。Windows dev.5 安装器（SHA-256 `1393c7b383f60550c4d7f6168c65bd34dc79fdacf6e2afd086652b80a99b7d46`）的内层 app-64.7z 已保留两份原文。macOS 打包器在应用改名时删除解包目录下的两份原文，本机已有 dev.5 开发包的 Contents/Resources 也缺这两份文件。[运行时下载](https://github.com/electron/electron/releases/tag/v45.0.0) · [打包器源码](https://github.com/electron-userland/electron-builder/blob/512a57ec9bcda593d3e0970bd2b9a33a63beeb57/packages/app-builder-lib/src/electron/electronMac.ts)

| Electron 45.0.0 | 发行 ZIP SHA-256 | LICENSES.chromium.html 字节数 | HTML SHA-256 |
| --- | --- | ---: | --- |
| Windows x64 | `ae53887a23bb640369c93dbd38c408a2af5c0deb86f2fa76c6c244cb444b7f47` | 5705935 | `7dac8267ac6da8d959cfe88f5f055b18a397f10230380b5329125e167bf5639b` |
| macOS arm64 | `896c3a50b148e89a158dca08a6996a022ddf39b23aac871e107f5b4087f8caa9` | 5598206 | `214152f78cc0b611f63ff8faefcc6670c4605ffbff05f092bb671e6df80ce741` |

两份 ZIP 的 LICENSE 均为 1096 字节，SHA-256 均为 `5154e165bd6c2cc0cfbcd8916498c7abab0497923bafcd5cb07673fe8480087d`。两个 HTML 中均有 ffmpeg、DirectX-Shader-Compiler、SwiftShader 和 Vulkan Loader Components 条目。条目存在只证明上游收录相应声明；各平台最终链接的组件另需映射。

macOS 的 afterExtract 在签名前从本次实际解包目录复制原文到应用 Contents/Resources，文件名为 LICENSE.electron.txt 和 LICENSES.chromium.html。Windows 使用安装目录的同名文件。在 macOS arm64 用上述 ZIP、实际 hook 和 electron-builder 的 dir 目标封装最小 Electron 应用，两份输出逐字节匹配。正常项目安装验收从 NSIS 安装目录或 DMG 中安装的应用读取文件，核对 npm 的 Electron LICENSE 及该平台完整 HTML 的摘要。更新 Electron 时须从新 ZIP 重取摘要。[安装验收](../../script/smoke-app.mjs)

复验时用当前架构对应的 ZIP 运行以下命令。将 NOTICE_DIR 指向上述平台的实际安装目录或应用 Resources。Windows 可在 Git Bash 中执行。

```sh
shasum -a 256 "$ELECTRON_ZIP"
unzip -p "$ELECTRON_ZIP" LICENSE | cmp - "$NOTICE_DIR/LICENSE.electron.txt"
unzip -p "$ELECTRON_ZIP" LICENSES.chromium.html | cmp - "$NOTICE_DIR/LICENSES.chromium.html"
```

回退本项会恢复原 macOS 打包行为，并需同步撤销新增的安装包声明断言。锁定源码、共享库替换和最终签名包的验收仍按组件记录跟进。[dev.5 逐文件清单](dev5-native.tsv)

## 从锁定源码复验共享库

声明保留已由 [PR #203](https://github.com/MonsterXia/scrcpy-plus/pull/203) 合入 `09bc5924`。候选 `71eefc4e` 的 Windows x64 NSIS 和 macOS arm64 ad-hoc DMG 均完成从 dev.5 升级后的安装实测，lint、全量应用测试及 WDA 构建通过。[CI 46844638749](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46844638749)

本项从 `09bc5924` 核对运行库。两个发行包在应用资源的 electron-runtime 目录中附[来源与重建方法](../../vendor/electron-runtime/SOURCES.md)、LGPL 2.1 原文、Electron 的完整 FFmpeg 补丁及小范围重建脚本。Windows 安装包资源位于 resources，macOS 位于 Contents/Resources。安装 smoke 对各文件与仓库原文逐字节比较。更新 Electron 须同步核验来源和目标配置。

- 用 Gitiles 归档恢复 FFmpeg 源码得到 Git tree `92494155280ad804b8f3da29425fb0b32b6c27e4`。另用 Git 按修订浅取，Electron 补丁可直接应用，补丁 SHA-256 为 `e2f63a2036ffa803db9a50dfec74c4f5628abc476cb44a5ede9d7e775bc7b238`。两平台 Chrome 配置的 ffversion.h 都标为 `git-2026-08-25-e5441fe421`。官方 macOS 库的 av_version_info 返回此串，avcodec/avformat/avutil 的版本分别为 63.8.101、63.6.100、61.6.100。avcodec_license 返回 LGPL version 2.1 or later，avcodec_configuration 返回 NULL，与 GN 定义一致。
- 对官方 Windows 和 macOS ZIP 的 HTML 分别定位 ffmpeg、DirectX-Shader-Compiler、SwiftShader、Vulkan Loader Components。解码对应 pre 元素的 HTML 实体，统一 CRLF/LF 并去首尾空白后，8 个正文逐字对应锁定版本的 CREDITS.chromium、LICENSE.TXT、LICENSE.txt、LICENSE.txt。Windows DLL 与历史成品的 SHA-256 见[逐文件清单](dev5-native.tsv)。
- 从 Microsoft.Windows.SDK.CPP 10.0.28000.2270 的 nupkg 读取 c/Redist/D3D/x64/d3dcompiler_47.dll，4753864 字节，SHA-256 为 `f5c95e919b4ffa1ac71049cd45b9f986d2965e6888395ca2806337985334fa56`，与 Electron ZIP 和 dev.5 一致。nuspec 指向的 SDK 条款 RTF 的 SHA-256 为 `dd07eb178e00c6bba4148457fc00ff77cd4887eb521d504186fe59c9ec8bbe62`。其引用的 REDIST 列表明确列出 Classic Windows 应用的同一路径。目标发行方仍需核实适用 SDK 许可和发行条件。[NuGet 归档](https://api.nuget.org/v3-flatcontainer/microsoft.windows.sdk.cpp/10.0.28000.2270/microsoft.windows.sdk.cpp.10.0.28000.2270.nupkg) · [微软清单](https://learn.microsoft.com/en-us/legal/windows-sdk/redist)
- 只读挂载 SHA-256 为 `4af31579a0f94495e4522665b955ea058707407420b258831b6a1441cf786e14` 的 dev.5 DMG。在临时副本上移除签名后，FFmpeg 与 ZIP 副本仅第 1242 字节不同，SwiftShader 仅第 1962 字节不同，均在 __LINKEDIT 的 vmsize。两组 LC_UUID 各自一致，SwiftShader 的 ICD JSON 两份 SHA-256 同为 `d717d915e31e7c27948b80b36ab34e2d897888114c5c7d0af835f93eb53e58f5`。Windows ICD 同名文件在 ZIP 的 SHA-256 为 `32d83ff113fef532a9f97e0d2831f8656628ab1c99e9060f0332b1532839afd9`。
- 在 macOS arm64 上从同一 FFmpeg 修订重建精简 dylib。Electron 45 官方库解码 WAV、FLAC 均得到 8192 帧单声道，首样本约 0.0625。只更换共享库后 WAV 输出一致，FLAC 按构建配置返回 EncodingError。复验命令为 `python3 script/check-electron-replacement.py "$ELECTRON_ZIP" "$REBUILT_LIBRARY"`，Python 3.11+。脚本先校验整 ZIP，仅在私有临时目录替换，再次启动真实 Electron 渲染进程。CI 的 verify_electron_runtime 输入在两套原生系统上从源码重做该试验。

官方产物的 GN 目标及实际版本可以追溯。精简库用各宿主的编译器和不同的配置构建，验证了同源替换的行为。供应商完整编译命令、PGO 输入和逐字节重建，DXC、SwiftShader、Vulkan 的本地编译产物比对，以及修改后正式签名产品的验收须分项记录。本项回退会移除随包重建材料和对应断言，保留 #203 的两份上游声明。

## 安装版 FFmpeg 与官方 ZIP 配对核验（2026-12-12）

以 `e0779695` 为基线。[替换探针](../../script/check-electron-replacement.py)新增只读的 `--installed` 模式。此前的安装 smoke 核对声明和重建材料，解码试验使用独立解开的 Electron。现在还可直接从安装目录读回共享库，检查它与同一份官方 ZIP 的关系。使用 Python 3.11+，不启动应用。将 `ELECTRON_ZIP` 指向上表中对应平台的完整 Electron ZIP，另发的独立 FFmpeg ZIP 无法通过此检查。

```sh
# macOS arm64
python3 script/check-electron-replacement.py "$ELECTRON_ZIP" --installed "/Applications/Scrcpy Plus.app"
# Windows x64，Git Bash 中将 INSTALL_DIR 指向含 ffmpeg.dll 的安装目录
python script/check-electron-replacement.py "$ELECTRON_ZIP" --installed "$INSTALL_DIR"
# 安装 npm 依赖后运行离线回归
node --test test/electron-runtime.test.cjs
```

脚本核对根包与锁文件中的 Electron 版本。两种模式都在私有临时目录保存 ZIP 快照，按写入快照的字节计算 SHA-256，后续只读这份快照。需预留一份压缩包的临时空间。安装核验读取 ZIP 的 version、LICENSE、LICENSES.chromium.html 和 FFmpeg。安装目录中的声明须逐字节匹配。仓库与安装目录的四份[重建材料](../../vendor/electron-runtime/SOURCES.md)分别对照脚本中固定的 SHA-256。安装文件通过同一描述符验明类型并读取。POSIX 按目录逐级禁止跟随链接，Windows 用 [CreateFileW](https://learn.microsoft.com/en-us/windows/win32/api/fileapi/nf-fileapi-createfilew) 打开重解析点本身并拒绝此类文件，另核对解析路径和句柄对应的文件身份。核验期间应暂停安装或升级，各文件的读取时间可能不同。

- Windows 比对 DLL 全部字节，同时核对 `Scrcpy Plus.exe` 与 ZIP 中 `electron.exe` 的 [PE](https://learn.microsoft.com/en-us/windows/win32/debug/pe-format) 代码段 `.text` 和只读数据段 `.rdata` 的 SHA-256。electron-builder 的 winPackager 和 resEdit 会在资源段写入应用自身的 FileVersion、ProductVersion 和图标。通过匹配两段内容检查 Electron 构建，允许应用资源与签名不同。JSON 的 `executableSectionSha256` 记录两段摘要。
- macOS 核对 Electron Framework 的 CFBundleVersion，对两份 dylib 的临时副本执行 `codesign --verify --strict`，移除签名后用相同标识 `ffmpeg` 作 ad-hoc 签名，再对比全文件摘要。这一步消除了签名长度对 `__LINKEDIT` 的影响。输出 JSON 包含平台、版本、ZIP、四份材料及库的摘要。

在 macOS 27.2.1 arm64 上，现有 Scrcpy Plus `1.0.5-dev.7` 安装版与本机缓存的 Electron 45.0.0 macOS ZIP 通过核验。另对安装的 .app 执行 `codesign --verify --deep --strict` 通过。两份声明与上表相符，四份材料均与基线一致。

| libffmpeg.dylib | SHA-256 |
| --- | --- |
| 官方 ZIP 原件 | `12a01fa5453c31f492e4570d9a7cda17d3d547e2c93039b84a226acdf29887b0` |
| dev.7 安装原件 | `d99920b9fb3b524a464fae4f35589dc274853d8d9f0f0e98bd3a56355adde1f0` |
| 本机统一签名后的两个副本 | `a573647edd5ac4776f9d85a8badc20bf5eed540b983e60663233975a198f279c` |

在临时目录对 ZIP 原库重新签名，核验通过。将版本串 `git-2026-08-25-e5441fe421` 的末字节改成 `0` 后重新签名，系统验签通过，配对核验拒绝。两次核验前后输入均未变化。实现依据仓内安装路径、ZIP 实物及[签名器副本比对方法](../../script/ios-sign/kit.py)。[离线回归](../../test/electron-runtime.test.cjs)将两份 ZIP 摘要与 npm 包的 checksums.json 核对，检查[重建工作流](../../.github/workflows/electron-runtime-probe.yml)选用的版本和 FFmpeg 修订，并执行[合成输入测试](../../test/test_electron_runtime.py)。更新运行库或随包材料时应先复核来源、补丁、构建配置与实物，再更新固定值。

复审时用合成 PE 复现了 DLL 相同、EXE 混用版本的误判，另复现了校验后替换 ZIP、打开前换入符号链接两种竞态。新回归覆盖上述情形和原地改写 ZIP。临时删除重签调用时，原测试通过，新测试能捕获遗漏。另在 macOS 上用本机 app-builder-lib 的 `editWindowsResources` 改写 `electron-winstaller/vendor/7z-x64.exe` 临时副本的版本资源，整文件摘要改变，两个目标段的摘要保持一致。

本次 Windows 证据限于 npm 摘要、合成安装目录及上述 PE 样本。Windows 原生文件句柄、实际 Electron EXE 和两平台目标提交的正式包仍需复验。库内容匹配不证明供应商源码可逐字节重建，也不替代整包签名身份、公证和许可审查。未重编 Electron 或 Chromium，未重跑替换解码试验。
