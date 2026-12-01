# Electron 进程管理器

从 `e895698` 独立替换 `src/share/main/window/process.ts` 和 `src/share/renderer/process/`。历史入口可追溯到 electron-share 导入 `3d0720b`。本批实现者依据现有菜单、IPC 类型、性能指标、界面操作与测试实现这十个文件。适用的[组件 MIT 文本](../../LICENSES/MIT.txt)和文件范围随桌面 notices 分发。

工具窗口展示本次 Electron 应用的进程及应用提供的采样。CPU 列为 Electron 百分比乘逻辑处理器数，内存来自工作集 KiB；汇总 CPU 再除以逻辑处理器数。额外采样保持注册顺序。窗口绘制 CPU 及内存两张图，两秒采样一次，卸载即停止。按行选择、筛选、排序和拖动列宽继续使用 Luna DataGrid 2.1.1，两张图复用 Luna Performance Monitor 1.2.2。这些组件及 Licia、React、MobX 继续采用随包的原始 MIT 声明。

从菜单或 `main.showProcess()` 打开同一个工具窗。停止操作要求所属进程窗口主文档发起，用最近显示的 PID 和创建时间向 Electron 复核目标。外部采样展示为只读。新版界面在确认时携带可选的创建时间，原单参数调用可继续操作该窗口列出的当前进程。选择主进程后会通过应用正常退出路径收尾。检查 renderer 时打开独立 DevTools；开发模式的主进程调试仅连接本进程已经运行的回环 inspector，使用 Electron 自带前端。

## 验证与回退

macOS 27.2.1 arm64、Electron 45。真实菜单和窗口验收覆盖重复打开、最小化还原、关闭时重开、取消关闭、直接销毁后重开、双语和明暗切换、键盘选择及确认时取消还焦。实际结束操作限于本次验收创建的一次性 Utility 子进程。进程身份变化后，无论是否刷新过列表，过期的确认都不会终止替代进程。已验证旧版单参数 IPC、外部采样只读和 DevTools 打开模式。Windows 本机进程终止及原生焦点仍待平台交互复验。

临时读取失败会保留上次可见列表及已有曲线，过期操作不可用；首次成功前显示加载或重试状态。内存及 CPU 的筛选使用与表格一致的显示值，图表保留 CPU 一位、GB 两位小数。

运行 `node --test test/shared-process-window.test.cjs test/shared-process-store.test.cjs test/shared-process-graph.test.cjs test/tool-window-controls.test.cjs test/tool-window-lifecycle.test.cjs test/build.test.cjs` 可复验组件接口、轮询释放、确认框、采样与发行声明。回退本 PR、重建 main、preload 和 renderer 即恢复原工具。新增的进程身份字段仅存在于本次运行的 IPC 数据中。
