# 共享 Electron preload 验收记录

基线 `11c9e42`，组件分支 `codex/mit-shared-preload`。从联合试验择取 `4f0c36a` 的四个桥接模块，核对至 `19f5e04`。两个候选的 F12 方法及其回归一致。桌面入口 `src/preload/index.ts` 在每个启用 preload 的文档中从 preload 隔离世界向 renderer 主世界暴露三个对象。

## 调用契约

共享业务方法调用同名 IPC，返回 Promise，传递主进程应答或拒绝。下表中的返回值为 Promise 的解析值。共享签名来自 `src/share/common/types.ts` 和调用端。桌面扩展的参数、可选参数、返回值和泛型重载见 [桌面方法声明](../../src/preload/main.ts)、[设备类型](../../src/common/types.ts)及入口引用的专用类型。

| 共享 main 方法 | 参数 → 应答 | 使用场景 |
| --- | --- | --- |
| getLanguage、getTheme、isCustomTitlebar | 无 → 语言、主题字符串或标题栏布尔标记 | 页面启动、换肤 |
| getMemStore、setMemStore | 键 → 值，或键和值 → void | 临时设置及变更广播 |
| sendToWindow、on | 窗名、事件、载荷 → void。on(事件, 回调) 同步返回本次订阅的释放函数，回调只接收载荷 | 窗口消息、页面清理 |
| showOpenDialog、showSaveDialog | Electron OpenDialogOptions / SaveDialogOptions → 含 canceled、filePaths / filePath 的原生结果 | 文件、目录、截图保存 |
| showContextMenu、openWindow | x、y、菜单模板 → void；URL、可选名称和尺寸选项 → void | 上下文菜单、独立网页 |
| openExternal、openPath、showItemInFolder | URL 或路径 → void | 外部链接和访达定位 |
| getOpenFile、resolveResources、getFileIcon | 扩展名 → 启动文件（可能为空），资源相对路径 → 完整路径，扩展名 → 图标 data URL | 文件打开、资源定位及预览 |
| showTerminal、showProcess、showVideo | 前两项无参，视频项接收 URL → void | 打开或聚焦工具窗 |
| getLogs、clearLogs | 可选字符串请求标识 → 全部保留文本块或清空结果 0 | [日志窗口](shared-log-terminal-migration.md)用标识区分快照与实时输出，在页面按级别和文本筛选 |
| getProcessData、getCpuAndMem | 无 → 进程记录数组或含 cpu、memory 的对象 | 进程表和曲线 |
| killProcess、openDevtools、debugMainProcess、toggleDevTools、relaunch | 停止接收数字 pid 和可选创建时间，检查接收数字 webContentsId，后三项无参。应答为 void | 进程操作、开发版 F12 切换发起窗口的 DevTools、重新启动 |

2026-12-13，[任务 A](electron-share-review.md#调用契约)按现有处理器和调用方独立编写共享声明，保留公开方法名、请求顺序及应答类型。设备进程沿用 `common/types`，桌面进程使用 `share/common/types`。

`window.node` 的 existsSync(path)、tmpdir() 同步返回布尔值或路径。mkdir、rmdir、readFile、writeFile 保留 Node 的参数与应答；isDir、isEmptyDir 返回 Promise<boolean>，保留文件系统错误。createServer(callback) 返回含 listen(port)、close() 的普通对象；连接回调收到含 on(event, handler)、write(data, callback?) 的对象；write 返回背压布尔值。只代理这些操作，使跨世界的调用不依赖 Node 原型。

`window.preload.setTitle(text)` 同步更新文档和适用的自定义标题栏。getPathForFile(file) 经 Electron webUtils 返回本机文件路径。镜像合并和拆分分别更新、清除独立标题与布局偏移；菜单刷新和明暗主题同步到当前窗口。所有共享与桌面方法的独立键名清单、iOS 别名和 Android/Harmony 分派断言见[桥接回归](../../test/shared-preload.test.cjs)。

## 来源与回退

替换前的四个路径来自历史 electron-share 导入及后续桌面改动，来源固定提交见[逐项清单](mit-migration.md)。候选按应用调用、Electron/Node 接口和黑盒应答编写。本批自行修订 contextBridge 的 TCP 操作与标题栏菜单背景。四个 TypeScript 文件和标有 MIT 的桥接测试使用组件 [MIT 文本](../../src/share/preload/LICENSE)。构建时将相同的组件 MIT 文本及 custom-electron-titlebar 4.4.1 所附的 2018 Alex Torres MIT 正文写入桌面 THIRD_PARTY_NOTICES.txt。既有共享类型供编译期引用，主题色由现有模块提供。桌面汇总入口、主进程和 renderer 仍沿用各自的来源记录。

回退本 PR 的组件差异，重新构建 preload 并重启应用。接口名称、磁盘设置及 IPC 数据格式与基线相容，无数据迁移。

## 验证

- macOS 27.2.1 arm64，Node 22.22.3，Electron 45.0.0。运行 `node --test test/shared-preload.test.cjs test/plus-merged-renderer.test.cjs`，核对 108 个 main 方法（含 on）、9 个 node 方法和 2 个 preload 方法。Windows 子页菜单规则另用 win32 参数覆盖。
- 从同一检出用 Vite 编译 main、preload 和开发模式 renderer。隔离用户配置和 HDC 端口，启动主窗口，通过菜单或 IPC 打开、关闭关于、进程和日志窗口。更新、原生投屏和鸿蒙投屏页面在 BrowserWindow 内使用受控更新/设备应答挂载。开发版主窗口发送 F12 两次，读取其 webContents 的 DevTools 状态；切换深浅主题并观察 body 标记。两份同回调订阅依次移除，跨隔离世界只收到一次预期载荷。
- 在主窗口调用 showOpenDialog / showSaveDialog，使用临时目录和样本名，在两个原生面板分别执行确认与取消。确认打开返回样本文件的准确路径，确认保存返回指定目标路径；两次取消均返回 canceled。Windows 原生面板和实体设备投屏仍待在对应环境复验。本批只验收桌面桥接。
- 定向 8/8，完整应用 1,404 通过、2 跳过，Licia 两模式各 606 通过、4 pending，lint/i18n 通过。独立复审后向传输函数注入重复派发，两个 main 方法集和文件对话框回归均检出重复调用。
