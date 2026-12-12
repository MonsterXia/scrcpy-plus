# Hypium 代理的补充核查

2026-12-13，在[上轮归档核查](harmony-device-provenance.md)之外，补查了 28 份归档，并用原清单中的 4 份归档作对照。**仍未找到可把生产 1.1.0 与华为原始发行许可对应起来的归档。** 若评估替换，可固定下表中的 1.1.3 进行真机测试。此次未改动生产代理，也未验证新包或真机。

## 来源和文件身份

按[华为安装指南](https://developer.huawei.com/consumer/cn/doc/doccenter-testing/hypium-python-guidelines/)所列渠道，核对华为云 [hypium](https://mirrors.huaweicloud.com/repository/pypi/simple/hypium/) 的 8 个文件、[xdevice](https://mirrors.huaweicloud.com/repository/pypi/simple/xdevice/) 的 10 个文件及 [xdevice-ohos](https://mirrors.huaweicloud.com/repository/pypi/simple/xdevice-ohos/) 的 7 个文件。25 份归档共 2,111 个直接文件成员，均无 ELF 文件头。[xdevice-devicetest](https://mirrors.huaweicloud.com/repository/pypi/simple/xdevice-devicetest/) 的 7 份归档已列入[原清单](evidence/harmony-device-sources.tsv)，[PyPI 发行记录](https://pypi.org/project/xdevice-devicetest/#history)也没有更早的 5.x 版本。[华为历史下载入口](https://developer.huawei.com/consumer/cn/download/deveco-testing-hypium)在本次访问时要求登录，未取得历史原件。

[hmdriver2](https://pypi.org/project/hmdriver2/#history) 的 1.0.1 wheel 中 `agent.so` 长 149,685 字节，与生产文件等长，摘要却以 `e103dc14bf5f` 开头。1.2.11 和 1.4.3 两个 wheel 将它命名为 `uitest_agent_v1.0.7.so`，另附的 `uitest_agent_v1.1.0.so` 均与 5.0.7.200 副本匹配。第三方包的项目许可不能证明这些预构建文件的原始授权。

| ARM64 来源 | ELF SHA-256 | CMS `signingTime`（UTC） | `.text` 字节 |
| --- | --- | --- | ---: |
| 生产镜像 1.1.0 | `ab6ce651dea56af00cff98907856a6a640ab0f63f0c911ed1c67be957fa91c5b` | 2024-08-09 07:05:18 | 80,024 |
| 5.0.7.200 副本 1.1.0 | `950df1c67e0e611808c05a6f85589e93488278a5e4e20b6573665b247fe2da27` | 2024-08-09 08:31:01 | 80,020 |
| 华为云 6.0.5.200 和 26.0.0.500 的 1.1.3 | `6a76d6047b367b0e00be627daf212d3baa5b20566131cbe298abe7cdf6639b53` | 2024-11-27 01:33:06 | 80,796 |

`signingTime` 由签名方填写，仅作版本线索。两份同名文件的机器码段长度已经不同。三个 ELF 的 `DT_NEEDED` 依赖库名称集合、未定义动态符号名集合、已定义的全局及弱动态符号名集合分别相同，共 8、122、222 项。该对比仅覆盖名称，无法证明 ABI、协议或设备行为兼容。

## 候选代理的适用范围

[26.0.0.500 的 xdevice-ohos](https://mirrors.huaweicloud.com/repository/pypi/xdevice-ohos/26.0.0.500/xdevice_ohos-26.0.0.500-py3-none-any.whl) 在 `ohos/proxy/proxy_base.py` 第 357–415 行选择代理并判断是否更新，`ohos/environment/device.py` 第 338 行起决定默认传输方式。版本比较见[同版 xdevice-devicetest](https://mirrors.huaweicloud.com/repository/pypi/xdevice-devicetest/26.0.0.500/xdevice_devicetest-26.0.0.500-py3-none-any.whl) 的 `devicetest/utils/util.py` 第 186–203 行。上游按字符串元组比较，以下只列具体输入和初次选择结果。

| 架构 | UITest 版本 | 上游默认选择 |
| --- | --- | --- |
| ARM64 | 5.1.1.2 | 1.1.3 |
| ARM64 | 5.1.1.3 | 1.1.5 |
| ARM64 | 6.0.2.1 | 1.1.12 |
| ARM64 | 6.0.2.3 | 1.2.3，Unix socket |
| x86_64 | 6.0.2.3 | 1.1.12，专用 x86_64 文件 |

[既有模拟器记录](hypium-device-agent.md#arm64-113-在-uitest-6023-上的实测)在 6.0.2.3 上显式选用 TCP 和 1.1.3。替换前需在目标真机实测触控、文字、布局、连续帧与重连，并覆盖已运行服务和旧版本升级。仅凭该次模拟器结果无法确认这些场景。

两个含候选文件的对照包中，名称含 license、notice 或 copyright 的文件均只有一份，与[仓内原文](../../vendor/native-video/xdevice-devicetest-LICENSE)逐字节相同。结合[打包规则和元数据](hypium-device-agent.md#可分发范围与后续验收)，可确认候选随含 Apache-2.0 文本的包发布。[Apache-2.0 第 1、2、4 节](https://www.apache.org/licenses/LICENSE-2.0)将授权及再分发条件限定于受该许可覆盖的作品。仍需确定拆出 ELF 随桌面应用交付及内含第三方材料的适用条款，并在交付包中核实相应声明。保留 1.1.0 则需取得覆盖生产摘要的原始许可或权利人授权。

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

[脚本](evidence/hypium-provenance.py)仅使用 Python 标准库，核对归档摘要后读取直接成员，未安装或运行包内代码。脚本打印机器码段摘要，比较三个 ELF 的依赖库及符号名称，并校验供人工审阅的上游代理选择代码。签名链验证另见[既有记录](hypium-device-agent.md#110-与候选-113-的载荷签名)。

Windows 上 32 份原件核验通过。将 hmdriver2 1.0.1 wheel 临时副本偏移 4096 的一个比特翻转后，脚本在读取归档成员前报告该文件摘要不匹配。
