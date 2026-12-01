# 应用图标列表与框选

| 生产边界 | 历史版本与上游 gitHead | 本地实现提交 |
| --- | --- | --- |
| `luna-drag-selector`，构造器、事件、命中与 CSS | 0.1.0，`09cfb448f0e8646fb790feb6ca03e6799e5dc697` | `7d79bc1b` |
| `luna-icon-list`，构造器、Icon、React、CSS 及应用名称区域 | 0.2.12，`5e63e419b704c10d51f1339134b6ae84d6bdeab8` | `c46315b` |

基线为 `87e36e54`。在 `7d79bc1b` 先用旧列表带新拖选器复验，再接回新列表。两包合送一个 PR，新列表通过已有的 drag-selector peer 依赖使用新 Widget 的选项、事件、主题及清理能力。主干 `5282d0a5` 已含通知包和 Licia 平台方法迁移，同步点为 `f41d40fa`。本批在锁文件中仅移除图标两包的 Licia 依赖，保留各自的本地包链接。

## 契约与生产调用

- [包级验证](../../script/check-luna-icons.mjs)使用已构建入口。基线与候选均挂载所有匹配项，滚动到最后一行仍可访问同一批 DOM。应用用这些 DOM 节点建立无障碍标签和上下方向键导航。列表视图的 DataGrid 单独执行虚拟化，其行回收和焦点断言在应用键盘回归中运行。
- `setIcons`、`append`、`clear`、尺寸、字符串／正则／Icon 回调筛选及选项更新走同一引擎。名称和图片支持点选、双击和右键。双击取消相应图标的待发单击。筛选留下的节点保持身份，数据替换保留可用的滚动位置。
- 应用图标视图默认为单选。基线的 `multiSelections` 会创建框选器，列表没有把命中集应用到图标。候选显式启用多选时支持矩形命中、Ctrl／Meta 增减和 Shift 范围选择。起点属于滚动内容坐标，反向拖动与拖动中滚动均可命中；在 `change` 回调内仍可查询最终矩形。释放、取消、窗口失焦和销毁清理手势监听。
- [Application](../../src/renderer/main/components/application/Application.tsx)继续转义设备提供的名称和图标 URL。组件的 `name` 保留公开的 HTML 语义，tooltip 取最终文本，两行名称区域都可触发详情。生产面板继续负责默认图片、搜索、键盘、菜单以及抽屉关闭后的焦点恢复。React 同步应用主题、尺寸、数据和事件回调，卸载时销毁实例。
- 独立实现覆盖这两个私有包文档中的组件接口及仓库调用。旧基类暴露的 Licia `$container`、第三方工具方法及私有成员没有本仓使用者，候选没有复制 Licia DOM 扩展接口。

## 生成物与来源

两包的源码及样式使用 [Scrcpy Plus MIT 文本](../../LICENSES/MIT.txt)。旧 LICENSE、上游 README 正文、原始 manifest、归档哈希和历史提交保留。[发行 notices](../../script/lib/vendor-notices.mjs)将新实现列入 Scrcpy Plus 段，同时生成 liriliri 的原署名。组件声明、包版本及构建参数来自包内元数据，首次导入的原件哈希见 [vendor manifest](../../vendor/manifest.json)。

| 核对项 | 该组的实际结果 |
| --- | --- |
| CJS／ESM | 两种格式均生成构造器与声明，icon-list 另生成 React 入口。drag-selector 对应 `drag-selector/{index,widget}.js`，icon-list 对应 `icon-list/{index,react}.js`。三组入口各以两种格式运行打包输入断言。 |
| 生产 renderer | Rollup 输出使用上述四个 ESM 模块。主 renderer 引入两个包的 CSS。移除两份锁版 `src/share` 后，编译器清理两包旧的共享模块。包级输入图里的外部运行时代码为 React 与 JSX runtime，列表还使用本组拖选器。 |
| 样式与素材 | 两个独立 SCSS 文件经原构建器编译。生成的包 CSS 均无字体面或 URL 资源。文字使用系统／应用字体，图像来自调用方；无设备图标时读取仓库的 `default-icon.svg`，生产产物的 SHA-256 为 `d149e055ab90d619de5ae54789ab169cf226de2b92f511932fb75d1e6ff8fd79`。 |
| 包外输入 | 应用面板仍使用 Licia 处理转义、日期、筛选数据等，React、React DOM、其他 Luna 包及其适用的图标字体继续随各自入口进入 renderer。单包的零 Licia 导入仅适用于本组。 |

