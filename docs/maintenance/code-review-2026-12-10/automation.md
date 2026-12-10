# 自动化服务、CLI 与 MCP 审查 Runbook

基线 `428f31e9`。审查发现和原验收条件保留在各编号下。入口、验证环境和其他专题见[审查索引](README.md)，已有接口契约见[自动化协议](../../scrcpy-plus/automation/protocol.md)。

## AUTO-01 空锁文件阻止自动化服务恢复

- **P2 · 隔离复现。** Electron 已取得配置目录的单实例权限后，自动化仍先独占创建 `server.lock`，随后写入 JSON。进程在两步之间中止会留下空文件。下次启动尝试恢复时，解析异常直接抛出，CLI 和 MCP 因此无法发现服务。使用临时目录和 0600 空文件调用生产恢复函数，得到 `SyntaxError`，原锁文件仍为空。[写锁、读锁与恢复](../../../src/main/automation/discovery.ts#L32-L39)、[取得锁](../../../src/main/automation/discovery.ts#L58-L80)、[启动失败处理](../../../src/main/automation/lifecycle.ts#L5-L12)
- **处理与验收。** 在独占权确认后处理不完整的本实例锁，或以已完整写入的锁记录完成原子发布。测试覆盖空文件、截断 JSON、有效的存活实例、无 Electron 单实例授权的调用，以及恢复后的状态查询与关停。

## AUTO-02 已执行的输入被并行截图中断观察确认

- **P2 · 模拟 IPC 复现。** 截图和读帧元数据共用每个窗口唯一的在途请求位。客户端 A 的输入已经下发后，如果客户端 B 正在编码同一窗口的 PNG，A 的动作后元数据请求会返回 `BUSY`，随后被映射为 `OUTCOME_UNKNOWN`。用两个合成客户端和受控 Promise 复现，输入执行一次，截图成功，输入未取得观察令牌。调用方无法使用该令牌继续等待下一张画面。[窗口请求限制](../../../src/main/automation/frameBridge.ts#L58-L63)、[输入后的观察确认](../../../src/main/automation/controller.ts#L118-L131)、[渲染器编码门禁](../../../src/renderer/lib/AutomationFrameSource.ts#L33-L51)
- **处理与验收。** 让轻量元数据读取与在途 PNG 编码并行，或在同一代际内优先排队完成动作后元数据读取。覆盖双客户端、同一客户端并发、读回超时、会话中途重置及下一帧要求。确认输入只发送一次，并且超时仍返回真实的结果状态。

## AUTO-03 CLI 输出依赖目标卷支持硬链接

- **P2 · 模拟文件系统错误复现。** 未指定 `--overwrite` 时，CLI 截图、日志和其他产物只能用硬链接发布。在可写但不支持硬链接的卷上，写入并同步后的暂存文件会被删除，最终返回一般性 `UNAVAILABLE`。模拟 `link` 报 `ENOTSUP` 验证了此结果。桌面文件下载已有独占重命名和保留暂存的路径，可作为共享实现的起点。[CLI 写出](../../../src/cli/files.ts#L6-L26)、[桌面无覆盖发布](../../../src/main/lib/devices/deviceFileSave.ts#L109-L143)
- **处理与验收。** 保留默认无覆盖语义，复用可安全发布的策略或返回校验后可恢复的位置。验证 APFS、NTFS 及可写 FAT32/exFAT，覆盖同名文件并发创建、失败后恢复路径和 `--overwrite` 的原契约。

## 专项验收顺序

先补 `automation-server`、`automation-controller`、`automation-frame-source` 和 `automation-cli-files` 定向回归，再运行 `npm run build:cli`。安装独立 CLI/MCP 后，用合成设备和隔离配置执行重启、两客户端的截图与输入、产物保存。实际 Windows 安装版和外置卷验收仍待执行。

## 2026-12-10 修复交接

| 问题 | 实现 | 证据与待验收 |
| --- | --- | --- |
| AUTO-01 | 完整写入锁记录后独占发布。Electron 单实例启动可恢复旧版空锁和截断锁，存活进程仍保有独占。 | 回归覆盖空锁、截断锁、独占及重新启动。 |
| AUTO-02 | 截图编码和帧元数据读取使用独立请求位。 | 回归覆盖并行编码、动作后元数据、代际重置和取消。 |
| AUTO-03 | CLI 复用桌面无覆盖发布，失败时保留完整产物或明确提示待核对的路径。 | 回归覆盖硬链接、独占重命名、并发同名和恢复文件。Windows 外置卷待验。 |
