# 仓内三份源码补丁

2026-12-13，在 Windows x64 工作区以 `f872aef9` 为基线。用 `git ls-files -- '*.patch'` 清点。表中为当前文件的 SHA-256，原有第三方代码和补丁上下文保留各自条款。

| 仓内补丁 | SHA-256 | 来源与处置 |
| --- | --- | --- |
| [Electron](../../../vendor/electron-runtime/link_with_loader_path.patch) | `e2f63a2036ffa803db9a50dfec74c4f5628abc476cb44a5ede9d7e775bc7b238` | 保留上游原件，补齐 [Electron MIT 和 Chromium BSD 原文](../../../vendor/electron-runtime/patch-notices.txt)。 |
| [WebDriverAgent](../../../vendor/ios-wda/session-ownership.patch) | `ba434647517297cb1d242983c53122d8a888188b48b09ab001041e4a8778af24` | 本地会话管理改动，保留上游 [BSD 三条款](../../../vendor/ios-wda/LICENSE)和[补充署名](../../../vendor/ios-wda/source-attributions.txt)。 |
| [Nsis7z](../../../vendor/nsis/nsis7z-local-rebuild.patch) | `23a2f686ce29d7e0caeb3ee262e018accc22ad4e955c4466d4a0e328476002d8` | 本地解压插件改动，随包保留 [LGPL 2.1](../../../vendor/nsis/LGPL-2.1.txt)、[LZMA SDK 声明](../../../vendor/nsis/LZMA-SDK-License.txt)及原始源码。补齐逐文件修改说明和日期。 |

## Electron 45.0.0

Electron 的 [FFmpeg 补丁清单](https://github.com/electron/electron/blob/54f961b44b83e4ece81065ab60a182fd0c38c01e/patches/ffmpeg/.patches)只有这一项。[原件](https://github.com/electron/electron/blob/54f961b44b83e4ece81065ab60a182fd0c38c01e/patches/ffmpeg/link_with_loader_path.patch)由 Cheng Zhao 于 2022-08-02 编写，保留署名和修改说明。与本仓 `536d4a43` 导入的现用文件逐字节相同，Git blob 为 `6805e4bd2a679a83ed0ff4527fbd4e3c7765e5fe`。

按[运行库清单](../../../vendor/electron-runtime/SOURCES.md)取 Chromium FFmpeg 的 [BUILD.gn](https://chromium.googlesource.com/chromium/third_party/ffmpeg/+/9db86ce5b5b454dfc96c435f9f0723012980c37f/BUILD.gn)。文件头标注 2014 The Chromium Authors、BSD。临时副本中正向应用补丁，macOS 安装名改为 `@loader_path/libffmpeg.dylib`，SHA-256 从 `23753f7fc167adf7387e796b5345c5f3cd812ed0f446b09fe251927a22771989` 变为 `52271b59775f510d3fcb03dfd1b694789d92508ce2a63dba63fe18497635e2c9`。反向应用还原原件。

新增声明同时保留该文件头、[Electron 许可](https://github.com/electron/electron/blob/54f961b44b83e4ece81065ab60a182fd0c38c01e/LICENSE)及[对应 Chromium 主树许可](https://chromium.googlesource.com/chromium/src/+/d0c02bfad08ec92a6ffcf989e53cd995e6381a4c/LICENSE)。两份许可原文的 SHA-256 分别为 `5154e165bd6c2cc0cfbcd8916498c7abab0497923bafcd5cb07673fe8480087d` 和 `368cca1106be99d39ecd32a38d8305585d802a475effb66380b91ffc9bcf709b`，在声明中各出现一次。FFmpeg 库的 [LGPL 原文](../../../vendor/electron-runtime/COPYING.LGPLv2.1)单独保留。[两平台打包](../../../script/lib/electron-runtime-notices.mjs)和[安装检查](../../../script/check-electron-replacement.py)已纳入新文件。`node --test test/electron-runtime.test.cjs` 通过 3 项，内含 Python 12 项通过、2 项 Windows 符号链接测试跳过。

## WebDriverAgent

本地补丁在 `0b940200` 加入，`9fa9e7cd` 更新。按[清单](../../../vendor/ios-wda/manifest.json)取 Droidrun 固定提交的 [FBSessionCommands.m](https://github.com/droidrun/WebDriverAgent/blob/8ce9d6f528e6f6c01bc0fa903b33555842d43571/WebDriverAgentLib/Commands/FBSessionCommands.m)、[FBTCPSocket.m](https://github.com/droidrun/WebDriverAgent/blob/8ce9d6f528e6f6c01bc0fa903b33555842d43571/WebDriverAgentLib/Routing/FBTCPSocket.m) 和 [LICENSE](https://github.com/droidrun/WebDriverAgent/blob/8ce9d6f528e6f6c01bc0fa903b33555842d43571/LICENSE)。两份源文件保留 Facebook 自 2015 年起的版权头。临时副本验证会话补丁正向应用和反向还原，并单独重放清单中的本地监听地址替换。两组修改前后摘要均匹配清单，许可与仓内副本字节一致。此处只核对源码，另见 [WDA 制品验收](../wda-distribution-provenance.md)。

## Nsis7z 19.00

按[下载清单](../../../vendor/nsis/sources.tsv)重取 [Nsis7z 插件](https://nsis.sourceforge.io/Nsis7z_plug-in)和 [LZMA SDK](https://www.7-zip.org/sdk.html) 的 19.00 版本。两份 7z 的 SHA-256 均匹配。按[组装脚本](../../../script/prepare-nsis-sources.py)的目录规则，将 SDK 的 C、CPP 与插件的 Contrib/nsis7z 合并，所有 599 个路径及字节均与[仓内源码 ZIP](../../../vendor/nsis/nsis7z-19.00-source.zip)一致。ZIP 的 SHA-256 为 `c3f2e0e04568823d7ea869bafee69c66ea8298abd8ca50d39d1f86cf92d28415`。

- `CPP/Windows` 的 Registry.cpp 和 Shell.cpp 来自 Igor Pavlov 的公有领域 SDK。
- Nsis7z.vcxproj、Nsis7z.vcxproj.filters、UserInputUtils2.cpp、nsis7z.cpp 和 resource.rc 来自插件包。[插件原说明](../../../vendor/nsis/nsis7z-ReadMe.txt)署名 Nik Medved、Marek Mizanin、Stuart Welch，列出 LGPL，未指定版号。本项目按 [LGPL 2.1 第 2(b)、13 条](https://opensource.org/license/lgpl-2-1)保留修改标记和许可，见[随包说明](../../../vendor/nsis/README.md)。

功能变更来自 2026-12-10 的 `6cc0f6dd` 和 `a14cdb5c`。2026-12-13 补上七份文件各自的修改说明。临时副本应用新旧补丁，逐文件去掉本次新增注释后，内容与 `f872aef9` 原补丁输出完全一致。工程的 174 个不同编译输入均存在。反向应用新补丁后复原七份源文件。

本机用 [rebuild-nsis7z.py](../../../vendor/nsis/rebuild-nsis7z.py) 和 Visual Studio 2022 Build Tools 在临时目录构建 Release Unicode / Win32，读回 444,416 字节的 x86 PE 文件。本次 SHA-256 为 `189b46dc24de4ec04e704405bc842b0610541b826cc2b99668e8887f5f2987b6`。编译器报告临时目录增量构建警告 MSB8029 和未用参数 C4100。未加载 DLL、签名或安装。旧版安装器沿用[当时的验证记录](../nsis-distribution.md)，正式产品仍需从同一提交的成品复查声明、源码、插件和重链接材料。
