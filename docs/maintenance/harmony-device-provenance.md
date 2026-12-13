# Hypium 和 HOScrcpy 的交叉来源核查

## 当前供货路径

2026-12-13，任务 D 基线 `10fcf956`。已重取原来的 18 份归档。补充的 [Hypium 核查](hypium-provenance.md)覆盖 28 份新归档和四份原对照。[HOScrcpy 核查](hoscrcpy-provenance.md)追踪到上游单库推送逻辑及 gRPC、Abseil、protobuf 函数。授权范围仍需核实。

- [视频准备器](../../script/native-video-resources.mjs)默认下载 xdevice-devicetest 26.0.0.500 wheel。`--archive` 支持同一 wheel 或原 SDK，两个归档分别固定大小及 SHA-256，六个库共用同一套长度与摘要。归档校验失败即停止。只解出六个库，保留顺序和 `libraries` 原值，避免使[设备偏好](../../src/main/lib/hdc/nativeVideoPreference.ts)失效。
- 实测新下载、两种离线导入和热缓存。输出的十个文件分别一致，六库与原本机缓存逐字节相同。归档从 18,442,278 字节减至 3,293,609 字节。视频离线导入仅处理六库和声明，不会替换控制代理。
- [初始化](../../script/resources.mjs)从同一 wheel 单独提取 ARM64 代理 1.1.3 和许可原文。代理与六库均缺失时复用一次下载，分别核对归档及成员。HOScrcpy SDK 同名版本的字节不同，不作为代理来源。仓内 hdckit、桌面和三个投屏探针共用文件名、版本和 SHA-256。`--resources` 比对新目录、wheel 原件与成员清单，旧 ZIP 三项另与两平台 dev.5 记录比对。

