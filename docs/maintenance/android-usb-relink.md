# Android USB 的 libusb 源码与重新链接

## 随包源码和安装检查

2026-12-13，基线 `10fcf956`。Android 主机的 node-usb 通过 `libusb.gypi` 静态链接 libusb 1.0.30.12037。[LGPL 2.1 第 6 条](https://opensource.org/license/lgpl-2-1)涉及显著声明、许可副本、修改和调试条件及重新链接所需材料。此前 electron-builder 过滤了 `binding.gyp` 和五个 C++ 封装文件，单靠安装目录中的 `usb` 不能重建。现在 [build](../../script/build.mjs) 生成下列两个独立文件，[pack](../../script/pack.mjs) 和[安装检查](../../script/check-android-usb-package.mjs)都复核其内容。无需另行下载 node-usb 源码。

| 相对 resources 的路径 | 内容 | 本次 Windows SHA-256 |
| --- | --- | --- |
| `android-usb-NOTICE.txt` | 版本、静态链接方式、许可位置、libusb 作者、编译和外部替换步骤 | `b792575ad6bccd27ccd26a58fe4315d2563d8d91c3a843c65ca76dcbe3419202` |
| `android-usb-source.tar.gz` | 59 份锁定 npm 输入、`README.txt` 与 `SOURCES.json`，含 Windows 和 macOS 的构建输入、三份许可及来源摘要 | `28034ffa72f3a9c8860203d1ae7c77055e301ea32cae8de53cee515191c55008` |

[生成器与核验器](../../script/lib/android-usb-sources.mjs)按相对路径排序，对“路径 → 文件 SHA-256”映射的 JSON 求摘要，锁定为 `ebeae2e2ee3c0fed4a5232eb1cc52d298916df32da14d71b08bbff83bf828292`。升级时先检查两个 gyp 文件、各平台编译输入和许可，再调整路径与摘要。归档按成员比较，拒绝多余、缺失、重复、改写及非常规文件。只在全部比对成功后把已读成员写入探针的临时目录。示例、测试和预编译文件不进入这份源码包。

安装检查另读 ASAR 的包版本、两个 JS 入口、40 项源文件和许可。Android 与 HDC 用的 LGPL 原文字节相同，因此按锁定版本、来源及实际目录定位 `usb` 与 `node-addon-api` 的唯一组件段，分别核对 `node_modules/usb/libusb/COPYING`、`node_modules/usb/LICENSE`、`node_modules/node-addon-api/LICENSE.md` 的文件标识和完整正文。[HDC 单独核对](harmony-native-audit.md#主机-libusb-的声明与替换)。

两平台的 ASAR 预构建索引摘要必须与下表所列 npm 原件一致。若应用还提供 `build/Release/usb_bindings.node`，则核对其索引和落盘路径同时存在。两件分别报告索引及磁盘摘要。Windows 还要求索引与磁盘摘要相同。macOS 签名会改变文件，记录实际摘要后仍需在目标机器核实签名和二进制对应关系。dev.7 Mac 预构建的签名前索引为 `f19b89ef3c49…`，另一件索引为 `e5f93fd00179…`。

### 历史成品和替换实验

本轮使用 Windows x64、Node 24.24.0 和 `npm ci`。三处 ASAR 的 40 项、两个入口、版本与三份指定声明均相符。原包均缺上述新增材料。Windows 两包的预构建相同。macOS 的通用预构建用 LIEF 0.16.4 比对 npm 原件，x86_64 与 arm64 的 Mach-O UUID 和 `__TEXT,__text` 摘要分别相同。另有默认 `build/Release/usb_bindings.node`，尚未在 Mac 上验证该件与构建对象对应。

| 实物 | ASAR SHA-256 | 原生文件 SHA-256 前 12 位 |
| --- | --- | --- |
| 本机已安装 Windows dev.5 | `a9e294b07cc538afc8fb64a0bc327d48c20ea1a125bd2c7ca39c4e8940c460e2` | `1c4231402fc7` |
| dev.7 Windows EXE 解包，安装器 `c0ee1d8e51b6…` | `fe01bafcd978b902417b11aa668e8e927dafd5aceef7b8e4b266e9322ce35ecf` | `1c4231402fc7` |
| dev.7 macOS arm64 ZIP 解包，归档 `d7fe7cd32a36…` | `fc5f3f74824d6b393b981016fc77b507c66dfa16355fdca00156f8b177149fdd` | 预构建 `72a74ecb3876`，默认 `3940e3abdd6c` |

在空目录只复制 dev.7 Windows 的 `app.asar` 与 `app.asar.unpacked`，加上本批新生成的两个文件。用原 EXE 运行[重链接探针](../../script/check-android-usb-relink.cjs)，由新附件编译。环境为 MSVC 14.44.35207、Windows SDK 10.0.26100.0、Python 3.13.5、Electron 45.0.0 官方头文件和导入库。默认、强制预构建、原始源码构建、修改库后重链接四次分别返回 0、0、0、1，各枚举 2 个 USB 设备，五个封装对象逐一同哈希。两次本地编译的 binding 分别为 `eb69f812e75da8c48af7d9bc2145304b7c0964d8ed9f811f39fccd024a43c329` 和 `99989f0bcd2d52bb76d758863e0f64071a81d778f619af67dc7555246229fdbb`。MSVC 对上游多语言错误串的执行字符集、C++ 标准等有告警。

这一结果只证明上述组合可重链接，并未把新增附件算作历史包原有内容，也未证明上游预构建可逐字节复现。设备计数不确认 Android 真机连接。下一步在同提交正式签名的两平台安装包运行载荷检查和重链接探针，验证外部替换、正式分发条款及 Windows 真机直连、ADB 复用和拔插。

## macOS 增量构建

macOS 的 make 可能将同一秒内改写的 `usb.a` 和前一次绑定视为同样新。[重链接探针](../../script/check-android-usb-relink.cjs)在修改临时源码后只移除临时目录里的 `core.o`、`usb.a` 和 `usb_bindings.node`，保留五个 C++ 封装对象。仍须核对五份摘要未变、绑定摘要改变、原始标记为 0、替换后的标记为 1。安装目录保持只读。

2026-12-18，在 1.0.5 签名版 macOS arm64 上复测。用同一秒内的两个时间戳复现未链接，再用上述探针重建并装载。标记与摘要检查均通过。

## 上游对应与早期实验

`usb@2.19.1` 的 npm 归档 SHA-256 为 `862c148e7ea5640e95a829ef63e8e83fe8674757eae6a81106ddf65b88f6e7a4`，SHA-512 与项目锁文件一致。npm 的 gitHead 为 `5264264f`，其中 `libusb` 子模块指向 `87a55632`。逐个比对 npm 归档内 `libusb/` 的 156 份常规文件，与该上游提交均同哈希；上游另有 8 份未进入 npm 归档的 GitHub CI 配置。平台选择和静态链接参数位于 node-usb 的 `libusb.gypi`、`binding.gyp` 和 `libusb_config/`。完整 node-usb 源码包含封装器过滤掉的 C++ 实现和 gyp 入口；重建时取锁定 npm 包，并保留其中的 MIT 和 libusb COPYING。[npm 原始归档](https://registry.npmjs.org/usb/-/usb-2.19.1.tgz) · [node-usb 源码](https://github.com/node-usb/node-usb/tree/5264264fe6ac754558bcd763e2414dbf1709e29b) · [libusb 源码](https://github.com/libusb/libusb/tree/87a55632db62c9bdc58cd31d3ccfa673f1bb017f)

| 上游 v2.19.1 附件 | tar.gz SHA-256 | 其中 binding 与 npm 对应成员共同的 SHA-256 |
| --- | --- | --- |
| darwin.tar.gz | `0b7ff97c5ad296fbe971fdfd0d239c1396d9993a3b461bd6379f7daef7dedfb7` | `f19b89ef3c491fb4b57473f931d12f84036c686e377ffceeeee5a54d72bdcdd9` |
| win32-x64.tar.gz | `ab81269db78fd421c7cba0e6f46a3357789532c46e00e0e8dc590b6e0575b308` | `1c4231402fc718a65535c64c2ca032f53cb421b43c55bacfee2c756cc81c0b6d` |

上游发布的是已链接的 N-API 预构建。macOS 签名会改变最终文件哈希。上表记录签名前字节；针对实际安装目录，[重链接探针](../../script/check-android-usb-relink.cjs)另行记录 ASAR 与该包实际加载的原生文件哈希。[上游构建配方](https://github.com/node-usb/node-usb/blob/5264264fe6ac754558bcd763e2414dbf1709e29b/.github/workflows/prebuild.yml) · [上游附件](https://github.com/node-usb/node-usb/releases/tag/v2.19.1)

**用原组件的对象重新链接。** macOS arm64 本地组件的默认 binding 来自 builder 暂存目录的通用构建。核对暂存和随包文件两个切片的 Mach-O UUID 及 `__TEXT,__text` 均相同。在独立副本中保留 gyp 原有的 `node_usb.o`、`device.o`、`transfer.o`、`thread_name.o`、`hotplug.o`，从同一 npm 源码重新构建通用 `usb.a`。仅在测试副本中令 `libusb_has_capability(0x7153)` 返回 1，按原 `build/Release/.deps/Release/usb_bindings.node.d` 的链接参数替换静态库。包内 Electron 45.0.0 读取原件返回 0、重链接件返回 1，两次均枚举到 7 个 USB 设备。修改库 SHA-256 为 `0605607604ba0581f70f678400e7aa922cdfe2ed545f9e3d3381ed0ef2eff32f`，重链接 binding 为 `4d54ea46a83ca482b1974997057ce33a99feb454cf0755774c6f7b5400084eb0`。该实验使用 Apple clang 21.0.0、macOS SDK 27.2，仅运行 arm64 切片。原生对象、gyp 生成的链接参数和两个对照二进制保存在本地 `release/android-relink-MuwZsxVP/`。

**在干净检出重做。** 在目标主机运行 `npm ci`，准备 Python 和 C/C++ 工具链（Windows x64 使用 MSVC 与 Windows SDK）。将 `APP_RESOURCES` 与 `APP_EXECUTABLE` 分别设为安装目录中的资源目录和桌面可执行文件，`TARGET` 为 `win32-x64` 或 `darwin-arm64`，`INSTALLER` 为对应安装器路径。再从仓库根目录运行。

```sh
node script/check-android-usb-package.mjs "$APP_RESOURCES" "$TARGET" "$INSTALLER"
node script/check-android-usb-relink.cjs "$APP_RESOURCES" "$APP_EXECUTABLE"
node --test test/android-usb-sources.test.cjs test/host-libusb.test.cjs
```

探针使用锁定的 `node-gyp@13.2.0` 和 `node-addon-api@8.9.2`。默认在临时目录取对应 Electron 头文件，第三个参数可指定已准备的头文件目录。Windows 离线运行时，`--nodedir` 取 `Release/node.lib`。若用 `node-gyp install --target=45.0.0 --dist-url=https://electronjs.org/headers --devdir=<独立目录>` 准备，在 `45.0.0` 目录中将 `x64/node.lib` 另存到 `Release/node.lib` 后把 `45.0.0` 目录传作第三个参数。子进程先验证应用的默认和强制预构建加载，随后通过 node-usb 自身的 `NODE_USB_PATH` 在同一包内 JS 和 Electron 中加载源码构建件。对照步骤只修改临时副本的 libusb 探针值，要求五个 node-usb 封装层对象哈希逐一相同、链接件发生变化、运行时查得 1 并能枚举 USB。需保留本次材料时，将 `SCRCPY_PLUS_USB_RELINK_OUTPUT` 设为现有目录，探针会在其中新建独立子目录，保留两份源码状态、对照 binding、gyp 工程、对象及包含包哈希与依赖来源的 `verified.json`。省略该变量时会清理工作副本。CI 工作流的手动输入 `verify_usb_relink=true` 在原生 Windows x64 与 macOS arm64 runner 安装后调用同一脚本。最终发行仍需为实际发布的包封存对应源码、构建工具版本、编译及签名输入和可复验材料。

本地原组件对象、原库和修改库、两个锁定 npm 源归档、许可文本、链接命令和校验表另存于专用工作树的 `release/android-relink-MuwZsxVP/macos-component-usb-relink.tgz`（SHA-256 `6cdbbaf0b271de0424565fe987be2f0febaf98635e45f62e8f5da24990904b8b`）。从该归档重新解包，在只读 DMG 的 Electron 中再次得到 0 和 1，两次均枚举到 7 个设备。
