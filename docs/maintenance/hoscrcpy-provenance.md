# HOScrcpy 六库的华为云来源和内嵌组件

2026-12-13。[项目方确认](harmony-native-audit.md#项目方确认)已取得从 xdevice-devicetest 26.0.0.500 拆出六个 ARM64 视频库及其内嵌组件，随桌面包分发、改名、复制到用户设备并加载的授权。范围按[清单](../../vendor/native-video/manifest.json)的 `wheel` 和六项 `libraries[].file`、SHA-256 确定。未将授权扩大到其他版本、其余库或整个 SDK JAR。

原 `entry` 仍指向供离线使用的 [HOScrcpy SDK](hoscrcpy-device-libraries.md)。两处取得的 ELF 字节相同，[历史交叉核查](harmony-device-provenance.md)也比对过两平台交付摘要。本次重新取得 wheel 与 SDK 并静态复核本机六个资源，未安装 Python 包、加载 ELF 或在手机上运行。

## 从发行索引到设备

[华为安装指南](https://developer.huawei.com/consumer/cn/doc/doccenter-testing/hypium-python-guidelines/)推荐华为云源，离线安装示例包含 `xdevice_devicetest`，示例版本为 6.1.0.210。[发行索引](https://mirrors.huaweicloud.com/repository/pypi/simple/xdevice-devicetest/)给出的 [26.0.0.500 wheel](https://mirrors.huaweicloud.com/repository/pypi/xdevice-devicetest/26.0.0.500/xdevice_devicetest-26.0.0.500-py3-none-any.whl) 链接带 `#sha256=810b2d33bb86a6fe91c5f24fe9bc33cc3937e3af84ce1d760e3257bb648f9c06`，与本次取得的 3,293,609 字节归档吻合。索引和下载文件来自同一服务。

- `devicetest/res/recorder/` 有十个 ELF。[桌面准备脚本](../../script/native-video-resources.mjs)仅选清单中的五个 Unix 候选和一个 5.10 候选。另四个编号库、UITest 代理、Python 和 Java 代码均不属于这组六个文件。
- wheel 内 `devicetest/controllers/tools/recorder/record_agent.py` 第 147–180 行按设备的 Unix socket 模式过滤并尝试，成功即返回。第 182–201 行调用推送方法并以 UITest 加载单库。第 127–141 行将选中成员复制到 `/data/local/tmp/libscreen_recorder.z.so`。这说明上游也会拆出、改名并复制单库。其试用顺序和目标名不约束本项目。
- 同目录的 `rpc_manager.py` 第 19 行创建服务客户端，`proto/scrcpy_pb2.py` 第 16 行内嵌的 `scrcpy.proto` 描述符共 509 字节，SHA-256 为 `7761eaf13feb66c27d0fc5e419e0fa5afc3fe3b314c578a85f2ead8bb312398e`。六个 ELF 都包含完全相同的字节串。由此可以将客户端协议与六库对应，但仍缺原始协议文件的权属和构建记录。

### SDK 与桌面部署对照

任务 D 从 [GitCode 的固定附件](https://gitcode.com/OpenHarmonyToolkitsPlaza/HOScrcpy/releases/download/v1.0.16-beta/hosScrcpy-1.0.18-beta.jar)重取 JAR。离线脚本的 `--sdk` 选项逐个比较六个 ELF，同时检查 `com/huawei/hosscrcpy/` 下三个 class 的常量字节。另用 JDK 的 `javap -p -c -classpath <JAR> com.huawei.hosscrcpy.api.HosRemoteDevice` 人工复核调用关系，未运行 SDK。

- `a/f.class` 标注源文件为 `ScrcpyUtil.java`，含清单六个 `libscrcpy/…` 路径各一次。`api/HosRemoteDevice.class` 调用该类的列表及映射方法，另含 HDC 文件发送模板、`/data/local/tmp/%s`、`libscreen_casting.z.so` 和 UITest 扩展启动模板。
- `protocol/Scrcpy.class` 将同一 509 字节描述符以 Java 字符串形式保存。按单字节映射为字符后转成 class 的修改版 UTF-8，共 518 字节，与长度前缀及常量相符。与 wheel 共同确认配套的协议及使用方式。
- 项目[运行时](../../src/main/lib/hdc/nativeVideo.ts)按兼容性及已成功的偏好逐个尝试。每次复制到独立的 `/data/local/tmp/scrcpy_harmony_<16 位十六进制>.so`，核实远端摘要，再以该名称启动。失败后确认清理才重试。两种上游交付物的推送逻辑均不能回答第三方是否有权将设备库拆出，随另一个产品发行并向手机复制。

## 六库内出现的函数

[离线脚本](evidence/hoscrcpy-wheel.py)读取每个 ELF 的 `.gnu_debugdata`，解压 XZ 后读取其中的 `.symtab`。仅统计非零长度、属 `.text` 且地址范围落在原 ELF 代码段内的 `STT_FUNC` 符号。前四个计数列依次对应前缀 `_ZN4grpc`、`_ZN6google8protobuf`、`_ZN4absl12lts_20250127`、`_ZNSt3__h`。计数会受编译、模板实例化和符号别名影响，不能换算成代码量或精确版本。

| 候选 | gRPC | Protobuf | Abseil | std::__h | 其中 v15004 | AudioStandard | 另列的动态依赖 | 含 map_field.h 路径 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- |
| 6.6-20260629 | 223 | 12 | 10 | 106 | 25 | 13 | 无 | 否 |
| 6.6-20260418 | 223 | 16 | 17 | 106 | 25 | 12 | librender_service_base.z.so | 是 |
| 6.5-20260313 | 223 | 16 | 17 | 106 | 25 | 12 | librender_service_base.z.so | 是 |
| 6.4-20260113 | 223 | 16 | 17 | 107 | 25 | 12 | librender_service_base.z.so | 是 |
| 6.3.1-20260113 | 223 | 16 | 17 | 116 | 29 | 12 | librender_service_base.z.so | 是 |
| 5.10-20260114 | 223 | 16 | 17 | 116 | 29 | 12 | libabsl_status.z.so | 是 |

六库的 `DT_NEEDED` 都列出 15 个共同的共享库，包含 `libgrpc.z.so`、`libgrpcxx.z.so` 和 `libprotobuf.z.so`。只有 5.10 另列 `libabsl_status.z.so`，但六库都含 Abseil 的函数符号。仅查动态依赖会漏掉这部分材料。六库都含 `B6v15004` ABI 标记，单凭此信息尚不能确认 C++ 运行库头文件的具体来源及[可能适用的 LLVM 例外](https://github.com/llvm/llvm-project/blob/llvmorg-15.0.4/libcxx/LICENSE.TXT)。

### 头文件和内嵌函数

以下为 `3833513d` 补查的[清单前 27 份原件](evidence/hoscrcpy-references.tsv)。六项 GNU build ID 逐一对应[原件表](hoscrcpy-device-libraries.md#从发行附件到-elf)。各库的构建修订、定制补丁、适用 NOTICE 和完整链接输入仍缺原始记录。

1. 每个库内 14 条 gRPC 头文件路径完全相同。逐一对照 OpenHarmony 6.1，7 份署 2015 年、6 份署 2018 年、[generic_serialize.h](https://github.com/openharmony/third_party_grpc/blob/441356345631d66b854fe037573e7fe1c0971e7f/include/grpcpp/impl/generic_serialize.h) 署 2024 年。本轮在声明中补入 2018 年和 2024 年两行署名。
2. [OpenHarmony LLVM 参考修订](https://github.com/openharmony/third_party_llvm-project/blob/b7040c9fd2bce56bea2138cf7851f093e4bf3cce/README.OpenSource)注明 15.0.4。[构建分支](https://github.com/openharmony/third_party_llvm-project/blob/b7040c9fd2bce56bea2138cf7851f093e4bf3cce/llvm-build/build.py#L1724-L1731)的非 NDK 选项为 `__h`，NDK 为 `__n1`。[配置头](https://github.com/openharmony/third_party_llvm-project/blob/b7040c9fd2bce56bea2138cf7851f093e4bf3cce/libcxx/include/__config)中的版本号与 ABI 标记呼应。两处 libc++ 原文逐字节相同，已保存完整 [LLVM 许可及例外](https://github.com/llvm/llvm-project/blob/5c68a1cb123161b54b72ce90e7975d95a8eaf2a4/libcxx/LICENSE.TXT)。这里没有假设第三方取得并再分发预构建 ELF 已满足例外的编译条件。
3. 每库均有 4 个 `OHOS` 工具类函数，涉及 [DelayedSingleton](https://github.com/openharmony/commonlibrary_c_utils/blob/7c84a35dbe2844ec9bf5375611f16a1251fa2ae0/base/include/singleton.h)、`sptr` 和 `Parcelable`，另有表中音频函数。三项 `Marshalling(Parcel&) const` 可与 [audio_info.h](https://gitcode.com/openharmony/multimedia_audio_framework/blob/dd7ec50e1412850c9e6fdf1fa0979c21e0508cc1/interfaces/inner_api/native/audiocommon/include/audio_info.h) 和同目录 `audio_stream_info.h` 的定义对照。六月的 6.6 另含 `AudioCapturerCallback::OnMetaData`，6.1 参考头中未见，见 [7.0 的默认实现](https://gitcode.com/openharmony/multimedia_audio_framework/blob/6932fa64335b8272ca4a59de7808ab0d6c9eae7a/interfaces/inner_api/native/audiocapturer/include/audio_capturer.h#L98)。这不能证明运行时启用了录音。
4. 工具库和两版音频框架的 LICENSE 均为 10,173 字节，各加一个末尾 LF 即为随包 wheel 的 Apache 文本。声明复用该原文，分别列出参考头文件的版权行。通过符号归类的结果不能视作穷尽全部内嵌材料。

### 启动代码与 Protobuf 接口

六库的 `DT_SONAME` 都是 `libscrcpy_server.z.so`。在六个小型调试表的 `_GLOBAL__sub_I_` 函数与对应只读日志中均找到 `scrcpy_server_so.cpp`、`rpc_server.cpp`、`native_screen_encoder.cpp`。分别核对 [SDK 标签源码树](https://gitcode.com/OpenHarmonyToolkitsPlaza/HOScrcpy/tree/cf6603b38586d457801ee93203e1a09a846b943e)、JAR 与 wheel，均未见这三份源码。文件名和符号可供追查构建输入，无法据此重建供应商原件。

[参考清单末十项](evidence/hoscrcpy-references.tsv)固定了八份 musl 材料与两版 Protobuf 头文件。复核结果如下。

| 观测项 | 六库结果 | 对照原件 |
| --- | --- | --- |
| ARM64 启动段 | 各库的 `.init` 与 `.fini` 均为相同的 20 字节，依次为 `hint #34`、保存帧指针及返回地址、设置帧指针、恢复和返回。`.note.ohos.ident` 共 28 字节，名称字段占 12 字节。 | [OpenHarmony 6.1 的 crti.s 与 crtn.s](https://github.com/openharmony/third_party_musl/tree/709d8c142ad46657808ca6d0e745b459e7781d53/crt/aarch64)及 [crtbrand.s](https://github.com/openharmony/third_party_musl/blob/709d8c142ad46657808ca6d0e745b459e7781d53/arch/generic/crtbrand.s)。[代理](hypium-provenance.md)对应另一组 16 和 21 字节的布局。 |
| 退出函数 | 均有 `__on_dlclose_late` 和 `__emutls_unregister_key`。后者仅有返回指令，部分库在返回前另含 `hint #34`。 | [crt/linux/crtplus.c](https://github.com/openharmony/third_party_musl/blob/709d8c142ad46657808ca6d0e745b459e7781d53/crt/linux/crtplus.c)有空的弱定义，文件署 Huawei Device Co., Ltd. 2022，标注 Apache-2.0。 |
| Protobuf 导入 | `6.6-20260629` 导入 `UntypedMapBase::ClearTableImpl(bool)`，另五库导入 `UntypedMapBase::ClearTable(ClearInput)`。 | 分别见 [7.0 map.h](https://github.com/openharmony/third_party_protobuf/blob/a29b13a02b382449aa3f1c70df787b46d4cc479a/src/google/protobuf/map.h#L434) 与 [6.1 map.h](https://github.com/openharmony/third_party_protobuf/blob/8a0d2657a2911676919c2fa110b09b020eb4f00f/src/google/protobuf/map.h#L800)。两版参考许可相同，导入差异不足以认定精确版本或特定设备加载失败的原因。 |

[OpenHarmony 的版本说明](https://github.com/openharmony/third_party_musl/blob/709d8c142ad46657808ca6d0e745b459e7781d53/README.OpenSource)将 musl 标为 1.2.5。[保留的 COPYRIGHT](../../vendor/native-video/hoscrcpy-musl-COPYRIGHT)与上游该修订的 6,204 字节原文一致，包含 MIT 条款及部分启动文件的署名例外。另列 `crtplus.c` 的版权及 [Apache-2.0 原文](../../vendor/native-video/xdevice-devicetest-LICENSE)。这些对照仅涉及可能链接进 ELF 的启动代码，不能据此将设备端完整的动态 libc 计入随包材料。

## 固定修订的许可对照

[OpenHarmony 6.1 发布清单](https://github.com/openharmony/manifest/blob/OpenHarmony-v6.1-Release/ohos/ohos.xml)列出三个对应仓库。按各自的 `README.OpenSource` 找到上游发行标签，逐一核对标签所指提交。下表每行的两份 `LICENSE` 原件均逐字节相同。[随附对照文件](../../vendor/native-video/embedded-reference-notices.txt)保存原文、摘要和固定提交链接。表中版本供比对，未取得六库的构建依赖锁定清单。

| OpenHarmony 参考版本 | 对应上游 | 对照发现 |
| --- | --- | --- |
| [gRPC 6.1](https://github.com/openharmony/third_party_grpc/blob/441356345631d66b854fe037573e7fe1c0971e7f/include/grpcpp/completion_queue.h) | [v1.73.0](https://github.com/grpc/grpc/blob/95dd243c6d9a9104c6ca2344861c8e8d8ccf4d7b/LICENSE) | 六库均有 14 个 gRPC 头文件路径、`CompletionQueue::Pluck` 符号及对应断言文本。保留含 Apache、BSD 和 MPL 文本的整份许可，不能据此认定所有列出的组件都被编入。 |
| [Abseil 6.1](https://github.com/openharmony/third_party_abseil-cpp/blob/46fb7dd590da3a33e562943d8d112d322e98ef70/absl/base/config.h) | [20250127.0](https://github.com/abseil/abseil-cpp/blob/9ac7062b1860d895fb5a8cbf58c3e9ef8f674b5f/LICENSE) | `ABSL_LTS_RELEASE_VERSION` 与命名空间中的日期一致。补丁级别未知。 |
| [Protobuf 6.1](https://github.com/openharmony/third_party_protobuf/blob/8a0d2657a2911676919c2fa110b09b020eb4f00f/README.OpenSource) | [v29.4](https://github.com/protocolbuffers/protobuf/blob/1be1c9d0ea6efa2a25bd7b76186844d1669be78a/LICENSE) | BSD 三条款要求二进制分发保留版权、条件及免责声明。末段区分协议生成物与支持库。 |
| [Protobuf 7.0](https://github.com/openharmony/third_party_protobuf/blob/a29b13a02b382449aa3f1c70df787b46d4cc479a/README.OpenSource) | [v33.5](https://github.com/protocolbuffers/protobuf/blob/b6f9284da830b69be787732ffdaa35049d20a088/LICENSE) | 说明文件写 Apache，实际 [LICENSE](https://github.com/openharmony/third_party_protobuf/blob/a29b13a02b382449aa3f1c70df787b46d4cc479a/LICENSE) 与上一行同为 1,732 字节且完全一致。两版共存一份原文。 |

wheel 的 [Core Metadata 2.4](https://packaging.python.org/en/latest/specifications/core-metadata/#license-file-multiple-use) 中，`License-File` 列出许可相关文件路径。此包指向 [Apache-2.0 原文](../../vendor/native-video/xdevice-devicetest-LICENSE)，没有 `License-Expression`。[Apache-2.0 第 1、2、4 条](https://www.apache.org/licenses/LICENSE-2.0)允许按条件复制和分发其覆盖的作品，包括目标码。公开归档本身不足以单独确定六个 ELF 及所有内嵌组件的许可范围。拆分、交付和部署依据见[项目方确认](harmony-native-audit.md#项目方确认)。保留相应许可、署名和通知，六库未改授 MIT。

## 复验

2026-12-13 在 Windows x64 重取两份归档、十份许可和 37 份参考文件，下述完整比对通过。另在内存中分别改变六月库的 SONAME、启动段、系统标记、Protobuf 导入和全部 `scrcpy_server_so.cpp` 日志标记，直接调用 ELF 检查函数，五例均被拒绝。仓内 musl 声明、参考 `crtplus.c` 和 7.0 的 `map.h` 分别改一位也被拒绝。

在同一主机上用[声明生成函数](../../script/lib/harmony-native-notices.mjs)分别生成 Windows x64、macOS arm64 和 macOS x64 文本，逐一确认含六库摘要、HOScrcpy 和 wheel 许可、内嵌组件对照全文、musl 原文及 `crtplus.c` 署名。这里仅验证声明内容，未复验真机或正式安装包。

在仓库根执行以下 PowerShell 命令。Python 仅需标准库，不导入归档代码。可按需省略 `--resources`、`--sdk`、`--headers`、`--licenses` 对应的外部输入。只提供 wheel 时仍读取仓内清单，核对六个成员、协议、启动段、Protobuf 导入及五份对照许可摘要。另见[生产 wheel 与交付资源复验](hypium-provenance.md#生产-wheel-与交付资源复验)和[多归档复验](harmony-device-provenance.md#离线复验)。

```powershell
$folder = New-Item -ItemType Directory -Path (Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid().ToString('N')))
$manifest = Get-Content -Raw vendor/native-video/manifest.json | ConvertFrom-Json
foreach ($pin in $manifest.wheel,$manifest) {
    $out = Join-Path $folder ([IO.Path]::GetFileName($pin.url))
    curl.exe -fsSL --proto '=https' --max-filesize $pin.size -o $out $pin.url
    if ($LASTEXITCODE -ne 0 -or (Get-FileHash -LiteralPath $out).Hash -ne $pin.sha256) { throw $out }
}
foreach ($row in Import-Csv -Delimiter ([char]9) docs/maintenance/evidence/hoscrcpy-references.tsv) {
    $out = Join-Path $folder $row.file
    curl.exe -fsSL --proto '=https' --max-filesize 500000 -o $out $row.url
    if ($LASTEXITCODE -ne 0 -or (Get-FileHash -LiteralPath $out).Hash -ne $row.sha256) { throw $out }
}
foreach ($line in Get-Content vendor/native-video/embedded-reference-notices.txt) {
    if ($line -match '^https://raw\.githubusercontent\.com/[\w-]+/[\w-]+/([0-9a-f]{40})/(?:libcxx/)?LICENSE(?:\.TXT)?$') {
        $out = Join-Path $folder ($Matches[1] + '.LICENSE')
        curl.exe -fsSL --proto '=https' --max-filesize 50000 -o $out $line
        if ($LASTEXITCODE -ne 0) { throw $line }
    }
}
$wheel = Join-Path $folder ([IO.Path]::GetFileName($manifest.wheel.url))
$sdk = Join-Path $folder ([IO.Path]::GetFileName($manifest.url))
python -B docs/maintenance/evidence/hoscrcpy-wheel.py $wheel --resources resources --licenses $folder --headers $folder --sdk $sdk
```
