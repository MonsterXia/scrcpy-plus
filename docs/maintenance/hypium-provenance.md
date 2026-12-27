# Hypium 代理的补充核查

2026-12-13，任务 D 按维护方选择将生产代理切换为 **ARM64 1.1.3**。取自[华为云 xdevice-devicetest 26.0.0.500 wheel](https://mirrors.huaweicloud.com/repository/pypi/xdevice-devicetest/26.0.0.500/xdevice_devicetest-26.0.0.500-py3-none-any.whl) 的 `devicetest/res/prototype/native/uitest_agent_v1.1.3.so`，长 149,685 字节，GNU build ID 为 `90c4e2000188d63fd54920055b0b1363`。下表列出完整 SHA-256。[交付核对](harmony-native-audit.md#任务-d-设备组件复验)区分当前离线结果、历史模拟器证据及待验真机。

[项目方确认](harmony-native-audit.md#项目方确认)从 xdevice-devicetest 26.0.0.500 拆出这份 ARM64 1.1.3、六个视频库及内嵌组件，随桌面包分发、改名、复制到用户设备与加载均获授权。[生产 wheel 与交付资源复验](#生产-wheel-与交付资源复验)记录适用的文件摘要。公开材料能确认来源和随附条款，无法单独确认上述全部授权。

在[上轮归档核查](harmony-device-provenance.md)之外，补查 28 份归档，并用原清单中的 4 份作对照。旧镜像 1.1.0 仍缺与其摘要相符的华为发行原件，仅用于历史和升级对照。

## 生产 wheel 与交付资源复验

2026-12-13 从华为云重新取得 `xdevice_devicetest-26.0.0.500-py3-none-any.whl`。下表中的文件均来自同一归档，元数据目录为 `xdevice_devicetest-26.0.0.500.dist-info/`。

| 文件 | 字节 | SHA-256 |
| --- | ---: | --- |
| wheel | 3,293,609 | `810b2d33bb86a6fe91c5f24fe9bc33cc3937e3af84ce1d760e3257bb648f9c06` |
| `RECORD` | 7,112 | `1e551d2b18e9d061d35b1ba3173503cfbb43583f4e1dd4a3b2f28ad3279a0e0b` |
| `METADATA` | 484 | `117c394069e303559c8277c3207abc6b971f61bf4592eb32e0210f47710cd7ba` |
| `licenses/LICENSE` | 10,174 | `0d542e0c8804e39aa7f37eb00da5a762149dc682d7829451287e11b938e94594` |

[离线核验脚本](../../script/verify-hypium-wheel.mjs)先核对整体大小和摘要，再按[生产路径](../../script/resources.mjs)和[六库清单](../../vendor/native-video/manifest.json)提取指定成员。它核对代理、六库、许可和元数据这 9 个成员在 [RECORD](https://packaging.python.org/en/latest/specifications/binary-distribution-format/#the-dist-info-directory) 中各自唯一的路径、SHA-256 和长度。随后逐一复核资源目录的文件集合、类型和摘要，包括两个目录中的 `xdevice-devicetest-LICENSE`。全归档 74 行的历史检查见[多归档记录](harmony-device-provenance.md)。

在已准备项目依赖及资源的仓库根目录运行。已有原件时直接指定 `$wheel`。检查安装版时将第二个参数替换为实际含有 `uitestkit_sdk` 和 `native-video` 的目录。

```powershell
$pin = (Get-Content -Raw vendor/native-video/manifest.json | ConvertFrom-Json).wheel
$folder = New-Item -ItemType Directory -Path (Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid().ToString('N')))
$wheel = Join-Path $folder ([IO.Path]::GetFileName($pin.url))
curl.exe -fsSL --proto '=https' --max-filesize $pin.size -o $wheel $pin.url
if ($LASTEXITCODE -ne 0) { throw $pin.url }
node script/verify-hypium-wheel.mjs $wheel resources
if ($LASTEXITCODE -ne 0) { throw $wheel }
node --test test/verify-hypium-wheel.test.cjs test/native-video-archive.test.cjs test/audit-harmony-native.test.cjs
```

Windows x64、Node 24.24.0 下，核验发现视频说明更新后缓存中的 `native-video/README.md` 过期。刷新后本地 `resources` 和从同一 wheel 重新准备视频资源的临时副本均通过。依次翻转 wheel、7 个 ELF 和两处许可偏移 4096 的一位，10 次均拒绝，恢复后复验通过。定向测试 16 项通过，1 项 POSIX 权限检查跳过。未安装或执行归档内代码，未访问设备。正式安装、升级及目标固件验收仍需单独完成。

### 公开条款与设备复制

[PyPA 元数据规范](https://packaging.python.org/en/latest/specifications/core-metadata/#license-file-multiple-use)将 `License-File` 定义为许可相关文件路径。此 wheel 的元数据版本为 2.4，声明 `License-File: LICENSE`，未给出 `License`、`License-Expression` 或逐个 ELF 的授权说明。实取 [Apache 官方文本](https://www.apache.org/licenses/LICENSE-2.0.txt) 11,358 字节，SHA-256 为 `cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30`。前 10,174 字节与 wheel 的许可原文逐字节相同，包含第 1–9 条和条款结束标记。其余为应用许可的示例附录。另取 [cJSON v1.7.18 许可](https://github.com/DaveGamble/cJSON/blob/acc76239bee01d8e9c858ae2cab296704e52d916/LICENSE)，与[仓内署名](../../vendor/harmony-host/hypium-cjson-LICENSE)逐字节一致。

| 动作 | 已核对的事实 | 公开材料尚不能单独确认的范围 |
| --- | --- | --- |
| 拆出并随桌面安装包交付 | 原件与 `uitestkit_sdk/uitest_agent_v1.1.3.so` 的摘要一致。桌面[声明生成器](../../script/lib/harmony-native-notices.mjs)保留代理来源、wheel 许可与 cJSON 版权。 | 这个签名 ELF 及其静态编入材料是否均获适用许可覆盖，第三方发行者能否在 Windows 和 macOS 安装包中单独提供。 |
| 将代理复制到设备 | [安装逻辑](../../vendor/packages/hdc-client/src/hdc/agentInstall.ts)通过 HDC 发送代理到独立暂存目录，核对摘要后改名为 `/data/local/tmp/agent.so`。桌面端保留许可文件，设备端此步骤只发送 ELF。 | 向目标设备写入、升级和保留副本的许可覆盖范围，设备接收者如何取得适用许可和署名。 |

[Apache-2.0 第 1、2、4 条](https://www.apache.org/licenses/LICENSE-2.0)对获许可作品的目标码复制、分发及接收者取得许可副本作了规定。当前交付范围依据[项目方确认](harmony-native-audit.md#项目方确认)，继续保留上游许可和第三方署名。其他版本或同名异构建文件需重新核对。若需替换，优先核验可追溯授权的同协议代理。另一条候选为[系统命令路径](hypium-device-agent.md#替代和验收)，尚需补齐连续帧、分阶段触控和会话恢复并在真机验收。

## 来源和文件身份

按[华为安装指南](https://developer.huawei.com/consumer/cn/doc/doccenter-testing/hypium-python-guidelines/)所列渠道，核对华为云 [hypium](https://mirrors.huaweicloud.com/repository/pypi/simple/hypium/) 的 8 个文件、[xdevice](https://mirrors.huaweicloud.com/repository/pypi/simple/xdevice/) 的 10 个文件及 [xdevice-ohos](https://mirrors.huaweicloud.com/repository/pypi/simple/xdevice-ohos/) 的 7 个文件。25 份归档共 2,111 个直接文件成员，均无 ELF 文件头。[xdevice-devicetest](https://mirrors.huaweicloud.com/repository/pypi/simple/xdevice-devicetest/) 的 7 份归档已列入[原清单](evidence/harmony-device-sources.tsv)，[PyPI 发行记录](https://pypi.org/project/xdevice-devicetest/#history)也没有更早的 5.x 版本。[华为历史下载入口](https://developer.huawei.com/consumer/cn/download/deveco-testing-hypium)在本次访问时要求登录，未取得历史原件。

[hmdriver2](https://pypi.org/project/hmdriver2/#history) 的 1.0.1 wheel 中 `agent.so` 长 149,685 字节，与旧镜像文件等长，摘要却以 `e103dc14bf5f` 开头。1.2.11 和 1.4.3 两个 wheel 将它命名为 `uitest_agent_v1.0.7.so`，另附的 `uitest_agent_v1.1.0.so` 均与 5.0.7.200 副本匹配。第三方包的项目许可不能证明这些预构建文件的原始授权。

| ARM64 来源 | ELF SHA-256 | CMS `signingTime`（UTC） | `.text` 字节 |
| --- | --- | --- | ---: |
| 历史镜像 1.1.0 | `ab6ce651dea56af00cff98907856a6a640ab0f63f0c911ed1c67be957fa91c5b` | 2024-08-09 07:05:18 | 80,024 |
| 5.0.7.200 副本 1.1.0 | `950df1c67e0e611808c05a6f85589e93488278a5e4e20b6573665b247fe2da27` | 2024-08-09 08:31:01 | 80,020 |
| 华为云 6.0.5.200 和 26.0.0.500 的 1.1.3 | `6a76d6047b367b0e00be627daf212d3baa5b20566131cbe298abe7cdf6639b53` | 2024-11-27 01:33:06 | 80,796 |

`signingTime` 由签名方填写，仅作版本线索。两份同名文件的机器码段长度已经不同。三个 ELF 的 `DT_NEEDED` 依赖库名称集合、未定义动态符号名集合、已定义的全局及弱动态符号名集合分别相同，共 8、122、222 项。该对比仅覆盖名称，无法证明 ABI、协议或设备行为兼容。

### 下载渠道与授权范围

按[华为 Hypium 指南](https://developer.huawei.com/consumer/cn/doc/HarmonyOS-Guides/hypium-python-guidelines/)复核华为云源及独立插件渠道。[Hypium 项目固定树](https://gitcode.com/OpenHarmonyToolkitsPlaza/Hypium/tree/81f79461a2d8a4923d66ef4627abfa6a1972c383)的[递归清单](https://api.gitcode.com/api/v5/repos/OpenHarmonyToolkitsPlaza/Hypium/git/trees/81f79461a2d8a4923d66ef4627abfa6a1972c383?recursive=1)只有 README 和 LICENSE。README 指回华为下载中心和指南，MIT 版权行仍有占位符，未列出设备 ELF 或构建材料。

另查 [JetBrains 插件目录](https://plugins.jetbrains.com/api/plugins/28762/updates)上的 [6.0.7.202 附件](https://downloads.marketplace.jetbrains.com/files/28762/897119/DevecoTesting-Hypium.zip?updateId=897119&pluginId=28762&family=INTELLIJ)，仅作第三方对照，未计入两份 TSV。[目录条目](https://plugins.jetbrains.com/api/plugins/28762)中 `vendor.isVerified` 为 false。用 `zipfile.ZipFile` 逐层读取下面三个输入，未安装插件。

| 输入 | SHA-256 |
| --- | --- |
| 897119 外层 ZIP | `b573c1d30f5ef18b7c63fd8215739ee34d12248010edde18a7995dff7159d629` |
| `DevecoTesting-Hypium/lib/uitestkit_sdk.jar` | `45496a7eb2e795bd73a6b7a8d78b1c769a6dbbc0cf545e8fea2ef9a0c16f02c6` |
| JAR 内 `uitest_agent_v1.1.3.so` | `384379913d817633618de9d329ae4beac5eb65b15f8b64c3b6a368cfa4ac3f18` |

这个 JAR 也标注最低 UITest 为 4.1.4.0，但未含 1.1.0。此处的 1.1.3 与现用华为云文件、[SDK 内的另一份同名版本](harmony-device-provenance.md#同名的两份-hypium-110)均不同。追溯旧版 1.1.0 时优先取 2024 年对应插件内的同名 JAR，复核内层成员、外层原包及该版随附条款。

[华为开发者服务协议第 4.3–4.5 条](https://developer.huawei.com/consumer/en/doc/start/agreement-0000001052728169/)区分华为内容的书面许可与开源组件的适用许可。该通用协议没有逐个标识本项目的 ELF。需另查取得该版本时适用的具体协议、附件和开源范围。下载可用、签名一致、插件来源及上游自行推送均不足以核定第三方桌面捆绑和向用户设备复制的权利。

## 内嵌 cJSON

三份 ARM64 文件各有 78 个 `cJSON_` 动态符号指向自身 `.text` 内的非空函数。没有对应的 cJSON 动态依赖项。[核验脚本](evidence/hypium-provenance.py)先验归档与 ELF 摘要，再核函数名集合和地址范围。对长度为 64 字节的 `cJSON_Version`，检查格式串 `%i.%i.%i`、三个整数参数及调用的 PLT 重定位指向 `sprintf`。该检查仅针对表中三个固定构建，无需加载 ELF。

| ELF | 版本参数 | 参考源码 |
| --- | --- | --- |
| 旧镜像 1.1.0、5.0.7.200 副本中的 1.1.0 | 1.7.15 | [cJSON v1.7.15](https://github.com/DaveGamble/cJSON/blob/d348621ca93571343a56862df7de4ff3bc9b5667/cJSON.c#L120-L127) 与 [OpenHarmony 4.0](https://github.com/openharmony/third_party_cJSON/blob/008d9b4f83db8acf147b65fcefd0f82d8b44d7c2/README.OpenSource) 的 `cJSON.c`、`cJSON.h` 各自相同。 |
| 现用华为云 1.1.3 | 1.7.18 | [cJSON v1.7.18](https://github.com/DaveGamble/cJSON/blob/acc76239bee01d8e9c858ae2cab296704e52d916/cJSON.h#L82-L84) 的公开函数集合相同，版本参数有别。 |

三处 LICENSE 均为 1,084 字节，SHA-256 为 `a36dda207c36db5818729c54e7ad4e8b0c6fba847491ba64f372c1a2037b6d5c`。将 [Dave Gamble 与 cJSON 贡献者的原文](../../vendor/harmony-host/hypium-cjson-LICENSE)连同版权行纳入 [Hypium 随包声明](../../script/lib/harmony-native-notices.mjs)。版本参数不能确定补丁或工具链。该 MIT 文本仅对应 cJSON，未用来推定其余代理代码的授权。

### 启动代码对照

在这份 1.1.3 中，`.init` 与 `.fini` 分别位于文件偏移 `0xb9d4`、`0xb9e4`，均为 `fd7bbfa9fd030091fd7bc1a8c0035fd6`。这四条 AArch64 指令与 OpenHarmony musl 的 [porting 版 crti.s](https://github.com/openharmony/third_party_musl/blob/709d8c142ad46657808ca6d0e745b459e7781d53/porting/linux/user/crt/aarch64/crti.s) 和 [crtn.s](https://github.com/openharmony/third_party_musl/blob/709d8c142ad46657808ca6d0e745b459e7781d53/crt/aarch64/crtn.s) 相符。`.note.ohos.ident` 位于 `0x2a8`，共 21 字节，名称长度 5、描述长度 4、类型 0，内容为 `OHOS\0` 和整数 1，与 [porting 版 crtbrand.s](https://github.com/openharmony/third_party_musl/blob/709d8c142ad46657808ca6d0e745b459e7781d53/porting/linux/user/arch/generic/crtbrand.s) 的布局相符。以上仅作[启动代码和版权对照](hoscrcpy-provenance.md#启动代码与-protobuf-接口)，短序列和平台标记不能识别实际链接版本。

## 生产代理的适用范围

[26.0.0.500 的 xdevice-ohos](https://mirrors.huaweicloud.com/repository/pypi/xdevice-ohos/26.0.0.500/xdevice_ohos-26.0.0.500-py3-none-any.whl) 在 `ohos/proxy/proxy_base.py` 第 357–415 行选择代理并判断是否更新，`ohos/environment/device.py` 第 338 行起决定默认传输方式。版本比较见[同版 xdevice-devicetest](https://mirrors.huaweicloud.com/repository/pypi/xdevice-devicetest/26.0.0.500/xdevice_devicetest-26.0.0.500-py3-none-any.whl) 的 `devicetest/utils/util.py` 第 186–203 行。上游按字符串元组比较，以下只列具体输入和初次选择结果。

| 架构 | UITest 版本 | 上游默认选择 |
| --- | --- | --- |
| ARM64 | 5.1.1.2 | 1.1.3 |
| ARM64 | 5.1.1.3 | 1.1.5 |
| ARM64 | 6.0.2.1 | 1.1.12 |
| ARM64 | 6.0.2.3 | 1.2.3，Unix socket |
| x86_64 | 6.0.2.3 | 1.1.12，专用 x86_64 文件 |

[既有模拟器记录](hypium-device-agent.md#arm64-113-在-uitest-6023-上的实测)在 6.0.2.3 上显式选用 TCP 和 1.1.3。本项目沿用 TCP 8012。wheel 未提供 `minUiTestVersion.txt`，不能将旧 ZIP 的 4.1.4.0 作为这份 ELF 的最低版本承诺。仍需在目标真机实测触控、文字、布局、连续帧与重连，并覆盖已运行服务和旧版本升级。仅凭该次模拟器结果无法确认这些场景。

6.0.5.200 和 26.0.0.500 两个对照包中，名称含 license、notice 或 copyright 的文件均只有一份，与[仓内原文](../../vendor/native-video/xdevice-devicetest-LICENSE)逐字节相同。结合[打包规则和元数据](hypium-device-agent.md#可分发范围与后续验收)，可确认 1.1.3 随含 Apache-2.0 文本的包发布。两种交付动作的范围见[公开条款与设备复制](#公开条款与设备复制)。

## 离线复验

沿用[原清单下载方式](harmony-device-provenance.md#离线复验)，按 `file` 列命名。准备[新增清单](evidence/hypium-sources.tsv)的 28 份文件，以及原清单中的以下 4 份，放在同一目录。

- `uitestkit_sdk-1.1.0.zip`
- `raw.githubusercontent.com-5.0.7.200.tar.gz`
- `xdevice-devicetest-6.0.5.200.tar.gz`
- `xdevice_devicetest-26.0.0.500-py3-none-any.whl`

在仓库根运行，`$folder` 指向归档目录。

```powershell
python -B docs/maintenance/evidence/hypium-provenance.py $folder
```

以下命令在同一目录补取三组固定原件，连同函数名和版本定义核对。省略 `--cjson` 仍检查仓内许可摘要和三份 ELF 的版本参数。

```powershell
$sources = @{
    'd348621ca93571343a56862df7de4ff3bc9b5667' = 'DaveGamble/cJSON'
    'acc76239bee01d8e9c858ae2cab296704e52d916' = 'DaveGamble/cJSON'
    '008d9b4f83db8acf147b65fcefd0f82d8b44d7c2' = 'openharmony/third_party_cJSON'
}
foreach ($rev in $sources.Keys) {
    foreach ($name in 'LICENSE','cJSON.c','cJSON.h') {
        $url = "https://raw.githubusercontent.com/$($sources[$rev])/$rev/$name"
        curl.exe -fsSL --proto '=https' --max-filesize 100000 -o (Join-Path $folder "$rev.$name") $url
        if ($LASTEXITCODE -ne 0) { throw $url }
    }
}
python -B docs/maintenance/evidence/hypium-provenance.py $folder --cjson $folder
```

[脚本](evidence/hypium-provenance.py)仅使用 Python 标准库，核对归档摘要后读取直接成员，未安装或运行包内代码。脚本打印机器码段摘要，比较三个 ELF 的依赖库及符号名称，并校验供人工审阅的上游代理选择代码。签名链验证另见[既有记录](hypium-device-agent.md#110-与候选-113-的载荷签名)。

Windows 上 32 份原件核验通过。将 hmdriver2 1.0.1 wheel 临时副本偏移 4096 的一个比特翻转后，脚本在读取归档成员前报告该文件摘要不匹配。
