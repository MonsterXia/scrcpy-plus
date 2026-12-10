# Android 与 HarmonyOS 文件工作区审查 Runbook

基线 `428f31e9`。审查发现和原验收条件保留在各编号下。已有传输回归和外置卷证据见[文件管理交接](../../../RUNBOOK.md#android-与鸿蒙文件管理2026-12-10)。

## FILE-01 目录列表显示后端无法寻址的条目

- **P3 · 本机 Shell 与生产校验复现。** 列表协议保留文件名的换行和其他控制字符。桌面文件工作区的所有请求拒绝包含控制字符或 U+FFFD 的路径段，却仍给这些条目启用进入、下载、删除等控件。在临时目录创建名称含换行的子目录后，生产列表将其返回为正常目录，点击所对应的请求被生产校验器拒绝。替换字符还可能来自 USB/HDC 解码后的不可表示字节。[列表分隔与解析](../../../src/main/automation/adapters/directoryListing.ts#L43-L70)、[文件名规则](../../../src/common/deviceFiles.ts#L41-L44)、[路径与操作校验](../../../src/main/lib/devices/deviceFileOperations.ts#L27-L39)、[界面操作和列表](../../../src/renderer/main/components/files/DeviceFiles.tsx#L174-L219)
- **处理与验收。** 让当前不可寻址的条目显示禁用状态和具体原因。若支持设备上的任意字节名称，使用可无损往返的条目标识，同时保留文本显示。测试换行、正常 Unicode、字面 U+FFFD 和不可解码字节，其中正常文件仍能导航、下载和删除。

## 专项验收

使用两类设备的独立测试目录，覆盖合法多字节文件名、特殊名称、导航与选择。先运行 `device-files`、`device-file-recovery`、`device-file-save` 相关回归，再核对两类设备的生产文件面板。原有的物理断连、大文件和 Windows 外置盘验收仍在主 Runbook 跟踪。

## 2026-12-10 修复交接

| 问题 | 实现 | 证据与待验收 |
| --- | --- | --- |
| FILE-01 | 无法寻址的名称仍显示在目录中，选择和进入控件停用并说明原因。 | 合成目录和 React 回归覆盖换行、U+FFFD 及正常条目。Android 与 HarmonyOS 实机待验。 |
