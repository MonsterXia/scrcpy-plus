# iOS 冻结助手两项依赖的许可溯源

2026-12-01，从 `MonsterXia/scrcpy-plus` 的 `87e36e54e0edb77322f0676ca93c0b98f7067712`（#152）核对[锁文件](../../native/ios-device/requirements.lock)。历史实物为构建提交 `8101b7d1a5d6e30eabd98d773b46b95745bf01f7` 的 dev.5。两项均保留在[待处理表](mit-runbook.md#待处理的许可事项)，冻结助手线按下表接续。

| 锁定包 | 本批处置 | 交给冻结助手线的边界 |
| --- | --- | --- |
| `remotezip2==0.0.2` | 运行模块的两处行为改动均追到原 MIT 仓库的 PR #29。可从该 PR 的 MIT 源码取材。PyPI 这个发行包仍明确写有冲突条款。 | 优先裁去旧助手的远端 IPSW 读取；若确需 URL 读取，单独引入已核源码、保留原 MIT 声明，复验 HTTP Range 行为及新冻结输入。 |
| `pytun-pmd3==3.0.3` | 上游 MIT、fork 的平台实现和 WireGuard 的 SDK 已分别定位。现有材料不足以按 MIT 接纳整套 Python 实现。 | 在 USB 用户态 RSD 隧道的入口解除对内核 TUN 的导入；复验 WDA 与工作区的真实调用后，从两平台助手移除该包。 |

## remotezip2 0.0.2

