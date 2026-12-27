# 本地依赖源码

仓库源码的 MIT 适用范围及例外见[授权范围与第三方声明](../NOTICE.md)。本目录内的第三方材料按各自的许可和声明处理。

[仓库结构](../docs/repository-guide.md) · [构建指南](../docs/build-guide.md) · [迁移验证记录](../docs/maintenance/dependency-sources.md)

依赖源码迁移以 [v1.0.3](https://github.com/MonsterXia/scrcpy-harmony/releases/tag/v1.0.3) 为迁移前恢复节点，当时源码版本为 1.0.4-dev.0。迁移已包含在 [v1.0.4](https://github.com/MonsterXia/scrcpy-harmony/releases/tag/v1.0.4) 中，发行验证及未补测范围见 [1.0.4 发行记录](../docs/releases/1.0.4.md)。

## 修改与编译

应用使用项目作用域下的私有包。HDC 协议客户端从 `@scrcpy-plus/hdc-client` 导入，通用工具按需从 `@scrcpy-plus/utilities/trim` 等子路径导入。16 个 UI 组件使用 `@scrcpy-plus/ui-*`，三个组件共享 `@scrcpy-plus/ui-controls`。样式文件和选择器都使用 `ui-` 前缀。日志查看器 `@scrcpy-plus/ui-log-viewer` 以 `processLabel` 表示可搜索的进程列，Logcat 显示 PID，HiLog 优先显示进程名。

[名称映射](../script/lib/local-packages.mjs)把导入清单中的上游名转换为本地包名与目录。构建、源码核验和发行声明共用这份映射。上游包名、原始哈希与许可证仍按导入时的信息记录。

19 个私有包的 `repository.directory` 指向本仓库中的对应目录，`bugs` 指向项目问题跟踪页。核对 18 个引入包的原始元数据时，请查阅各自的 `upstream-package.json`。

| 内容 | 可维护源码 | 生成结果 |
| --- | --- | --- |
| HDC 客户端（[独立重写进度与接口](../docs/maintenance/hdckit-migration.md)） | `packages/hdc-client/src/**/*.ts` | `packages/hdc-client/dist/` |
| UI 组件和 React 包装 | `packages/ui-*/src/`，Tab、Setting、Command Palette 共用 `ui-controls/` | 对应包的 `cjs/`、`esm/` 与声明文件 |
| UI 组件样式 | 对应包的 `src/<组件>/style.scss` | 包根目录 `ui-*.css` |
| 通用工具 | `packages/utilities/src/*.ts` 独立模块，配套 `test/` | 包根目录 JS、声明及 Node/browser 入口索引 |
| 共享 Electron 和图标源 | 仓库 `src/share`、`src/renderer/icon` | 随应用构建；不再是 Git 子模块 |

直接编辑这些源码并提交到本仓库即可，不要改 `node_modules` 或被忽略的生成文件。

16 个 UI 包的独立实现均已合入。逐批 PR、生产调用、旧字体核对、工具库调用及剩余安装包验收见[组件清单](../docs/maintenance/luna-migration.md)。

`@scrcpy-plus/ui-image-viewer` 的图片过渡仅覆盖尺寸、位置和旋转属性，避免 `transition: all` 延迟继承的 `visibility`、在工作台切页后残留。复现脚本与边界见[截图切页验证](../docs/maintenance/screenshot-navigation.md)。

```text
npm ci
npm run build:vendor
npm test
npm run build
npm run pack -- --no-publish
```

`npm ci` 通过 `postinstall` 编译本地包。使用 `--ignore-scripts` 安装后，请手动运行 `npm run build:vendor`。`build:main`、`build:preload`、`build:renderer`、`test` 和 `dev` 在启动前都会编译本地包。

`npm run dev` 监听 HDC 客户端、工具库和 UI 组件的源码与样式。重新编译成功后，等待 Vite 刷新依赖缓存，再加载窗口。渲染进程未开启热更新，需要手动刷新。主进程或预加载代码改动后需重启 Electron。并行运行构建、测试和开发服务时，请使用独立检出目录，避免相互覆盖生成文件。

工具库的 456 个模块全部使用 `src/<模块>.ts`，编译时生成单模块入口和环境索引。`npm run test:utilities -- cloneDeep` 可重建并运行单模块测试，`--fallback cloneDeep` 在隔离目录测试兼容实现。`npm test` 运行应用回归及两种模式的全部可用 Node 测试。完整流程和 4 项外部夹具排除见 [工具库维护说明](packages/utilities/MAINTENANCE.md)。

TypeScript 编译使用 `noCheck` 生成模块与声明。UI 组件保留 CJS/ESM、React 和 CSS 入口，按组件维护生命周期、兼容适配和类型测试。原始快照和发布版本可从 manifest 与各包的 `upstream-package.json` 追溯。

## 数据表格 本地适配

`@scrcpy-plus/ui-data-grid` 的可选 `rowHeight` 同时驱动单元格 CSS、高度/总空间与虚拟滚动偏移，默认仍为 20px。只接受 16–80 的有限数值并取整；无效输入恢复 20px。React 包装支持创建与后续属性更新。主工作区显式采用应用列表 32px、进程/WebView/端口列表 28px，独立进程工具窗口采用 28px；其他使用者保持原默认，不得仅用 CSS 拉高虚拟行。表头继续使用引擎测量值。`columns` 选项更新会按 id 同步 title，供运行时语言切换使用，无需重建网格、数据行或选择。回归见 `test/data-grid-height.test.cjs`，包含真实引擎的非默认高度滚动、动态切换与默认兼容性；`npm run build:vendor` 重建生成入口与样式。

表格和 React 入口都接受 `rowAccessibility(row)`，返回 `{ label, dataset? }`。表格在渲染行时更新 `aria-label` 和 `data-*` 属性。只有可选行能通过 Tab 和方向键获得焦点。方向键按当前排序跨虚拟窗口移动，`selectOnNavigate` 让选择跟随焦点。Enter 和空格默认点击当前行，应用列表用 `onRowActivate(row, element)` 打开详情并记住返回位置。刷新或排序后，`uniqueId` 对应的行仍存在时保留焦点。图标视图独立处理键盘操作。

列的 `format(value)` 返回纯文本，排序比较器继续接收原始数值。独立进程工具用字节数排序、按易读单位显示内存。行为和声明测试见 `test/ui-grid-candidate.test.cjs`，桌面进程表回归见 `test/shared-process-graph.test.cjs`。

进程页在失活、读取失败或目标身份失效时调用 `clearSelection()`，使复用行的高亮和 React 保存的选择同步。恢复后可直接重新选择同一进程。回归见 `test/debug-workspaces.test.cjs`。

## Tango 与工具库 本地适配

Tango ADB 的 [modInverse](tango/adb/src/daemon/mod-inverse.ts) 是 Scrcpy Plus 自有 MIT 实现。[crypto.ts](tango/adb/src/daemon/crypto.ts) 保留原导出和公钥写入逻辑。函数接收安全整数，模数至少为 2，参数无效或逆元不存在时返回 `NaN`。ADB 使用模数 `2 ** 32`。更新 Tango 时保留此替换，重建后用 `node --test test/tango-mod-inverse.test.cjs test/desktop-vite.test.cjs` 核对公钥编码及实际主进程输入。

Tango 的来源版本见 [SOURCE.json](tango/SOURCE.json)。修改 `tango/*/src/` 后运行 `npm run build:tango`，导出契约变更需同步跟踪的 `esm/*.d.ts` 声明。直连 ADB 在收到 OKAY 时登记通道，同时等待本地 OPEN 写入完成。远端关闭保留已接收的排队数据，本地关闭或取消会唤醒等待者。分片写入在等待额度前后检查取消和关闭状态。SYNC 的 LIST、LIS2 提前退出时先读完本次响应，无法恢复协议边界时关闭通道。共享 ADB 按订阅状态计算可见设备变化，旧版服务的断开等待检查初始清单并响应取消。回归见 `test/tango-delivery.test.cjs`。

工具库的 `cacheRequire` 为每份编译缓存附加包装源码、编译选项、Node 版本和 V8 缓存版本的 SHA-256 摘要。可选的源文本缓存 `code` 保持独立。加权轮询器 `Wrr` 使用非负安全整数，存在小数权重时统一按百万分之一换算，不能精确换算或换算后超出安全整数范围的更新会抛出 `RangeError` 并保留原轮转状态。回归见 `test/utilities-platform-rewrite.test.cjs` 和 `test/utilities-structures-rewrite.test.cjs`。

## 来源、许可证与更新

本地 `packages/hdc-client/src/hdc/UiDriver.ts` 已修复 TCP 粘包消费及控制请求生命周期：RPC 默认 10 秒、捕获停止回复 3 秒、TCP 连接 3 秒截止，断开/超时结束全部等待并丢弃旧连接；采用递增请求 ID，禁止因未知回复自动重发输入。测试入口为 `test/uitest-stream.test.cjs`、`test/uitest-connection.test.cjs`，动机和真机边界见[首帧恢复记录](../docs/maintenance/screencast-first-frame-recovery.md)。SDK检查兼容旧`UITEST_AGENT_LIBRARY@v1.1.0`及新`@v0.0.0#1.2.5`标记，后者使用`#`后的实际版本；按主/次版本匹配协议族，当前1.1 TCP客户端不因1.2 Unix agent数字更大而直接复用。同族较新补丁保留，畸形/重复标记拒绝，升级仍经过现有控制进程保护。这些是本地适配，不修改原始导入 manifest 哈希。 若有活动 UITest daemon 且协议族不同，拒绝自动恢复/替换并提示关闭其他调试工具；无 daemon 时才切换异族代理。

`manifest.json` 记录 18 个包的版本、npm integrity、发布 gitHead、源码归档及导入文件的 SHA-256。Licia 的 `publishedFiles` 记录原 npm 产物哈希，`upstream/` 留存原生成规则供对照。本地构建输入和分批替换路径见[平台工具迁移记录](../docs/maintenance/licia-platform-migration.md)。HDC 客户端与 UI 组件从对应 TS/样式编译。`upstream-package.json` 是历史发布元数据，包内 `package.json` 定义实际构建使用的私有包入口。

[hdckit 客户端](packages/hdc-client/LICENSE)、Licia、Luna 的 MIT 原文和作者信息保留在各包 LICENSE。两份共享源码的原始快照没有独立 LICENSE 文件，来源见 manifest。桌面候选版的自有部分采用 MIT，随包保留 Echo 历史署名和 AGPL-3.0 正文。应用发布元数据 author 为 MonsterXia，不覆盖第三方作者。完整构建将 LICENSE 和汇总 THIRD_PARTY_NOTICES.txt 放入发行包。

适配时记录修改动机和测试，更新本仓提交；manifest 的 importedFiles 代表首次导入原件，不要把本地修改冒充原始上游。升级上游时单独提交版本/来源变化、原件哈希和本地补丁差异，运行整个回归和三平台构建，禁止用上游最新分支覆盖当前源码。生成目录不提交，干净 npm ci 必须能够重建。

## 源码与补充署名

[源码核查记录](../docs/maintenance/evidence/vendor-sources.md)列出本地包、签名器、设备端源码以及[三份独立补丁](../docs/maintenance/evidence/source-patches.md)的版本、许可和核验方式。运行 `node docs/maintenance/evidence/check-vendor-sources.mjs` 可对照当前安装目录与仓内声明。

- [桌面依赖](../docs/maintenance/desktop-notices.md#许可原文和待核事项)保留 mz、Microsoft、async-limiter、dd-plist 等补充署名和来源。
- Licia 的历史来源另见 [Lodash](desktop-notices/licia-lodash.txt)、[工具函数](desktop-notices/licia-utilities.txt)和[浏览器及小程序模块](desktop-notices/licia-browser.txt)。桌面构建按实际使用的模块选择补充声明。
- [Electron 补丁声明](electron-runtime/patch-notices.txt)随运行库材料保留。[Nsis7z 补丁](nsis/nsis7z-local-rebuild.patch)带逐文件说明，[WDA 补丁](ios-wda/session-ownership.patch)保留[上游许可](ios-wda/LICENSE)和[补充署名](ios-wda/source-attributions.txt)。

## 鸿蒙原生材料

| 范围 | 仓内材料与许可 |
| --- | --- |
| 主机 libusb 1.0.26 | Windows x64 和 macOS arm64、x64 的三份重建库及其源码保留 [LGPL-2.1-or-later](harmony-host/libusb-COPYING) 和[原作者署名](harmony-host/libusb-AUTHORS)。[源码 ZIP](harmony-host/libusb/libusb-source.zip)、[构建脚本及 Windows 补丁](harmony-host/libusb/rebuild-libusb.py)、[替换说明](harmony-host/libusb/libusb-README.md)和[摘要](harmony-host/libusb/manifest.json)一起保留。 |
| HDC 与 SDK 原配库 | [SDK 声明](harmony-host/sdk-notices.txt)分别列出 HDC 的 Apache-2.0 和原配 libusb 1.0.28 的 LGPL 2.1。另附 [OpenHarmony 7.0 对照署名](harmony-host/hdc-sdk-reference-notices.txt)、[共用历史原文](harmony-host/hdc-reference-notices.txt)及 [Windows 线程库声明](harmony-host/hdc-winpthreads-reference.txt)。SDK 二进制在[准备资源](../script/resources.mjs)时取得。 |
| Hypium 与 HOScrcpy | 仓内保存[设备资源来源](native-video/README.md)、[发行包许可](native-video/xdevice-devicetest-LICENSE)、[项目许可](native-video/LICENSE)、[cJSON 署名](harmony-host/hypium-cjson-LICENSE)、[musl 版权原文](native-video/hoscrcpy-musl-COPYRIGHT)和[内嵌组件对照声明](native-video/embedded-reference-notices.txt)。代理和六个视频库按清单取得，随包和设备部署范围见[鸿蒙核查记录](../docs/maintenance/harmony-native-audit.md#项目方确认)。 |

## 外部依赖边界

本地包与两个旧 Git 子模块的源码已随仓库提供。Electron、React、Vite、TypeScript、Sass、PostCSS、execa 和 micromark 等依赖仍按锁文件安装。HDC 可执行文件、uitestkit 资源和桌面打包工具也需另行准备。界面图标和主题均由仓内 Node 脚本生成。`npm run gen:theme` 调用[主题生成器](../script/generate-theme.mjs)，将 `src/common/theme.json` 转换为 `src/common/theme.ts` 和 `src/renderer/theme.scss`。

恢复旧版本请用独立目录检出 v1.0.3 并初始化其子模块；或者直接安装该 Release 的已校验安装包。不要强制重置有未保存修改的迁移目录。

控制初始化另已去除固定 2 秒等待：仅在自己新启动 daemon 后，以 3 秒预算尝试初始 Driver.create 握手；普通 RPC 不自动重发。应用层先用只读查询复用健康控制服务，仅初始失败时重建一次。动机及真机结果见[启动耗时记录](../docs/maintenance/screencast-start-latency.md)。

生产 CaptureUiDriver 始终关闭 `allowDaemonRestart`。已有 daemon 的 SDK 更新抛出明确错误码，由应用前台通过 PID/starttime、其他客户端与原生流检查后恢复。后台不停止控制 daemon。SDK 检查须有已完成或文件缺失标记，直接读取的 grep 只有成功或确认无匹配才输出完成标记，空输出和读取错误不触发上传/删除。传输错误含安全的 API 名称，不含输入参数。测试见 uitest-connection、control-recovery 和 capture-sessions，动机及实机边界见[控制超时修复](../docs/maintenance/screencast-control-timeout.md)。

受保护的 `clearStoppedCapture` 用于已确认旧控制进程退出或 JPEG 停止成功后的清理。USB 断开导致旧控制连接丢失时，同设备的下一次投屏可用新连接确认停止。须核对 HDC 服务、daemon 的 PID 和启动时间、IPv4/IPv6 连接清单，以及检查期间 `controlConnectionIdentity` 未变化。存在其他已建立的控制连接或停止未获确认时保留清理义务。见 [JPEG 拔插回归测试](../test/echo-uitest-bootstrap.test.cjs)。

共享主进程 IPC 的 relaunch 本地适配为 app.relaunch + app.quit，允许应用等待投屏预热/活动会话清理；原 app.exit 绕过生命周期。对应窗口退出语义和验证见[后台准备记录](../docs/maintenance/screencast-preparation.md)。原始导入 manifest 哈希仍只描述导入版本。

共享更新器的本地适配包含手动检查合并、即时进度/结果窗口、初始化前取消和迟到结果抑制。共享协调器调用项目 update 窗口，使用受限 IPC；旧原生结果弹窗已替换。项目 ReleaseProvider 按持久化的 Beta Update 选项选择正式或所有发布版本，API 限流时严格解析公开发布页，始终不降级、不自动下载/安装。依赖 semver、builder-util-runtime、parse5 作为直接构建依赖锁定；仅在用户确认后打开精确 tag 下载页。测试与验证见[Beta 更新与交互](../docs/maintenance/beta-update-ui.md)；前序原生提示修复保留为[历史记录](../docs/maintenance/update-check-recovery.md)。
