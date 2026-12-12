# iOS 冻结助手依赖核查（2026-12-12）

## 集成候选

基于 `56eb1481`，尚非发行包。macOS 27.2.1 arm64、Python 3.13.9、PyInstaller 6.22.3，在独立空目录运行仓内 spec，并按实际 onedir 生成 Python notices。

### PR 334 审查修复

[首轮独立审查](https://github.com/MonsterXia/scrcpy-plus/pull/334#issuecomment-7648297797)后修正进程安装代理 EOF、只列页时的半帧等待和首次握手连接重置。空响应、半个长度头和正文截断均验证进程列表降级为只读 PID、写操作断线且未派发。打包 CI 改用 `unittest discover`，复验脚本统一了 notices 中的连字符和下划线。

- 重新冻结：助手 SHA-256 `877531894934adf4cd75e09629557e2891285228d5939ade9364cb25c4ea0eb9`，PYZ SHA-256 `7403dd028e7c07703e109d5d1c5e50b7ecb1a660b649896419fb4cabac251e71`。模块数、散装源码数、元数据数、Python notices 摘要和退出项均与下表一致。
- 以新助手复验 iOS 27.2.1 配对 USB 真机：进程 531 行，其中 3 行有用户应用标识，列页 2 项，公开测试页 DOM 返回 2 个分块并通过标题检查。未重做日志及启动操作。EOF、握手重置与半帧停滞使用模拟输入。
- 在 `native/ios-device` 内用构建 venv 执行 `python -m unittest discover`，112/112。下方 Node 定向命令增加 `test/release-workflows.test.cjs` 后 128/128。默认并发与低并发的全量结果详见 [PR #334](https://github.com/MonsterXia/scrcpy-plus/pull/334)。

### 首个提交 bc2da6ca

| 实物 | 结果 |
| --- | --- |
| `ios-device` SHA-256 | `2d0eabc1587b171054d663b34400b90089b50b61627c012edc07c0f2bc8bdc45` |
| 内嵌 PYZ SHA-256 | `361eb22f5a3746fcb2fbb4dd167dfa8d4ddab661c8761777912bfe30fb16c8e4` |
| Python notices SHA-256 | `fdd141682d4ba99e0da4cd2317361feb36da00eb3e82dc422752bd6e73528b99` |
| 清单 | 2,993 个 PYZ 模块、169 份 pymobiledevice3 散装源码、85 份 dist-info/METADATA |

除上游 CLI、备份及崩溃报告外，已停用旧日志、网页、进程封装、固件恢复和调试符号读取模块。工作区现用仓内安装代理，未带入旧 AFC。PYZ、散装目录、base_library.zip、元数据和独立声明均未发现 `pyiosbackup`、`pycrashreport`、`pygnuutils`、`ipsw_parser`、`remotezip2`。构建 venv 和原始 Requires-Dist 未改。仍有 [7 个受限导入根及 1 个冲突包](mit-runbook.md#待处理的许可事项)，均保留了元数据和声明。

锁定版的固件恢复和符号工具才用 IPSW 解析及远端 ZIP。开发镜像挂载的 `mobile_image_mounter → restore.tss → restore.img4` 仍在。PyInstaller 对 `img4 → ipsw_parser.build_identity` 报 conditional missing：核对锁定 wheel 的导入条件是 `TYPE_CHECKING`。在独立 Python 进程屏蔽排除项后，挂载、隧道、DTX 和 CoreDevice 入口仍能导入。此证据不能代替未挂载设备的冷启动。

### 真机与回归

- macOS 配对 USB iPhone，iOS 27.2.1，使用上述助手逐次启动 `--workspace --cancel-on-eof`。设置 `SCRCPY_PLUS_IOS_LOG_READY=1`，收到 ready 后校验 500 条实时日志，关闭 stdin 正常取消（退出码 1，无错误事件）。进程列表 532 行，其中 3 行有用户应用标识。唤起 Safari 成功，未替换已有进程。
- 先通过 Xcode 打开 `https://example.com/`。列页 2 项，只对测试页执行 `webDom`，收到 2 个分块并在内存核对预期标题。列表、启动、DOM 均以 done 和退出码 0 结束。没有保存设备标识、其他页面正文或原始日志。首次启动和服务重开较慢，DOM 约 10.5 秒。
- Python 109/109，含环回 USB 服务。Node 124/124：`node --test test/ios-*.test.cjs test/automation-ios-tools.test.cjs test/release-pack.test.cjs`。另通过 `npm run check:i18n`、`git diff --check`。
- 尚需 Windows x64、安装版、冷挂载、真实应用终止、WDA 重启、拔插和签名验收。回退需同步恢复运行入口、spec、notices 和构建摘要，避免旧调用方缺少对应模块。

## 分批快照

在 macOS arm64 上，基线 `56eb1481` 单独应用本批冻结规则即可移除 `pycrashreport`。工作区改用仓内安装代理后，同一规则还会移除 `pygnuutils`。此前移除的 [pyiosbackup](ios-frozen-device-services.md#冻结包裁剪备份后端) 仍未进入产物。下列证据限于本地 PyInstaller onedir 和 Python notices。

## 调用关系与保护

- 助手只响应自己的 stdio 请求。锁定 wheel 的导入关系及 PyInstaller 的 `xref-ios-device.html` 显示，`pymobiledevice3.cli.crash` 和 `cli.developer.core_device` 都导入 `services.crash_reports`，后者导入 `pycrashreport.crash_report`。上游 CLI 由其 `__main__` 加载，桌面启动 Runner 用的是 `remote.core_device.app_service`。新 [spec](../../native/ios-device/ios-device.spec) 排除上游命令入口、CLI 子树、备份和崩溃报告服务，保留 CoreDevice、DVT、镜像挂载和隧道服务。
- `56eb1481` 的工作区通过 `services.installation_proxy → services.afc → pygnuutils.cli.ls` 查询进程对应的应用。旧 House Arrest 和 XCTest 也引用此链。上述服务退出整包强制收集及散装源码复制，由 PyInstaller 跟踪真实导入。若仍用旧代理，PYZ 保留依赖，构建必须查到 `pygnuutils` 模块和元数据。若分析结果已无该依赖，才移除其元数据，并在最终 PYZ 和 `_internal` 拒绝残留。回退工作区后重建即可恢复需要的依赖。
- [notices.py](../../native/ios-device/notices.py) 默认读输出文件旁的 `device/`。三个目标包只要还在 PYZ、散装目录或元数据中，就保留独立声明。脱离构建单跑时可传第二参数指定 onedir，未给产物时保留条件依赖 `pygnuutils`。原锁文件、安装器许可预检和 Windows 的 PyAV 排除规则不变。四次构建的 `pymobiledevice3-11.57.1.dist-info/METADATA` 完全一致，保留三项原始 `Requires-Dist`。

## 对照结果

macOS 27.2.1 arm64，Python 3.13.9，PyInstaller 6.22.3，hooks 2026.10。使用已有构建 venv，两组各自固定相同运行源码，仅替换 spec 和 Python 声明脚本。第二组是并发工作区快照，按 `device.py`、`usb_services.py`、`workspace.py`、`web_inspection.py`、`instruments.py`、`trace_record.py` 顺序拼接原字节，SHA-256 为 `695f6af994aed7d295ebfa337016c10d6adb4785cf1fbd5b48332eb05e162442`。后续集成提交须重新核查。

| 运行源码 / 冻结规则 | PYZ 模块 | pymobiledevice3 散装 .py | dist-info/METADATA | pycrashreport 模块 | pygnuutils 模块 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 56eb1481 / 原规则 | 3121 | 252 | 89 | 2 | 6 |
| 56eb1481 / 新规则 | 3046 | 199 | 88 | 0 | 6 |
| 工作区快照 / 原规则 | 3123 | 252 | 89 | 2 | 6 |
| 工作区快照 / 新规则 | 3040 | 199 | 87 | 0 | 0 |

两组分别比对 PYZ 保留模块的解压字节，均无变化。第二组少 83 个模块，其中 pymobiledevice3 54 个、pykdebugparser 13 个、pygnuutils 6 个、typer_injector 5 个、termcolor 和 pycrashreport 各 2 个、daemonize 1 个。散装文件少 53 份上游源码及两包各 8 个 dist-info 文件。`base_library.zip` 未命中三个退出包。Python notices 及元数据版本清单第一组仅少 pycrashreport，第二组仅少 pycrashreport 和 pygnuutils。按桌面构建目录结构复制后生成的 Python notices 与显式传 onedir 完全一致。

| 本地候选 | ios-device SHA-256 | 内嵌 PYZ.pyz SHA-256 |
| --- | --- | --- |
| 56eb1481 运行源码 | `730ecaffbabc5bbf4b0d92f10d4a316f9c9f0622aa32931974ff43725c4157e0` | `e2fb0b09a0230050dd01a68db074df520a9f3badf41fc6b9d87bf62c9aec712d` |
| 工作区快照 | `b49d69d61c29bf07cf8a1162b9636a34559b62e9e86f19c867c128659213627d` | `82a7d4095f1407fdd4c99e3935994fdc6ced790b9f799ba4559364c3fd73efe3` |

快照仍有 8 个已登记的受限导入根，分别为 `pymobiledevice3`、`developer_disk_image`、`ioregistry`、`ipsw_parser`、`opack2`、`pmd_net_addr`、`pmd_net_proto`、`pmd_pytcp`。还有[两个声明冲突包](ios-helper-dependency-provenance.md) `pytun-pmd3==3.0.3` 和 `remotezip2==0.0.2`。这 10 项的 PYZ、元数据和独立声明均在。PYZ 同时包含仓内的 `trace_record`、`web_inspection`、`instruments` 和上游的 `pymobiledevice3.services.os_trace`、`pymobiledevice3.services.webinspector`。后两项还需单独核对其他调用方。

## 复验

从仓库根目录执行，使用与锁文件相符的 venv。每次构建使用新目录和独立缓存。当前 spec 与运行源码须一起使用，不能直接移植到还调用旧服务的基线。

```sh
P="$PWD/build/ios-provisioning/venv/bin/python"
D=$(mktemp -d)
export PYTHONDONTWRITEBYTECODE=1 PYINSTALLER_CONFIG_DIR="$D/cache"
"$P" -m unittest discover -s native/ios-device
node --test test/ios-build-cache.test.cjs test/ios-helper-resources.test.cjs
"$P" -m PyInstaller --distpath "$D/dist" --workpath "$D/work" native/ios-device/ios-device.spec
"$P" native/ios-device/notices.py "$D/notices.txt" "$D/dist/ios-device"
"$P" - "$D" <<'PY'
from collections import Counter
from pathlib import Path
from PyInstaller.archive.readers import CArchiveReader
import hashlib, sys

d = Path(sys.argv[1])
root = d / 'dist/ios-device'
internal = root / '_internal'
binary = root / ('ios-device.exe' if sys.platform == 'win32' else 'ios-device')
archive = CArchiveReader(str(binary))
modules = archive.open_embedded_archive('PYZ.pyz').toc
counts = Counter(name.partition('.')[0] for name in modules)
print('EXE', hashlib.sha256(binary.read_bytes()).hexdigest())
print('PYZ', hashlib.sha256(archive.extract('PYZ.pyz')).hexdigest())
print(len(modules), len(list((internal / 'pymobiledevice3').rglob('*.py'))),
      len(list(internal.glob('*.dist-info/METADATA'))))
notices = (d / 'notices.txt').read_text(encoding='utf-8').splitlines()
for name in ('pyiosbackup', 'pycrashreport', 'pygnuutils', 'ipsw_parser', 'remotezip2'):
    print(name, counts[name], sorted(p.name for p in internal.glob(name + '*')),
          [line for line in notices if line.lower().replace('-', '_').startswith(name + ' ')])
PY
```

分批快照的 Python 无真机单测两组分别通过 76 和 107 项，包含本机环回 USB 夹具。Node 构建缓存与资源测试 11 项通过。在构建 venv 禁用两组各自退出的 PYZ 模块后，运行源码直接引用的 14 和 8 个 pymobiledevice3 模块分别可导入，相关符号存在。四个冻结助手的默认入口和 `--workspace` 均拒绝空对象，返回 `protocol` 和退出码 1。

上述分批快照未做真机测试；后续真机结果仅对应[集成候选](#集成候选)。
