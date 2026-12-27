# 设备日志中的异常

在 Android 的 Logcat 或鸿蒙的日志面板里点「异常」。列表按首条记录的原始顺序显示时间、进程和摘要。展开摘要可核对堆栈，选择「查看原文」可跳回有标记的首条日志。列表检查全部保留记录。如果首条原文被隐藏，跳转会清除筛选条件。查看异常不会恢复已暂停的接收，也不会改写日志、导出内容或报告快照。

## 解析与边界

[`parseLogExceptions`](../../src/common/logExceptions.ts) 接受按接收顺序排列的设备日志或查看器快照。调用方按设备和连接代次分开传入。暂停或隐藏页面后用新的 `segment` 标识接收分段。返回的 `indices` 是这份输入内的下标，不能用于下一份快照。同条消息中可能有多段异常，只从 `lines` 取对应堆栈。关联报告时应保留设备、代次和应用证据，单凭相同 PID 或相近时间无法确定根因。

- 解析器按进程、线程和标签归组。保留重复项和交错的原始位置。同来源无关消息、时间倒退或相邻记录超过两秒会中断归组。
- 同时出现崩溃头和栈帧时标为「疑似崩溃」，只有异常名称与栈帧时标为「异常堆栈」。孤立的崩溃头、结构化错误名称或栈帧归入「不完整记录」。普通错误仍在原文中查看。解析基于已知格式，不能覆盖所有运行时、语言和设备厂商的输出。
- [查看器](../../vendor/packages/ui-log-viewer/src/log-viewer/index.ts)按历史起点与下标定位记录。清空或淘汰后旧编号失效，重复文本不会被误选。展开列表时对新增记录合并刷新，关闭后停止扫描。

## 无真机验证

在装好依赖、运行时并完成 `npm run build:vendor` 的 Windows 工作树中执行以下命令。Electron 使用临时配置和脱敏日志，设备连接、日志事件均由夹具提供。

```powershell
node --test test/log-exceptions.test.cjs test/debug-workspaces.test.cjs
node node_modules/electron/cli.js script/check-ui-stream.cjs log
node node_modules/electron/cli.js script/check-ui-stream.cjs list
```

[解析用例](../../test/log-exceptions.test.cjs)和工作区定向测试通过 41 项，包括短暂暂停、切页后同一来源继续输出，以及一条记录包含两次异常。Windows x64 的 Electron 45 在中英文和深浅主题下均通过日志场景。每轮输入 11,000 条日志，保留第 1,000 至 10,999 号记录，核对了筛选、暂停、重复项定位、清空、导出文件和报告快照。虚拟列表另以 2,000 行验证测量和手动滚动。未接入实体手机，未验收安装包。
