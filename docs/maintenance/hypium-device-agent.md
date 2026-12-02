# Hypium 设备代理 1.1.0

基线 `bf584cf4`。桌面在设备缺少兼容版本时通过 HDC 部署 `/data/local/tmp/agent.so`。本次核对的是设备载荷及其权利来源。主机下载器、HDC 二进制及 hdckit 客户端另行维护。

## 已分发的文件

[固定 ZIP](https://github.com/liriliri/electron-resources/blob/dfb80bfedac4b7cd05fd8fd5eca99a4acf38d0f7/echo/uitestkit_sdk-1.1.0.zip) 的 SHA-256 为 `6788c9859eab844adc70b80368fc45639aa73d3d551728913bf570d16f4b6187`。三个成员为 README.md、minUiTestVersion.txt（4.1.4.0）及 uitest_agent_v1.1.0.so。README 将来源指向[华为下载页](https://developer.huawei.com/consumer/cn/download/deveco-testing-hypium)，原文为“从 https://developer.huawei.com/consumer/cn/download/deveco-testing-hypium 中下载解压得到。”归档未标出原始华为发行包的版本、文件摘要或许可文件。

macOS 实测 ZIP 成员、仓库内 hdckit 默认资源、本机安装包三者逐字节一致。文件长 149,685 字节，SHA-256 为 `ab6ce651dea56af00cff98907856a6a640ab0f63f0c911ed1c67be957fa91c5b`，也与 [dev.5 Windows x64 和 macOS arm64 的记录](dev5-native.tsv)一致。ELF 自报 `UITEST_AGENT_LIBRARY@v1.1.0`，GNU build ID 为 `2220dcc89560f775d7918ff725297a23`。偏移 147720 处的 DER SignedData 含叶证书 `C=CN, O=Huawei, OU=Huawei CBG, CN=DevEcoTesting Release`，签发者 CN 为 `Huawei CBG Software Signing Service CA`。下文另行复验载荷签名及完整证书链。叶证书 DER 的 SHA-256 为 `f4e10fb803d703e6a5aec6868406aa5100ced7c37a5717c777563ac870e6195b`。

## 哪份 Apache 文本可追溯

华为的[Hypium Python 安装指南](https://developer.huawei.com/consumer/cn/doc/HarmonyOS-Guides/hypium-python-guidelines/)提供在线和离线两种安装方式。[华为云版本索引](https://mirrors.huaweicloud.com/repository/pypi/simple/xdevice-devicetest/)中实取 [xdevice-devicetest 6.0.5.200](https://mirrors.huaweicloud.com/repository/pypi/packages/a5/53/14d105efb2f49c1b8526118322fbf6650f590f8fa80a1369cbc6671d7ca4/xdevice-devicetest-6.0.5.200.tar.gz)，SHA-256 为 `7bfa212c8bde29c8e2b2e094c6c526420b4c49ac1c491af43f0937dc6895436f`。其根 LICENSE 以“Apache License / Version 2.0, January 2004”开头，SHA-256 为 `0d542e0c8804e39aa7f37eb00da5a762149dc682d7829451287e11b938e94594`。PKG-INFO 声明 `License-File: LICENSE`，setup.py 署名 `Copyright (c) 2020-2022 Huawei Device Co., Ltd.` 并将下列五个预构建明确纳入 package_data。

| 包内 agent | SHA-256 |
| --- | --- |
| 1.1.3 | 6a76d6047b367b0e00be627daf212d3baa5b20566131cbe298abe7cdf6639b53 |
| 1.1.5 | fc2322feb8145ddda244f2b97046f448d040d886e6f81e546842ee45fa028781 |
| 1.1.9 x86_64 | 24a14a7841ec376dad4e1fa741de8f9f218c652a7e6d0100077798006367b274 |
| 1.1.10 | 1c9286456fb003ee15d86fef04e8c93f004027349e6dd2ef972c792e0a6d4bf8 |
| 1.2.1 | 0fee80fcc748ed6a76978771bc196d8e1c96a8e7025d238b720bf83731ab2403 |

本机 DevEco Testing for App 自带的 xdevice-devicetest 6.0.7.210 另查到同四个 1.1.x 文件以及 1.2.2。两份清单均未找到 1.1.0。要确认当前二进制可随第三方桌面应用分发，仍需能匹配其哈希的原始华为包、该版本对应的协议和通知，或权利人覆盖拆出、随包提供和部署该 ELF 的明确授权。

## 替代和验收

若保留同族协议，优先评估 6.0.5.200 的 ARM64 1.1.3。应确认该发行包的许可覆盖拆出该预构建以及其中第三方代码，保留随附原文和署名，再按目标固件验证。主机端按主、次版本区分协议族；1.2.x 与现有 TCP 8012 握手的兼容性仍待逐版本验证。[UiDriver](../../vendor/packages/hdckit/src/hdc/UiDriver.ts) 现有 TCP 8012 路径需要 Driver.create、分阶段触控、文字、布局、尺寸与连续 JPEG 帧；已有活跃服务时还要保持协议兼容性和所有权。完全去掉随包 agent 的另一条候选是复用系统命令。主干已有单张截图与焦点文字输入；仍需提供等效的连续帧、拖动、布局、超时、停止重开和双设备隔离。两路线均待真机及两平台干净安装和升级验收。本次在 macOS 运行 `node --test test/screencast-input-main.test.cjs`，9/9 通过。该测试使用模拟设备传输检查文字引用、会话归属和取消；设备端 agent 仍待真机验证。

## 复验

在仓库根运行。SDK_ZIP 和 SDIST 分别取自上述两个固定来源，APP_AGENT 指向已解包应用的 uitestkit_sdk/uitest_agent_v1.1.0.so。

```sh
python3 - "$SDK_ZIP" "$SDIST" "$APP_AGENT" <<'PY'
import hashlib, pathlib, subprocess, sys, tarfile, zipfile
z, s, installed = map(pathlib.Path, sys.argv[1:])
sha = lambda data: hashlib.sha256(data).hexdigest()
assert sha(z.read_bytes()) == "6788c9859eab844adc70b80368fc45639aa73d3d551728913bf570d16f4b6187"
assert sha(s.read_bytes()) == "7bfa212c8bde29c8e2b2e094c6c526420b4c49ac1c491af43f0937dc6895436f"
name = "uitest_agent_v1.1.0.so"
with zipfile.ZipFile(z) as archive:
    assert sorted(archive.namelist()) == sorted(["README.md", "minUiTestVersion.txt", name])
    assert archive.read("minUiTestVersion.txt") == b"4.1.4.0"
    data = archive.read(name)
assert sha(data) == "ab6ce651dea56af00cff98907856a6a640ab0f63f0c911ed1c67be957fa91c5b"
assert data == installed.read_bytes() == (pathlib.Path("vendor/packages/hdckit/uitestkit_sdk") / name).read_bytes()
assert b"UITEST_AGENT_LIBRARY@v1.1.0" in data
der = data[147720:-32]
certs = subprocess.check_output(["openssl", "pkcs7", "-inform", "DER", "-print_certs"], input=der)
leaf = subprocess.check_output(["openssl", "x509", "-outform", "DER"], input=certs)
print("leaf SHA-256", sha(leaf))
with tarfile.open(s) as src:
    for member in src.getmembers():
        if member.isfile() and ("uitest_agent_" in member.name or member.name.endswith("/LICENSE")):
            print(member.name, sha(src.extractfile(member).read()))
PY
```


## 1.1.0 与候选 1.1.3 的载荷签名

从 `cbe9615d` 在 macOS 复核已分发 ELF 和上述 xdevice-devicetest 6.0.5.200 中提出的替代候选。两个文件各自的 CMS signerInfos 均指向 DevEcoTesting Release，叶证书的签发者与序列号 `20231225104150696C20E5146B4553C28612` 与实际证书一致。

| 输入 | GNU build ID | DevEco 工具对原件 / 负例的结果 |
| --- | --- | --- |
| 已分发的 1.1.0，SHA-256 以 ab6ce651 开头 | 2220dcc89560f775d7918ff725297a23 | 原件返回 0；临时副本偏移 4096 翻转一位后返回 1，Merkle 树校验失败 |
| 发行包内 ARM64 1.1.3，SHA-256 以 6a76d604 开头 | 90c4e2000188d63fd54920055b0b1363 | 原件与负例分别返回 0 和 1，负例同样报告 Merkle 树校验失败 |

对两个 ELF 分别从偏移 147720 至结尾前 32 字节提取 SignedData，用 OpenSSL 3.6.3、独立下载的[华为根证书](https://pki.consumer.huawei.com/ca/cer/RootCaG2Ecdsa.cer)与两级签名 CRL 验证，均得到 OK。原件的工具日志另提示缺少 profile sign block。该结果确定两个不同载荷由同一叶证书签名。跨版本许可范围、RPC 兼容性及实际设备对候选的接受情况仍待验收。

复验时，将下列文件解到空的临时目录，校验上文列出的两个完整 SHA-256。令 OFFSET=147720，分别以两个文件的绝对路径作为 ELF，执行[签名、负例及证书链命令](hoscrcpy-device-libraries.md#载荷签名与证书链复验)。工具 JAR 的 SHA-256 为 `2b35f5ae7c64ec24ef7a3deb129c22fe7c3acc265a3a9e0003bfecf9429776d7`，历史 CRL 验证时点为 2026-12-02 09:09 UTC；同一[历史 CRL 快照](evidence/huawei-cbg-20261202-crls.txt)及 `-attime 1796202540` 可用于重放。

```sh
unzip -p "$SDK_ZIP" uitest_agent_v1.1.0.so > current.so
tar -xzOf "$SDIST" xdevice-devicetest-6.0.5.200/res/prototype/native/uitest_agent_v1.1.3.so > candidate.so
shasum -a 256 current.so candidate.so
```
