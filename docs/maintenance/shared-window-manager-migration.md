# 共享窗口管理器

基线 `60dea04`。本批替换 `src/share/main/lib/window.ts`。主窗口、关于、日志、进程工具及独立镜像通过同一工厂创建窗口。合并布局也用工厂创建独立宿主。主进程的窗口操作、设备会话、翻译、更新器和工具页保留各自的入口。

## 契约与来源

- `create` 接收名称、尺寸、位置、调整尺寸权限、标题栏、页面权限及可拆分标记。窗口首次显示由 ready-to-show 或超时触发。按名称再次注册后，销毁旧窗口仍能查到新的实例。
- 普通窗口的页面属于 BrowserWindow。可拆分镜像的页面属于 WebContentsView，迁入合并宿主后沿用已有文档。页面加载、指定窗口发送和广播都选用实际文档。原窗口在独立显示时同步尺寸和标题栏状态；关闭后释放所属视图。
- `data/window.json` 继续按名称保存 bounds 及 Windows 最大化状态。普通 resize/moved 延迟合并为一次保存；全屏或窗口已销毁时跳过。调用方自有的位置保存回调继续拥有该窗口的持久化行为。
- 实现者依据应用调用点、已有生命周期测试、命名窗口和标题栏事件契约编写本批代码。历史路径来自 electron-share 导入，追溯见[迁移清单](mit-migration.md)。本文件的新实现使用[组件 MIT 文本](../../LICENSES/MIT.txt)。选项默认值调用本仓 Licia 1.49.0 的 defaults，沿用其 MIT 许可。标题栏库保留 custom-electron-titlebar 4.4.1 的 MIT 声明。两份声明均随桌面 notices 分发。

## 复验与回退

定向回归由 `test/shared-window-lifecycle.test.cjs`、`test/plus-merged-mirrors.test.cjs`、`test/screencast-window-lifecycle.test.cjs` 和 `test/build.test.cjs` 组成。分别检查窗口关闭前后的延迟回调、旧设置、同名替换、独立及合并镜像页面、分发声明。显示器和 Windows 平台参数可在测试中注入。

回退该 PR 并重建 main。旧实现可以直接读取相同的命名窗口记录，下一次启动从原入口创建窗口。preload 和页面的 IPC 方法、设置文件路径及事件保持兼容。

macOS 27.2.1 arm64、Node 22.22.3、Electron 45。隔离配置的 en-US 浅色和 zh-CN 深色下，进程和应用日志窗口重复打开仍为单例，关闭后可重开。进程确认框默认聚焦取消，按 Escape 后回到发起按钮。主窗口、关于窗口、开发 F12 及跨窗口事件通过实窗验证。运行 `node script/check-display.mjs <输出目录>`，真实 BrowserWindow / WebContentsView 配合模拟显示区域及 HDC 输入完成 8 场景 104 组样本，失败 0。Windows 位置及最大化用模拟参数覆盖；本批没有重新验收 Windows 多屏硬件或物理手机采集。

复审发现开发 URL 的空格编码与 renderer 使用的 Licia getUrlParam 不一致。回归使用实际解码器验证含空格、加号、中文的页面参数；单独核对设置默认值后显式传 undefined 的兼容行为。

两份真实 WebContentsView 镜像文档在同一宿主连续完成两轮合并、聚焦与拆分。每次拆分后原窗口恢复同一个视图，关闭后两份 webContents 均被销毁。输入使用隔离的测试页面。同步桌面菜单 [PR #119](https://github.com/MonsterXia/scrcpy-plus/pull/119) 后保留其 MIT 分发声明。
