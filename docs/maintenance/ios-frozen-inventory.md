# iOS 冻结助手的代码与声明核对

[清点脚本](../../script/inventory-ios-helper.py)在安装后或 PyInstaller 输出目录里读取文件和归档索引。它不启动助手、不导入其中的模块、不解包到磁盘，也不修改打包预检。请使用已知来源的构建产物和[构建环境](../../native/ios-device/requirements.lock)的 Python 3.13、PyInstaller 6.22.3、packaging 26.3。

## 安装验收接入

2026-12-12，基线 `3f8690c4`。[macOS](../../script/check-macos-install.mjs) 和 [Windows](../../script/check-windows-install.ps1) 的托管安装验收在安装当前版本后，用本次构建的 venv 运行安装版命令，加上 `--fail-on-drift --fail-on-blockers`，保留默认目标和日志前缀。macOS 读取从该 DMG 安装的应用资源，Windows 读取当前用户首次安装或升级后的 NSIS 目标目录。Windows 后续同版覆盖和所有用户安装继续检查 ABI，不重复清点。两条路径均在可选的 USB 重链接前记录原始安装内容。

按提交和平台从作业日志提取 `Installed iOS helper inventory: ` 后的 JSON。核对安装器名称和 SHA-256、平台与架构、manifest、可执行文件、PYZ、基础库、声明的各自摘要及模块数量。读取失败、元数据异常或代码、元数据与声明不一致会令作业失败。历史 dev.7 的 macOS 已签名助手仍命中 10 个受限根和两份冲突版本，三类材料却一致。新增的可选参数 `--fail-on-blockers` 要求检查全部默认目标，在输出完整报告后，对非空 `restrictedRoots` 或 `unresolvedReleases` 返回 1。它与漂移检查相互独立。未加此选项时仍可清点旧包和指定导入根。PyAV、pyimg4 与 pylzss 另行观察，不扩大现有受限集合。继续保留候选许可预检与单独授权核准。回退可移除两处安装验收调用和对应测试，不改变助手及安装目录。

使用同一套 Python 3.13.9 和 PyInstaller 6.22.3 对已装 dev.7 和当前 macOS 暂存实物运行 `--onedir --fail-on-drift`，再附加 `--fail-on-blockers` 对照。旧包 PYZ 3,121 项，退出码从 0 变为 1。当前 PYZ 316 项，两份列表均为空，两次均返回 0。同一样本两次输出的 JSON 一致。15 项清点回归和 40 项发布及资源检查通过。上述对照未提供原安装器，两平台新安装器及签名后助手摘要须从同一提交的安装作业另取。

## 两平台干净安装与升级结果

