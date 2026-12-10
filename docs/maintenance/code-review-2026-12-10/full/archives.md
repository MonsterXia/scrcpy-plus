# 第三方源码归档与预编译制品

[归档成员清单](archives.tsv)记录每个文件的逻辑路径、内容 SHA-256、检查方式和静态诊断类别。归档成员来自三个 ZIP，分别是 HDC 的 libusb 对应源码和 Windows 安装器使用的两个 NSIS 插件的对应源码。

## Windows 插件源码

对 StdUtils、Nsis7z 的 MSBuild 项目逐项解析编译、头文件和资源路径。对归档中 C/C++ 和头文件建立语法树，使用 Cppcheck 2.22 对展开源码和两个 Unicode Win32 工程作静态分析。无平台预处理环境的树解析会在 Win32 宏处报错。原始诊断按文件归档，无法凭这些计数认定相应 DLL 有故障。

| 项目 | 源码证据 | 处理与验收 |
| --- | --- | --- |
| ARC-01 · P2 | Nsis7z 的 `CPP/Windows/Registry.cpp` 在 `GetValue_IfOk(bool&)` 创建未初始化的局部布尔值，再把它传给会先读取旧值的 `QueryValue(bool&)`。 | 派生构建补丁从已初始化的 DWORD 读取，仅成功时回填。 |
| ARC-02 · P2 | `CPP/Windows/Shell.h` 析构函数调用 `CItemIDList::Free()`，后者在获取 Shell 分配器失败时抛出整数异常。此路径位于浏览目录的上游工具代码。 | 面向现代 Windows 的派生构建使用任务分配器释放 PIDL，析构毋须另行获取 COM 分配器。 |
| ARC-03 · P3 | 离线 Nsis7z 项目及其 filters 都把不存在的 `IMyUnknown.h` 加入 IDE 头文件列表。SDK 源码没有实际包含该文件。 | 派生构建同步删除两项过期的工程引用。 |

三项修正保存在[本地重建补丁](../../../../vendor/nsis/nsis7z-local-rebuild.patch)，步骤见[NSIS 来源说明](../../../../vendor/nsis/README.md)。已将补丁应用于新展开的对应源码树，复查 Release Unicode 工程的 174 个项目引用，并实际将修改后的 Registry.cpp 和 Shell.cpp 分别交叉编译为 Intel 80386 COFF 对象。现有发行链使用供应商 DLL，替换 DLL 后的 Windows 安装、卸载和对应源码验收仍待执行。

## libusb、原生资源和其他成员

- 使用仓库重建脚本分别以 arm64、x86_64 目标编译 libusb 的 macOS 分支，输出放在独立临时目录。另用 Zig 的 Windows x64 C 工具链交叉构建得到 PE32+ DLL。该替代工具链验证省去了不支持的 GNU 链接器时间戳参数，未比对重建字节。原始制品和对应源码按[资源清单](../../../../vendor/harmony-host/libusb/manifest.json)核对 SHA-256。[重建脚本](../../../../vendor/harmony-host/libusb/rebuild-libusb.py)
- Windows 源码、非桌面入口、上游示例和开发工具也列入清单。诸如编译宏、调用者初始化后使用的成员、平台函数输出参数产生的诊断单独保留。Windows 驱动、USB 设备或旧 WinCE 路径无法通过 macOS 主机的编译验证。
- 预编译共享库、嵌入的链接库、图标容器与源码分别登记。预编译字节以格式和摘要识别，没有对应源码的内部实现无法逐行审查。
