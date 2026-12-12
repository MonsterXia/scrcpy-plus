# iOS 冻结助手的代码与声明核对

[清点脚本](../../script/inventory-ios-helper.py)在安装后或 PyInstaller 输出目录里读取文件和归档索引。它不启动助手、不导入其中的模块、不解包到磁盘，也不修改打包预检。请使用已知来源的构建产物和[构建环境](../../native/ios-device/requirements.lock)的 Python 3.13、PyInstaller 6.22.3、packaging 26.3。

## 安装验收接入

2026-12-12，基线 `3f8690c4`。[macOS](../../script/check-macos-install.mjs) 和 [Windows](../../script/check-windows-install.ps1) 的托管安装验收在安装当前版本后，用本次构建的 venv 运行安装版命令，加上 `--fail-on-drift --fail-on-blockers`，保留默认目标和日志前缀。macOS 读取从该 DMG 安装的应用资源，Windows 读取当前用户首次安装或升级后的 NSIS 目标目录。Windows 后续同版覆盖和所有用户安装继续检查 ABI，不重复清点。两条路径均在可选的 USB 重链接前记录原始安装内容。

按提交和平台从作业日志提取 `Installed iOS helper inventory: ` 后的 JSON。核对安装器名称和 SHA-256、平台与架构、manifest、可执行文件、PYZ、基础库、声明的各自摘要及模块数量。读取失败、元数据异常或代码、元数据与声明不一致会令作业失败。历史 dev.7 的 macOS 已签名助手仍命中 10 个受限根和两份冲突版本，三类材料却一致。新增的可选参数 `--fail-on-blockers` 要求检查全部默认目标，在输出完整报告后，对非空 `restrictedRoots` 或 `unresolvedReleases` 返回 1。它与漂移检查相互独立。未加此选项时仍可清点旧包和指定导入根。PyAV、pyimg4 与 pylzss 另行观察，不扩大现有受限集合。继续保留候选许可预检与单独授权核准。回退可移除两处安装验收调用和对应测试，不改变助手及安装目录。

使用同一套 Python 3.13.9 和 PyInstaller 6.22.3 对已装 dev.7 和当前 macOS 暂存实物运行 `--onedir --fail-on-drift`，再附加 `--fail-on-blockers` 对照。旧包 PYZ 3,121 项，退出码从 0 变为 1。当前 PYZ 316 项，两份列表均为空，两次均返回 0。同一样本两次输出的 JSON 一致。15 项清点回归和 40 项发布及资源检查通过。上述对照未提供原安装器，两平台新安装器及签名后助手摘要须从同一提交的安装作业另取。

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

两组扩展均为空占位文件，仅验证文件名、归档索引和版本记录的对应关系。同名导入根无法证明代码来自指定发行包。尚需在同一候选提交的 Windows x64 和 macOS arm64 安装版上复验。清点不验证二进制来源、签名、manifest 成员、归档内每个模块的完整性、动态导入、[DLL 依赖](windows-ios-media.md)或真机行为。安装器哈希对应传入的文件，安装目录来源仍由安装过程取证。