2026-12-12。[#349](https://github.com/MonsterXia/scrcpy-plus/pull/349) 在 `73880b57` 合入镜像服务与原生 USB 流。[#354](https://github.com/MonsterXia/scrcpy-plus/pull/354) 在 `fd30ed17` 合入签名器来源核对。[#355](https://github.com/MonsterXia/scrcpy-plus/pull/355) 在 `666e5b4d` 合入安装后清点。以下两次运行各自使用同一提交构建 Windows x64 和 macOS arm64，没有发布。

- **从 dev.5 升级。** [提交 `3f8690c4` 的双平台验收](https://github.com/MonsterXia/scrcpy-plus/actions/runs/48970282551)已通过。两端使用已有安装器作为升级起点，执行安装冒烟、USB 流库自检、USB 重链接与签名器源码包离线验证。[首次 macOS 失败](https://github.com/MonsterXia/scrcpy-plus/actions/runs/48968597785/job/150614942107)由签名后新增的框架资源引起，修复后通过。首次 Windows 任务因同分支重跑取消。此时尚未接入本页的安装后清点。
- **全新安装。** [提交 `900b0ce9f1c7b0f498bd9f22d94cc171d852688a` 的双平台验收](https://github.com/MonsterXia/scrcpy-plus/actions/runs/48971799364)已通过。下表取自两个安装作业的 `Installed iOS helper inventory` 日志。两端均通过 ABI 自检、应用冒烟、USB 重链接及签名器源码包离线验证。清点读取的是签名或打包后实际安装的文件。

| 读回项 | [macOS arm64](https://github.com/MonsterXia/scrcpy-plus/actions/runs/48971799364/job/150624830463) | [Windows x64](https://github.com/MonsterXia/scrcpy-plus/actions/runs/48971799364/job/150624830497) |
| --- | --- | --- |
| 安装器 | `Scrcpy Plus-1.0.5-dev.7-mac-arm64.dmg` | `Scrcpy Plus-1.0.5-dev.7-win-x64.exe` |
| PYZ 条目 | `320` | `318` |
| 基础库模块 | `154` | `154` |
| 散装模块 | `51` | `18` |
| 散装源码 | `0` | `0` |
| 元数据文件 | `1` | `1` |
| 安装器 SHA-256 | `1093b4cf85532c876d9301d9a8f6510bf1eba6c55b7f6d2d10f9f025bd938d42` | `dec51679f90e15b5899c535dc65599fc7a93babd845d961df4650e1cab39ff6b` |
| 助手 SHA-256 | `b03892be6bcb170f6769e0f6ad0e9c154b713daff478c6e82bc81608f014d3f8` | `b508315ededc30ab77b070c5a1bfa1ecd11fc0dadb8c6b38dc1fb2f15705968c` |
| 清单 SHA-256 | `cde8c5c234673bde02000a6519b8cbd1d8c17f9aeeba17dd2bd176f896697f8f` | `2c3ea717f1ae6ccde0c30fe435eef457d7dc088681ac4d168005c29fc61799af` |
| 随包声明 SHA-256 | `e4ec49d201b984ace3f7f1fbd37fe39ac613c3d3b67a9da3553fa9b28c6cd0b2` | `121888de72d048c2c342d9925cdadf4c672e044f262f2a2513d2c80699552bdc` |
| PYZ SHA-256 | `e3d0b371d77f3acccd4d47aea97a82176edc013a8d6d4938681d34ea404b363e` | `2842339d5dfdbfd6e6e3b2cd3ab7468c00066b4732601f4c7048a343afa6c40e` |
| 基础库 SHA-256 | `e688b277af231f5a92c1b8a9f6c738582c5357f1217c1e201e247deb348c950d` | `03a7f80a5034b088887d276704be620ec47d9b909b903a1476ab72140fd33349` |
| 升级构建签名器源码包 SHA-256 | `06cf6c4ec5c4c7c88ec1af2c4170c16a4a8aea37795ac99b91cf70124ababdbb` | `e4280b23472d0acf42172c84fe61d1a84e83e48732de06f72372058a9e3372a0` |
| 新装构建签名器源码包 SHA-256 | `02f22e5f349130923d622192aadda3776c2305b2b9e9766ba694c9612b887c74` | `7478b8e44fa3619608769775caced3a2cd6c268d128e5417af8d42e9980a88b8` |

两个报告的 16 个默认目标都没有 PYZ、基础库、散装模块、元数据或声明命中。历史 11 个受限根、两份指定冲突版本、漂移和元数据异常均为 0。其余三个观察项是 `av`、`pyimg4` 和 `pylzss`。本机旧包和暂存目录的对照见[安装验收接入](#安装验收接入)，勿将暂存构建的模块总数与 CI 实物混用。

本次仅覆盖这两组开发构建。测试提交早于与其他并行 PR 的主干合并，未同时验收同一提交的 CLI tgz。正式签发与公证、跨版本回退、真机冷挂载和旧设备、根包授权及最终同提交发行核验仍待完成。

## 复验

在仓库根目录运行。安装版的 `HELPER` 指向 `resources/ios-provisioning`，`INSTALLER` 指向对应的 DMG 或 NSIS 安装器。沿用[历史命令](mit-migration.md#同一提交的已安装-ios-助手清点)及日志前缀，显式列出导入根时只比较指定项。

```sh
"$PYTHON" -IB script/inventory-ios-helper.py "$HELPER" "$INSTALLER" ioregistry av
"$PYTHON" -IB script/inventory-ios-helper.py --json --fail-on-drift "$HELPER" "$INSTALLER"
"$PYTHON" -IB script/inventory-ios-helper.py --fail-on-drift --fail-on-blockers "$HELPER" "$INSTALLER"
```

单独检查冻结输出时，`D` 指向同一轮构建的工作目录。第二个路径是这轮生成的 Python notices。脚本根据目录中唯一的 `ios-device` 或 `ios-device.exe` 选择平台。此模式没有安装器、manifest 或架构字段。

```sh
"$PYTHON" -IB script/inventory-ios-helper.py --onedir --json --fail-on-drift "$D/dist/ios-device" "$D/notices.txt"
"$PYTHON" -IB script/inventory-ios-helper.py --onedir --json --fail-on-drift "$D/dist/ios-device" "$D/notices.txt" pyimg4 pylzss
"$PYTHON" -IB test/test_inventory_ios_helper.py -v
```

Windows PowerShell 使用构建 venv 的解释器。可在任一主机读取另一平台的归档。

```powershell
$python = '.\build\ios-provisioning\venv\Scripts\python.exe'
& $python -IB script/inventory-ios-helper.py --json --fail-on-drift $helper $installer
& $python -IB test/test_inventory_ios_helper.py -v
```

## 如何读报告

- 默认核对[安装包预检](../../script/lib/installer-license.mjs)的 11 个受限根、[两项声明冲突](ios-helper-dependency-provenance.md)，另观察历史 Windows PyAV 样本 `av`、DDI 解析器 `pyimg4` 和原生扩展发行包 `pylzss`。后者的 [LGPL-3.0-only 声明](mit-migration.md#python-和原生库的逐项结果)单独核对。三项观察均不增加 `restrictedRoots` 或 `unresolvedReleases`。
- 单独核对扩展时传 `pylzss`。`packages.pylzss` 按导入根 `lzss` 统计代码，按发行名 `pylzss` 查找 METADATA 和 notices。显式传 `lzss` 仍查同名发行包。其余目标仍要求导入根与发行名归一化后相同。
- `pyzModules` 按内嵌 PYZ 的顶层名及子模块计数。`baseLibraryModules` 按 `_internal/base_library.zip` 的成员路径计数。`looseModules` 按 `_internal` 下散装文件计数，`looseSources` 是其中的 `.py` 数。后两类代码范围为 `.py`、`.pyc`、`.pyo`、`.pyd`、`.so`，不递归目录链接和 dist-info。同一模块的不同副本分别计数。顶层为全助手总数，`packages` 分列每个目标。
- `metadataFiles` 统计顶层 dist-info 里能读出唯一 Name 和 Version 的 METADATA。`metadataIssues` 记录缺件、链接、字段异常和目录名不符。`noticeEntries` 统计[Python 依赖节](../../native/ios-device/notices.py)内匹配的版本行，`noticeVersions` 保留去重后的值。发行名按大小写及连字符、点、下划线归一化，版本按原文比较。版本行只用于定位，许可正文也可能出现类似文本。
- `drift` 按目标列出缺代码、缺元数据、缺声明、重复记录和版本不一致。三类证据都没有时无漂移。`restrictedRoots` 只统计有代码的受限根。`unresolvedReleases` 列出元数据或声明命中确切冲突版本的包。只有代码时版本未知，仍可在 `packages` 和 `drift` 查到。
- 默认成功读取即退出 0。加 `--fail-on-drift` 后，`drift` 或 `metadataIssues` 非空时先输出报告再退出 1。输入缺失、基础库归档不可读或缺少声明节分隔符时报告错误，退出 2。受限代码和声明完全一致时也可退出 0，仍需逐项核对剩余依赖。

## 2026-12-12 实物和夹具

以 `e0779695` 为工具基线。只读核对另一个并行候选提供的 macOS arm64 onedir 和配套 notices，未将样本归属于该基线或任何发行安装包。Python 3.13.9，PyInstaller 6.22.3。共 2,785 个 PYZ 条目、154 个基础库代码成员、311 个散装代码文件（174 份源码）和 83 份可读 METADATA。

| 受限导入根 | PYZ | 基础库 | 散装源码 | METADATA 与 notices 版本 |
| --- | ---: | ---: | ---: | --- |
| developer_disk_image | 4 | 0 | 4 | 0.3.0 |
| ioregistry | 7 | 0 | 0 | 0.0.6 |
| pmd_net_addr | 24 | 0 | 0 | 0.0.3 |
| pmd_net_proto | 262 | 0 | 0 | 0.0.3 |
| pmd_pytcp | 175 | 0 | 0 | 0.3.9 |
| pymobiledevice3 | 159 | 0 | 159 | 11.57.1 |

当时核对的 14 项中，其余 8 项未见代码、元数据或版本行，未命中两项冲突版本。该样本的 `drift` 和 `metadataIssues` 均为空，仍含上述 6 个受限根。该轮未统计 `pyimg4` 和 `pylzss`。

| 实物 | SHA-256 |
| --- | --- |
| ios-device | `58c30c43e84bd4ff0315fb455a2c0e505e085e1090a99ff5a040f2f091977457` |
| PYZ.pyz | `6aef3ab936201bb76077077157019ee8d2be0bb403d8b3e98da236cf7ac6a60e` |
| base_library.zip | `73606b1c83b27a8105d51c530c9ba129b6b263441c37c6f179409e8362490beb` |
| Python notices | `c7d43491aeb16dbac836464574b9bb33e42a04e70aa4e7b978ac209c48143bc6` |

[直接回归](../../test/test_inventory_ios_helper.py)使用 PyInstaller 的归档写入接口、Python ZipFile、自制占位模块和文本。Windows 布局复现[历史清点](ios-helper-inventory-0288bcec.json)中的两类不一致，ioregistry 有 PYZ 和声明却缺元数据，av 只剩元数据和声明。另覆盖只出现在 PYZ 或基础库的根、散装文件、同名前缀、缺失或重复记录、错误版本和损坏输入。

首轮审查复现了 `av.old.py` 一类备份文件掩盖代码缺失，以及非 ASCII 元数据字段导致报告中断。修复后只去掉已识别的 CPython 缓存及扩展标签，异常字段进入 `metadataIssues`。10 项回归通过，以上实物的 JSON 报告与修复前逐字节相同。

## DDI 依赖的受控复验

以 `fc0bd117` 为基线，原脚本默认遗漏两个目标。显式检查 `pylzss` 时，即使只有 Windows 原生扩展、缺少对应声明和元数据，加 `--fail-on-drift` 仍返回 0。补齐映射后该例返回 1，12 项回归通过。

- macOS onedir 夹具含 `pyimg4`、`pyimg4.parser` 两个 PYZ 条目及 `lzss.cpython-313-darwin.so`。分别匹配 `pyimg4 0.8.9` 和 `pylzss 0.3.9`，无漂移。
- Windows 安装目录夹具含 `lzss.cp313-win_amd64.pyd`。仅有名为 `lzss` 的声明和元数据时，报告 `pylzss` 缺元数据和声明。另验证版本不一致及移除扩展后仅剩备份、前缀近似或发行名同名文件时的代码缺失。

在两种平台布局的安装版与 onedir 夹具上，显式查询 `ioregistry av custom_name lzss` 的输出与基线逐字节相同。两项新增观察均有完整记录时，默认 JSON 去除这两项后与基线一致。

两组扩展均为空占位文件，仅验证文件名、归档索引和版本记录的对应关系。同名导入根无法证明代码来自指定发行包。两平台安装版复验见[后续实物](#两平台干净安装与升级结果)。清点不验证二进制来源、签名、manifest 成员、归档内每个模块的完整性、动态导入、[DLL 依赖](windows-ios-media.md)或真机行为。安装器哈希对应传入的文件，安装目录来源仍由安装过程取证。