三项目标的暂存及安装实物比对方法见[交付核对](harmony-native-audit.md#当前构建和安装)。以下保留旧版的取证过程。

## 原始对照

2026-12-12，基线 `bd2aa676`。本次复核 [18 份归档](evidence/harmony-device-sources.tsv)的完整 SHA-256。生产使用的六份视频库均可追到华为云发行的同字节文件。生产代理 1.1.0 只能追到固定镜像，两个 5.0.7.200 副本虽有同名文件，构建 ID 和内容均不同。没有改动供货路径、设备端文件或许可。

## 六份视频库的第二个来源

[GitCode 发布记录](https://api.gitcode.com/api/v5/repos/OpenHarmonyToolkitsPlaza/HOScrcpy/releases/tags/v1.0.16-beta)对应 `cf6603b38586d457801ee93203e1a09a846b943e`。本次重取两个附件。独立 SDK `hosScrcpy-1.0.18-beta.jar`（144869）的 SHA-256 为 `2ce60b1893cc2be471a8cd7eab7e4127e41921f1f89a32a134c730ba15c8c0fd`。工具包 `HOScrcpy.zip`（144870）中 `HOScrcpy/libs/hosScrcpy-1.0.15-beta.jar` 的名字较旧，完整字节与这个 SDK 一致。桌面取自独立 SDK 的 `libscrcpy/`，只取[固定六项](../../vendor/native-video/manifest.json)。

按[华为现行安装说明](https://developer.huawei.com/consumer/cn/doc/doccenter-testing/hypium-python-guidelines/)所列的华为云源，对照 [xdevice-devicetest 索引](https://mirrors.huaweicloud.com/repository/pypi/simple/xdevice-devicetest/)。以下各项在 [26.0.0.500 wheel](https://mirrors.huaweicloud.com/repository/pypi/xdevice-devicetest/26.0.0.500/xdevice_devicetest-26.0.0.500-py3-none-any.whl) 的 `devicetest/res/recorder/`、独立 JAR 和本机 Windows 缓存逐字节相同，亦与 [dev.5 两平台清单](dev5-native.tsv)中的长度和摘要吻合。表内摘要只展示前 12 位，完整值见上方固定清单。

| 文件 | 字节 | SHA-256 前缀 |
| --- | ---: | --- |
| `libscrcpy_server_unix_6.6-20260629.z.so` | 260278 | `b24231188ab0` |
| `libscrcpy_server_unix_6.6-20260418.z.so` | 268471 | `98bbc964fef1` |
| `libscrcpy_server_unix_6.5-20260313.z.so` | 268469 | `2c8f1ef94d58` |
| `libscrcpy_server_unix_6.4-20260113.z.so` | 264374 | `b698b41ae135` |
| `libscrcpy_server_unix_6.3.1-20260113.z.so` | 272567 | `3e29e3a1d23e` |
| `libscrcpy_server_5.10-20260114.z.so` | 272567 | `30535ef1d8e1` |

- wheel 的 SHA-256 为 `810b2d33bb86a6fe91c5f24fe9bc33cc3937e3af84ce1d760e3257bb648f9c06`。核对全部 74 条 RECORD，73 个成员的长度和 SHA-256 相符，RECORD 自身两列为空。`METADATA` 有 `License-File: LICENSE`，无单独的 `License-Expression`。`.dist-info/licenses/LICENSE` 的 SHA-256 为 `0d542e0c8804e39aa7f37eb00da5a762149dc682d7829451287e11b938e94594`。合并空白后与[仓内 Apache-2.0 全文](../../vendor/ios-sign/registry/Apache-2.0.txt)截至条款结束处相同。未见独立 NOTICE。
- wheel 内 `devicetest/controllers/tools/recorder/record_agent.py` 标有 Huawei Device Co., Ltd. 和 Apache-2.0，第 138、163 行可定位设备推送和按库名前缀选取的代码。这能确认发行包收录及配套用途。`RECORD` 只覆盖文件完整性。这里未将 Python 文件的版权行移作六个 ELF 的作者信息。
- [标签树](https://gitcode.com/OpenHarmonyToolkitsPlaza/HOScrcpy/tree/cf6603b38586d457801ee93203e1a09a846b943e)递归清单 71 项，未见对应原生源码或构建配方。根 LICENSE 与[本仓副本](../../vendor/native-video/LICENSE)相同，版权占位符未填写。SDK 的 `META-INF/LICENSE.txt` 明指 Checker Framework qualifiers。上游对[版权信息](https://gitcode.com/OpenHarmonyToolkitsPlaza/HOScrcpy/issues/34)和[原生源码](https://gitcode.com/OpenHarmonyToolkitsPlaza/HOScrcpy/issues/40)的两个公开问题本次均未见回复。
- 读取 ELF 的 `DT_NEEDED`，六库均引用 gRPC、protobuf、系统媒体编码等共享库。5.10 另列 `libabsl_status.z.so`，6.3.1 至 6.6 四月版另列 `librender_service_base.z.so`。可用 `llvm-readelf -d <文件>` 复验。设备运行时引用的库与桌面实际复制的六个文件分别清点。动态依赖表不能识别全部静态并入的代码。

**处置。** 可把华为云 wheel 作为逐文件交叉来源及许可审查依据。仍需将[Apache-2.0 第 1、2、4 条](https://www.apache.org/licenses/LICENSE-2.0)定义的作品范围与六个预构建、其内嵌材料和拆出后随桌面分发的用途对应。若据此分发，保留适用全文、署名、修改记录和通知。已补[桌面随包声明](#桌面随包声明)。旧有[证书链及载荷签名记录](hoscrcpy-device-libraries.md#载荷签名与证书链复验)证明的范围不含再分发授权。

## 同名的两份 Hypium 1.1.0

[华为 V5 安装指南](https://developer.huawei.com/consumer/cn/doc/harmonyos-guides-v5/hypium-python-guidelines-V5/)列出 5.0.7.200 四个安装包。两份 `xdevice-devicetest-5.0.7.200.tar.gz` 分别取自 [MoAutoPilot 固定提交](https://github.com/medivhXu/MoAutoPilot/tree/7ad19bac486b3f2c91428faafd6baf776158c9c1/hypium-5.0.7.200) 和 [uiautodev 所列地址](https://github.com/codeskyblue/uiautodev/blob/c08209fb07469fd7d7427453b4784f2b0f6f4e05/uiautodev/cli.py)，均为 3,422,988 字节，SHA-256 均为 `8e08df139be52877ccfbb4c93b4b5d188de827d57ee08435fd77303dad0bd897`。它们是第三方保存的同一份数据，未获得华为对该归档的原始摘要。另核对同目录 hypium、xdevice 和 xdevice-ohos 三包。

| `uitest_agent_v1.1.0.so` | 历史镜像 | 5.0.7.200 副本 |
| --- | --- | --- |
| 字节 | 149685 | 149686 |
| SHA-256 | `ab6ce651dea56af00cff98907856a6a640ab0f63f0c911ed1c67be957fa91c5b` | `950df1c67e0e611808c05a6f85589e93488278a5e4e20b6573665b247fe2da27` |
| GNU build ID | `2220dcc89560f775d7918ff725297a23` | `87e25b52587336ffad64f2fe98342b65` |
| 完整字节相同的样本 | [固定 ZIP](https://github.com/liriliri/electron-resources/blob/dfb80bfedac4b7cd05fd8fd5eca99a4acf38d0f7/echo/uitestkit_sdk-1.1.0.zip)、本仓 hdckit、本机初始化缓存，另有两平台 dev.5 摘要 | HOScrcpy 1.0.4 和 1.0.9 两个旧 JAR 的 `uitest_agent.so` |

两者都有 `UITEST_AGENT_LIBRARY@v1.1.0`，叶证书摘要均为 `f4e10fb803d703e6a5aec6868406aa5100ced7c37a5717c777563ac870e6195b`。从偏移 152 已出现差异，早于签名块。副本 `setup.py` 第 71 行包含 `res/prototype/native/*`，根 LICENSE 与上方 wheel 相同。**不能将这份许可直接套到旧镜像代理。**

华为云索引列出的 6.0.5.200、6.0.6.210、6.0.7.200、6.0.7.202、6.0.7.210、6.1.0.210 和 26.0.0.500 均未找到旧镜像文件。七包都包含同一份 ARM64 1.1.3，摘要 `6a76d6047b367b0e00be627daf212d3baa5b20566131cbe298abe7cdf6639b53`，与旧 SDK 1.0.10 和[历史模拟器实测文件](hypium-device-agent.md#arm64-113-在-uitest-6023-上的实测)相符。当前 SDK 1.0.18 中同名版本的摘要则为 `aa9b11f0bf7d2118f3fa323f1bf3961c19ebe12bdf544a90dc0f6ccdd72b482b`。本次选择前者，仍需验证其授权、目标真机和升级路径。

## 桌面随包声明

2026-12-12 在 `c1078a43` 基线上重新取得当时的 Hypium ZIP、HOScrcpy SDK 及华为云 26.0.0.500 wheel。复核三个归档的 SHA-256、ZIP 全部三个成员、wheel 的 74 条 RECORD、SDK 和 wheel 中六个视频库与本机缓存的逐字节一致性。保留了[wheel 许可原件](../../vendor/native-video/xdevice-devicetest-LICENSE)的全部 10,174 字节，摘要见上文。此次只复核上述三个设备端归档，18 份归档的历史结论见前文。

[构建](../../script/build.mjs)将[鸿蒙声明](../../script/lib/harmony-native-notices.mjs)合入 `dist/THIRD_PARTY_NOTICES.txt`。[封装器](../../script/pack.mjs)把该文件置于桌面 `app.asar` 根目录，[安装烟测](../../script/smoke-app.mjs)核对整份声明。内容分别列出[主机工具](hdc-distribution-provenance.md#api-26-原件与源码对照)、生产代理、SDK 与六个库的来源和完整摘要，以及 HOScrcpy 项目和 wheel 的原始许可及适用范围。代理段落列出 wheel 内成员、部署位置和[项目方确认的授权范围](harmony-native-audit.md#项目方确认)。构建不会随包引入 JAR、wheel，仅复制经过校验的成员和声明。

更新原生包时先复核对应来源，再同步[声明输入摘要](../../vendor/harmony-host/notice-inputs.json)。生成器会拒绝已变更的成员清单、视频清单、HDC 参考材料、HOScrcpy 许可或 wheel 许可。[构建测试](../../test/build.test.cjs)包括三目标声明、变更与缺件检验。Windows x64 上用 Node 22.21.1 跑 `build`、`audit-harmony-native`、`native-video-archive`、`native-video-resources` 和 `host-libusb` 五组测试，沙箱的符号链接和临时目录限制触发失败，沙箱外重跑 29 项通过，2 项需要 POSIX。另用 `@electron/asar` 将三种目标各自生成的整份声明写入临时归档，解出后逐字节一致。正式安装包、签名、升级、真机和分发授权均须另验。

## 离线复验

按 [TSV 清单](evidence/harmony-device-sources.tsv)的 `url` 取原件，用 `file` 列命名并放入同一目录。两份同名副本使用不同本地名。可在仓库根用 PowerShell 取得副本，空目录由系统创建。

```powershell
$folder = (New-Item -ItemType Directory -Path (Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid().ToString('N')))).FullName
foreach ($row in Import-Csv -Delimiter ([char]9) docs/maintenance/evidence/harmony-device-sources.tsv) {
    $target = Join-Path $folder $row.file
    curl.exe -fsSL --proto '=https' --max-filesize 125000000 -o $target $row.url
    if ($LASTEXITCODE -ne 0 -or (Get-FileHash -LiteralPath $target).Hash -ne $row.sha256) { throw $row.file }
}
python -B docs/maintenance/evidence/check-harmony-device-sources.py $folder --resources resources
```

[核验脚本](evidence/check-harmony-device-sources.py)只用 Python 标准库。核对固定归档后逐一检查直接成员，另查工具包内指定 SDK。未递归搜索任意嵌套压缩包，未运行包内代码。`--resources` 指向含 `native-video` 与 `uitestkit_sdk` 的资源根，可替换为对应安装目录。脚本检查本次的七个生产 ELF、代理目录的两项文件及历史证据，不检查全部交付目录或批准许可。实物文件增删、额外声明和主机库另依[交付核对](harmony-native-audit.md)验证。
