# 构建、安装包与归档源码

本文保留审查时的证据。后续处理见[PR #332 修复与验收记录](fixes.md)。

基线 `40db0801`。本批登记 2 项。第一项有隔离产物可验证，第二项依据归档源码控制流推断。

## BUILD-01 · P2 · 增量构建会将已废弃的 Android 文件带进安装包

[平台资源生成](../../../script/build-platform-backends.mjs#L17-L24)覆盖服务端、来源声明和许可证三个文件。[校验器](../../../script/platform-backend-resources.mjs#L4-L11)验证服务端大小与摘要，未核对目录成员集合。[桌面构建](../../../script/build.mjs#L42-L49)把整个 `resources/android` 合并复制到 `dist/resources/android`，旧目标没有清空。[封装器](../../../script/pack.mjs#L58-L62)再复制资源树，封装前重验了 [Harmony 和 iOS](../../../script/pack.mjs#L102-L104) 的成员，未检查 Android 目录的额外内容。

**复现**　在基线隔离副本执行构建。仅在 `dist/resources/android` 新建内容为 `review-only` 加换行的 12 字节文本，源目录没有它。再运行 `npm run build`，该文件仍在。运行 `CSC_IDENTITY_AUTO_DISCOVERY=false npm run pack -- --no-publish`，打包成功，实际在 `Scrcpy Plus.app/Contents/Resources/android/review-stale.txt` 找到相同文本。没有在用户原有的 `dist` 内放置测试文件。该路径影响复用过的构建目录，不能推断当前公开发行物已有残留。

**建议与回归**　按目标清单把三份文件复制到新目录，替换已验证位于暂存根下的旧目录，在封装前校验名称和摘要。测试给源缓存、目标暂存目录分别留下额外文件，再做两轮构建。检查解包后的应用只含预期三项，旧文件和空目录均未混入。

## BUILD-02 · P3 · Windows libusb 根集线器初始化失败后的清理状态不完整

**定位**　[随仓源码 ZIP](../../../vendor/harmony-host/libusb/libusb-source.zip) 中的 `libusb/os/windows_winusb.c` 第 846–875、990、1034–1038、1209–1211、1767、1810–1823、1865–1866、2040–2043 行，及 `libusb/os/windows_winusb.h` 第 193–207 行。[Windows 重建脚本](../../../vendor/harmony-host/libusb/rebuild-libusb.py#L16-L21)明确选用此后端，[Windows 资源选择](../../../script/lib/harmony-host-resources.mjs#L9-L18)使用随仓重建材料。

**静态推断**　根集线器的配置数已经置为 1。第一次分配成功后，配置指针表已交给私有结构，首个槽位仍未初始化。若紧接着的描述符分配失败，函数直接返回。枚举逻辑跳过该设备，在结束时释放临时引用。最后一次释放经 `libusb/core.c` 第 1180–1196 行和 `libusb/os/windows_common.c` 第 542、709–712 行选定的 WinUSB 后端进入销毁函数，按配置数访问该槽位，清理过程可能异常。这需要少见的分配失败。交叉编译只确认该源码可编译，未在 Windows 注入内存不足，未观察到实际崩溃。

**建议与回归**　让新表从全零状态开始，或在两项分配都成功后再赋给设备。补充首次分配失败、第二次失败、成功后析构三个资源生命周期测试。修订时同步重建对应平台库、清单及来源材料。

## 构建链核对

| 环节 | 取证与边界 |
| --- | --- |
| 桌面与独立包 | 从 `git archive 40db0801` 导出独立目录，复制本机依赖、设备资源，指定当前缓存的未签名 WDA IPA。两次 `npm run build` 均成功，iOS 助手命中缓存，Android 重新编译，Vite 三个入口、CLI 及发行目录依赖安装完成。最大渲染分块约 796 kB，构建器有体积提醒。没有重装用户工作区依赖。 |
| 发布工作流 | 逐项对照 [CI](../../../.github/workflows/ci.yml)、[发行构建](../../../.github/workflows/build.yml)、[更新验收](../../../.github/workflows/plus-update-acceptance.yml)、[下载失败夹具](../../../script/check-plus-packaged-update.mjs#L256-L309)与[附件核对](../../../script/check-release-attachments.mjs)。检查分支和版本条件、源提交、安装包名、下载取消、失败重试及发布页交接。9 个工作流经 actionlint 检查，4 个本地 Action 做 YAML 解析和引用追踪。未触发远程任务。 |
| Windows | 解出 Nsis7z，实际执行 `git apply` 应用[随仓补丁](../../../vendor/nsis/nsis7z-local-rebuild.patch)。从项目文件解析出 174 个不同的编译输入，全部存在。核对 [MSBuild 工具集选择](../../../vendor/nsis/rebuild-nsis7z.py#L36-L64)、插件打包和升级验收。缺少 Windows 本机 MSBuild、NSIS 和系统安装环境。 |
| 本机包 | macOS arm64 完成禁用自动签名和发布的打包。检查解包应用的实际资源，并通过 [CORE-01](core.md#core-01--p1--macos-构建认可的助手清单被运行时拒绝) 复核运行时校验。未作 Developer ID 签名、公证、安装或替换已安装应用。 |
| libusb | 以仓库脚本分别重建 mac-arm64 和 mac-x64，SHA-256 同各自入库动态库。Win-x64 使用 Zig 0.17.1 的 `cc -target x86_64-windows-gnu` 交叉编译。Zig 拒绝 `--no-insert-timestamp`，临时编译器包装仅去掉该参数后生成 PE32+ x86-64 DLL。未以此认定 Windows 成品字节一致。 |

## 归档与测试判读

三个 ZIP 的非目录成员为 libusb 30、StdUtils 75、Nsis7z 599。逐一解压读取、核对 CRC 和 SHA-256，704 项均与前次清单相同。其中 605 项 C/C++ 源码或头文件做语法树和分支检查，75 项构建文本按用途分类，另有 6 项 XML、1 项 Python 和 17 项材料或资源。原始成员摘要在应用补丁前计算，静态分析同时复查已应用 Nsis7z 补丁的临时副本。

Cppcheck 对归档给出大量跨平台宏、初始化与旧式转换提示。复核时优先看项目实际编译输入和清理路径。例子包括 `Registry.cpp:197` 是系统 API 输出参数，`FileName.cpp:107` 的自赋值在 Windows CE 条件内，`LzmaSpec.cpp` 不在 174 个编译输入中。`windows_winusb.c:866` 的提示针对指针偏移，后续确有模板复制。BUILD-02 源于回查相邻的分配失败和析构路径。静态告警总数不作为问题计数。

292 份顶层 Node 测试与 36 份辅助文件、夹具按入口核对。重点检查模拟边界是否跳过了生产路径。真实的运行时清单解析、多所有者释放、Android 用户在两文件之间切换、重试最后一轮首帧，以及已存在输出目录上的增量构建，都需要跨越单个模块测试的边界。建议先将各专题的 P1 复现转成回归，再把安装包内真实清单检查加入发行验收。
