# Windows 安装器与卸载器的来源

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

从 `0ec20a66` 上的修复开始，Windows 打包使用[随包源码、补丁和重建脚本](../../vendor/nsis/README.md)生成独立的 `scrcpy7z.dll`。打包完成后将安装器中的插件与本次构建输出逐字节摘要核对，卸载器继续核对五个上游插件。发布工作流将匹配过的插件摘要写入 `verification-win-x64.json` 的 `nsis7zSha256`。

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

目标 Windows 包在应用安装目录的 licenses/nsis 下提供可读声明、固定归档索引及两个离线插件源码 ZIP。StdUtils 保留 VS 工程、源文件、头文件和 Unicode 插件 API 库。上游发行打包用的 Date.exe、Zip.exe、非目标 ANSI 库和 VC6 开发库均排除。包内补入 Unicode NSIS 2.46 的 ExDLL/pluginapi.c、关联头文件、SConscript 与 COPYING。将固定 setup.exe 的 Examples/Plugin/nsis/pluginapi.lib 与 StdUtils 的 nsis_pluginapi_unicode.lib 各自提取唯一 COFF 对象，`llvm-objdump -dr` 比对所有指令与重定位目标一致；pluginapi.h 与 nsis_tchar.h 逐字节一致。两个 .lib 的整文件哈希不同。

**StdUtils 的 CRT 待核项。** 固定源包中的 msvcrt_vc6.lib 同时含导入记录和有机器码的 COFF 对象。chkstk、ulldiv、lldiv、ullshr、llshr、llshl 的 .text 原始字节均在原版 Unicode DLL 内连续匹配，分别为 47、104、104、31、31、31 字节。相同代码可能跨工具链版本，尚缺实际链接图及涵盖所用对象的再分发授权。源码 ZIP 排除了整份开发库；有相应工具链使用权的构建者可按[随包说明](../../vendor/nsis/README.md)在本机恢复。目标发行需核实历史运行库条款，或用许可明确的工具链重建、复验替换 DLL。

nsis7z 按作者 19.00 说明合并插件与 SDK 的 C、CPP，保留两个上游目录的原始文件内容。对已缓存归档运行 `python3 script/prepare-nsis-sources.py "$AUDIT" "$AUDIT/rebuilt"` 可重建两份 ZIP，解开后可逐成员比对。

## 目标制品实测

[PR #210](https://github.com/MonsterXia/scrcpy-plus/pull/210) 经非实现者独立复核后合入 `5f8ad50e`。2026-12-02，[Windows x64 验收](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46845629399/job/143341364559) 从提交 `c51fa423` 构建安装器，在临时安装目录从 dev.5 升级并启动应用。安装器 SHA-256 为 `e44c1942956b58cf294330db50748854d8a5fa72a17704e4562432a18b7bd993`，其内嵌卸载器为 `e261f2c02b1cc0cfddeb1c8e95bb15a1685845ffd6630691ad2dda68addf40b2`。

两层 PE 代码段与 zlib stub 匹配，安装器 7 个、卸载器 6 个 DLL 的哈希均通过。安装后的卸载器与内嵌副本一致，`licenses/nsis` 的 16 个文件（含两份离线源码 ZIP）与仓库逐字节一致。当前用户静默卸载后，应用程序、卸载器及该目录均已清除。[同一提交的单测、lint、WDA 和两平台封装](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46845629399)均通过。

历史 WinShell DLL 仍缺对应源码与明确再分发条款，本页下节记录其替换。StdUtils 的 CRT 对象授权仍待确认。此组件验收无需物理设备；正式签名由发行流程另验。

回退本组件可撤销 Windows extraFiles 条目、组件材料、对应验收脚本与文档。

## WinShell 替换

从 `62d80ebd` 拆出。26.15.3 的 include/installer.nsh 有 5 处写入 AppUserModelID、2 处清理原快捷方式，uninstaller.nsh 有 2 处清理快捷方式、1 处清除 Jump List。Windows 打包时在独立临时目录生成模板，只替换这三种调用，沿用 builder 的安装模式、更新、保留已删除快捷方式、菜单目录迁移和桌面快捷方式开关。安装器和卸载器共用 [NSIS 实现](../../script/nsis/shortcuts.nsh)，通过 System 插件调用 Windows Shell 接口。[AppUserModelID](https://learn.microsoft.com/en-us/windows/win32/shell/appids) · [清除自动目的地](https://learn.microsoft.com/en-us/windows/win32/api/shobjidl_core/nf-shobjidl_core-iapplicationdestinations-removealldestinations) · [解除快捷方式固定](https://learn.microsoft.com/en-us/windows/win32/api/shobjidl/nn-shobjidl-istartmenupinnedlist)

历史 dev.5 使用 `--dev5` 清单。新制品要求安装器 6 个、卸载器 5 个已知 DLL，两个清单均排除 WinShell。Windows CI 读取实际 .lnk 的目标、参数和 System.AppUserModel.ID，检查当前用户及所有用户的桌面、开始菜单、更新时保留用户删除的链接和卸载清除。验收用 Shell 中真实创建且能读取标记的 Jump List 检查卸载清理。交互式固定项由用户的 Explorer 管理。回退此组件时还原模板、声明和制品检查的对应版本。

[PR #251](https://github.com/MonsterXia/scrcpy-plus/pull/251) 的[Windows x64 验收](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46853383876/job/143369159700) 已在 `1b4f1c70` 构建实际安装器，验证从 dev.5 升级、两种安装范围、快捷方式、Jump List 及卸载。合并主干后的验收记录见该 PR。