包 CSS 的 SHA-256 分别为 drag-selector `4a5431e7b41d0d9e60fde3617266cc8a9e254d47c53170257d0cf4ad38fd69f1`，icon-list `194772d19813832d69de07e6c7544f39aa6ddd5640401ed7cfce8ff921b3eb16`。

## Windows x64 验证

Node 22.21.1、Electron 45.0.0、React 19.3.1、Playwright Core 1.64.1。独立检出执行：

```powershell
npm ci --ignore-scripts --no-audit --no-fund
npm run build:renderer
node node_modules/vite/bin/vite.js build --config vite.preload.ts
npm run lint
node --test test/luna-icons.test.cjs test/application-keyboard.test.cjs test/application-refresh.test.cjs test/vendor.test.cjs
node script/check-luna-icons.mjs
node script/check-application-icons.mjs
node script/check-luna-inputs.mjs
node node_modules/typescript/bin/tsc --ignoreConfig --strict --skipLibCheck --ignoreDeprecations 6.0 --noEmit --target ES2022 --module preserve --moduleResolution bundler --jsx react-jsx --types node vendor/packages/luna-drag-selector/src/drag-selector/index.ts vendor/packages/luna-icon-list/src/icon-list/index.ts vendor/packages/luna-icon-list/src/icon-list/react.tsx
```

- 基线应用回归 36/36 通过。基线及仅替换拖选器的候选分别使用 `check-luna-icons.mjs --baseline` 对照英／中、浅／深四组，每组 96 项，检查点击、双击、右键、搜索、滚动、追加与反向框选。
- 两包候选的定向 Node 测试 45/45 通过，覆盖 CJS／ESM、模块输入、应用详情／确认焦点、DataGrid 虚拟滚动、设备切换和刷新。生产 renderer、preload、定向严格 TypeScript、lint 和 i18n 通过。
- 包级 Electron 四组通过，另验证滚动中拖动、多选和 Ctrl 切换、延迟单击期间卸载、拖动中销毁。应用级 Electron 用真实生产 preload、renderer、React、应用面板和 IPC 桥接，注入 120 个模拟应用。两种语言的真实标题、两种主题的有效文字颜色、默认图片解码、两行名称和第二行点击、键盘和抽屉焦点、菜单模板及回调、双击启动参数、滚动、搜索和视图重挂载均通过。该探针读取 Chromium 布局和计算样式。
- 未做 macOS 原生窗口、物理触摸板或触屏、真机包枚举／启动、签名安装包或截图像素审查。菜单验证覆盖模板跨 IPC 及回调派发；系统菜单本体由测试主进程截获。窗口中的启动回复来自夹具。

## PR 审查与复验

[PR #166](https://github.com/MonsterXia/scrcpy-plus/pull/166) 的独立审查在 `66134ec6` 复现了分批加载吞单击、取消手势保留临时选区、数值图片样式丢失长度单位三项问题。后续实现让同一设备刷新周期内的后续批次保留已经交给列表的数据对象，并复用仍然存在的图标节点和待发点击。真正移除的图标取消计时。取消框选或窗口失焦恢复起始选区。图片样式保留无单位值，并对需要长度单位的数值使用 px。已同步主干 `7b719e41`。新增生产 Application 回归在两个元数据分片之间点击，断言原节点、六个结果和详情抽屉；两种模块格式检查数值长度及透明度。最终定向 Node 回归 46/46 通过，构建与 notices 的 8 项测试另行通过。

复审又验证了第二个触点在现有手势中按下再取消的情况。列表只在拖选器接受起始指针时保存快照，单、双指情况下取消或失焦均恢复最初的图标集合。设备多指事件由 Electron 内的 PointerEvent 注入。

## 回退

整批合入后可还原其合并差异，再重建 vendor 与 renderer。逐包排错时先还原 icon-list 及应用接线，再还原 drag-selector。这样旧列表可以继续使用已测的新拖选器，新列表始终能够解析所需的 Widget 导出。两包不写入用户数据。
