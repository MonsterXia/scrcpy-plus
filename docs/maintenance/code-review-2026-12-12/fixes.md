# PR #332 修复与验收记录

[审查总表](README.md)记录 `40db0801` 的发现。[PR #332](https://github.com/MonsterXia/scrcpy-plus/pull/332) 合入后，以 `2935de16` 为起点，主会话与三个子代理分别处理主进程与交付、桌面、设备和依赖库。另开四个独立对话复核签名包、三个设备操作 P1、增量打包范围和应用页拖放。下表列出 32 项代码修复及对应回归。除 Rust 专项外，表中的测试名均省略 `test/` 和 `.test.cjs`。

## 优先级 P1

| 编号 | 处理与核验 | 回归测试 |
| --- | --- | --- |
| CORE-01 | 构建与运行时共用 iOS 助手清单校验。往返检查文件、空目录、相对链接及必需成员。错误目标、越界链接和 WDA 内容变化均拒绝。安装态延续原有策略，普通文件逐项核对清单结构与类型，只为 WDA 重算摘要，允许原生文件签名改变内容。 | `ios-build-cache`、[真实产物探针](probes.cjs) |
| DEV-01 | HAP 暂存前固定目标连接、HDC 服务代次和端点。跟踪握手成功后才允许枚举，最多等待 5 秒，失败或超时撤销旧路由。首次写入前复查。同键换机、端点切换和同端口重连均阻止旧请求。派发后断开时保留结果未知状态。 | `automation-tools`、`targets` |
| DEV-02 | Android 重命名结果不明时，即使关闭 ADB 也失败，仍登记恢复路径并单独记录清理失败。重载后仍能查到路径。 | `device-files-ipc` |
| UI-01 | 拖放、投屏和文件选择均按批固定 Android 用户。应用页窗口拖放沿用清单用户，空清单也可取得用户，尚未取得用户时不派发。切换用户后停止剩余安装，保留逐项结果。目标键与用户固定，同键物理设备身份仍需现场核对。 | `hap-drop`、`application-refresh`、`plus-devices`、`plus-native-window` |

独立复核还覆盖了两种时序。HDC 首次跟踪握手中断时，原复现对同端口替代服务发出 1 次安装，修复后为 0 次。应用页仍显示用户 12 的清单时切换到用户 24，原窗口拖放向 24 派发 2 次，修复后选择文件和拖放均为 0 次。两项均使用测试设备替身。

## 主进程与更新

| 编号 | 处理与核验 | 回归测试 |
| --- | --- | --- |
| CORE-02 | 让撤销信号跟随原租约直至设备派发。排队、等待帧尺寸、等待连接时释放或重取租约，旧输入都不再送达。首次写入前撤销不锁定整个会话。已经按下的触点仍须清理，无法确认写入结果时拒绝后续输入。 | `automation-controller`、`automation-adapters`、`plus-devices` |
| CORE-03 | 保存成功才发布配置。首次绑定失败不进入托管列表。旧绑定重装前持久化待核对标记。授权前失败或取消时，仅回滚本次新增标记。安装成功而保存失败时暂停自动续期，重试先检查现有安装。 | `ios-provisioning`、`ios-setup-lifecycle`，见[签名迁移说明](../ios-signing-migration.md) |
| CORE-04 | 接受更新检查时固定 Beta 偏好。等待旧下载、读取灰度 ID 和请求期间双向切换均只影响下一次检查。 | `update-check`、`release-provider` |

## 设备与原生助手

| 编号 | 处理与核验 | 回归测试 |
| --- | --- | --- |
| DEV-03 | ReplayKit 等待首帧期间的旋转同步到视频尺寸和输入坐标，覆盖 90° 和 180°。 | `plus-ios-mirror` |
| DEV-04 | WDA 每次上传使用独立 UUID 目录并写入本机记录。仅清理本次创建且可确认状态的目录。回执丢失时保留记录及暂存，重试另建目录。 | Rust `native/ios-sign/tests/staging.rs`、`ios-helper-recovery` |
| DEV-05 | 端口操作共用完整回执解析，移除时比对端点顺序。清单要求合法行或明确的 `[Empty]`，WebView 同样拒绝静默断流。 | `automation-ports`、`hdckit-ports`、`hdc-webview-route` |
| DEV-06 | 应用清单区分成功空结果、失败、无输出和退出码截断。 | `hdc-bundle-list`、`automation-tools` |
| DEV-07 | 分开记录 Android 各发现来源的结果。部分失败时报告异常，只在能确认设备离线时停止相应镜像。 | `plus-devices` |
| DEV-08 | 手动刷新与 HDC 跟踪按请求发出顺序判断新旧。迟到的旧清单无法覆盖重连后的路由。 | `targets`、`target-refresh-order` |

## 桌面与投屏

| 编号 | 处理与核验 | 回归测试 |
| --- | --- | --- |
| UI-02 | 鸿蒙重新启动后等待本轮首帧实际绘制才放行触控。 | `screencast`、`screencast-lifecycle` |
| UI-03 | 解码恢复后先报告启动中，新画面就绪再恢复自动化。迟到的重置或帧不能覆盖后端断线、清理失败等状态。 | `plus-native-renderer`、`automation-controller` |
| UI-04 | 鸿蒙仅接受发起手势的指针移动、抬起或取消，第二指不接管。 | `screencast` |
| UI-05 | 原生投屏页首次加载失败时释放窗口和注册状态，再次打开可重建。 | `plus-native-window` |
| UI-06 | iOS 与鸿蒙画面上的 Tab 发送给设备，Shift+Tab 返回本机工具栏。 | `plus-native-renderer`、`screencast-input` |
| UI-07 | 独立更新窗口接收语言变更，标题、正文和操作按钮随之刷新。 | `update-view`、`update-window`、`i18n` |
| UI-08 | 最后一次自动重试也等待首帧期限，成功绘制时撤销超时。 | `screencast-lifecycle` |
| UI-09 | iOS 文件页发现所选应用已移除时清除失效目标，当前展示与刷新均回到媒体目录。 | `ios-device-files` |

另修复了主窗口首次读取偏好失败后的初始化和刷新问题，见 `target-refresh-order`。交互说明已同步至[集成文档](../../scrcpy-plus/integration.md)。

## 本地依赖

| 编号 | 处理与核验 | 回归测试 |
| --- | --- | --- |
| LIB-01 | ADB 慢读端可读完关闭前接收的数据，关闭回包被堵住时其他通道仍能接收数据和断流事件。 | `tango-delivery` |
| LIB-02 | 发起 OPEN 时先登记通道，允许 OKAY、WRTE 和 CLSE 早于本地写入完成。写失败则回收本通道。 | `tango-delivery` |
| LIB-03 | 断连或取消使分片间及正在等待的 ACK 及时结束。 | `tango-delivery` |
| LIB-04 | 进程面板失活时同时清空表格高亮和操作目标，再选同一行可恢复操作。 | `debug-workspaces`、`script/check-luna-grid.mjs` |
| LIB-05 | 提前结束 LIST 或 LIS2 时先读完本次响应。断流时废弃通道。 | `tango-delivery` |
| LIB-06 | 编译缓存校验包装后的源码、选项和运行时版本，覆盖同路径等长修改。 | `licia-platform-rewrite` |
| LIB-07 | 加权轮询按整数单位计算，支持最多六位小数。无法精确换算或超过安全整数范围时拒绝更新，保留原轮转状态。 | `licia-structures-rewrite` |
| LIB-08 | 按各订阅的过滤条件分别计算增删和状态变化，断流后先解除旧订阅再通知回调，重连不会带入旧观察器。 | `tango-delivery` |
| LIB-09 | 旧版 ADB 同时覆盖首次清单已缺失、后续移除、出错和取消，每次等待只结束一次。 | `tango-delivery` |

## 构建与二进制

| 编号 | 处理与核验 | 回归测试 |
| --- | --- | --- |
| BUILD-01 | 每次重新创建 Android 暂存目录，只复制通过校验的 `scrcpy-server`、`SOURCE.json` 和 `LICENSE`。封装前与安装检查均核对成员和内容。 | `build`、`release-pack` |
| BUILD-02 | 保留来源 ZIP，在 Windows 重建步骤对 WinUSB 根集线器配置指针表使用零初始化。用实际编译输入提取分配与释放代码，在本机 C 测试中注入首、次分配失败及成功析构。 | `host-libusb`、[来源与摘要](../harmony-host-provenance.md) |

使用 LLVM-MinGW 20250114 UCRT 先复现旧 DLL，再连续两次生成相同的新 DLL，SHA-256 为 `08ffa236129f7d2812f4967595cb292f46d742c3833c34a14ec7c5b18ae07137`。对比导出符号和依赖模块，90 个 `libusb_*` 导出均保留。[Windows 托管机复验](https://github.com/MonsterXia/scrcpy-plus/actions/runs/48925597495)确认 HDC 能加载新 DLL 并枚举空清单，物理 USB 设备仍待验收。

### 增量打包复核

第一次本地临时签名后，Android 目录检查通过，但 `check-luna-package.mjs` 在 ASAR 的 `display/renderer` 中检出历史测试字体。包内还包含旧诊断目录和独立 CLI 归档。该临时包已清理，未发布。保留了原始 `dist` 下的本机文件以复测。

electron-builder 将平台级的纯排除列表当作新的匹配器，隐式加入 `**/*`。已将平台 USB 规则放入桌面入口共用的顶层 `files`。`release-pack` 用实际配置合并及匹配器验证 Windows 与 macOS，两项在修复前均引入旧 CSS，修复后均排除无关文件。安装验收同时检查 ASAR 根目录。Linux 维持原有配置。

## 验证环境与范围

2026-12-12 在 macOS arm64、Node.js 22.22.3、npm 10.9.8 下验证。以下为修复工作区的结果。基线运行数据保留在[原始验证记录](validation.md)。

- `npm run lint`（含翻译、可见文案和占位符）、`npm run check:types` 和 `git diff --check` 通过。
- `LICIA_TEST_CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" npm test` 补修后共 2,811 项应用用例，2,807 项通过，4 项 Windows HDC 专用测试跳过，失败和取消均为 0。Licia 正常与兼容两种模式各 606 项通过、4 项外部夹具待定。
- Python 通过 `build/ios-provisioning/venv/bin/python -B -m unittest discover -s native/ios-device` 运行，70 项通过。Rust 通过 `cargo test --manifest-path native/ios-sign/Cargo.toml --locked --offline -j 2` 运行，10 项通过。
- Chrome 无头模式用模拟 IPC 和设备验证中英切换、深浅主题、更新窗口的标题和焦点、iOS 目录失效后的回退、iOS 和鸿蒙 Tab 与 Shift+Tab。包含 310×340 和 320×400 窄窗口。鸿蒙键盘导航使用独立挂载的工具栏控件。
- `python3 -B docs/maintenance/code-review-2026-12-12/verify.py` 对固定基线的 3,971 个 Git 文件与 704 个归档成员核对摘要通过。
- `node docs/maintenance/code-review-2026-12-12/probes.cjs dist/resources/ios-provisioning` 检查 7,294 项资源，含 18 个相对链接。构建、开发、安装三种检查均通过。释放后和重新获取租约后的旧输入各派发 0 次，保存失败未切换团队也未把新设备标为托管，关闭 Beta 发起的检查仍选中稳定版 `1.0.1`。

### PR #333 独立审查与复验

[PR #333](https://github.com/MonsterXia/scrcpy-plus/pull/333) 的首轮审查基于 `72389f88`。三名未参与实现的审查者分工检查运行时、桌面和构建依赖。运行时审查复现两项需要补修的问题。

- **CORE-02**　共享会话中，A 等待鸿蒙触控连接时释放租约，实际写入 0 次却让 B 和 GUI 都无法继续操作。鸿蒙触控、键盘、文本及 Android 后端在首次写入前回报派发状态。新增控制器与实际适配器的组合测试，确认撤销未派发动作后其他所有者仍可输入，派发后未确认时仍抬起触点并隔离队列。
- **CORE-03**　签名助手已启动但还未取得安装许可，设备忙或签名失败会导致后续自动续期被跳过。现以助手写出安装许可为界。回归覆盖等待期后重新续期、授权前后取消、授权后丢失回执和保留历史待核对标记。

补修提交 `eefe3638` 新增 11 项回归，原运行时审查者重放两项复现，确认阻塞均已解除。

首版的 [Linux CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/48925025075) 与 [Windows HDC 测试](https://github.com/MonsterXia/scrcpy-plus/actions/runs/48925025068) 通过。Windows 托管环境实测了 HDC 加载随包 DLL 并枚举空清单，未接入物理 USB 设备。

### 构建与应用包

- 复用未签名 WDA、Android SDK 及本地依赖缓存，运行 `npm run build`。第二轮构建前在 `dist/resources/android` 放入旧文件和空目录，构建后两者均已清除。最后一轮构建包含独立复核后的修改。编译仍提示 Java 8 目标过旧和 Vite 部分分块超过 500 kB。
- 设置独立的 `SCRCPY_PLUS_PACK_OUTPUT`，用 `CSC_IDENTITY_AUTO_DISCOVERY=false npm run pack -- --adhoc-sign --no-publish` 生成 macOS arm64 应用、DMG 和 ZIP。仅使用临时签名。`codesign --verify --deep --strict` 通过。打包工具提示的 `disable-library-validation` 权限已在临时签名中核对。
- `check-luna-package.mjs`、`check-android-usb-package.mjs` 与 `check-host-libusb.mjs` 通过。ASAR 根目录仅有 7 个条目，40 个渲染文件与本次构建一致，未检出旧字体或历史诊断文件。ZIP 内的 ASAR、Android 三个文件、WDA 和清单与应用一致，18 个相对链接的类型和目标、两个助手的执行权限均保留。
- 对最终 `.app` 调用 `probes.cjs`，安装模式可取得助手路径。签名改变了原生文件字节，所以用签名前的开发模式和构建模式复查同一已签名目录时会报摘要不同。实际运行包内 `ios-device` 和 `ios-sign` 并传入空对象，两者都按协议拒绝空请求。未连接手机或发起账号操作。
- `script/smoke-app.mjs` 用临时用户目录启动打包后的 Electron 45.0.0，HDC 使用返回空清单的本地测试服务。主窗口、设备 IPC、设置、许可、资源检查以及正常退出通过。未安装到系统应用目录。
- 修正 `script/check-luna-grid.mjs` 和 `script/check-plus-ui.mjs` 的旧 IPC 夹具。用实际 Electron 窗口和模拟设备验证中英文、明暗主题、进程页切回后重新选择同一行、键盘排序、列表列宽、原生菜单、窗口重开、工作区和 iOS 文件页，两项脚本均通过。
- `npm_config_offline=true npm run check:automation-package` 通过，覆盖 CLI 离线运行、MCP 安装态 44 个工具、服务缺席和依赖封装。

## 仍需现场验收

1. 在 Apple Developer ID 签名并公证的 macOS 包上检查安装、升级、设备助手和签名链。未使用真实 Apple 账号或发行凭证。
2. 在 Windows 本机补跑 4 项 HDC 测试，验证真实 USB 设备枚举、分配失败清理、NSIS 安装与退出重启。
3. 在 Android 和鸿蒙真机验证 USB 断连、同键设备替换、多用户安装、重命名时丢失回执、慢读、首帧触控和多指操作。
4. 在 iOS 真机验证首帧前旋转、WDA 上传和安装中断、残留目录复核、团队切换与重启后续期。对结果未知的安装保留记录，核实设备状态再决定是否清理。
