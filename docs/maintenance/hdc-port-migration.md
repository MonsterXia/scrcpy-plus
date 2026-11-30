# 鸿蒙端口映射组件验收

2026-11-30，以 `61af919` 为主干基线（历史署名重写后的提交号）。独立实现位于 `src/main/lib/hdc/port.ts`，保留六个桌面 IPC 名称及参数顺序。桌面请求使用设备对应的 hdckit Target；自动化请求校验其显式设备上下文。MIT 范围见带 SPDX 标记的文件及[许可文本](../../LICENSES/MIT.txt)。仓库与桌面安装包继续沿用现行许可。

## 桌面 IPC 和真机

macOS 27.2.1 arm64，Electron 45.0.0，HDC 3.1.0b。USB 已授权设备型号 PSN-AL00，HarmonyOS 7.0.0.111。被测端口模块 SHA-256 为 `d79da3f952d0ceecf8f46987b7a28f097aaaccfe48e4325816c00fbaa812a32c`。

| 入口 | 实际操作 | 结果 |
| --- | --- | --- |
| 隔离配置的桌面开发构建，真实 renderer → preload → 主进程 → hdckit | 通过 `window.main` 调用 `reverse`、`forward`、`listForwards`、`listReverses`、`removeForward` 和 `removeReverse`。独立使用 HDC 清单核对设备、方向、两端地址。 | 两条规则均按预期出现。主机发出的 32 个随机字节经手机原样返回。删除正向规则后反向规则仍在；结束时全局清单与开始时的两条记录逐条相同。 |
| 隔离配置的桌面自动化服务与 CLI | 同一客户端确认设备和能力后，分别以 forward/reverse 调用 `ports add`、`ports list`、`ports remove`。 | 两个方向的端点与 HDC 一致，独立一轮 32 字节往返成功，清理后原有两条记录完整保留。 |

### 复验步骤

1. 构建候选的 main、preload 和 renderer，启动独立配置的桌面实例，保留已有 HDC 服务。记录所选设备的正反向清单，同时保存 HDC 原始清单供结束时比对。
2. 在主机回环地址启动临时 TCP 回声服务。选三个互异的端口，核对无已有映射占用。用 `reverse(key, devicePort, echoPort)` 将手机端口接到主机回声服务，再用 `forward(key, entryPort, devicePort)` 将主机入口接到同一手机端口。端点参数使用 `tcp:<端口>` 格式。
3. 通过桌面分别读取两个方向，核对返回的 `local` 均指主机、`remote` 均指设备，并以 HDC 的 `fport ls` 独立核验。从主机连接入口，发送随机字节，检查返回内容逐字节一致。
4. 精确删除本轮正向映射，确认反向仍存在，然后删除本轮反向映射。比较两份桌面清单以及完整 HDC 清单。中断时先读取当前状态，只清理本轮创建的确切记录。
5. 再从 CLI 通过同一候选桌面服务重复这组操作。无论方向，CLI 的 `--local` 始终传主机端点，`--remote` 始终传设备端点。

## 回归与范围

```sh
node --test test/hdc-port-ipc.test.cjs test/automation-ports.test.cjs test/port-mapping-lifecycle.test.cjs test/automation-usb-ports.test.cjs
```

42 项定向用例全部通过，包括多设备清单隔离、断连错误传递、方向及端点顺序、应答校验和面板生命周期。真机覆盖单台鸿蒙设备与 macOS 主机；多设备隔离和断连使用测试数据。Windows 主机和物理拔线未在本轮验收。回退本组件可恢复基线端口模块，设备端和用户配置均无需迁移。

同一工作树执行 `npm test`，应用测试 1,397 项通过、2 项跳过；Licia 两种构建各 606 项通过、4 项 pending。`npm run lint`（含国际化检查）和 main、preload、renderer 三项构建通过。

PR 复审时，对测试副本注入了重复的 hdckit 写调用。原断言漏报；修订后逐次核对完整调用记录，能捕获重复派发。正式实现仍通过上述 42 项定向用例，其源文件哈希与真机验收时一致。
