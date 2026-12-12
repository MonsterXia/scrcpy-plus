# Hypium 代理的补充核查

2026-12-13，任务 D 按维护方选择将生产代理切换为 **ARM64 1.1.3**。取自[华为云 xdevice-devicetest 26.0.0.500 wheel](https://mirrors.huaweicloud.com/repository/pypi/xdevice-devicetest/26.0.0.500/xdevice_devicetest-26.0.0.500-py3-none-any.whl) 的 `devicetest/res/prototype/native/uitest_agent_v1.1.3.so`，长 149,685 字节，GNU build ID 为 `90c4e2000188d63fd54920055b0b1363`。下表列出完整 SHA-256。[交付核对](harmony-native-audit.md#任务-d-设备组件复验)区分当前离线结果、历史模拟器证据及待验真机。

在[上轮归档核查](harmony-device-provenance.md)之外，补查 28 份归档，并用原清单中的 4 份作对照。旧镜像 1.1.0 仍缺与其摘要相符的华为发行原件，仅用于历史和升级对照。现用 1.1.3 的发行原件已核对，拆分再分发和设备部署权限仍待确认。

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

6.0.5.200 和 26.0.0.500 两个对照包中，名称含 license、notice 或 copyright 的文件均只有一份，与[仓内原文](../../vendor/native-video/xdevice-devicetest-LICENSE)逐字节相同。结合[打包规则和元数据](hypium-device-agent.md#可分发范围与后续验收)，可确认 1.1.3 随含 Apache-2.0 文本的包发布。[Apache-2.0 第 1、2、4 节](https://www.apache.org/licenses/LICENSE-2.0)将授权及再分发条件限定于受该许可覆盖的作品。仍需确定拆出 ELF 随桌面应用交付及内含第三方材料的适用条款，并在交付包中核实相应声明。新目录包含 wheel 的 `xdevice_devicetest-26.0.0.500.dist-info/licenses/LICENSE` 原文，`METADATA` 的 `License-File` 指向该许可，未见 `License-Expression`。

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
