# Luna 标签、设置和命令面板迁移

2026-12-12 更新。下文的 SettingPath 和 macOS 记录对应当时的实现。[共享文件清理](echo-shared-runtime.md#四份非运行时文件清理)后，目录选择改由[独立 Luna 夹具](../../test/fixtures/luna-styles/setting-path.tsx)验收。当前生产入口通过 [window-controls.css](../../src/renderer/window-controls.css) 汇入包样式。新夹具已在 Windows 验证，尚未复测 macOS 原生选择器。

三个私有包从 `87e36e54` 的公开接口、应用调用和可观察行为重新实现。共同的选项、事件、主题和销毁边界位于 `vendor/luna-controls/`（`e538605`）。生产仍由 `src/renderer/main.tsx` 导入三个包的 `/css`，应用自绘标题栏与设置行覆盖规则位于 `src/renderer/_lunaControls.scss`。集成提交 `3714a17`，与通知和 Licia 平台批次合流后为 `5297bde`。独立审查修复在 `10c8f37`，与主干 `dc32407` 同步后的集成为 `047fd84`。变更和 CI 见 [PR #168](https://github.com/MonsterXia/scrcpy-plus/pull/168)。

| 包与实现提交 | 原包版本 / 上游 gitHead | 保留的契约 |
| --- | --- | --- |
| luna-tab · `ce82ebc` | 0.4.3 · `e799d80ac3391fa7f8e667c801cb69ec19ce7c92` | 插入、选择、取消、关闭和邻项选择，最后一项保护，横向滚动、滑块和高度。React 提供默认容器、LunaTabItem、创建与选择/关闭回调。关闭图标由两条 CSS 线绘制。 |
| luna-command-palette · `86938fa` | 0.3.1 · `5ba6ad66de8e652201687156358cd30497dd445e` | 显隐与焦点、模糊搜索、上下循环、Enter、Esc、外部点击、命令快捷键、命令替换与销毁。React 保持 visible/onClose 受控关闭。 |
| luna-setting · `ab161dc` | 2.0.2 · `9d54d02868e4ecc996bf13b1dd54a35da6c86abe` | 九类设置项、程序化与用户输入值更新、范围进度、选择/禁用、分隔线合并、过滤、移除和清空。用户改值发出键、新值和旧值，程序化 setValue 静默更新。Markdown 和描述使用 micromark 的默认安全解析，appendHtml 仍是显式 HTML 入口。React 公开相应九种子组件。 |

包名、版本、物理 CommonJS main、ESM module、`exports["."]`、`/react`、两个 CSS 别名与 `/package.json` 均保留。实际包名的默认 JS 导出使用 ESM 路径。直接加载物理 CJS main 可获得构造器及其 `.default`。Setting 的命名项构造器从 ESM 根入口获取。React 包装通过两个生成格式分别供调用。每包原 LICENSE、upstream-package.json 和 manifest 导入哈希保留历史署名。发行 notices 同时收录 liriliri 原许可和本次代码的 Scrcpy Plus MIT 声明。

## 构建输入

| 生成目标 | 输入及剩余材料 |
| --- | --- |
| 三包的 CJS、ESM 和声明 | 编译包内组件 TS/TSX。独立私有包 `@scrcpy-plus/luna-controls@1.0.0` 提供公共生命周期，保留调用方可见的 Licia `$` 包装、Emitter 事件语义和 detectOs 平台识别。锁版 Licia 为 1.49.0，其中平台识别链已同步主干 #164。命令匹配使用 Licia fuzzySearch 和 keyCode。独立 React 入口仍使用锁版 React 19.3.1。 |
| 设置的 Markdown | 命令式和 React 设置入口均使用锁版 micromark 3.2.0，浏览器包还包含 CommonMark 语法、字符引用、URI 处理等对应依赖。设置 React 入口还可在无 document 的 Node 进程中服务端渲染，只使用四个本地 Licia 模块。DOM 构造器入口使用 68 个，命令面板的两种入口使用 73 个，Tab 两种入口使用 68 个。输入报告按写入输出的字节统计文件。 |
| 生产 renderer | Rollup 只收录三份包 CSS，并应用共享与桌面全局样式。SettingPath 的 TSX 导入了 LunaSettingHtml，当前生产图未收录该文件、这三个包的 JS、私有共享包或 micromark。独立 Electron 消费者夹具使用 Vite 编译实际 SettingPath 和它的 SCSS Module。 |
| 字体与样式 | 原三份锁版 src/share、Sass mixin/theme、Tab 的 icon.css 已从对应包移除。基线 renderer 主 CSS 含 luna-tab-icon，嵌入 WOFF 解码后为 1,072 字节，SHA-256 为 `834f45ad9227a14795a260580f1c0ca2ca394c6c4dbf8fc552607ad23393526e`。三份新 CSS 均无字体资源，渲染器不再输出 Tab 的字体族。同一份 WOFF 仍由独立的 luna-modal-icon 字体声明写入生产 CSS，该来源属于 Modal 批次。应用的公共主题变量、系统字体规则及其他包自己的样式继续参与构建。 |

## 验证与复现

Windows x64，Node 22.21.1、Electron 45.0.0。原包构建后先保存 Electron 夹具，再逐包重建并用相同断言复测。在中文、英文和明暗主题的四个组合中验证三个包的命令式与 React 交互。实测普通标题栏偏移为 0，自绘标题栏为 31px，模拟 macOS 样式类为 28px。命令输入框在浅色为白色，深色为 rgb(20,20,20)。独立窗口覆盖真实 SettingPath 的浏览按钮语言、路径接受与取消，文件对话框 IPC 使用夹具返回值。

```sh
npm ci
npm run build:renderer
node script/check-luna-styles.mjs candidate
node script/check-luna-style-inputs.mjs
node --test test/luna-styles-migration.test.cjs test/vendor.test.cjs test/debug-workspaces.test.cjs test/settings-page.test.cjs test/i18n.test.cjs test/i18n-check.test.cjs
npm run check:i18n
```

输入检查把生产模块、各物理或公开 JS 入口所含文件及 CSS 哈希写入 `.superpowers/style-inputs/inputs.json`。运行窗口探针可用第二个参数的不同标识隔离输出，`--prepare` 保存夹具，`--replay` 重放已保存的构建。定向测试同时验证 npm 文件链接、实例释放、同名 CSS 入口、ESM 命名导出、CJS 构造及 React 包装。已在本机用项目 `check-plus-ui.mjs` 运行真实生产主进程、preload 与 React 主窗，使用模拟设备 IPC，两种语言、两种主题、跨窗口语言切换及导航通过，得到 36 张截图。

```sh
npx --no-install vite build --config vite.main.ts
npx --no-install vite build --config vite.preload.ts
node script/check-plus-ui.mjs .superpowers/plus-ui
```

本批未制作 Windows/macOS 安装包，macOS 原生窗口和实体文件选择器未验证。设备连接、发行制品和其他 Luna 包沿用各自的验收记录。

## 独立审查与集成复验

独立审查基于 PR head `1d1ee52`，分别执行冻结原包和候选，复现了四项差异。已在 `10c8f37` 恢复标签关闭与命令面板正文的点击传播边界、设置按钮两种重载的回调上下文和 origEvent、设置 React 入口的无 DOM 服务端渲染，以及来自另一窗口的 RegExp 过滤。回归断言分别进入 Electron 夹具和应用测试。原包与修复版在四组 Electron 交互中均通过对应的传播、按钮和主题断言，修复版包入口/SSR/跨窗口用例 5/5 通过。lint 与中英文词条检查通过。

同步主干时检查了 #163 的通知包与 #164 的 Licia 平台实现，随后保留 #162 与 #153 新增的 notices。根锁文件对通知包的结果沿用主干。应用 CSS 的旧 WOFF 字节复核按字体族匹配，最终输入报告仅在 Modal 条目下查到相同 SHA。

## 回退

整批可回退对应的 PR 合并提交，再运行 `npm ci` 和 `npm run build:renderer`。单包回退时恢复基线的该包目录（包括共享源与图标开关），更新该包在根锁文件中的依赖并重建。其余两个包仍依赖私有共享包。保留相同的 CSS 别名与选择器，独立的应用覆盖样式可服务原包和候选。此批没有设置数据格式变更。

### macOS 系统目录选择（2026-12-02）

在 `79219adf` 基线上重建本地包后运行 `node script/check-luna-styles.mjs native-picker --macos-native-picker`。原有四组语言和主题覆盖组件交互。新增的英文浅色场景挂载同一个生产 SettingPath，通过测试桥把组件的 `openDirectory` 请求转交给 Electron 的系统目录选择器。

探针在测试进程内打开带唯一标题的 NSOpenPanel。系统辅助功能依次按下取消和选取按钮。取消返回空路径数组并保留原字段值；选取返回临时目录 `Luna 验收` 的完整路径并回填表单。复验需要 Swift 和已授权辅助功能的 macOS 图形会话。此次验证使用系统合成输入，生产 preload / IPC 和实体键鼠操作不在这项探针的路径内。

2026-12-03 从归档恢复同一探针，在 `002cf6da` 基线上重新构建并通过原生取消与选取，随后三次重放均通过。默认交互模式的四组语言、主题及五项定向单测也通过。
