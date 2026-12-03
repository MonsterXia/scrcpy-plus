# Android USB 的 libusb 源码与重新链接

`usb@2.19.1` 的 npm 归档 SHA-256 为 `862c148e7ea5640e95a829ef63e8e83fe8674757eae6a81106ddf65b88f6e7a4`，SHA-512 与项目锁文件一致。npm 的 gitHead 为 `5264264f`，其中 `libusb` 子模块指向 `87a55632`。逐个比对 npm 归档内 `libusb/` 的 156 份常规文件，与该上游提交均同哈希；上游另有 8 份未进入 npm 归档的 GitHub CI 配置。平台选择和静态链接参数位于 node-usb 的 `libusb.gypi`、`binding.gyp` 和 `libusb_config/`。完整 node-usb 源码包含封装器过滤掉的 C++ 实现和 gyp 入口；重建时取锁定 npm 包，并保留其中的 MIT 和 libusb COPYING。[npm 原始归档](https://registry.npmjs.org/usb/-/usb-2.19.1.tgz) · [node-usb 源码](https://github.com/node-usb/node-usb/tree/5264264fe6ac754558bcd763e2414dbf1709e29b) · [libusb 源码](https://github.com/libusb/libusb/tree/87a55632db62c9bdc58cd31d3ccfa673f1bb017f)

| 上游 v2.19.1 附件 | tar.gz SHA-256 | 其中 binding 与 npm 对应成员共同的 SHA-256 |
| --- | --- | --- |
| darwin.tar.gz | `0b7ff97c5ad296fbe971fdfd0d239c1396d9993a3b461bd6379f7daef7dedfb7` | `f19b89ef3c491fb4b57473f931d12f84036c686e377ffceeeee5a54d72bdcdd9` |
| win32-x64.tar.gz | `ab81269db78fd421c7cba0e6f46a3357789532c46e00e0e8dc590b6e0575b308` | `1c4231402fc718a65535c64c2ca032f53cb421b43c55bacfee2c756cc81c0b6d` |

上游发布的是已链接的 N-API 预构建。macOS 签名会改变最终文件哈希。上表记录签名前字节；针对实际安装目录，[重链接探针](../../script/check-android-usb-relink.cjs)另行记录 ASAR 与该包实际加载的原生文件哈希。[上游构建配方](https://github.com/node-usb/node-usb/blob/5264264fe6ac754558bcd763e2414dbf1709e29b/.github/workflows/prebuild.yml) · [上游附件](https://github.com/node-usb/node-usb/releases/tag/v2.19.1)

**用原组件的对象重新链接。** macOS arm64 本地组件的默认 binding 来自 builder 暂存目录的通用构建。核对暂存和随包文件两个切片的 Mach-O UUID 及 `__TEXT,__text` 均相同。在独立副本中保留 gyp 原有的 `node_usb.o`、`device.o`、`transfer.o`、`thread_name.o`、`hotplug.o`，从同一 npm 源码重新构建通用 `usb.a`。仅在测试副本中令 `libusb_has_capability(0x7153)` 返回 1，按原 `build/Release/.deps/Release/usb_bindings.node.d` 的链接参数替换静态库。包内 Electron 45.0.0 读取原件返回 0、重链接件返回 1，两次均枚举到 7 个 USB 设备。修改库 SHA-256 为 `0605607604ba0581f70f678400e7aa922cdfe2ed545f9e3d3381ed0ef2eff32f`，重链接 binding 为 `4d54ea46a83ca482b1974997057ce33a99feb454cf0755774c6f7b5400084eb0`。该实验使用 Apple clang 21.0.0、macOS SDK 27.2，仅运行 arm64 切片。原生对象、gyp 生成的链接参数和两个对照二进制保存在本地 `release/android-relink-MuwZsxVP/`。

**在干净检出重做。** 在目标主机运行 `npm ci`，准备 Python 和 C/C++ 工具链（Windows x64 使用 MSVC 与 Windows SDK）。将两个参数分别设为安装目录中的资源目录和桌面可执行文件，再从仓库根目录运行。

```sh
node script/check-android-usb-relink.cjs "$APP_RESOURCES" "$APP_EXECUTABLE"
```

探针使用锁定的 `node-gyp@12.4.0` 和 `node-addon-api@8.9.2`。默认取对应 Electron 头文件，第三个参数可指定已准备的头文件目录。子进程先验证应用的默认和强制预构建加载，随后通过 node-usb 自身的 `NODE_USB_PATH` 在同一包内 JS 和 Electron 中加载源码构建件。对照步骤只修改临时副本的 libusb 探针值，要求五个 node-usb 封装层对象哈希逐一相同、链接件发生变化、运行时查得 1 并能枚举 USB。需保留本次材料时，将 `SCRCPY_PLUS_USB_RELINK_OUTPUT` 设为现有目录，探针会在其中新建独立子目录，保留两份源码状态、对照 binding、gyp 工程、对象及包含包哈希与依赖来源的 `verified.json`。省略该变量时会清理工作副本。CI 工作流的手动输入 `verify_usb_relink=true` 在原生 Windows x64 与 macOS arm64 runner 安装后调用同一脚本。最终发行仍需为实际发布的包封存对应源码、构建工具版本、编译及签名输入和可复验材料。

本地原组件对象、原库和修改库、两个锁定 npm 源归档、许可文本、链接命令和校验表另存于专用工作树的 `release/android-relink-MuwZsxVP/macos-component-usb-relink.tgz`（SHA-256 `6cdbbaf0b271de0424565fe987be2f0febaf98635e45f62e8f5da24990904b8b`）。从该归档重新解包，在只读 DMG 的 Electron 中再次得到 0 和 1，两次均枚举到 7 个设备。
