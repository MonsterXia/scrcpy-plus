# iOS 冻结助手的五项工具裁剪

2026-12-12，基线 `89d8f004`。本批仅收窄[冻结规则](../../native/ios-device/ios-device.spec)中的 `pymobiledevice3` 收集范围。保留锁文件、递归元数据、声明生成器及[配对和挂载回退](ios-developer-lockdown.md)。

## 来源与边界

从原始构建的 `work/ios-device/xref-ios-device.html` 核对导入边，再对照 [device.py](../../native/ios-device/device.py)、[workspace.py](../../native/ios-device/workspace.py) 及锁定版 11.57.1 的随包文件。上游 CLI 已排除，`collect_all` 仍将下列工具当作隐藏导入，同时复制散装文件。五个路径加入现有 `unused_sources`，由原规则同时过滤隐藏导入、数据和 Analysis，再检查 PYZ 和散装残留。未全局排除传递依赖。

| 退出路径（相对 pymobiledevice3） | 基线导入图中的去向 |
| --- | --- |
| `resources`、`services/mobile_activation.py` | 两个资源生成工具与激活工具均引用 Typer，Typer 适配器继续引用 Pydantic。资源目录还含旧网页检查和 Web 服务素材。 |
| `services/webdav.py` | ASGIWebDAV、Uvicorn 及配置依赖。名称相近的 `services/webdav_mount.py` 保留。 |
| `services/pcapd.py`、`services/bt_packet_logger.py` | 两个采集入口均引用 pcapng。 |

## macOS arm64 实物

Python 3.13.9、PyInstaller 6.22.3、hooks 2026.10。基线与候选使用同一构建 venv、独立的空输出目录。PYZ 共减少 339 项，无新增，保留条目的解压字节逐个相同。另在源码进程中屏蔽全部 339 项，普通工作区、启动、旧版 TLS、RSD、DDI、Cryptex 和 TSS 入口均可导入。

| 指标 | 基线 | 候选 |
| --- | ---: | ---: |
| PYZ 条目 | 2,724 | 2,385 |
| pymobiledevice3 的 PYZ 条目和散装源码 | 各 96 | 各 89 |
| Typer / Pydantic / pydantic_core 的 PYZ 条目 | 31 / 106 / 2 | 0 / 0 / 0 |
| Uvicorn / asgi_webdav / pcapng 的 PYZ 条目 | 45 / 24 / 13 | 0 / 0 / 0 |
| ioregistry 的 PYZ 条目 | 7 | 7 |
| dist-info/METADATA | 83 | 83 |

逐文件比对 83 份 METADATA，内容相同。Python notices 也逐字节相同。对照 PYZ、散装模块和基础库 ZIP，`typer`、`pydantic`、`pydantic_core`、`uvicorn`、`dataclass_wizard`、`aiofiles` 均不再有代码，但仍有元数据和声明。额外指定这六个根清点时均报告 `missingCode`。ASGIWebDAV 和 python-pcapng 也保留声明，发行名与导入名不同，按原始路径及版本行单独核对。递归元数据仍在，保留相应声明。

| SHA-256 | 值 |
| --- | --- |
| 基线 PYZ | `a54a01ed282dd550a6a1de1338aedabeb63fa434b69057b448100eec6066883d` |
| 候选 PYZ | `a0c0711c418a368a613dc31706f3533240ac5d356a32a368bb8abe8ee2bd5eaf` |
| 候选 ios-device | `55def7fc240b06f83211fc107f3f985b5ac49d1369d3c20fe0f4c49e3b4bd101` |
| 两组 Python notices | `c7d43491aeb16dbac836464574b9bb33e42a04e70aa4e7b978ac209c48143bc6` |

## 定向复验

在两份源码的仓库根目录分别执行，`P` 指向构建 venv 的 Python 绝对路径。清点工具取自 [#339](https://github.com/MonsterXia/scrcpy-plus/pull/339) 的 `4b36b6a7`，将 `INVENTORY` 指向该版脚本。产物路径均为本地临时目录。

```sh
D=$(mktemp -d)
export PYTHONDONTWRITEBYTECODE=1 PYINSTALLER_CONFIG_DIR="$D/cache"
(cd native/ios-device && "$P" -B -m unittest test_frozen_payload test_notices -v)
node --test test/ios-build-cache.test.cjs test/ios-helper-resources.test.cjs test/release-pack.test.cjs
"$P" -B -m PyInstaller --distpath "$D/dist" --workpath "$D/work" native/ios-device/ios-device.spec
"$P" -IB native/ios-device/notices.py "$D/notices.txt" "$D/dist/ios-device"
"$P" -IB "$INVENTORY" --onedir --json --fail-on-drift "$D/dist/ios-device" "$D/notices.txt"
"$P" -IB "$INVENTORY" --onedir --json "$D/dist/ios-device" "$D/notices.txt" \
  typer pydantic pydantic_core uvicorn dataclass_wizard aiofiles
```

候选的[冻结回归](../../native/ios-device/test_frozen_payload.py)和[声明回归](../../native/ios-device/test_notices.py)共 10 项通过，Node 定向 34 项通过。默认清点仍命中 6 个受限根，包括 Darwin 初始化系统工具所需的 ioregistry。本次未验证 Windows、真实安装包或真机，不能据此判定许可迁移通过。
