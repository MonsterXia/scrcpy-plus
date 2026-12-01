# 日志列表与进程性能图表

## Hilog、Android Logcat 和虚拟列表

在 `87e36e54` 记录 Windows x64 / Electron 45.0.0 的原版 DOM、优先级、选区、日期、列和主题。契约依据包 README、公开声明、Hilog 调用方、既有工作区用例及上述运行观察。虚拟列表候选 `b89d59c` 首先接入原版 Logcat；日志候选 `95c8912`，导出和滚动修订 `d1a3944`。在 `5282d0a` 的 master 上集成，保留 #163 的通知改动、#164 的 Licia 类型构建与锁文件。生产依赖为 `Hilog.tsx → luna-logcat/react → luna-logcat → luna-virtual-list`。两个包一起回退该 PR 即可恢复当时的组件与样式，不涉及持久化数据。

- 两个包的 `src/` 全部为 Scrcpy Plus 独立实现，使用 [MIT 许可](../../LICENSES/MIT.txt)。包内各自保留一份新写的 Component 适配器。原锁版共享钩子、工具、主题和 mixin 均已退出。包名、版本、CSS 别名、CJS 可构造入口、ESM 默认导出和 Logcat React 入口可用。Virtual List 没有 React 入口。
- 两个适配器仍导入本地 Licia 1.49.0 的 `licia/$.js` 和 `licia/Emitter.js`，保留公开实例的 `$container` 与事件 API。单独打包入口的 esbuild 输入图各含 65 个 Licia 模块，包含 Select、DOM/class/event/insert 包装、Class、once、clone 及其工具依赖。#164 独立实现的 `objToStr` 也在图中。Logcat React 入口另使用应用的 React 与 JSX runtime。Hilog 自身继续使用 Licia 的复制、下载和日期导出。
- 生产 CSS 来自两个包各自的样式及应用的主题覆写。均使用系统字体，没有图标文件、字体 URL 或 `@font-face`。标签的颜色由标签文字确定，色阶与应用类名兼容。锁版 `component.json` 仍供编译器读取样式/图标配置。原包 LICENSE、README、`upstream-package.json`、manifest 导入文件哈希与历史作者保留。Logcat 0.6.3 对应 `04ce457d`，Virtual List 0.1.1 对应 `620e8140`。
- 虚拟列表按实测行高生成偏移，后台分帧测量离屏行，在滚动区域只挂载视区及邻近行。Logcat 在 11,000 条时保留最后 10,000 条，筛选与导出共用原有保留边界。右键数据按行节点关联，保留应用现有复制保护。原生文字选区、换行、紧凑视图、清空后的继续接收及主题切换可用。

### Windows 复验

从仓库根目录运行以下命令。Electron 命令的可执行文件可以替换为同版本的本地 Electron 45。探针在检出的 `.superpowers/` 下创建独立 profile。

```powershell
npm run build:renderer
node script/check-luna-inputs.mjs
node --test test/luna-stream-entries.test.cjs test/vendor.test.cjs test/debug-workspaces.test.cjs test/android-desktop-streams.test.cjs test/hilog-lifecycle.test.cjs
npm run check:i18n
node_modules/.bin/electron script/check-luna-stream.cjs list
node_modules/.bin/electron script/check-luna-stream.cjs log
```

基线七组日志和进程测试共 47 项通过。仅替换 Virtual List 时，原版 Logcat 的四项 Hilog 工作区测试通过。替换日志后，Android 二进制流、Hilog 生命周期和工作区 34 项通过。Windows 实窗在英文、简体中文与明暗两种主题的四种组合下，均通过各 11,000 条模拟 IPC 输入、尾随、手动上滚、保留区首尾、优先级 7 的 `F`、包名与标签组合筛选、无结果、行及部分选区复制、长行换行、清空、平台切换及卸载退订。一次候选测试的每批同步发入时间为 109–136 ms，未计等待浏览器完成绘制的时间。单独列表使用 2,000 个 24/40 CSS 像素高的行，验证 64,000 像素总高、32,000 像素处的内容、修改离屏高度、增删和尾随。

同步 master 后，上述五个 Node 测试文件 43/43 通过，两包源文件独立通过严格 TypeScript 检查。Vite 输入复核到 Logcat 三个、Virtual List 两个非空 ESM 模块和各自一份 CSS，两包均无内嵌字体。Electron 复验还覆盖离屏 850 像素宽的行及删除后恢复原横向范围。

复制探针执行生产菜单项并截获最终文本，未写系统剪贴板。主进程日志解析另有定向单测。未接物理 Android 或鸿蒙设备，未在 macOS 或安装包内重复这一组交互。

PR #170 在 `8593f92` 的独立审查复现了选区随新日志滚动、改变筛选后停留在原位、重新使用离屏元素时尺寸过期以及小容量裁剪偏差。修订还恢复了父容器定高、上下文菜单数据副本、原始消息与显示文本各自的空白处理、未知优先级和 D/I 色标。新增 Electron 断言覆盖上述滚动、尺寸、菜单和保留行为。修订后 Windows 四组分别发入 11,000 条，耗时 101–107 ms；五个 Node 测试文件仍为 43/43，严格 TypeScript 通过。


