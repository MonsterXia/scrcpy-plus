# 鸿蒙原生资源交付核对

2026-12-12，`bd2aa676` 的 [HDC 构建来源核查](hdc-distribution-provenance.md)及[设备文件交叉比对](harmony-device-provenance.md)补入 Windows 旧缓存、临时装配结果和华为云发行包证据。各项验证范围见[核查表](mit-source-audit.md#复验范围)。

[只读脚本](../../script/audit-harmony-native.mjs)用当前源码固定的成员摘要核对缓存、暂存或已安装应用中的 `hdc`、`uitestkit_sdk` 和 `native-video`。初始化和构建校验的是签名前的输入。[安装验收](../../script/check-host-libusb.mjs)验证重建的 libusb 和材料，并运行 HDC 查询版本。这里补查重签后的 HDC 是否仍对应同一份镜像原件，以及设备代理、六个视频库和随附文件在交付后有无漂移、缺件或旧文件残留。

## 复验

使用与待验包相同提交的源码和已安装的 npm 依赖。第一个参数直接指向资源目录。检查期间保持目录静止。下列命令分别用于 macOS 暂存、Windows 暂存或安装、用 `--adhoc-sign` 或 `--release` 打包的 macOS 应用。Windows 例中的 `$RESOURCES` 为实际资源路径。

```sh
node script/audit-harmony-native.mjs dist/resources darwin-arm64
node script/audit-harmony-native.mjs "$RESOURCES" win32-x64
node script/audit-harmony-native.mjs "/Applications/Scrcpy Plus.app/Contents/Resources" darwin-arm64 --signed-hdc resources/hdc/hdc
node --test test/audit-harmony-native.test.cjs
```

保留原装配对的 macOS 包和开发缓存沿用第一种调用，按实际目录替换 `dist/resources`。Intel Mac 初始化兼容目标为 `darwin-x64`。签名模式需要在 macOS 上运行，最后一个参数取自同架构的初始化缓存或签名前的暂存目录。原件必须匹配固定的完整 SHA-256。默认模式不接受重签差异。

退出码 0 表示本次范围内的文件相符，1 表示发现差异或某项核对失败。这两种情况均输出 JSON。资源子目录不可读时，脚本将原因记入 `problems`，继续核对其余目录。HDC 原件能读取但摘要不符也返回 1。调用参数无效、资源根或基准读取失败时返回 2，仅向标准错误输出原因。基准包括 `--signed-hdc` 指定的原件，缺失、不可读、非常规文件或超过 16 MiB 均无法使用。

检查 `problems` 和 `files` 获取差异路径、原因和已读取的实际摘要。`archivePins` 来自受信源码，记录 ZIP/JAR 的预期 URL 和摘要。本次不下载或解压归档、不运行 HDC、不写入被验文件。报告的 `redistribution` 始终为 `unverified`。

## 比对边界

| 来源 | 比对内容 |
| --- | --- |
| [初始化归档](../../script/resources.mjs)和[镜像成员表](../../vendor/harmony-host/members.json) | 复用 [harmonyMembers](../../script/lib/harmony-host-resources.mjs) 的平台映射。逐字节摘要核对 HDC 和 Hypium 1.1.0 的代理、最低 UITest 版本与说明，macOS 暂存还包括原装共享库。 |
| [HOScrcpy 清单](../../vendor/native-video/manifest.json) | 依据仓内 JAR 成员名、长度及 SHA-256 逐一核对六个 ELF。另将交付的 manifest、README 和 LICENSE 与仓内文件比对，同时改动交付清单与载荷也会报错。 |
| [重建 libusb 输入](../../script/lib/host-libusb.mjs) | Windows 和 macOS 重签模式将库和三份重建材料列于 `separateLibusbCheck`。本脚本只核对这四项的名称和普通文件类型，内容与加载验收由原有安装流程负责。 |

三个目录均要求名称和成员集合精确匹配，拒绝大小写别名、符号链接及多余子目录。其他资源目录、ASAR、可执行权限、设备加载和安装升级行为不在范围内。

重签时只从已核对的原件解析薄 64 位 Mach-O 的 `LC_CODE_SIGNATURE` 和 `__LINKEDIT`。签名起点必须不变，签名前所有字节均需相同，只有签名长度、段文件长度和按页取整的段映射长度按交付文件大小重新计算。再对实际路径运行系统 `codesign --verify --strict`，成功才记录 `signed-content`。签名者身份、公证及完整应用的签名仍按[发行流程](../../script/lib/macos-release.mjs)验收。

## 2026-12-12 本机证据

基线 `e0779695`，macOS 27.2.1 arm64，Node 22.22.3。实物来自已有缓存和历史应用。已核对 dev.7 标签 `889245ce` 至基线的镜像成员表和 HOScrcpy 清单、说明均无变化。

| 输入 | 观察结果 |
| --- | --- |
| 本机初始化缓存和 `dist/resources` | 两处各 14 个文件 SHA-256 完全相同。HDC 原件 4,353,312 字节，SHA-256 为 `b492a64a6d4ba8fc95f10d791b7a182d2c00b068763aa87b4fd0ae15dbdd05c1`。 |
| 已安装的 1.0.5-dev.7 | HDC 4,354,224 字节，SHA-256 为 `aa88cb2149f3390446b4581e3527fdb7261d513c6801c48aec93211197d5747f`。签名起点 4,301,296，内容配对与系统验签通过，其余 12 项完整摘要相符。 |
| 本地临时签名的 1.0.5-dev.6 | HDC 4,310,896 字节，SHA-256 为 `5d57aca8ef2396f98e55aaa73195f030b5f47ea1a46ca30437005986f6003e76`。签名起点相同，内容配对与系统验签通过，其余 12 项完整摘要相符。 |

dev.7 的 `libusb-README.md` 和 `rebuild-libusb.py` 对应旧标签，摘要与当前基线不同。上述结果只覆盖列出的供应方文件。未对本次基线重新打包。Windows、Intel Mac 和错误输入由[合成回归](../../test/audit-harmony-native.test.cjs)覆盖，仍待同提交两平台正式签名包、升级与真机复验。

[HDC](harmony-host-provenance.md) 的确切 SDK 和构建输入、[Hypium](hypium-device-agent.md) 1.1.0 对应的原始发行包、[HOScrcpy](hoscrcpy-device-libraries.md) 六个 ELF 的构建来源及各自再分发范围仍待确认。保留现有许可与声明。
