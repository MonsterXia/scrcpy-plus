# 截图、布局树与分栏的 Luna 迁移

原始应用基线为 `87e36e54`。三包共同服务布局页的「选节点 → 截图标记 → 属性」，宽窄切换还会卸载并重建这组控件。三个包在 [PR #171](https://github.com/MonsterXia/scrcpy-plus/pull/171) 集成，各包源码和本地锁条目分别提交。首轮验收检查点为 `ecbf3be7`，两轮行为修订为 `6241c68c` 和 `f982a4f9`。最终联合验收检查点为 `6381f10b`，其主干基线是 `8d2866ab`。

| 包与历史源码 | 候选提交 | 生产入口与回退边界 |
| --- | --- | --- |
| luna-image-viewer 1.1.0 · `464a7209` | `3c3a7e2`、`ebcb502`、`afa91e1` | 截图面板接受 URL，布局预览复用业务持有的 canvas，共享文件预览接受已经解码的 Image。保持尺寸和位置、相对/绝对缩放、绕点缩放、旋转、复位、拖动和切页隐藏。 |
| luna-dom-viewer 1.8.4 · `12d06004` | `3da5dbf`、`dad4bfd` | 布局树兼容浏览器 DOM 和应用的 xmldom 节点。展开、折叠、筛属性、焦点、方向键与从截图定位到未展开的节点共用选中状态。展开箭头以 CSS 绘制。 |
| luna-split-pane 0.4.1 · `beee34e5` | `a867c8c`、`0899fff`、`043ee65` | 两栏/三栏共用权重分配和拖动引擎，保留最小尺寸、隐藏项权重、释放时的 resize 通知，以及 React 和 Vue 入口。宽布局仍写入原来的三元素数组，窄布局保留这份记录。 |

整组可回退本 PR 的合入提交。按包回退时，逆序回退该行实现，并同步调整该包新增的契约断言和许可说明。组件没有写入新的设置字段。布局页、共享预览、截图页和 IPC 调用的导入路径保持兼容。

## 基线与输入

在原始版本编译 CJS、ESM、CSS 和声明，通过公开 README、生成的声明、生产调用、Electron DOM 和鼠标输入记录契约。例如 400 × 300 容器内的 800 × 200 canvas 初始为 360 × 90，图像左上边距为 20 和 105。相对放大 0.1 后对应 396 × 99，再缩小 0.1 恢复原尺寸。三个权重 `[30,70,30]` 的分栏右拖 30 CSS 像素，原版释放回调为 `[39.75,60.25,30]`。隐藏中间分栏后，同样的拖动得到 `[34.5,70,25.5]`。仅点按分隔条也在释放时通知一次。

三个本地包的 `src/` 由新写的 MIT 源码构建。每个包自己的 Component 和 Selection 提供选项、主题、事件和公开的容器访问接口。旧锁版 Component、hooks、util、Sass mixin/theme 与 DOM 字体均退出对应包的构建。保留上游 LICENSE、作者、upstream-package.json、原始接口说明及 manifest 的历史导入哈希。发行 notices 同时登记本组自有 MIT 实现和三个历史上游包。

运行 `node script/check-luna-inputs.mjs` 读取生产 Vite 输入图。三个包各有四个 ESM 模块进入 renderer，即本包 index、React、Component 和 Selection；各有一个包根 CSS。三个包的 componentLicia、sharedLicia、lunaDependencies、rendererIconFonts 全部为空。CJS、声明和 split-pane/vue 由包构建提供；本桌面入口使用 React。仍进入应用的第三方输入包括 React、React DOM、MobX、调用方自己的 Licia 模块和其他 Luna 组件。布局页仍使用应用图标和 xmldom。三包不再通过样式加载图片、WOFF 或 TTF。全体 Luna 清单见[总记录](luna-migration.md)。

## 可重做的验证

Windows x64，Node 22.21.1，Electron 45.0.0。以下命令在仓库根执行。

```sh
npm ci
npm run build:renderer
npm run check:i18n
node --test test/luna-layout-runtime.test.cjs test/layout-workspace.test.cjs test/layout-tree-keyboard.test.cjs test/layout-screenshot.test.cjs test/everyday-tools.test.cjs test/shared-file-preview.test.cjs test/shared-preview-route.test.cjs test/screenshot-clipboard.test.cjs test/workspace-panel-preferences.test.cjs test/vendor.test.cjs
node script/check-screenshot-navigation.cjs release/luna-layout/navigation.json
node script/check-luna-layout.cjs release/luna-layout/electron.json
node script/check-luna-inputs.mjs > release/luna-layout/inputs.json
```

- 定向应用和包回归 45/45。覆盖可直接构造的 CJS main 和其 default、原生 ESM、React、CSS、属性及事件、图片解码竞态、节点与键盘、DOM 变更和销毁、分栏事件与旧权重读取。
- 生产截图页 24/24。英语/简中 × 浅色/深色 × 两种窗口宽度 × 三个目标页，连续 400ms 逐帧检查隐藏，返回检查同一图片及其缩放、旋转。
- 生产布局页四种语言主题组合均通过。以 360 × 720 模拟设备画面点中 Text，树点选 Button 后直接比较 canvas 的同一设备像素，旋转 90 度并放大后再次点中 Text。实际拖动将 `[35,35,30]` 保存为约 `[37.249,32.751,30]`，切入两栏、打开和关闭属性抽屉、返回三栏后读取同一组权重。
- 同四种配置在实窗单独挂载共享 FilePreview 的图片分支，验证 Chromium 解码、滚轮缩放、主题更新、更换文件和卸载。桌面现有视频窗口传入固定视频 MIME；此项交给 FilePreview 的是本地生成的 PNG。
- 独立安装的 Vue 3.5.24 对 CJS 和 ESM 消费入口均完成挂载、初始宽度、切换方向、隐藏/恢复、卸载。复跑命令如下，Vue 只安装在忽略的测试目录。
- 三个包全部 TS/TSX（含 Vue）通过 TypeScript strict / noEmit，配置使用 ES2022、DOM、react-jsx、bundler 模块解析并将 vue 映射到上述隔离安装。发行 notices 检查找到本组实现、Scrcpy Plus MIT 许可、三个上游名称版本和 liriliri 署名。
- 初次在 Windows 沙箱内构建时 Vite 创建 dist/renderer 被拒，随后的基线整页切页脚本缺少 HTML 并超时。授权写入后重新构建，候选的上述两套实窗脚本全部通过。原版组件的数值与事件观测另在独立 Electron 窗口中完成。

```powershell
npm install --prefix .superpowers/vue-fixture --no-audit --no-fund --ignore-scripts vue@3.5.24
$env:NODE_PATH=(Resolve-Path .superpowers/vue-fixture/node_modules).Path
node script/check-luna-layout-vue.cjs
```

本机实窗使用模拟设备与隔离配置。物理设备截图与层级采集、macOS 原生窗口交互、两平台最终安装包解包和发行验收仍待相应平台复验。

## PR 审查修订

2026-12-02，首轮独立审查针对 GitHub head `f7c1a80c`，复现了滚轮连发、坏图 error、canvas 尺寸变化、旋转四次后的过渡方向、折叠子树或 Shadow DOM 变更、折叠箭头焦点、拖动释放坐标、独立竖向分栏高度和公开 c() 的 HTML/类名处理问题。修订 `6241c68c` 补齐行为与断言。区分最后一次移动和指针释放的坐标、折叠后移除选中节点、快速滚轮这三组断言先在旧 head 失败。

修订版通过上述 44 项定向、24 个逐帧切页、四组实窗、两种 Vue 入口和 strict 检查。实窗还验证选中子行后单击根行的折叠箭头时，焦点留在可见根行，独立分栏占满 410 × 300 的父容器。主干同步保留了原生上下文菜单和通知署名；Windows 构建夹具首次受符号链接权限限制，使用独立临时路径获准重跑后，构建与当时的包回归共 14/14。

同步 `735eb461` 后，复审 `06c09628` 进一步核对回调中的 DOM 尺寸。原版 400px 容器、权重 [10,45,45]、首栏最小 100px，向右拖动 20px 后，回调读取到的权重是 [26.4,28.6,45]，实际宽度是 [105.6,114.4,180]px。分栏现于发送通知前用全部权重、最小尺寸和最新容器宽度重新布局；用例也覆盖拖动期间父容器从 400px 变为 800px。

独立审查者在 `f982a4f9` 复跑 9 项包测试并确认以上问题均已修复。与图标和拖选批次合并后，再次核对 `6381f10b` 的实际 PR 差异，三包实现、断言和脚本与前一份已审查版本一致。初次联合运行发现旧 node_modules 缺少主干新增的本地 controls 包。按当前锁文件执行 npm ci 后，生产构建、45 项定向回归、两种 Vue 入口和四组 Electron 实窗通过；24 个切页场景共采样 2,239 帧，所有目标页激活帧中的截图均为隐藏。最终输入图仍为每包四个 JS 和一份 CSS，三包的 Licia 和字体输入均为零。