[PR #170](https://github.com/MonsterXia/scrcpy-plus/pull/170) 已合入 `4f9899d0`。最终 head `1dee9e25` 上的[独立增量审查](https://github.com/MonsterXia/scrcpy-plus/pull/170#issuecomment-7317151932)和 [GitHub Actions test](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46687080753/job/142783988018) 均通过。

## 独立进程窗口性能图表

Performance Monitor 1.2.2 的原件对应 Luna `6baffe8d`。从 `87e36e54` 的 README、公开类型、生产 Graph 的样本回调及旧版 Electron 输出确定行为。观察到 start 即时采样，随后约每 500 ms 读取数据；固定 100% 显示 100%/50%，每十秒标注墙钟时间。自动量程下 0.32、2.35、7.1、20、53 GB 的样本分别出现 0.4、4、8、20、60 GB 的上界。

独立实现候选为 `b57f72c`，拆分提交 `84e16a6`，在日志合入点 `4f9899d0` 接回生产。进程工具窗继续通过真实 `getCpuAndMem()` 读取 Electron 的 CPU/工作集，Graph 每两秒取样，React 包装负责启动与销毁两个图表。图表的半秒读取、动画帧、尺寸监听和主题监听由包管理。画布按 CSS 尺寸及 devicePixelRatio 设置缓冲区，显示当前值、单位、曲线、数值刻度和时间轴。

- 新输入为包的 `src/performance-monitor/{index.ts,react.tsx,style.scss}` 和该固定版本自己维护的 `src/share/Component.ts`，使用[组件 MIT 文本](../../LICENSES/MIT.txt)。原共享 hooks、主题与 mixin 已移除。包原 LICENSE、作者、版本、manifest 记录、上游 README 与 `component.json` 保留。后者仍用于构建样式。
- CJS 构造函数、ESM 默认导出、React 入口和两种 CSS 别名均有验证。实际 renderer 使用 ESM 的组件、React 及 Component 三个模块和一份 CSS。Canvas 与系统字体完成绘制，未发现此包的图标、字体文件或 CSS 字体 URL。
- 公开实例的 `$container` 与事件接口仍引入本地 Licia 1.49.0 的 `licia/$.js` 与 `licia/Emitter.js`，单包入口图的 65 个 Licia 模块与上文所列相同。React / JSX runtime、应用侧 MobX、原进程窗口样式及其他 Luna 包继续各自分发。回退本批 PR、重建 vendor 和 renderer 即恢复旧图表。

### Windows 进程工具窗复验

```powershell
npm run build:renderer
npm run build:preload
node script/check-luna-inputs.mjs
node --test test/luna-stream-entries.test.cjs test/shared-process-graph.test.cjs test/shared-process-store.test.cjs test/shared-process-window.test.cjs test/tool-window-lifecycle.test.cjs test/vendor.test.cjs test/build.test.cjs
npm run check:i18n
node_modules/.bin/electron script/check-luna-stream.cjs monitor
node_modules/.bin/electron script/check-luna-process-built.cjs
```

Windows x64 / Electron 45.0.0 的四组语言 / 主题组合分别验证生产 Graph 读取该 Electron 实例的真实 CPU 和内存、数值单位、切换选项、窗口缩放、停止与重启、React 卸载及两个轮询层停止。46 CSS 像素的图在 100%、125%、150% 下实际缓冲区分别为 46、58、69 像素高。启动进程窗口的专项脚本另走生产工具窗、生产 preload、真实 IPC 和 Vite renderer，核对标题、两条曲线和数值、三档缩放后关闭重开。脚本用独立 profile 和一个隐藏主窗口保持应用运行；没有启动设备发现或结束其他系统进程。

图表源文件已独立通过严格 TypeScript 检查。进程、工具窗生命周期、构建和 vendor 原有相关测试 27/27 通过。验证范围为 Windows 源码构建，macOS、物理多屏跨 DPI 和安装包升级仍待复验。

PR #176 初审在 `51c5f307` 复现了扩宽窗口后历史峰值丢失、关闭平滑后阶梯间出现斜线、格式化字符串的小数位被丢弃，以及选项声明失去键对应的返回类型。修订为已采样时间段保留额外缓冲，并仅按当前视区及相邻点计算量程。新增测试在 300 像素宽窗口模拟 70 秒数据，第 32 秒产生 80 GB 峰值；扩大到 650 像素后重新绘出该峰值和 80/40 GB 刻度。测试也检查阶梯路径、`12.0GB` 显示以及三包的公开选项声明。Logcat 与 Virtual List 在本批仅有该声明修正。复验命令为 `node --test test/luna-performance-monitor.test.cjs`。


[PR #176](https://github.com/MonsterXia/scrcpy-plus/pull/176) 已合入 `afe116c9`。最终 head `9bd5b082` 基于 `93e0d8fb`。独立审查者复验上述四个问题，并在六个测试文件中取得 16/16 通过。[独立复审记录](https://github.com/MonsterXia/scrcpy-plus/pull/176#issuecomment-7317637820)

最终 head 在 Windows 使用同步后的锁文件构建 renderer 和 preload；上方七个 Node 测试文件加上 `test/luna-performance-monitor.test.cjs`，共 30/30 通过。严格 TypeScript、双语词条检查和两个 Electron 探针均通过。实际 CI 的 `changes` 和 `test` 成功，发包任务按普通代码 PR 规则跳过。[GitHub Actions test](https://github.com/MonsterXia/scrcpy-plus/actions/runs/46690928796/job/142797910163)
