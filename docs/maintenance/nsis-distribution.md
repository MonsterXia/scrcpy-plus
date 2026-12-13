# Windows 安装器与卸载器的来源

## Windows 候选包移除 StdUtils

2026-12-13，基线 `c4ee17fb`，本地工作树。新安装器和卸载器均不嵌入 StdUtils.dll，不采用下文的静态 CRT 试编版。对旧版的许可判断保持不变。仓内保留原始材料，`licenses/nsis` 排除五份 `StdUtils-*` 文件，保留与其他组件共用的 LGPL 原文。

[私有模板](../../script/lib/nsis-shortcuts.mjs)引入[安装辅助脚本](../../script/nsis/installer-helpers.nsh)，只覆盖 app-builder-lib 26.15.3 离线向导实际使用的四个宏。由新 `TestParameter` 宏处理的开关按完整名称匹配，上游直接调用 `GetOptions` 的路径保留原有解析行为。`/D=` 与 `_?=` 后的路径不解析为开关。分别用 [CommandLineToArgvW](https://learn.microsoft.com/en-us/windows/win32/api/shellapi/nf-shellapi-commandlinetoargvw) 和 [PathGetArgsW](https://learn.microsoft.com/en-us/windows/win32/api/shlwapi/nf-shlwapi-pathgetargsw) 读取参数与原始尾部，用 NSIS FileFunc 取父目录。普通启动使用 ExecShell，提权内层交给 UAC 外层，直接以管理员运行时委托[桌面 Shell](https://devblogs.microsoft.com/oldnewthing/20131118-00/?p=2643)。若找不到桌面，返回失败并禁止改用管理员进程直接启动应用。更新 builder、引入在线安装或更改架构时须重验调用范围。

用固定工具包的 makensis 和 nsis-resources 中的 x86-unicode 插件目录，在交互桌面运行无安装探针。省略 `-Desktop` 可只测参数与路径。

```powershell
$env:NSISDIR = $nsisRoot
& ./script/check-nsis-helpers.ps1 -Makensis "$nsisRoot/makensis.exe" -PluginDirectory "$nsisResources/plugins/x86-unicode" -Desktop
python -B test/test_nsis_stdutils.py
```

- 探针识别向导使用的七个开关 `updated`、`force-run`、`allusers`、`currentuser`、`keep-shortcuts`、`no-desktop-shortcut` 和 `delete-app-data`。带空格目录、大小写、等号值、前缀误匹配、两种目录尾部、栈和寄存器保持、父目录与空启动目标检查均通过。启动宏和直接桌面 Shell 两次只打开隐藏探针自身，子进程均收到 `--updated`。针对 `/S /allusers` 和带空格的 `/D=` 路径连续检查 20 轮，均能区分安装范围和更新开关。另用临时 `.lnk` 复验两种启动路径，均能传入 `--updated`。
- Windows x64，Electron 45.0.0、electron-builder 26.15.3、NSIS 3.0.4.1、资源 3.4.1、7-Zip 26.01。用上述模板、生产解包钩子与重建的 `scrcpy7z.dll` 封装最小 Electron 样例。安装器 SHA-256 为 `a2f48d2e255a49faa5f063b50f1d1e64d4d39e1fe22361dea089f77e80f19cf9`，内嵌卸载器为 `1420f1fbe4b344d22e83b73c7b8c6e86ba56065533e53142275c2665e4bb07e5`，本次解压插件为 `cc91f5d7cdac175a08bc413b727a14693582efa2108cfc2b63d0b676b229dcf3`。
- [成品检查](../../script/check-nsis-package.py)通过两层 zlib x86 Unicode stub 及 5 + 4 个 DLL 摘要。两层共用 nsDialogs、nsExec、System 和 UAC，外层另有 scrcpy7z。内嵌 `app-64.7z` 和 `win-unpacked` 均无 StdUtils 与 [D3DCompiler](electron-runtime.md#windows-候选包使用系统-d3dcompiler)，13 份 NSIS 和 5 份 Electron 材料逐份一致。成品检查也会拒绝应用包内重新出现的 DLL 和旧插件附件。

本机 Node 24.24.0 的 `npm test` 复跑通过，应用测试 2,968 项通过、18 项跳过，Licia 两种模式各 606 项通过、4 项待测。`npm run lint` 含国际化检查通过。首次全量运行的模拟安装目录不存在，现已改为[独立临时目录](../../test/audit-harmony-native.test.cjs)，并验证旧包允许、升级后拒绝根目录 D3DCompiler 或子目录 StdUtils 残留。

[首次完整 Windows 验收](https://github.com/MonsterXia/scrcpy-plus/actions/runs/49116545434/job/151089013947)在 `7b36c75a` 上通过 dev.5 升级、当前用户覆盖安装和卸载，随后全机安装异常退出。复核发现 [NSIS 3.04 的 `&wN` 结构字段](https://github.com/NSIS-Dev/nsis/blob/cf6265dd8e3647c183e4fbbc9b14ec80b7951817/Contrib/System/Source/System.c#L1340-L1386)按固定长度读取，而 [Windows 参数接口](https://learn.microsoft.com/en-us/windows/win32/api/shellapi/nf-shellapi-commandlinetoargvw#remarks)只保证单个参数以空字符结尾。现按锁定版 `multiUser.nsh` 的做法限制字符串复制长度。日志没有故障调用栈，无法唯一归因。上方样例使用修正后的脚本。完整产品复验结果见 [PR #371](https://github.com/MonsterXia/scrcpy-plus/pull/371)。

**待验**　对同一提交的完整产品，在一次性 GitHub 托管 Windows 运行器复验[安装、升级和卸载](../../script/check-windows-install.ps1)，覆盖 dev.5 残留、当前用户、所有用户、快捷方式和 Jump List。另在可交互环境验 UAC 取消、提权内外层交接、`--updated --force-run` 和直接以管理员运行后的用户身份。以上样例未执行产品安装或卸载。

## 历史基线与上游归档

本组件以主干 `21dbe0f` 为基线，覆盖 x64 安装包内实际分发的 x86 Unicode NSIS 代码、插件和模板。历史样本为 [dev.5 Windows EXE](../releases/1.0.5-dev.5-evidence.json)，大小 196214947，SHA-256 为 `1393c7b383f60550c4d7f6168c65bd34dc79fdacf6e2afd086652b80a99b7d46`。macOS arm64 上使用 7-Zip 26.04、Python 3 和下列官方归档实测。[上游归档、SHA-256 与下载地址](../../vendor/nsis/sources.tsv) · [逐 DLL 成品哈希](dev5-native.tsv) · [随包声明和各源码目录](../../vendor/nsis/README.md)

| 实际载荷 | 复核结果 |
| --- | --- |
| System、nsDialogs、nsExec | 三个 DLL 均与 nsis-3.04.zip 中的 x86-unicode 原件、electron-builder 的 nsis-3.0.4.1 工具包成员逐字节一致。对应 NSIS 3.04 源码包的三个 Contrib 子目录。System 的 x86 Call.S 有单独的 MIT 声明。 |
| StdUtils | 与 1.14 原版 ZIP 的 Plugins/Unicode/StdUtils.dll 一致。独立 sources.tbz2 包含 Visual C++ 项目、源码、库和上游打包工具。保留 LGPL-2.1-or-later、原件经插件接口调用的作者说明，以及 Base64、BLAKE2、RHash 的各自声明。 |
| UAC | 与作者 ZIP 的 Plugins/x86-unicode/UAC.dll 一致，History.txt 首项是 0.2.4c（20150526）。源码、资源和 zlib/libpng 条款均在同一归档。 |
| nsis7z | 与 19.00 插件归档的 Plugins/x86-unicode/nsis7z.dll 一致。插件包装代码的作者声明为 LGPL，未指定版号。该归档的 License.txt 仅说明 LZMA SDK 为 public domain。按 19.00 专节把 lzma1900.7z 的 C、CPP 配入插件树，VS 工程的 174 个 ClCompile 输入均能定位。当前证据为作者随版本提供的源码映射，逐位重编译未验。 |
| WinShell | 两层 DLL 都与 20121005 原版 ZIP 的 Unicode 成员一致。ZIP SHA-256 为 `34e111f8aacf64c540d848fd06b9d6f3e2c10cb825ec9329a01d1141973e749b`，只含两个 DLL。[历史归档](https://nsis.sourceforge.io/mediawiki/images/5/54/WinShell.zip)。作者页写 Freeware，未给出源码或具体的再分发条款。目标发行仍需权利人提供这两项，或另行替换安装时的快捷方式 AppUserModelID 和卸载时的清理行为。[作者页面](https://nsis.sourceforge.io/mediawiki/index.php?title=WinShell_plug-in&oldid=25687) |
| 安装器及卸载器的外层 | 两者均为 Deflate、非固实、NSIS 3 Unicode。NSIS 3.04 的 strlen_8192 ZIP 与 builder 工具包的 Stubs/zlib-x86-unicode 同为 `aed7cb7405345d69121485184cf59b608686e144a19f5cf579b1adf5d97f7328`。原 stub、安装器及卸载器 PE 的 .text、.rdata、.data 三段均一致；.rsrc 随产品资源变化。Source/exehead/SConscript 在 zlib 分支选用 Source/zlib/INFBLOCK.C。NSIS 的 COPYING 同时收录其他可选模块的许可。 |
| 内部应用数据 | 外层以 Copy 保存 $PLUGINSDIR/app-64.7z（195643906 字节，`f3be2d0ee6681e75b42ff92b5b7698ae57609d01607c00558051d29d4fadce83`）。7-Zip 报告非固实、7338 块、LZMA2:20、LZMA:20 和 BCJ2。构建侧由 app-builder-lib 的 archive 与 7zip@1.0.0 工具链压缩，安装时由 nsis7z 解包。 |
| 卸载器输入 | 26.15.3 的 NsisTarget 以 BUILD_UNINSTALLER、UNINSTALLER_OUT_FILE 和默认 installer.nsi 生成卸载器，模板包括 assistedInstaller.nsh、multiUser.nsh、common.nsh 与 uninstaller.nsh。installer.nsi 引入 NSIS 的 MUI2.nsh，Modern UI 2 随附 Joost Verburg 的单独许可。固定 npm tgz 的 templates/nsis 与标签提交 512a57ec 的同目录逐文件一致。生成的 EXE 再嵌入安装器。dev.5 的 $R0/Uninstall Scrcpy Plus.exe 为 170822 字节，`9ccb63f4a60ea3a133a0f798e2f8886f8a5a3c821606a0163e4b5e60033be6af`。其六个 DLL 与外层同名文件逐字节一致，nsis7z 只在安装器中。[构建代码](https://github.com/electron-userland/electron-builder/blob/512a57ec9bcda593d3e0970bd2b9a33a63beeb57/packages/app-builder-lib/src/targets/nsis/NsisTarget.ts) |

## 当前 Windows 打包的派生解压插件（2026-12-10）

从 `0ec20a66` 上的修复开始，Windows 打包使用[随包源码、补丁和重建脚本](../../vendor/nsis/README.md)生成独立的 `scrcpy7z.dll`。打包完成后将安装器中的插件与本次构建输出逐字节摘要核对，卸载器按版本核对上游插件。发布工作流将匹配过的插件摘要写入 `verification-win-x64.json` 的 `nsis7zSha256`。

复验当前安装包时，从对应构建的验证 JSON 取值，运行 `python script/check-nsis-package.py "<installer.exe>" --nsis7z-sha256 "<nsis7zSha256>"`。Windows 安装验收还传入 `--installed "<install-dir>"` 核对随包源码资料和卸载程序。旧版本继续按其历史清单复验。

## 复验

在仓库根目录指定已核对发行哈希的 WIN_EXE 和空的 AUDIT 临时目录。脚本只展开插件和卸载器。使用 Python 3.11+ 及 PATH 上的 7zz 或 7z。

```sh
python3 script/check-nsis-package.py --dev5 "$WIN_EXE"
# 检查内部压缩参数只取单个成员，无需展开应用。
7zz x "$WIN_EXE" "-o$AUDIT" '$PLUGINSDIR/app-64.7z'
7zz l -slt "$AUDIT/"'$PLUGINSDIR/app-64.7z' | head -20
```

下列命令从固定归档复查来源（已有同名下载可直接复验）。七个上游 DLL 的输出应分别匹配 dev5-native.tsv 的 NSIS outer 行。

```sh
REPO=$PWD
cd "$AUDIT"
tail -n +2 "$REPO/vendor/nsis/sources.tsv" |
while IFS="$(printf '\t')" read -r file hash url; do
  test -f "$file" || curl -fLsS --retry 3 -o "$file" "$url" || exit 1
  printf '%s  %s\n' "$hash" "$file" | shasum -a 256 -c - || exit 1
done
for plugin in System nsDialogs nsExec; do
  unzip -p nsis-3.04.zip "nsis-3.04/Plugins/x86-unicode/$plugin.dll" | shasum -a 256
done
curl -fLsS -o WinShell.zip https://nsis.sourceforge.io/mediawiki/images/5/54/WinShell.zip
printf '%s  %s\n' 34e111f8aacf64c540d848fd06b9d6f3e2c10cb825ec9329a01d1141973e749b WinShell.zip | shasum -a 256 -c -
for plugin in UAC WinShell; do
  unzip -p "$plugin.zip" "Plugins/x86-unicode/$plugin.dll" | shasum -a 256
done
unzip -p StdUtils.2018-10-27.zip Plugins/Unicode/StdUtils.dll | shasum -a 256
7zz x -so Nsis7z_19.00.7z Plugins/x86-unicode/nsis7z.dll | shasum -a 256
unzip -p nsis-3.04-strlen_8192.zip Stubs/zlib-x86-unicode | shasum -a 256
```

历史 Windows 包在应用安装目录的 licenses/nsis 下提供可读声明、固定归档索引及两个离线插件源码 ZIP。StdUtils 保留 VS 工程、源文件、头文件和 Unicode 插件 API 库。上游发行打包用的 Date.exe、Zip.exe、非目标 ANSI 库和 VC6 开发库均排除。包内补入 Unicode NSIS 2.46 的 ExDLL/pluginapi.c、关联头文件、SConscript 与 COPYING。将固定 setup.exe 的 Examples/Plugin/nsis/pluginapi.lib 与 StdUtils 的 nsis_pluginapi_unicode.lib 各自提取唯一 COFF 对象，`llvm-objdump -dr` 比对所有指令与重定位目标一致；pluginapi.h 与 nsis_tchar.h 逐字节一致。两个 .lib 的整文件哈希不同。

**StdUtils 的 CRT 待核项。** 固定源包中的 `msvcrt_vc6.lib` 同时含导入记录和有机器码的 COFF 对象。按完整成员名[复验六项记录](#stdutils-和-vc6-对象复核)后，四项与原版 Unicode DLL 匹配。源码 ZIP 排除了整份开发库，有相应工具链使用权的构建者可按下节历史说明在本机恢复。尚缺实际链接图及涵盖所用对象的再分发依据。

nsis7z 按作者 19.00 说明合并插件与 SDK 的 C、CPP，保留两个上游目录的原始文件内容。对已缓存归档运行 `python3 script/prepare-nsis-sources.py "$AUDIT" "$AUDIT/rebuilt"` 可重建两份 ZIP，解开后可逐成员比对。

## StdUtils 和 VC6 对象复核

2026-12-13，任务 F 基线 `10fcf956`，Windows x64。**该基线使用原版 StdUtils 1.14。** [作者发行页](https://github.com/lordmulder/StdUtils/releases/tag/1.14)列出的插件许可为 LGPL-2.1-or-later。[作者补充说明](../../vendor/nsis/StdUtils-Clarification.txt)讨论通过插件接口使用原版 DLL 的情形。上游 `Release_Unicode|Win32` 工程显式引用 `msvcrt_vc6.lib`，未随源码归档提供该开发库的微软再分发条款。微软的 [VC6 文档](https://learn.microsoft.com/en-us/cpp/windows/redistributing-visual-cpp-activex-controls?view=msvc-140)指向光盘的 `Common\Redist\Redist.txt`，该页说明的是 ActiveX 控件。[当前再分发说明](https://learn.microsoft.com/en-us/cpp/windows/redistributing-visual-cpp-files)和 [VS 2022 清单](https://learn.microsoft.com/en-us/visualstudio/releases/2022/redistribution)也不能用于确认 VC6 对象的许可。需取得实际工具链对应的授权文件及发行范围，或核准替代构建。

历史归档保留 StdUtils 1.14，Copyright 2004–2018 LoRd_MuldeR。原版 Unicode DLL 文件版本为 1.1.4.0。使用对应工具链并具备使用权时，在 `Contrib/StdUtils/StdUtils.sln` 选择 `Release_Unicode|Win32`，从 2018-10-27 源归档恢复 `Contrib/StdUtils/lib/msvcrt_vc6.lib`，SHA-256 为 `3efc3ddf045a459a2b6403f0b821be2cb7c316ffca67dddddb346cea7a9e4f63`。见[历史组件材料](../../vendor/nsis/StdUtils-Clarification.txt)及 [Apache 声明](../../vendor/nsis/StdUtils-Apache.txt)。This product includes software developed by the Apache Group for use in the Apache HTTP server project (http://www.apache.org/).

**历史 dev.7。** [发行记录](https://github.com/MonsterXia/scrcpy-plus/releases/tag/v1.0.5-dev.7)对应 `889245ceb737c34f9e80354acaf4fe686778d368`。EXE 共 220750228 字节，SHA-256 为 `c0ee1d8e51b67cf6c90da8318ab35a9f3f815c1d4672ffae064cc9456fac5335`。按 `release-validation.json` 的 `nsis7zSha256` 运行[成品检查](../../script/check-nsis-package.py)，外层 6 个、卸载器 5 个 DLL 摘要及两层 stub 代码均通过。内嵌卸载器 SHA-256 为 `e59a12aba3b33738f5305746a29404c81d57eebe1d4866ab0e33fdc1550b7e63`。解开应用数据，`licenses/nsis` 的 18 个文件与基线一致。未运行该安装器。

- 两层 StdUtils DLL、作者 ZIP 的 Unicode 版本和 `nsis-resources-3.4.1.7z` 的 x86-unicode 成员均为 `b72e9013a6204e9f01076dc38dabbf30870d44dfc66962adbf73619d4331601e`。
- [来源检查](../../script/check-nsis-stdutils.py)核对三个固定归档与离线源码 ZIP 的摘要。75 个文件中 69 个逐字节匹配作者源码，6 个匹配 Unicode NSIS 2.46 源码。LGPL、作者补充说明、Apache、BLAKE2、RHash 五份随包声明均与仓内副本逐字节相同。对照上游原文时按空白分词，Apache 段从 `Base64.cpp` 提取。
- 按[微软 COFF 格式](https://learn.microsoft.com/en-us/windows/win32/debug/pe-format#archive-library-file-format)解析长文件名表，另用 VS 2022 `lib /extract:build\intel\dll_obj\<名称>.obj` 和 `dumpbin /headers` 复核长度。只比文件名后缀会把 `ulldiv` 也算作 `lldiv`，同理会混淆 `ullshr` 与 `llshr`。此前的两项有符号对象记录已更正。

| VC6 对象 | 完整 .text 字节数 | 原版 DLL 文件偏移 | 下述 v143 试编 DLL 文件偏移 |
| --- | ---: | --- | --- |
| chkstk | 47 | `0x12ce0` | 未命中 |
| ulldiv | 104 | `0x12c70` | `0x32b90` |
| lldiv | 170 | 未命中 | `0x32ca0` |
| ullshr | 31 | `0x12c30` | `0x32c80` |
| llshr | 33 | 未命中 | 未命中 |
| llshl | 31 | `0x12c50` | `0x32b70` |

### 不使用 VC6 开发库的替换试验

[重建脚本](../../script/nsis/rebuild-stdutils.py)仅在新目录展开固定离线 ZIP，保留改动标记和源码。使用当前工具链的 `/MT`、默认 DLL 入口及 SDK 资源头，命令行参数通过 [CommandLineToArgvW](https://learn.microsoft.com/en-us/windows/win32/api/shellapi/nf-shellapi-commandlinetoargvw) 读取并一次释放。VS 2022 Build Tools 14.44.35207、SDK 10.0.26100.0 生成的 DLL 共 280576 字节，SHA-256 为 `e49e1bdb21af6c10dab2be70ea662b11eb043231c8545b6305bbf35db6c808e4`。本次链接图中 `chkstk`、`llshl`、`ullshr`、`ulldiv` 和 `lldiv` 指向 `LIBCMT`。试编时没有 VC6 开发库，仍有三项与原 DLL 及该库的对象同时匹配。单凭匹配字节不能认定历史链接来源。试编摘要及偏移只代表这次本地构建。

复验时按上节准备并校验归档。下例中 `$audit` 为归档目录的绝对路径，`$notices` 指向解出的 `licenses/nsis`。将固定的 `nsis-3.0.4.1.7z` 和 `StdUtils.2018-10-27.zip` 分别解至其下的 `tool` 和 `original`，在按锁文件安装依赖的仓库根目录运行。

```powershell
python script/check-nsis-package.py $installer --legacy-stdutils --nsis7z-sha256 4279578017a88c5a27388ae4fa0817427892000c107e9a8c334a296d085ce851
python test/test_nsis_stdutils.py
python script/nsis/rebuild-stdutils.py "$audit/rebuilt"
$trial = "$audit/rebuilt/Contrib/StdUtils/trial"
python script/check-nsis-stdutils.py $audit --notices $notices --compare "$trial/StdUtils.dll"
$header = "$PWD/node_modules/app-builder-lib/templates/nsis/include/StdUtils.nsh"
foreach ($plugin in @("$audit/original/Plugins/Unicode", $trial)) {
  $exe = "$plugin/probe.exe"
  & "$audit/tool/Bin/makensis.exe" /V2 "/DOUT=$exe" "/DPLUGIN=$plugin" "/DHEADER=$header" script/nsis/stdutils-probe.nsi
  if ($LASTEXITCODE) { throw 'probe compilation failed' }
  $run = Start-Process -FilePath $exe -ArgumentList '--updated /currentuser /D=C:\Path With Spaces' -WindowStyle Hidden -Wait -PassThru
  if ($run.ExitCode) { throw "probe failed $($run.ExitCode)" }
}
```

[离线回归](../../test/test_nsis_stdutils.py) 6 项通过。两版 DLL 的 59 个导出名称一致。[无安装操作的探针](../../script/nsis/stdutils-probe.nsi)各通过 6 项断言，覆盖参数有无、带空格的 `/D=`、父路径与空目标启动错误。用 7-Zip 解出两个探针的 `$PLUGINSDIR/StdUtils.dll`，分别与所指定 DLL 一致。编译器仍报告上游 `CleanUp.h` 的 C4081 和进程句柄格式的 C4477。未测真实提权、降权启动、安装升级或卸载。

若采用试编路线，需核准使用的 MSVC 静态运行库分发条件，处理编译警告，随修改版提供对应源代码、修改说明与适用的 LGPL 材料，更新两层插件摘要检查，最后在一次性 Windows 运行器以同提交安装包复验。当前试验不接入正式打包，历史成品和试编探针都不能计为候选验收。

## 目标制品实测

[PR #210](https://github.com/MonsterXia/scrcpy-plus/pull/210) 经非实现者独立复核后合入 `5f8ad50e`。2026-12-02，[Windows x64 验收](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46845629399/job/143341364559) 从提交 `c51fa423` 构建安装器，在临时安装目录从 dev.5 升级并启动应用。安装器 SHA-256 为 `e44c1942956b58cf294330db50748854d8a5fa72a17704e4562432a18b7bd993`，其内嵌卸载器为 `e261f2c02b1cc0cfddeb1c8e95bb15a1685845ffd6630691ad2dda68addf40b2`。

两层 PE 代码段与 zlib stub 匹配，安装器 7 个、卸载器 6 个 DLL 的哈希均通过。安装后的卸载器与内嵌副本一致，`licenses/nsis` 的 16 个文件（含两份离线源码 ZIP）与仓库逐字节一致。当前用户静默卸载后，应用程序、卸载器及该目录均已清除。[同一提交的单测、lint、WDA 和两平台封装](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46845629399)均通过。

历史 WinShell DLL 仍缺对应源码与明确再分发条款，本页下节记录其替换。StdUtils 的 CRT 对象授权仍待确认。此组件验收无需物理设备；正式签名由发行流程另验。

回退本组件可撤销 Windows extraFiles 条目、组件材料、对应验收脚本与文档。

## WinShell 替换

从 `62d80ebd` 拆出。26.15.3 的 include/installer.nsh 有 5 处写入 AppUserModelID、2 处清理原快捷方式，uninstaller.nsh 有 2 处清理快捷方式、1 处清除 Jump List。Windows 打包时在独立临时目录生成模板，只替换这三种调用，沿用 builder 的安装模式、更新、保留已删除快捷方式、菜单目录迁移和桌面快捷方式开关。安装器和卸载器共用 [NSIS 实现](../../script/nsis/shortcuts.nsh)，通过 System 插件调用 Windows Shell 接口。[AppUserModelID](https://learn.microsoft.com/en-us/windows/win32/shell/appids) · [清除自动目的地](https://learn.microsoft.com/en-us/windows/win32/api/shobjidl_core/nf-shobjidl_core-iapplicationdestinations-removealldestinations) · [解除快捷方式固定](https://learn.microsoft.com/en-us/windows/win32/api/shobjidl/nn-shobjidl-istartmenupinnedlist)

历史 dev.5 使用 `--dev5` 清单。新制品要求安装器 6 个、卸载器 5 个已知 DLL，两个清单均排除 WinShell。Windows CI 读取实际 .lnk 的目标、参数和 System.AppUserModel.ID，检查当前用户及所有用户的桌面、开始菜单、更新时保留用户删除的链接和卸载清除。验收用 Shell 中真实创建且能读取标记的 Jump List 检查卸载清理。交互式固定项由用户的 Explorer 管理。回退此组件时还原模板、声明和制品检查的对应版本。

[PR #251](https://github.com/MonsterXia/scrcpy-plus/pull/251) 的[Windows x64 验收](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46853383876/job/143369159700) 已在 `1b4f1c70` 构建实际安装器，验证从 dev.5 升级、两种安装范围、快捷方式、Jump List 及卸载。合并主干后的验收记录见该 PR。