wheel 只有一个运行源码 `remotezip2.py`，SHA-256 为 `0e9d7896326b5aac44f5b62c88d5a363b1b1d72186f4db9ee13dbed85243e8a2`。文件头是解释器行和导入，没有逐文件授权。另含测试夹具 `test_data/zip64.zip`。这两项以及根 LICENSE 均与 sdist、fork 的 `v0.0.2` 逐字节相同。sdist 的 `PKG-INFO` 与 wheel 的 `METADATA` 相同。fork 的 `pyproject.toml` 直接将 GPLv3 的标题和日期写进 `license.text`，同时选择 MIT 分类器；wheel 的 `.dist-info/LICENSE` 是 Giuseppe Tribulato © 2018 的 MIT 文本。该版本在 PyPI 没有发布证明，本批用文件内容关联标签。[固定发行包](https://pypi.org/project/remotezip2/0.0.2/#files) · [fork 打包声明](https://github.com/doronz88/python-remotezip2/blob/314d80868670b0a3481bfd9dba0fa7ea0566b036/pyproject.toml)

上游 `gtsystem/python-remotezip@f4e6fdc` 的 LICENSE 和 `setup.py` 均指向 MIT。doronz88 先向该仓库提交 PR #29。相对其基线，PR 只改 `remotezip.py`，在 `RemoteFetcher._request` 中按需打开 urllib3 响应的 `decode_content`，并删除 `RemoteZip.__init__` 对条目位置表的初始化及对应方法。PR 头提交 `e238b75` 的 `remotezip.py`（SHA-256 `302a6289ff786580694bb2edd1790ee85689cd41f4df8f94d96a21b167652bb1`）与独立 fork 首提交 `29b4894` 的 `remotezip2.py` 完全相同；到 `314d808` 排版有变，wheel 模块与 PR 源码的 Python AST 仍相同。夹具与 MIT 文本也和 PR 基线、头提交一致。核对时 PR 仍开放。[上游基线](https://github.com/gtsystem/python-remotezip/tree/f4e6fdc14cfc88c554ce697d2c915b636abf4054) · [PR #29](https://github.com/gtsystem/python-remotezip/pull/29) · [PR 头提交的许可](https://github.com/doronz88/python-remotezip/blob/e238b75bb8817be108cab50f9f7dddf8cf48ae0c/LICENSE) · [fork 初版到 0.0.2 的差异](https://github.com/doronz88/python-remotezip2/compare/29b4894c070811537568c4c12c1d93f22a5555cf...314d80868670b0a3481bfd9dba0fa7ea0566b036)

**保留现用 wheel 所缺的材料**是权利人对 `314d808` 这份 fork 发行物及其打包声明的适用授权说明。若选源码替代，可以从 PR 头提交的 `remotezip.py` 和 LICENSE 重新取源并登记哈希，避免沿用冲突的发行元数据。AST 比对只涉及运行模块。

**引入路径。** 两个平台的成品元数据均为 `pymobiledevice3 11.57.1 → ipsw_parser>=1.9.0`，锁定的 `ipsw-parser 1.9.1 → remotezip2`。`ipsw_parser/ipsw.py` 在模块顶层导入 `RemoteZip`，`IPSW.create_from_path` 在 HTTP(S) 分支构造它，目录和本地 ZIP 分支分别使用 `DirectoryArchive`、标准库 `ZipFile`。pymobiledevice3 的 restore CLI、恢复服务会导入 `IPSW`。桌面助手的 `ensure_developer_image` 则调用 `auto_mount`，其 DDI 下载使用 `DeveloperDiskImageRepository`，同时经 `restore.tss → restore.img4` 引入 `ipsw_parser.build_identity`。裁剪时应分别处理恢复工具的收集、IPSW URL 分支的顶层导入以及 DDI 个性化仍需的接口。要覆盖冷缓存获取、已有镜像及按需转入 RSD 挂载，避免仅删除锁文件条目导致启动导入失败。[IPSW 三种输入分支](https://github.com/doronz88/ipsw_parser/blob/2a4e9daf9a6fc17808a038eaa9ba53d90026fe8c/ipsw_parser/ipsw.py#L56-L69) · [DDI 挂载服务](https://github.com/doronz88/pymobiledevice3/blob/d2b150430c9e500582a854b755342c87d0e9622e/pymobiledevice3/services/mobile_image_mounter.py) · [助手入口](../../native/ios-device/device.py)

## pytun-pmd3 3.0.3

wheel 和 sdist 的 PyPI 发布证明均指向 `c860a6407aeff62eb198702942995c75bc653c2e`。`pyproject.toml` 从 LICENSE 读取 MIT 正文，同时声明 GPLv3+ 分类器。两者已在 fork 提交 `e50abdb` 同时出现。wheel 的 `METADATA` 与 sdist 的 `PKG-INFO` 相同，`.dist-info/licenses/LICENSE` 与上游共同祖先 `montag451/pytun@8e66674` 的 MIT 文本完全相同（© 2011 montag451），该祖先的 `setup.py` 也选 MIT。[PyPI 两份发布证明](https://pypi.org/project/pytun-pmd3/3.0.3/#provenance) · [上游快照](https://github.com/montag451/pytun/tree/8e66674075d14643399d6e32d6657e5b8c1c63d2) · [引入冲突的提交](https://github.com/doronz88/pytun-pmd3/commit/e50abdb903f5632fca7eb7aad374f563ce67d864)

| 来源 | 3.0.3 实际分发文件及授权边界 |
| --- | --- |
| Linux / Darwin | 原上游实现是 `pytun.c`。fork 先加 Darwin C 支持，随后 `f9e2550` 删除 Linux / Darwin C 文件和 `common.h`，加入 ctypes 版 `pytun_pmd3/linux.py`、`darwin.py`。这两个文件均无独立许可头，3.0.3 的 wheel 和 sdist 均未携带原 C 扩展。[Darwin 分叉](https://github.com/doronz88/pytun-pmd3/commit/6eb08d6f6fde75c588c0bbb772288c0793bb7ca8) · [Python 改写](https://github.com/doronz88/pytun-pmd3/commit/f9e2550a3f91812ce36137b4bd52fbdc571d74bb) |
| Windows / 平台分派 | `f61274c` 引入 `wintun.py`、`exceptions.py` 和 Wintun SDK。`__init__.py` 按平台导入后端。这三个 Python 文件也无独立许可头。Windows 包装层有多位贡献者，例如 vToMy 的架构选择和 Tom Kedem 在发布提交的接口地址修复。[Windows 支持](https://github.com/doronz88/pytun-pmd3/commit/f61274ce9562c77fcda45e48e45f268b4d503c15) · [架构选择](https://github.com/doronz88/pytun-pmd3/commit/3829c49c3b55a9ea4edfe2c5f974282ebdcc1939) · [发布提交](https://github.com/doronz88/pytun-pmd3/commit/c860a6407aeff62eb198702942995c75bc653c2e) |
| 生成文件 | `_version.py` 文件头标为 setuptools-scm 生成。sdist 与 wheel 同报 3.0.3，唯一差异是前者记 `gc860a6407`、后者为 `None`；两端历史 PYZ 均无此模块。其余五个 Python 实现文件均与发布提交、sdist、wheel 逐字节相同。 |
| WireGuard SDK | `pytun_pmd3/wintun/` 中的 LICENSE.txt、README.md、头文件及 amd64、arm、arm64、x86 四个 DLL，全部与官方 Wintun 0.14.1 ZIP 的七个文件逐字节一致。ZIP SHA-256 为 `07c256185d6ee3652e09fa55c0b673e2624b565e02c4b9091c79ca7d2f24ef51`。头文件标记 `GPL-2.0 OR MIT`（© 2018–2021 WireGuard LLC）。README 的 License 节区分仓库源码的 GPLv2 与预编译件。DLL 受独立的 Prebuilt Binaries License 约束，其第 1、3 节限定官方原件、保留标识，以及随仅使用指定 API 的软件分发的条件。未来若携带 DLL，需按具体架构和使用方式复核。复验脚本输出所有成员哈希。[官方 ZIP](https://www.wintun.net/builds/wintun-0.14.1.zip) · [随包条款及原件](https://github.com/doronz88/pytun-pmd3/tree/c860a6407aeff62eb198702942995c75bc653c2e/pytun_pmd3/wintun) |

**缺失授权。** 要原样保留 Python 包，仍需覆盖上述 fork 平台改写和后续贡献、能解释 GPLv3+ 分类器的许可依据。原 Linux C 源码的 MIT 历史、PyPI 发布身份及 WireGuard 对 DLL 的授权各有自己的范围。

**移除边界。** `pymobiledevice3 11.57.1` 无条件依赖 `pytun-pmd3>=3.0.3`。`remote/tunnel_service.py` 在顶层导入 `TunTapDevice`，即使稍后 `UserspaceRsdTunnel` 选择用户态工厂也会触及该导入。Windows 后端 `wintun.py` 在模块加载时按 Python 架构调用 `WinDLL`。仓库的 `device.start_runner` 通过用户态隧道启动 WDA；`workspace.developer_provider` 在 iOS 17.4+ 通过选中的 USB lockdown 建立 CoreDeviceTunnelProxy，为进程列表、启动与终止提供 RSD。冻结助手线可在这两个入口接入授权清晰的用户态服务，解除内核适配器的导入和依赖声明。验证按 UDID 选机、首次挂载、CoreDevice/DVT 启动、进程操作、断连及清理，尤其覆盖 Windows 干净机上的首次导入。[内核与用户态工厂](https://github.com/doronz88/pymobiledevice3/blob/d2b150430c9e500582a854b755342c87d0e9622e/pymobiledevice3/remote/tunnel_service.py#L267-L281) · [用户态启动](https://github.com/doronz88/pymobiledevice3/blob/d2b150430c9e500582a854b755342c87d0e9622e/pymobiledevice3/remote/userspace_tunnel.py#L940-L972) · [工作区入口](../../native/ios-device/workspace.py)

## 实物、哈希与验证结果

| PyPI 文件 | SHA-256 |
| --- | --- |
| `remotezip2-0.0.2-py3-none-any.whl` | `9b01aacfa81329b47963e3183e65650f81438d76315695b0390b573b2512da4a` |
| `remotezip2-0.0.2.tar.gz` | `db38fb14d0c297af6da8756808bb25f9d3b2c23c7639a14f7a74794b2fc9a261` |
| `pytun_pmd3-3.0.3-py3-none-any.whl` | `d3e884bb907d6050ba4f9e680392a67d8590dbee47c7ae0b638b13105ae562e1` |
| `pytun_pmd3-3.0.3.tar.gz` | `7fa822092139b4b77e08fad9233dbd4a6fcca2cf2423b0775db962ca5e87a017` |

Windows x64 上用 CPython 3.13.5、PyInstaller 6.22.3 归档读取器和 7-Zip 26.01 静态检查了两个历史安装器。外层哈希均与[发行清单](../releases/1.0.5-dev.5-evidence.json)一致，助手文件均与[历史逐件清单](dev5-native.tsv)一致。路径均相对安装器里的 `ios-provisioning/`。

| 目标 | 助手 SHA-256 | 内嵌 `PYZ.pyz` SHA-256 | 模块总数 / 两包命中 |
| --- | --- | --- | --- |
| Windows x64，`device/ios-device.exe` | `71765df6f5b048cc9f769462e8db053c40d4faa4d8544b5d955309a73464f401` | `6588338fb274c538739b6ff6c3247cc05202b545cb38ca71b4583d96d23e840a` | 3149 / 6 |
| macOS arm64，`device/ios-device` | `0fc3cd1d530d6261a1171035f6fc1e58b8e3677c999cb3de22919349a3f94acb` | `0c9342299b41630d79c5368983ced864b2ef8a6506df75b2a10f773147bf1750` | 3128 / 6 |

- 每端有 `remotezip2`、`pytun_pmd3` 及其 `.darwin`、`.exceptions`、`.linux`、`.wintun`。以 PYZ 记录的文件名编译 wheel 源码，与读取出的 12 个代码对象逐个比较，全部相等。
- 两端 `device/_internal/` 的两包 METADATA 和两份许可文件与 wheel 原字节及构建 manifest 哈希吻合。remotezip2 的 METADATA / LICENSE 分别为 `ef95c67ecaa4ddbc234746baea39c9012928bfd2c2500af2235512a996e25e68` / `9413053ddcb66517906b66198b0dce397a878ba1e4400146753ea75d24fce349`。pytun-pmd3 的 METADATA / licenses/LICENSE 为 `2313288c088d42083fc4b8a1b0d03e988f790a3376d8e2ddddb252b26c655f34` / `8e1727564fd4fa4be120bca81cef87a5d9b98f8cc7e74ddc9313936a67675161`。Windows 的 89 份和 macOS 的 90 份 METADATA 对这三条 `Requires-Dist` 引入关系给出相同结果。
- NSIS 的内层 app-64.7z 和 DMG 文件目录均未列出 Wintun DLL、SDK 目录或 `zip64.zip`。两端的 THIRD_PARTY_NOTICES.txt 均含这两个包和 Wintun 预编译许可标题。[生成器](../../native/ios-device/notices.py)读取安装环境的发行文件，因而声明和 PYZ、实际 DLL 需分别核对。这次只静态读取助手，Windows DLL 加载与 USB 行为待真机复验。

## 复验

以下命令在 Windows x64 的仓库根运行，需要 Git、GitHub CLI、含 pip 和 venv 的 CPython 3.13，以及能读取 NSIS、HFS+ 的完整 7-Zip。第一段联网准备输入。已有完整缓存时可从第二段开始，使用隔离的读取器离线复验。

```powershell
$cache = '.superpowers/ios-deps'
New-Item -ItemType Directory -Force $cache | Out-Null
foreach ($release in 'remotezip2/0.0.2', 'pytun-pmd3/3.0.3') {
    $index = Invoke-RestMethod "https://pypi.org/pypi/$release/json"
    foreach ($file in $index.urls) {
        $out = Join-Path $cache $file.filename
        Invoke-WebRequest -UseBasicParsing $file.url -OutFile $out
        if ((Get-FileHash $out).Hash -ne $file.digests.sha256) { throw $file.filename }
    }
}
Invoke-WebRequest -UseBasicParsing 'https://www.wintun.net/builds/wintun-0.14.1.zip' -OutFile "$cache/wintun-0.14.1.zip"
foreach ($repo in 'gtsystem/python-remotezip', 'doronz88/python-remotezip2', 'montag451/pytun', 'doronz88/pytun-pmd3') {
    $name = $repo.Split('/')[-1]
    git clone --bare "https://github.com/$repo.git" "$cache/$name.git"
}
git --git-dir="$cache/python-remotezip.git" fetch https://github.com/doronz88/python-remotezip.git e238b75bb8817be108cab50f9f7dddf8cf48ae0c:refs/heads/pr-29
gh release download v1.0.5-dev.5 --repo MonsterXia/scrcpy-plus --pattern '*-win-x64.exe' --pattern '*-mac-arm64.dmg' --dir $cache
$readerPackages = 'pyinstaller==6.22.3', 'pyinstaller-hooks-contrib==2026.10', 'pywin32-ctypes==0.2.3', 'pefile==2024.8.26', 'packaging==26.3', 'setuptools==84.2.1', 'altgraph==0.17.5'
python -I -m pip download --disable-pip-version-check --only-binary=:all: --index-url https://pypi.org/simple --dest "$cache/reader-wheels" $readerPackages
```

```powershell
$cache = '.superpowers/ios-deps'
python -I -m venv "$cache/reader-venv"
$reader = "$cache/reader-venv/Scripts/python.exe"
& $reader -I -m pip install --disable-pip-version-check --no-index --find-links "$cache/reader-wheels" pyinstaller==6.22.3
if ($LASTEXITCODE -ne 0) { throw '安装离线读取器失败' }
& $reader -I script/verify-dev5-ios-deps.py $cache --sevenzip 7z
if ($LASTEXITCODE -ne 0) { throw '历史助手复验失败' }
git --git-dir="$cache/python-remotezip.git" diff f4e6fdc e238b75 -- remotezip.py
git --git-dir="$cache/pytun-pmd3.git" diff --stat 8e66674 c860a64
npm.cmd run check:i18n
```

`--sevenzip` 可传 7z.exe 的绝对路径。本批在新建的 venv 中从本地 7 个 wheel 安装读取器，以 `-I` 运行[离线复验脚本](../../script/verify-dev5-ios-deps.py)，退出 0。脚本先确认归档目录列出助手，再逐路径比对列出和解出的 89 / 90 份元数据，输出上述 SDK 成员哈希、父依赖、助手和 PYZ 结果。i18n 检查通过。读父包调用点时另从 PyPI 核对了 [pymobiledevice3 wheel](https://pypi.org/project/pymobiledevice3/11.57.1/#files)（`e13cf13aab8264320b134163e086eba515a81de0ce07c513a92b41eb06167cee`）与 [ipsw-parser wheel](https://pypi.org/project/ipsw-parser/1.9.1/#files)（`77c796043b163ed2268f712ef8b8cdf7e4e4839b5c6722bd714d2b966a53cdef`）。

## 冻结助手线的关闭条件

在新后端接线后，更新依赖声明和锁文件，收窄[冻结脚本](../../script/build-ios-provisioning.mjs)中的 `--collect-all` 和 `--recursive-copy-metadata` 收集范围，从干净环境重建两个助手。分别记录目标提交、两端助手 / PYZ 哈希、相关模块、散装源码、dist-info、Wintun 原件及 notices 的去留；采用替代实现时附新来源和行为验收。现有[安装包许可检查](../../script/lib/installer-license.mjs)会报这两个精确的 dist-info 名称，模块本体仍需开 PYZ 验证。本批的脚本用于复现 dev.5 的阳性证据，新候选另作退出验证。整体许可切换与三份同源制品联验由集成批次收口。
