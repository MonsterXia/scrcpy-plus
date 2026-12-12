# HOScrcpy 六库的华为云来源和内嵌组件

2026-12-13。**可从固定 wheel 取出相同的六个文件。桌面再分发和向设备复制的授权范围仍待核实。** [清单](../../vendor/native-video/manifest.json)的 `wheel` 指向华为云，`libraries[].file` 锁定选取范围。原 `entry` 仍指向供离线使用的 [HOScrcpy SDK](hoscrcpy-device-libraries.md)。两处取得的 ELF 字节相同，[历史交叉核查](harmony-device-provenance.md)也比对过两平台交付摘要。本次重新取得 wheel 并静态复核本机六个资源，未安装 Python 包、加载 ELF 或在手机上运行。

## 从发行索引到设备

[华为安装指南](https://developer.huawei.com/consumer/cn/doc/doccenter-testing/hypium-python-guidelines/)推荐华为云源，离线安装示例包含 `xdevice_devicetest`，示例版本为 6.1.0.210。[发行索引](https://mirrors.huaweicloud.com/repository/pypi/simple/xdevice-devicetest/)给出的 [26.0.0.500 wheel](https://mirrors.huaweicloud.com/repository/pypi/xdevice-devicetest/26.0.0.500/xdevice_devicetest-26.0.0.500-py3-none-any.whl) 链接带 `#sha256=810b2d33bb86a6fe91c5f24fe9bc33cc3937e3af84ce1d760e3257bb648f9c06`，与本次取得的 3,293,609 字节归档吻合。索引和下载文件来自同一服务。

- `devicetest/res/recorder/` 有十个 ELF。[桌面准备脚本](../../script/native-video-resources.mjs)仅选清单中的五个 Unix 候选和一个 5.10 候选。另四个编号库、UITest 代理、Python 和 Java 代码均不属于这组六个文件。
- wheel 内 `devicetest/controllers/tools/recorder/record_agent.py` 第 147–180 行按设备的 Unix socket 模式过滤并尝试，成功即返回。第 182–201 行调用推送方法并以 UITest 加载单库。第 127–141 行将选中成员复制到 `/data/local/tmp/libscreen_recorder.z.so`。这说明上游也会拆出、改名并复制单库。其试用顺序和目标名不约束本项目。
- 同目录的 `rpc_manager.py` 第 19 行创建服务客户端，`proto/scrcpy_pb2.py` 第 16 行内嵌的 `scrcpy.proto` 描述符共 509 字节，SHA-256 为 `7761eaf13feb66c27d0fc5e419e0fa5afc3fe3b314c578a85f2ead8bb312398e`。六个 ELF 都包含完全相同的字节串。由此可以将客户端协议与六库对应，但仍缺原始协议文件的权属和构建记录。

## 六库内出现的函数

[离线脚本](evidence/hoscrcpy-wheel.py)读取每个 ELF 的 `.gnu_debugdata`，解压 XZ 后读取其中的 `.symtab`。仅统计非零长度、属 `.text` 且地址范围落在原 ELF 代码段内的 `STT_FUNC` 符号。四列依次对应前缀 `_ZN4grpc`、`_ZN6google8protobuf`、`_ZN4absl12lts_20250127`、`_ZNSt3__h`。计数会受编译、模板实例化和符号别名影响，不能换算成代码量或精确版本。

| 候选 | gRPC | Protobuf | Abseil | std::__h | 含 map_field.h 路径 |
| --- | ---: | ---: | ---: | ---: | --- |
| 6.6-20260629 | 223 | 12 | 10 | 106 | 否 |
| 6.6-20260418 | 223 | 16 | 17 | 106 | 是 |
| 6.5-20260313 | 223 | 16 | 17 | 106 | 是 |
| 6.4-20260113 | 223 | 16 | 17 | 107 | 是 |
| 6.3.1-20260113 | 223 | 16 | 17 | 116 | 是 |
| 5.10-20260114 | 223 | 16 | 17 | 116 | 是 |

六库的 `DT_NEEDED` 都列出 15 个共同的共享库，包含 `libgrpc.z.so`、`libgrpcxx.z.so` 和 `libprotobuf.z.so`。只有 5.10 另列 `libabsl_status.z.so`，但六库都含 Abseil 的函数符号。仅查动态依赖会漏掉这部分材料。六库都含 `B6v15004` ABI 标记，单凭此信息尚不能确认 C++ 运行库头文件的具体来源及[可能适用的 LLVM 例外](https://github.com/llvm/llvm-project/blob/llvmorg-15.0.4/libcxx/LICENSE.TXT)。

## 固定修订的许可对照

[OpenHarmony 6.1 发布清单](https://github.com/openharmony/manifest/blob/OpenHarmony-v6.1-Release/ohos/ohos.xml)列出三个对应仓库。按各自的 `README.OpenSource` 找到上游发行标签，逐一核对标签所指提交。下表每行的两份 `LICENSE` 原件均逐字节相同。[随附对照文件](../../vendor/native-video/embedded-reference-notices.txt)保存原文、摘要和固定提交链接。表中版本供比对，未取得六库的构建依赖锁定清单。

| OpenHarmony 参考版本 | 对应上游 | 对照发现 |
| --- | --- | --- |
| [gRPC 6.1](https://github.com/openharmony/third_party_grpc/blob/441356345631d66b854fe037573e7fe1c0971e7f/include/grpcpp/completion_queue.h) | [v1.73.0](https://github.com/grpc/grpc/blob/95dd243c6d9a9104c6ca2344861c8e8d8ccf4d7b/LICENSE) | 六库均有 14 个 gRPC 头文件路径、`CompletionQueue::Pluck` 符号及对应断言文本。保留含 Apache、BSD 和 MPL 文本的整份许可，不能据此认定所有列出的组件都被编入。 |
| [Abseil 6.1](https://github.com/openharmony/third_party_abseil-cpp/blob/46fb7dd590da3a33e562943d8d112d322e98ef70/absl/base/config.h) | [20250127.0](https://github.com/abseil/abseil-cpp/blob/9ac7062b1860d895fb5a8cbf58c3e9ef8f674b5f/LICENSE) | `ABSL_LTS_RELEASE_VERSION` 与命名空间中的日期一致。补丁级别未知。 |
| [Protobuf 6.1](https://github.com/openharmony/third_party_protobuf/blob/8a0d2657a2911676919c2fa110b09b020eb4f00f/README.OpenSource) | [v29.4](https://github.com/protocolbuffers/protobuf/blob/1be1c9d0ea6efa2a25bd7b76186844d1669be78a/LICENSE) | BSD 三条款要求二进制分发保留版权、条件及免责声明。末段区分协议生成物与支持库。 |
| [Protobuf 7.0](https://github.com/openharmony/third_party_protobuf/blob/a29b13a02b382449aa3f1c70df787b46d4cc479a/README.OpenSource) | [v33.5](https://github.com/protocolbuffers/protobuf/blob/b6f9284da830b69be787732ffdaa35049d20a088/LICENSE) | 说明文件写 Apache，实际 [LICENSE](https://github.com/openharmony/third_party_protobuf/blob/a29b13a02b382449aa3f1c70df787b46d4cc479a/LICENSE) 与上一行同为 1,732 字节且完全一致。两版共存一份原文。 |

wheel 的 [Core Metadata 2.4](https://packaging.python.org/en/latest/specifications/core-metadata/#license-file-multiple-use) 中，`License-File` 列出许可相关文件路径。此包指向 [Apache-2.0 原文](../../vendor/native-video/xdevice-devicetest-LICENSE)，没有 `License-Expression`。[Apache-2.0 第 1、2、4 条](https://www.apache.org/licenses/LICENSE-2.0)允许按条件复制和分发其覆盖的作品，包括目标码。仍需核实六个预构建是否包含在获许可作品中，并确认内嵌材料的修订、适用通知以及桌面捆绑、向手机复制的覆盖范围。核实后按实际适用范围保留许可、版权和通知，对修改过的文件注明变更。当前资料不支持将六库改授 MIT。

## 复验

在仓库根用 PowerShell 获取归档和八份固定提交原件。Python 仅需标准库，不导入归档代码。`--resources` 用于比对已准备的本机资源，省略时只检查归档、清单与参考声明。若已有固定 wheel，也可省略 `--licenses` 离线检查三段归档原文的摘要。完整 RECORD、JAR 和历史交付对照另见[多归档复验](harmony-device-provenance.md#离线复验)。

```powershell
$folder = New-Item -ItemType Directory -Path (Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid().ToString('N')))
$pin = (Get-Content -Raw vendor/native-video/manifest.json | ConvertFrom-Json).wheel
$wheel = Join-Path $folder 'recorder.whl'
curl.exe -fsSL --proto '=https' --max-filesize 3400000 -o $wheel $pin.url
if ($LASTEXITCODE -ne 0 -or (Get-FileHash -LiteralPath $wheel).Hash -ne $pin.sha256) { throw $wheel }
foreach ($line in Get-Content vendor/native-video/embedded-reference-notices.txt) {
    if ($line -match '^https://raw\.githubusercontent\.com/[\w-]+/[\w-]+/([0-9a-f]{40})/LICENSE$') {
        $out = Join-Path $folder ($Matches[1] + '.LICENSE')
        curl.exe -fsSL --proto '=https' --max-filesize 50000 -o $out $line
        if ($LASTEXITCODE -ne 0) { throw $line }
    }
}
python -B docs/maintenance/evidence/hoscrcpy-wheel.py $wheel --resources resources --licenses $folder
```
