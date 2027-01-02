# 架构与代码导航

本文路径均相对仓库根目录。范围：应用结构、IPC、功能路由、状态、投屏、UI 约定。构建与测试见 [开发与验证](development.md)。

## 项目身份与目录

Scrcpy Plus 的包名为 `scrcpy-plus`，应用 ID 为 `io.scrcpyplus.desktop`，产品名与发布仓库以 `package.json` 为准。仓库、反馈和发行入口位于 [MonsterXia/scrcpy-plus](https://github.com/MonsterXia/scrcpy-plus)。Plus 使用独立的配置目录。旧版 Scrcpy Harmony 的项目沿革与安装迁移见[更名记录](../../../../docs/maintenance/scrcpy-plus-rename.md)。

共享模块在 ready 时注册更新错误监听。`src/main/index.ts` 调用 `src/main/lib/updater.ts`，由应用的 `ReleaseProvider` 配置更新源、发布通道及下载策略。菜单的 **Beta Update** 默认关闭，使用 settings.json 的 `betaUpdate` 布尔值持久化；关闭只选正式版，开启将所有正式版与预发布版按 SemVer 取最高版本，检查中改选项仅影响下一次检查。降级、后台自动下载、退出时自动安装和 Windows Web 安装器均已禁用。本地构建也可显式检查更新。

`ReleaseProvider.ts` 完整分页读取 GitHub Releases。API 403/429 时改读公开 Release 页，`releasePage.ts` 解析发布卡片标题与标记，并用当前 GitHub 页面内嵌的目录核对仓库、页码、筛选状态和卡片完整性。恰好 10 条且没有分页控件时继续请求下一页，核对空列表后确认结束。未知、截断或达到上限仍无法确认完整的清单会报错。请求共用 30 秒网络取消预算，API 最多 10 页各 100 条，网页最多 10 页。选中 tag 后读取 Windows `latest.yml`、macOS arm64 `latest-mac.yml`、macOS x64 `latest-x64-mac.yml`，核对元数据版本与 tag 一致。名称与 `script/pack.mjs` 对齐。

共享更新协调器在网络前打开 `src/main/window/update.ts` 的独立窗口，合并重复检查。检查和下载均可取消，立即关闭窗口并等待旧操作排空后再发新请求。系统或灰度条件会单独影响检查结果。安装版只有在选中 Release 的元数据列出当前平台、版本和架构对应的 NSIS EXE 或 macOS ZIP，以及尺寸和 SHA-512 时，才可在窗内下载。下载失败可重试，下载完成后需点击「重启并安装」。

安装包下载由 `src/main/lib/updateDownload.ts` 在本次 `downloadUpdate` 期间接管所选文件的传输。使用更新器的 Electron 会话，确认 HTTP 206 和 Content-Range 后，以最多四路并发从队列领取分段（通常每段 4 MiB）。首个请求收到 200 时改为单路整包下载。每段连续 15 秒没有数据就中止请求，暂时性错误最多重试三次，重试时将剩余请求缩小至最多 512 KiB。更新器失败时会清空 `pending/`，分段单独保存在同级 `segments-v1/`，按 URL、大小、SHA-512 和分段大小隔离。取消、断网或重启后按每个文件的长度续传。切换包会清理旧缓存，按顺序合并并核对总大小与 SHA-512 后清理分段，摘要不符时也丢弃分段。平台签名检查、完整包缓存与安装流程仍由原有更新器负责。

Windows 退出前按 NSIS 的应用 GUID 查询本机安装登记，核对当前程序目录以区分全机安装与当前用户安装。在 `will-quit` 确认现有退出清理已完成，复核缓存文件的 SHA-512 并等待 NSIS 进程启动。全机安装经 `elevate.exe` 启动，等到助手返回 ShellExecuteEx 的结果才确认已启动。macOS 通过 electron-updater 调用原生安装，`src/main/lib/updateQuit.ts` 放行通常会被工作区或自动化保留的窗口。在原生安装关闭窗口期间，由 Squirrel 发起退出。交接报错时重新显示独立更新窗口，关闭提示后退出并重新启动旧版本以恢复工作区。发布页入口始终使用所选 tag。

`getUpdateState`、`updateAction` 仅接受更新窗口的 main frame，状态通过 `updateState` 发送，renderer 用 `main.on` 的返回值退订。macOS 更新窗口通过发起窗口的事件同步显隐、前置和关闭，保留独立拖动。更新窗口恢复最小化的父窗口并跟随置顶。下载期间每 500 毫秒发送一次进度。`UpdateState.download` 提供已下载字节、总字节、实时字节速率和下载、等待、重试、校验状态。已缓存的字节不计入速度，百分比不变时仍刷新数据，无需调整窗口边界。

独立更新窗口接收共享主题通知。preload 依据 `getTheme` 更新标题栏和正文的主题类，更新页的背景、按钮、图标和进度轨道沿用同一主题。

| 路径 | 职责 |
| --- | --- |
| `src/automation/` | 桌面、CLI 和 MCP 共用的 Node 客户端、手机控制和脚本执行 |
| `src/main/` | Electron 主进程：启动、窗口、设备操作、持久化 |
| `src/preload/` | `contextBridge`、类型化 IPC 调用封装 |
| `src/renderer/main/` | 主窗口的设备管理面板 |
| `src/renderer/screencast/` | 独立投屏窗口、Canvas 和输入控制 |
| `src/renderer/lib/` | 跨业务窗口辅助方法，如 HAP 安装、store 序列化 |
| `src/common/` | 应用类型、国际化和主题 |
| `src/share/` | 共享窗口、IPC、公共页面及组件。历史 electron-share 快照及已迁移模块按 MIT Runbook 逐项记录 |
| `src/renderer/icon/` | 自有 SVG 图标与组件许可，按文件名生成 CSS 掩模 |
| `vendor/packages/` | 本地维护的 HDC 客户端、工具库和 UI 组件 源码；npm file 依赖，编译入口 `script/build-vendor.mjs` |
| `script/` | 本地依赖生成、上游测试适配、资源下载、发行构建与验收 |
| `build/` | 已跟踪的应用图标资源；不是可随意删除的构建产物 |
| `test/` | Node 应用回归：设备与窗口生命周期、IPC、构建、更新及依赖生成；工具库上游测试另在其包内 |
| `RUNBOOK.md`、`docs/maintenance/` | 分阶段维护、验收与来源索引 |
| `dist/`、`release/`、`resources/` | 被忽略的编译输出、安装包和下载资源 |

## 本地依赖与构建职责

应用从 `@scrcpy-plus/hdc-client`、`@scrcpy-plus/utilities` 的工具子路径和 `@scrcpy-plus/ui-*` 组件导入代码。根 `package.json` 通过 `file:vendor/packages/*` 引用这 18 个包，另从 `file:vendor/ui-controls` 引用共享控件。日志组件使用 `@scrcpy-plus/ui-log-viewer`。`script/lib/local-packages.mjs` 负责将来源清单中的上游名称映射到项目包名和目录。

`src/share` 和 `src/renderer/icon` 是普通跟踪目录。旧子模块初始化仅适用于 v1.0.3 及更早的标签。

- `npm run build:vendor` 先通过 `script/build-vendor.mjs` 编译清单中的 18 个包并写入完成标记，再用 `script/build-tango.mjs` 编译 Tango 协议模块。开发模式的 `--watch` 监听 18 个包的 `src/` 目录。
- `script/lib/vendor-build.mjs`：编译 HDC 客户端和 UI 组件、生成声明、处理样式与图标选择器前缀，并调用工具库生成器。
- `script/lib/utilities-build.mjs`：汇总工具模块子路径、声明和环境索引。456 个 TypeScript 模块由 `utilities-typescript.mjs` 编译。调用盘点见[组件记录](../../../../docs/maintenance/licia-platform-migration.md)。
- `script/lib/vendor-vite.mjs`：本地 CommonJS 支持、工具库浏览器预打包及依赖重编译后的 Vite 重启。
- `script/lib/vendor-notices.mjs`：汇总来源和许可证；`script/build.mjs` 将其与应用 LICENSE 放入发行目录。
- `script/test-utilities.mjs`：原始 Node 用例选择、临时夹具及隔离 fallback 测试。

原始文件、生成产物及命令的对应关系见[仓库结构指南](../../../../docs/repository-guide.md)，二次适配规则见 [vendor README](../../../../vendor/README.md)。原生 HDC/uitestkit 仍由资源脚本下载；内置 HDC 客户端源码不包含原生 HDC 的编译工程。

## 启动和页面

1. `share/main` 先注册 ready 处理并初始化共享语言、主题、IPC 和更新监听；`src/main/index.ts` 的 ready 处理随后覆盖本项目更新源，再初始化共享 terminal、HDC，显示主窗口并初始化菜单。
2. `src/main/window/main.ts` 创建名为 `main` 的窗口，注册主/设置 store IPC 和投屏窗口入口。
3. `src/preload/index.ts` 暴露全局 `main`、`preload`、`node`，并声明其 TypeScript 类型。其中 `src/preload/main.ts` 汇总共享方法、固定桌面通道及平台别名；`src/preload/deviceTools.ts` 按设备键或会话句柄分派 Android 与鸿蒙工具调用。
4. `index.html` 加载 `src/renderer/main.tsx`。入口从 `page` 选择页面及其标题。未指定和未知值打开主窗口；`update`、`screencast`、`native-mirror` 使用桌面页面，`terminal`、`process`、`about`、`video` 来自共享模块。入口等待语言初始化后懒加载所选页面，控件的 CSS 导入顺序集中在 `src/renderer/window-controls.css`。视频页在首次异步语言初始化前订阅 `setVideoUrl`，由同一个具名窗口播放最近一次 `main.showVideo(url)` 选中的媒体，详见[文件与视频预览](../../../../docs/maintenance/shared-preview-migration.md)。这里没有 React Router。

共享窗口工厂位于 `src/share/main/lib/window.ts`。主窗口和工具窗使用自身 webContents，可合并镜像使用所属 WebContentsView。通过 `pageContents`、`sendTo` 或 `sendAll` 将事件送达实际文档，按 `mirrorOwner` 找回其独立宿主。旧窗口设置按名称保存在 `data/window.json`。

主窗口持有自身 BrowserWindow，设置广播与镜像布局 IPC 按进程注册。关闭时若存在鸿蒙投屏窗口或原生镜像会话，则隐藏主窗口；无会话时请求退出，应用已开始退出时放行关闭。投屏窗口按设备键登记实际文档。自动化可保留窗口；其余关闭路径在销毁前失效捕获 owner，直接销毁则在 `closed` 中补做清理。随后删除该设备的登记，按自动化所有权决定是否显示主窗。恢复位置与按首帧调整大小见 `src/main/window/screencastBounds.ts`。设备停止仍需异步确认，见 [捕获会话所有权](../../../../docs/maintenance/M2-3-capture-ownership.md)。

主窗口的 `mirrorDisplays` 通过主文档校验后访问 `src/main/window/displayAssignments.ts`。窗口工厂登记独立或合并宿主，预览只返回窗口编号、标题、显示器和逻辑坐标。应用前重新核对该文档的一次性预览、成员、可用区域与保存状态。仅用主进程计算的坐标移动窗口。明确保存的分配按稳定设备身份或合并成员集合写入 `data/window.json`，不借用独立窗口的分配。

## IPC 边界

[质量分析](../../../../docs/scrcpy-plus/quality.md)在 `components/quality`。`Workspace` 中的 `QualityPublisher` 仅从原编辑器接收本次运行状态、用时、失败步骤和采样数量。`logEvidence.ts` 将已提取的异常计数绑定原连接，索引失效后释放。质量页复用 `phoneWorkflow` 的 `history`、`visual-list` 及本机 `performanceSummaries`，打开现有弹窗。主窗口只读 IPC `getQualityExports` 受文档校验保护，`main/lib/qualityExports.ts` 只在成功导出后短暂跟踪最近五个保存位置，原位核对文件元数据，只返回来源、时间及可用性。

[首页](../../../../docs/scrcpy-plus/home.md)在 `components/home`。本机最近设备与脚本引用存入 `main.json` 的 `homeRecents`。主窗口通过 `getHomeFavorites` 只投影既有应用收藏，`phoneWorkflow({ command: 'home-projects' })` 只返回脚本名称、文件夹 ID 和版本摘要。脚本库可用 `includeProjects: true` 取得随同次读取或保存返回的摘要。首页不请求完整脚本和绑定值。导航到应用沿用 `ApplicationJump`，导航到脚本沿用已挂载的 `Devices` 和 `AutomationPanel`。

布局及启动页在 `main.json` 的 `homePreferences`。主窗口 Store 一次读取 `panel` 和 `homePreferences`，手动导航优先，旧配置默认为日常投屏和上次页面。最近设备的可选 `mirroredAt` 仅用于日常布局排序，记录成功发起投屏的时间。首页快捷入口只切换现有面板，运行中保留取消控件。

Android 应用详情的 [启动测量](../../../../docs/scrcpy-plus/android-launch.md) 通过 `android:measureApplication` 和 `android:cancelLaunch` 调用 `androidTools.ts`。主进程 `androidLaunch.ts` 用清单的连接代次和用户核对进程状态，复用应用启动和 UI Automator 层级读取。关闭抽屉、离开应用、切换连接或重载窗口都会取消检查。

[Android 通知](../../../../docs/scrcpy-plus/android-notifications.md) 入口是设置页 `PhoneNotifications.tsx`。主窗口专用 `phoneNotifications` IPC 经 `main/lib/devices/phoneNotificationsIpc.ts` 交给 `phoneNotifications.ts` 管理单个内存会话。`androidNotificationSocket.ts` 按 USB 连接代次打开一次性本地套接字。`native/android-notifications/` 的前台伴侣通过 NotificationListenerService 和逐次确认过滤包名与字段。禁止将正文写入设置、日志、历史或自动化通道。

[应用链接](../../../../docs/scrcpy-plus/app-links.md)从应用页 `AppLinks.tsx` 进入，`common/appLinks.ts` 校验输入并生成脱敏预览。主窗口文档拥有 `openAppLink` 和 `cancelAppLink`，由 `main/lib/devices/appLinks.ts` 管理单个活动检查。`androidLinks.ts` 按应用清单的 ADB 连接代次和当前用户派发一次限包 VIEW，复用 `androidInspection.ts` 和 `androidLaunch.ts` 读取前台和检查文本。

鸿蒙链接通过 `checkAppLink` 在展示及确认前读取相同 HDC 代次下的 aa 选项。`main/lib/hdc/appLinks.ts` 对照当前应用清单发起隐式 URI 跳转，`bindHdcRoute` 的敏感命令不进入调试日志。系统决定处理应用，单独核对回执、前台 PID 和 UITest 归属文本。

USB iPhone 链接沿用相同 IPC。`main/lib/devices/iosLinks.ts` 核对清单、连接代次与 WDA 归属，保留应用操作锁。`nativeMirror.ts` 复用同代投屏或临时分配并释放会话。`ios.ts` 在输入队列内调用 `iosLinkSession.ts`，限定 bundle ID 一次派发并用前台 PID 和 XCTest 标签核验，不经过自动部署或 Siri。

多端投屏的连接诊断（`devices/Diagnostics.tsx` → `diagnoseDevices` → `src/main/lib/devices/index.ts`）不运行全量发现和会话清理。Android 只枚举 WebUSB 和已有 ADB，接口错误跟随原 USB 对象，枚举成功不代表授权。鸿蒙只探测当前 HDC 服务握手与有限 param get，控制和画面状态取自当前文档采集代次，首绘使用投屏页面已有回执。渲染端因视频失败重启 JPEG 时通过 `startCaptureScreen` 的 `videoFallback` 标记与无解码器的普通 JPEG 区分。iPhone 复核 usbmux DeviceID，用无清理的 inspect 和 WDA GET /status 检查开发者模式及 Runner。版本符合下限不证明服务可用。仅显式点击才经 `openIosMirror` 复核设备并打开准备或截图模式，已有投屏使用 `focusMirror`。模拟范围见[多端投屏验证](../../verify-scrcpy-plus/features/mirrors.md)。

`Diagnostics.tsx` 以平台、目标、连接代次、Android 传输和会话为边界，每次重测独立处理。`help/troubleshooting.ts` 将阶段和结果映射到本地说明；`data-help="troubleshooting"` 与 `data-topic` 标记当前主题。返回保留原列表，重测复用 `diagnoseDevices`，关闭丢弃在途结果，不承诺中断底层探测。参见[连接诊断与排查](../../../../docs/scrcpy-plus/connection-troubleshooting.md)。

帮助菜单 `compatibility` 通过已有 `sendTo` 向主窗口发送 `openCompatibility`。`help/Compatibility.tsx` 提供可复用的 `Compatibility` 弹窗和 `data-help="compatibility"`，`help/compatibilityRecords.ts` 只筛选随包记录，不探测连接。仅点击来源才经 `openExternal` 打开固定版本的公开资料。参见[连接兼容性与补证办法](../../../../docs/scrcpy-plus/compatibility.md)。

[离线帮助与子功能](../../../../docs/scrcpy-plus/workspace-search.md#离线帮助与子功能)沿用 `workspace/WorkspaceSearch.tsx` 公共对话框。`searchGuides.ts` 为本地中英文索引，`guideTopics.ts` 提供本地化说明和定位目标。`searchResults.ts` 将帮助排在已有结果之后。打开说明不访问设备，定位鸿蒙工具先按连接复核，随后只聚焦 `data-search-target`，不触发按钮。


`src/share/main/window/terminal.ts` 在接管标准输出和标准错误时处理各自的流错误。启动端关闭管道引起的 `EPIPE` 不再进入全局异常日志循环，其他流错误直接保留在应用日志中。回归用例见 `test/shared-log-window.test.cjs`。

应用工具通过 `getBundles` 返回包名及设备作用域，设备进程工具通过 `getProcesses` 返回 `src/common/types.ts` 定义的 `DeviceProcess` 列表及同类型作用域。首次查询使用 `AppCatalogQuery`。应用详情和设备写入必须传入带平台的 `AppOperationScope`，沿用发起操作时的连接代次，Android 还必须提供用户 ID。HarmonyOS 使用 HDC 连接代际，并在 Shell 就绪或 HAP 暂存后、实际派发前验证。Android 使用返回清单的 ADB 连接代次与 Package Manager 用户 ID。`acquireAndroidAdb` 允许新的读取按键借用连接，已选操作仅能借用原来的活动连接，写入前再次核对。`android:selectTools` 返回工作区连接代次，回到同一设备键却换了连接时重新读取应用与文件。桌面 HarmonyOS 应用枚举和 Shell 写入以设备退出状态作为完成证据。

同批 APK 共用一个 Android 用户。Android 应用页激活时由该页接管窗口拖放，拖放与文件选择沿用清单的 `connectionGeneration` 和 `androidUserId`。其他主窗口入口通过 `android:beginInstall` 在文件选择前固定连接和用户，用 `android:endInstall` 在结束、取消或失败时释放，窗口重载也会回收。投屏拖入通过 `beginMirrorApkBatch`、`installMirrorApk` 和 `endMirrorApkBatch` 管理一批文件。主进程固定发送文档、投屏后端和 Android 用户，渲染进程只持有批次标识。两种入口遇到 `user-changed` 或 `connection-changed` 时均停止剩余文件。`discoverAndroid()` 返回 `targets`、`partial` 与 `canConfirmAbsence`，仅凭部分来源的枚举结果不能断定另一个来源的投屏已经离线。

鸿蒙 HDC 客户端的 `Client.trackTargets` 可在每轮开始时取得发布清单的回调，与手动查询共用 `hdc.ts` 的枚举顺序。手动枚举须先等跟踪通道就绪，单次等待上限为 5 秒。跟踪握手失败、超时或断线均撤销旧路由。自动化工具按发现代际绑定 HDC 路由并重新核对派发。投屏输入把原租约信号合入排队操作，释放时中止未派发的输入，触点清理单独处理。Android 和鸿蒙适配器声明 `reportsDispatch` 后，除释放触点外，须在每次输入派发前同步调用 `onDispatch`，回调抛错必须阻止写入。这样在派发前释放租约不会锁住其他所有者，派发后丢失确认仍隔离队列。鸿蒙首帧绘制后才接受同一指针的手势。画面聚焦时 Tab 发给设备，Shift+Tab 返回本机工具按钮。

Android 设备声音通过拥有投屏文档的 `androidAudio` 开关，在视频后端持有的 ADB 连接上创建独立 SCID 和套接字。`androidPlayback.ts` 只在 SDK 33 起请求 playback、audioDup 和原始立体声，`androidAudio.ts` 用 `androidAudioState` 报告状态，`androidAudioData` 与 `androidAudioAck` 限制在途 PCM。分栏内 `DevicePlayer` 独立调度和静音，重连不会自动开启。

Android 录屏由投屏文档发起 `androidRecording`，可选 `deviceAudio` 只绑定当前声音转发代次。`recordingSound.ts` 在本机播放背压之前接收 PCM，以首个视频关键帧的设备时间戳为原点，按样本处理裁切与间隙。音源终止后只保存后续画面。`nativeMirror.ts` 在所属会话中选择保存位置并在预览丢帧前交给 `androidRecording.ts`。后者按设备时间戳排队写入 `androidMatroska.ts` 封装的 MKV，几何代次变化或连接结束即收尾。投屏窗口监听 `androidRecordingState`，关窗结果交给主窗口的 `androidRecordingFinished`。

Android 工具栏的 `androidQuality` 只接受 `common/androidQuality.ts` 中的预设名，主进程核对所属文档并在该设备的输入队列内替换投屏后端。新采集使用独立的几何代次，收到绘制确认后才更新可恢复预设。请求参数与画布绘制统计分开显示。

Android 与 USB iOS 原生投屏通过 `nativeMirrorAck(sequence, painted)` 区分已消费的码流包与已绘制画面。省略第二个参数只释放帧槽，`true` 表示视频已经绘制，`'png'` 表示截图已画到画布上。截图回执不能替代视频首帧确认。Android 等待首张绘制帧后进入运行。ReplayKit 等待首张绘制视频后才从 PNG 预览切换。两条路径均为首帧等待设有截止。

Android 视频尺寸或编码配置改变时，`AndroidMirror` 分配新的 `geometryEpoch`。`common/h264.ts` 供主进程、解码器和录屏复用，按参数内容判断变化，忽略 Annex B 起始码长度和参数集后的零填充。`H264Stream` 在丢帧判断前解析配置包和视频数据内嵌的 SPS、PPS。尺寸以当前参数集的裁剪结果为准。`FrameGate` 与录制器复用解析结果，原始分包信息只留在主进程。`FrameGate` 只用实际转发的序号关联代次。渲染器绘制后先发 `nativeMirrorAck`，再把同一份 `MirrorDisplay` 用于手动输入和 `AutomationFrameSource`。控制器确认后端已接受当前代次的绘制回执，才登记画面并将会话置为 `running`。

手动输入和自动化输入都通过 `AndroidMirror.hasPaintedDisplay` 核对已绘制画面，后端输入队列在写入前再次核对。即使编码配置不变，渲染器重置也会使排队中的旧操作失效。自动化的 `generation` 标记渲染器重置，`displayRevision` 同时跟踪宽高、方向和显示代次。旧截图和动作后观察令牌随显示变化失效。解码器过载后需重新确认绘制。自动滑动在每次移动前复核画面，失效后只释放已按下的触点。队列按手势区分触点，旧释放不会清掉新手势。录制器丢弃派发时已失效的手势。队列满时未能入队的移动不改变录制终点，Android 以最后确认的位置为准。首次派发前确认过期的操作不触发输入隔离。丢失释放回执时仍隔离队列。USB iPhone 继续核对 WDA 方向和绘制回执，鸿蒙按采集会话及设备实际触摸尺寸校验。见[截图与会话契约](../../../../docs/scrcpy-plus/automation/protocol.md#截图与会话契约)。

原生右键菜单由 `src/share/main/lib/contextMenu.ts` 接收 `showContextMenu`。普通窗口就地弹出菜单，镜像视图使用当前宿主和视图偏移。选中项的 `clickContextMenu` 只发给原发起页面。调用点、分发范围和 Windows 验收见[桌面菜单 IPC 记录](../../../../docs/maintenance/desktop-context-menu-migration.md)。

本地 Electron 进程管理器的 [ProcessManager](../../../../src/share/renderer/process/components/ProcessManager.tsx) 展示 `src/share/common/types.ts` 定义的 `DesktopProcess` 列表。主进程只从所属工具窗口主文档接受终止和检查操作。确认时可传进程创建时间，主进程按当前 Electron 指标再次核对；外部采样只供显示与汇总。详见[本机进程管理器](../../../../docs/maintenance/shared-process-migration.md)。

应用日志由 `src/share/main/window/terminal.ts` 捕获标准流，并通过 `getLogs`、`clearLogs` 和 `addLog` 读取有限历史、清空及追加。日志页面用 `terminalLogBoundary` 对齐快照和实时事件，在渲染器按行筛选纯文本。`saveApplicationLogs` 仅接受日志窗口主文档的请求，由主进程在用户选定路径后写入文本。详情见[应用日志窗口](../../../../docs/maintenance/shared-log-terminal-migration.md)。

```text
React 组件 / MobX store
  → 全局 main.someMethod(...)
  → src/preload/main.ts（设备工具走 src/preload/deviceTools.ts）
  → 主进程 handleEvent('channel', handler)
  → @scrcpy-plus/hdc-client Client / Target / UiDriver
  → 鸿蒙设备
```

主窗口和鸿蒙投屏窗口通过 `src/renderer/lib/usePackageDrop.ts` 接收安装包。Android 原生投屏窗口通过 `native-mirror/App.tsx` 调用 `installDroppedApks`，由主进程核对投屏会话。Android 应用面板打开时由该面板接管主窗口的拖入并沿用清单作用域。面板局部 drop 只清理高亮，避免重复安装。`installDroppedBundles` 提取文件、识别大小写扩展名并处理无设备/不支持/读路径失败，调用共用 `installBundles`。Android 主窗口在应用页以外通过 `beginAndroidInstall` 固定连接和用户。HarmonyOS 在派发前检测到连接失效会返回 `connection-changed` 并终止整批。单包错误和派发后结果不确定的异常按单包报告，逐包通知中的文件路径按文本转义。共享通知容器随 `fullscreenchange` 移入/移出全屏元素，长路径可在窄窗口内换行。`installBundle` IPC → `hdc/bundle.ts` → 本地 HDC 客户端 `InstallCommand` 使用 `hdc install -r` 显式覆盖，不先卸载；大写 `.HAP` 复制为临时小写扩展名以兼容原生 HDC，成功/失败均清理，不改原件。

请求类型集中在 `src/common/types.ts`。跨平台发现和概览在 `src/main/lib/devices/index.ts` 的 `init()` 中注册。鸿蒙处理器由 `src/main/lib/hdc.ts` 的 `init()` 和同名目录下的模块注册。窗口处理器在 `src/main/window/`。

捕获的 create/start/stop 和 retryCaptureVideo/finishCaptureVideo 通道由 `hdc/captureSessions.ts` 直接注册 `ipcMain.handle`，保留并验证 Electron sender/senderFrame；不能套用会丢弃 event 的共享 handleEvent。投屏窗口须在 loadPage 前注册到会话管理器。视频升档使用原 lease、generation 和独立 promotion ID，JPEG 持续显示至 renderer 确认实际绘制；启动等待不占设备输入队列，driver 负责关闭前等待尝试和清理完成。详见 [JPEG 恢复视频](../../../../docs/maintenance/screencast-video-upgrade.md)。

注意 API 名不一定等于 channel 名：renderer 的 `main.dumpLayout()` 按设备键分派到 `dumpWindowHierarchy` 或 `android:dumpWindowHierarchy` channel。排错时核对桥接字符串，而不只搜方法名。

推送使用共享 `window.sendTo()` / `sendAll()`，renderer 通过 `main.on()` 订阅。常用事件：

| 事件 | 数据或用途 |
| --- | --- |
| `changeTarget` | HDC 设备增删后通知主窗口刷新设备列表 |
| `applicationListChanged` | 安装或自动化卸载成功后的设备键。应用面板按当前设备过滤并合并刷新，订阅随面板生命周期清理 |
| `changeMainStore` | 主窗口广播主 store 的 name/value 变更 |
| `changeSettingsStore` | settings store 的 name/value 变更，主窗口设置页接收菜单等外部修改；按字段修订号隔离迟到的初始读取和保存结果 |
| `captureScreen` | 直发原 WebFrameMain 的 sessionId、generation、图像字节；H.264 附 codec/timestamp/config/keyFrame 元数据，运行错误用 codec=error |
| `shellData` | 发给主窗口的 sessionId 与终端文本 |
| `shellEnded` | 发给主窗口的 sessionId；后端释放对应终端会话 |
| `deviceLogEntry` | 向主窗口发送设备日志流 ID 和 `DeviceLogEntry`，保留数值 PID。鸿蒙按 PID 从 `top` 的 `name` 列补充 `processName`，例如 `init` 或 `com.example.notes:worker`。未知时省略该字段 |
| `deviceLogsEnded` | 所属日志流已结束，窗口停止实时接收 |

增加事件时检查订阅者按设备或会话 ID 过滤，以及退出/切换时的取消订阅。`share` 的 IPC 和窗口内部机制直接查看本仓源码，不能仅凭调用点推断。

## 功能定位

下表 UI 路径均以 `src/renderer/main/components/` 为前缀，设备路径均以 `src/main/lib/` 为前缀。

| 功能 | UI 入口 | 设备实现 |
| --- | --- | --- |
| 设备选择与概览 | `workspace/DeviceSwitcher.tsx`、`overview/Overview.tsx`、`files/DeviceFiles.tsx` | `devices/index.ts` 注册 `getDevices` 和 `getDeviceOverview`。鸿蒙入口在 `hdc.ts` |
| 鸿蒙按键与截图 | `overview/`、`screenshot/` | `hdc.ts` |
| 应用安装、启停、卸载、信息 | `application/`，安装公共方法在 `src/renderer/lib/util.ts` | `hdc/bundle.ts` |
| 进程列表 | `process/Process.tsx` | `hdc/base.ts` 的 `getProcesses` 绑定设备传输，`hdc/processList.ts` 读取并解析进程快照 |
| [鸿蒙进程常驻内存](../../../../docs/scrcpy-plus/harmony-performance.md) | `process/HarmonyPerformance.tsx` 与 `PerformanceTrends.tsx` | 主文档专用的 `sampleHarmonyProcess` 由 `hdc/processSampler.ts` 校验设备和请求，省略目标可取消同一请求。`hdc/processPerformance.ts` 绑定 HDC 代次并核对进程身份和 VmRSS 单位 |
| 交互 shell | `shell/Shell.tsx`、`shell/Term.tsx` | `hdc/shell.ts` 的独占 transport、HDC 分帧与不透明 sessionId。渲染器接管句柄后通过 `activateShell` 启动转发。15 秒未认领的 transport 自动关闭。 |
| 布局树、属性与截图 | `layout/`，XML 工具在 `src/renderer/main/lib/util.ts` | `hdc/uitest.ts` 的 `captureLayout` 与 XML 转换 |
| 端口转发 | `overview/PortMappingModal.tsx` | `hdc/port.ts`，通用 `forwardTcp` 在 `hdc/base.ts` |
| WebView 调试 | `webview/Webview.tsx` | `hdc/webview.ts` 查 unix socket、建立转发并取 `/json` |
| 设备日志 | `deviceLogs/DeviceLogs.tsx`、`deviceLogs/useLogStream.ts` | `openDeviceLogs`、`pauseDeviceLogs`、`resumeDeviceLogs`、`closeDeviceLogs` 共用于 Android Logcat 和鸿蒙 HiLog。Android 由 `devices/androidStreams.ts` 处理。鸿蒙由 `hdc/hilogSessions.ts` 处理，PID 名称缓存由 `hdc/base.ts` 提供。自动化限时采集仍使用独立 reader。 |
| 设置 | `settings/SettingsContent.tsx`、`src/renderer/main/store/settings.ts` | `src/main/lib/store.ts` 和 `src/main/window/main.ts` |

`hdc/hilogSessions.ts` 在暂停或关闭时使当前流的在途 PID 名称补全失效；恢复只接受恢复后的记录。主动关闭会解除订阅并结束 reader。HDC 客户端读到远端结束或读取错误时也会通知会话解除订阅，丢弃在途补全并经 `deviceLogsEnded` 通知窗口退出实时状态并显示中断。迟到的暂停/恢复/关闭 IPC 为无操作。PID 查询失败时保留活动记录并记警告，显示层以 `pid-<数字>` 回退；已失效回调不更新缓存或发送记录。此边界不取消共享 PID 查询，也不撤回已发送 IPC；renderer 的“清除”仅清空本地记录。

鸿蒙操作中的 `connectKey` 对应 HDC 设备键。需要校验连接的操作还会传入 `connectionGeneration`。`hdc/base.ts` 提供 shell、端口与按设备分组的运行时缓存。

工作区的[截图选区识别](../../../../docs/scrcpy-plus/screenshot-ocr.md)由 `Screenshot` 和 `IosWdaTools` 共享 `screenshot/ScreenshotOcr.tsx`。渲染器按原图像素裁剪，`screenshot:recognize` 仅接受工作区主文档发来的选区 PNG 和请求 ID。主进程 `lib/screenshotOcr.ts` 限制大小并重编码，`lib/ocrEngine.ts` 通过标准输入调用本地 Tesseract 或系统 Vision。`screenshot:cancelRecognition` 按 ID 终止任务，重试等待旧进程退出。文本只回到编辑框，用户确认后才复制。

工作区的[长截图](../../../../docs/scrcpy-plus/scroll-capture.md)由 `Workspace` 顶栏挂载 `screenshot/ScrollCapture.tsx`，设备面板重新挂载时仍可报告连接中断。连续采集使用 `screencap(key, connection)` 绑定 Android 的 `androidAttachment` 或鸿蒙的 `connectionGeneration`，iPhone 用 `ios:wdaSnapshot` 第四个参数核对 USB DeviceID。`stitch.ts` 仅从同尺寸的原图估算相邻内容重叠，歧义留给手工校正。预览画布交给 `ios:saveWdaScreenshot` 的 `scroll` 变体另存 PNG。

三端截图工具和问题报告共用 `renderer/components/ScreenshotEditor.tsx`，`annotations.ts` 将指针或键盘选区换算到原始像素。合成副本在新画布上绘制。工作区复用 `ios:saveWdaScreenshot` 的主文档检查、保存对话框与原子写入，`annotated` 选项使用独立文件名。投屏中的编辑器只将 PNG 交回报告草稿。

鸿蒙独立截图由 `hdc.ts/captureDeviceJpeg` 提供给桌面 `screencap` 与自动化 `screen.snapshot`。它在创建暂存前验证请求，固定同一 HDC 主机、端口和可执行文件，再用 `finiteShell` 采集、用 `hostCommand` 取回。`finiteShell` 在尝试写入实际截图命令时登记远端文件的清理责任。通常在事务结束时尝试删除本机暂存，远端仅在登记后按原端点尝试一次，有独立 5 秒预算。Windows 批处理包装器停止时以启动 PID 为根终止进程树，并最多等待 5 秒确认关闭。若停止无法确认，返回 `OUTCOME_UNKNOWN` 并保留本机和远端暂存。桌面预算为 30 秒，自动化使用原请求截止。结果分别交付 Base64 与有界 JPEG 字节。

`hdc/finiteShell.ts` 是有限命令适配器：调用方显式提供服务 IP/端口、总截止和可选 AbortSignal；模块独占 TCP socket，取消后 destroy 并等待本地 close，不管理共享 HDC 服务。`getHarmonyOverview` 按顺序执行五条固定只读命令：`param get` 10 秒、`SP_daemon -deviceinfo` 15 秒、`uname -a` 10 秒、`cat /proc/meminfo` 10 秒、`hidumper -s RenderService -a screen` 15 秒。每条独立计时，没有统一概览截止。一次概览固定同一服务端点，换服后，已发命令继续受自己的截止约束，结束后拒绝，后续读取不再启动。任一读取失败后也不回退旧 shell。设备信息和内存按完整字段名读取，内核没有构建标记时保留完整行。它们与 Hdc.createClient 共用显式端点：host 为 `127.0.0.1`，port 按锁定 factory 的规则从 `OHOS_HDC_SERVER_PORT` 解析一次，空值/非数字回退 8710，非法范围明确拒绝。概览不再自动启动 HDC 服务；初始化 tracker、getHarmonyTargets 的 host listTargets 及其他 HDC 客户端 调用保留原服务启动路径。getHarmonyTargets 在 host 列举完成后，对每设备 param get 并发使用同一有限模块和 10 秒预算；失败独立过滤，保留健康设备及原顺序，全部失败仍拒绝。换服时先切换客户端，再清空旧设备和通知各调用方。自动探测到同端口的新 HDC PID 时同样替换客户端。旧列表、参数或跟踪器刷新不得在新客户端生效后交付，目标移除会从已经发起的鸿蒙设备清单和多端汇总中剔除该设备，保留同客户端上的其余设备。桌面合并发现给 HarmonyOS 分支 6.5 秒，可以取消已打开的枚举及参数读取，并允许下一次刷新。HDC 客户端的 host 列举也使用有界读取。设备从成功枚举中消失时撤销原连接代际。定向历史证据见 `docs/maintenance/M2-2-target-deadlines.md`。base.shell、终端、HiLog 和投屏的一般准备未迁移；控制服务恢复检查单独使用 finiteShell。hello 仅接受 16 或已观察到的 44 字节，首八字节匹配 OHOS HDC，尾部不回显，回复为原 banner 12 字节及目标 32 字节。未知长度、截断和 16 MiB 输出超限继续拒绝；更多协议变体与预算校准仍需验证。详见 `docs/maintenance/M2-2-overview-deadlines.md`、`docs/maintenance/M2-2-handshake-compat.md` 及内存/屏幕历史报告。

`hdc/parameters.ts` 的同步 `parseTargetParameters` 供枚举及概览有限读取共用；旧 `getTargetParameters` reader 导出保留，但这两个处理器不再经其读取。解析前拒绝行首 `[Fail]`、`[E` 加六位数字 `]`、`error:` 等明确命令错误；合法参数值中的同名文本不算错误，缺少可选字段仍交给上层兼容处理。解析层不修改服务生命周期或共享 shell。

概览页和 Android、鸿蒙文件页共用 `DeviceSwitcher`。USB iPhone 工具中断时，`App.tsx` 也会显示该选择器。`overviewTarget` 支持 Android、鸿蒙和 USB iPhone，排除 AirPlay。`selectOverviewTarget` 更新概览选择，选中鸿蒙时还调用 `selectHarmonyTarget` 更新 `harmonyTarget`。后者沿用磁盘键 `target`。无平台的历史偏好按鸿蒙匹配，只能由本次发现结果恢复为在线设备。`store.toolDevice` 提供 Android 与鸿蒙共用工具的当前设备，iPhone 工具独立使用 `overviewTarget`。

`Overview.tsx` 按平台、设备键、状态和连接代次 `connectionGeneration` 区分读取会话。`refresh()` 向 `getDeviceOverview` 传入设备键和连接代次。切换会话后丢弃迟到结果。当前会话读取失败时清空旧概览、提示错误并允许再次刷新。主进程按当前发现记录分派，鸿蒙还会核对连接代次。Android 的只读命令和读取时限见 `devices/androidOverview.ts`，连接复用与释放见 `devices/android.ts`。

多端投屏页独立维护勾选列表。`getMirrorLayout` 和 `focusMirror` 只作用于已有窗口，不创建或重启视频会话。

合并投屏的「同步点击」入口在 `renderer/main.tsx` 的合并标题按钮与 `Devices.tsx`。标题按钮只能通过 `chooseTapPrimary` 请求打开主窗口，由 `mergedMirrors.ts` 核对来源。仅主文档可调用 `syncTap`。桌面端 `TapGroupDialog` 只在静态主设备预览上选点。`automation/tapGroup.ts` 在主进程保存本组的选点和单次确认，借 `AutomationController.claimTap` 占用已存在的可见投屏。切换跟随方式时，`syncTap` 的 `refresh` 在原组内撤销预览再取图。按控件跟随由 `tapControl.ts` 在主进程核对唯一控件与各自中心，预览和确认共用同一套匹配逻辑。入口、页面校验、输入与终止边界详见[同步点击](../../../../docs/scrcpy-plus/sync-taps.md)。

「多端投屏」的空设备页还可打开 `ComparisonDemo.tsx`。`orderSamples.ts` 在渲染进程本地绘制三张订单图，只向 `ComparisonGallery` 和 `renderSheet` 提供图片、尺寸和展示名称。演示层拦截文件拖放，不创建设备或投屏会话。发现更新仍由原设备页处理，关闭时释放图片与拼图预览。

多端投屏的「对比画面」由 `CompareScreens.tsx` 通过 `compareMirror` 请求与取消。主进程 `mcpDesktop.ts` 核对主文档，`MirrorComparison` 管理各栏截止与取消，`AutomationController.compare` 核对 GUI 会话和镜像文档上的新绘制帧。采集只读取镜像 PNG，不持有控制租约或自动保存文件。联动与叠加只读取内存图片。用户在拼图预览中确认保存后，复用系统文件对话框与预加载的 `node.writeFileAtomically`，将已预览的 PNG 原子写入所选位置。详见[页面对比](../../../../docs/scrcpy-plus/screen-comparison.md)。模拟验证见[多端投屏](../../verify-scrcpy-plus/features/mirrors.md)。

Android 与鸿蒙「文件」面板在 `renderer/main/components/files/DeviceFiles.tsx`，设备选择沿用 `overviewTarget`。由 `main/lib/devices/deviceFiles.ts` 验证主窗口来源和设备归属、在本地文件对话框之前固定连接，并按请求发送传输和最终写入阶段。Android 目录返回实际 ADB 连接代次，后续操作必须带回该代次。鸿蒙仍按 HDC 发现代次校验。目录沿用自动化目录读取，文件传输由 `deviceFileTransport.ts` 分派到 ADB Sync 或固定端点的 HDC 子进程，`deviceFileOperations.ts` 负责合法路径、暂存和设备端无覆盖发布，`src/common/hostFilePublish.ts` 供桌面和 Node 客户端无覆盖发布文件。文件请求按设备串行，取消在进入最终写入前生效。传输或清理结果无法确认时保留暂存路径，工作区在切换设备后仍可查看恢复提示。批量上传和多选下载使用 `deviceFileBatch.ts`，整队复用同一连接和单文件传输函数。预加载仅通过 `webUtils.getPathForFile` 从拖放的原生文件解析路径。主进程通过 `deviceFileBatch` 发送确认清单和逐项进度，`confirmDeviceFileBatch` 只放行当前队列。`FileBatch.tsx` 展示来源、目标与结果，取消时保留已经进入最终写入的项目。文件页只传输拖入的安装包。USB iPhone 文件仍使用原 AFC 工作区。

投屏的 `renderer/components/MirrorMediaDrop.tsx` 在文档捕获阶段接管含媒体的拖放，排除安装包。独立窗口和合并分栏沿用同一 WebContents。预加载只在原生拖放期间用 `webUtils.getPathForFile` 解析一次文件，在可信点击时才确认。`window/mirrorMedia.ts` 复用投屏文档和后端校验，提供 Android 当前 ADB 租约代次或鸿蒙 HDC 代次。`deviceFiles.ts` 的 `runMirrorMedia` 固定目录、核对主文档与发现信息，按同一设备互斥，限制 `confirmMirrorMedia` 和 `cancelMirrorMedia` 的发送者。队列通过 `deviceFileBatch` 回传预览和进度，共用 `FileBatchRows.tsx`。媒体模式先只读检查写权限与冲突，发布后复核目标路径摘要。[用户说明](../../../../docs/scrcpy-plus/integration.md#投屏拖放图片和视频)

`AutomationController` 通过 `guiSignal` 标识当前界面所有权。即使自动化租约保留了投屏文档，关闭投屏界面也会取消仍在等待确认的队列。仅合并或拆分窗口时保留队列。设备类型只由投屏来源决定，系统媒体类型提示只能阻止安装，不能授权上传。

`hdc.ts` 的 `getHarmonyTargets` 返回 `HdcTarget[]`。它逐设备读取参数，部分失败时按原顺序保留成功结果。版本取可识别的点分数字，缺失或未知时返回空字符串并记警告。名称缺失时使用 `connectKey`，API 字段缺失时返回空字符串。`listTargets` 失败或非空列表中的设备均无法读取参数时，IPC 调用失败。正常无设备时返回空数组。预加载层的旧名 `getTargets` 和 `getOverview` 分别指向 `getHarmonyTargets` 和 `getHarmonyOverview`。

`devices/index.ts` 的 `getDevices()` 汇总三端并返回 `DeviceDiscovery`。每个 `ITarget` 必须标明 `platform`，仅鸿蒙携带 `ohosVersion` 和 `sdkVersion`。主窗口 `refreshTargets()` 保留已返回的设备，把各平台的发现错误写入 `discoveryErrors`。整次调用失败时才清空可用列表、保留偏好、设置 `targetsError` 并返回 `false`。已被更新请求取代的结果会被丢弃。

`workspace/DeviceSwitcher.tsx` 按有效的刷新结果提示成功或错误，组件卸载后忽略通知。部分平台发现失败时可确认临时显示的设备。完整发现确认 iPhone 移除后，受影响的 iOS 工具回到概览，期间主动选择的面板优先。

并发设备刷新按发起顺序分配序号，只有最新请求可以发布列表、选择、错误状态及持久化写入。已被后续请求取代的调用返回 `undefined`，工具栏不显示这次调用的通知；有效调用继续返回成功/失败布尔值。此保护不取消已发送 IPC，也不限制 HDC 等待时间。

`hdc/bundle.ts` 的 `getBundleInfos` 逐应用执行单条 `bm dump -n`，将命令、解析、结果与 bundleName 绑定；不再使用共享 shell 的字符串分隔符拆分批量结果。失败项带 connectKey / bundleName / 原因日志并跳过，其余结果保持请求顺序。缺失主模块或启动能力时保留应用并省略 `launchEntry`。桌面端用该字段统一表达 HarmonyOS Ability 和 Android Activity。Android 辅助程序和自动化 `apps.info` v1 继续使用 `mainAbility`，分别在设备和自动化适配器中转换。在线名称/图标失败保留本地字段。可选商店查询由 `hdc/onlineBundleInfo.ts` 管理：3 秒总截止并取消包括 HTTPS CONNECT 的底层连接、请求级独立 Agent、同包请求合并、跨包串行和 30 秒网络失败冷却。有效字段缓存 1 小时、缺失条目缓存 5 分钟，上限 500 项，均为进程内缓存；HTTP 404 不触发全局冷却。失败只日志包名和白名单错误码，不输出 Axios 对象。无网络时保留本地名称/版本并使用默认图标，不代表实现离线真实图标。IPC 仍返回 `IBundleInfo[]`，renderer 仍每五个包刷新一批。Application.tsx 用面板生命周期内的同步引用串行处理刷新，将在途期间的安装/卸载刷新请求合并为后续一轮，重新读取系统应用选项；卸载或设备切换后忽略旧结果并停止后续批次，查询失败释放加载状态。此处不取消已发送 IPC，也不设置 HDC 命令超时。

应用名称优先取本地有效明文 label；否则在设备 `bm dump -h` 声明 `-l, --label` 时使用 `bm dump -n <bundle> -l` 解析资源名称。能力探测限定在单批请求，名称也不跨请求缓存；不支持或失败时保留原在线/包名回退。不能将应用的 apiTargetVersion 当设备版本。图标仍使用原在线策略，`$media:` 资源引用不能直接作为图片路径；当前未实现 HAP 资源解析。Application.tsx 列表插入名称与图片 URL 时做 HTML 转义。

## 状态与面板生命周期

主窗口的[设备快捷键](../../../../docs/scrcpy-plus/workspace-shortcuts.md)由 `workspace/WorkspaceShortcuts.tsx` 在当前文档监听，保存到本机 `workspaceShortcuts`。经 `runWorkspaceShortcut` 将绑定和按键时的设备快照传给 `main/window/workspaceShortcuts.ts`。主进程复查主窗口文档、已保存的目标、稳定身份和连接状态。应用启动还要核对收藏和 Android 用户，重新解析启动入口。

投屏组合由 `devices/DeviceGroups.tsx` 通过主窗口存储 `mirrorGroups` 管理，每组保存名称、稳定身份和独立或合并布局。首次在自动化面板显式关联时，`useWorkflowGroup.ts` 给旧组合补本机 UUID。`workflowLibrary.ts` 仅在脚本库条目上保存 `groupId`，`workflowGroupSelection.ts` 按身份预选，`workflowRetry.ts` 复核本次勾选的连接快照。关联和载入不调用投屏恢复。预览使用 `common/mirrorGroup.ts`，确认后刷新清单并经 `restoreMirrorGroup` 调用 `main/window/restoreGroup.ts`。主进程只接受预览中明确可用的成员，再核对当前身份、连接代次和会话编号。已占用窗口不重启，其他成员可部分成功。布局锁定该批窗口。合并会将组外窗口拆出，独立会拆开整个当前合并窗口，均不停止其他投屏。模拟步骤见[多端投屏验证](../../verify-scrcpy-plus/features/mirrors.md)。

`PanePresets.tsx` 在原组合内管理可选的 `presets`。预设只含名称、完整成员标识的排列和横排、竖排或网格。`replacePanePresets` 先按原始行校验旧数据，最后一项删除时移除该字段。旧组合不必迁移，原组合成员顺序和自动化引用保持不变。`getMergedArrangement` 只读取当前合并窗口实际次序和排列。`restoreMirrorGroup` 经可用成员复核后按 `paneLayout` 排列通过检查的窗口，按稳定标识而非设备名称、发现顺序或分栏序号匹配。

`devices/MirrorStartup.tsx` 通过主文档限定的 `mirrorStartup` IPC 预览、保存、停用或删除一条本机规则。`main/window/mirrorStartup.ts` 在应用 ready 时读取独立的 `data/mirror-startup.json`，只保存开关、成员的持久身份、原布局和可选的组合 UUID。旧组合在明确关联时才补 UUID。桌面 `getDevices` 发现回调传入清单，后台工具读取不触发。`common/mirrorStartup.ts` 交叉检查稳定身份、平台发现错误、连接代次或已授权 ADB USB 连接。iOS 保存与启动都通过 `verifyStartupIos` 复核 USB 代次、配对和 WDA 状态。`nativeMirror.ts` 的 `existingWdaOnly` 启动路径不准备或安装 Runner，默认以截图模式启动。活动中的 `WdaClient` 绑定本次 USB 代次。插拔后仅关闭路径可用同一 UDID 的唯一新代次复核 Runner 和精确会话后清理原资源。存储读取错误在编辑器里重试，不补触发已错过的启动。跳过手动打开过和已占用的会话，剩余成员全部就绪后在创建窗口前标记本轮已尝试。复用 `restoreGroup` 的逐成员复核，仅按原会话合并本轮成功的新窗口。投屏关闭、失败、再次发现或渲染进程重载均不重置本轮标记。

`common/mirrorSession.ts` 的 `mirrorStartAction` 供设备页、录制入口和组合匹配共用。仅启动中、授权中和运行中的窗口可以复用。失败或断连的在用窗口可由用户重试连接，组合恢复跳过这类窗口。等待设备、正在停止和只待清理的窗口都阻止启动。批量启动时，设备页保留仍在线且就绪的受阻设备的勾选，等旧窗口消失后允许再次点击启动。

[环境套件](../../../../docs/scrcpy-plus/automation/workflows.md#环境套件与视觉基准)从本机环境的 `suiteId` 打开。主进程 `environmentSuites.ts` 用 `environment-suite` 匹配生效脚本的基准，用 `environment-review` 核实并保存本机引用，`environment-review-cancel` 按令牌撤销。每次 `run.suite.review` 按预览顺序核实环境、设备、脚本、基准版本及 `suiteAppVersions.ts` 读取的安装版本。`workflowRunner.ts` 仅为指定设备与步骤采集。`EnvironmentSuiteView.tsx` 与 `suiteComparison.ts` 负责选择、比对和结果来源。

[测试套件](../../../../docs/scrcpy-plus/automation/workflows.md#将脚本编排为测试套件)用 `phoneWorkflow` 的 `suite-list`、`suite-save` 管理本机有序版本引用。`WorkflowSuiteEditor.tsx` 维护脚本顺序，`WorkflowSuiteDialog.tsx` 复核本轮目标、脚本和变量，`runWorkflowSuite.ts` 逐项调用 `run` 并用 `cancel.suiteToken` 定向取消。`main/automation/workflowSuites.ts` 在服务准备前后核对套件和脚本版本，单次历史与会话清理沿用桌面执行器。

[本机数据集](../../../../docs/scrcpy-plus/automation/workflows.md#关联组合与数据集)由 `common/automation/projectDataset.ts` 校验，`projectEnvironments.ts` 通过现有环境 IPC 一次写入普通数据、敏感列名和本机引用。没有数据集时仍兼容旧数组。`useWorkflowGroup.ts` 按连接代次和原成员顺序生成预览，`WorkflowVariables.tsx` 只为相同连接填入普通值，本轮输入走既有变量预检。

[测试环境](../../../../docs/scrcpy-plus/automation/workflows.md#切换测试环境)由 `WorkflowEnvironments.tsx` 经 `phoneWorkflow` 的 `environment-list` 和 `environment-save` 管理，`main/automation/projectEnvironments.ts` 在本机脚本库单独保存配置。`common/automation/projectEnvironment.ts` 从原始项目按别名解析标识和两类 Android 资源 ID。`AutomationPanel.tsx` 在确认后把相同快照交给预检、部署和回放，保留原稿。

[测试项目](../../../../docs/scrcpy-plus/automation/workflows.md#一份测试项目启动三端应用)随版本 1 脚本保存。`common/automation/workflowProject.ts` 校验三端标识，`automation/projectPreflight.ts` 在取得首个会话前统一检查所选平台、能力和缺失的应用映射。`WorkflowProject.tsx` 编辑项目，`phone.ts` 按本轮会话平台选择应用，启动和前台断言共用精确标识。`WorkflowControls.tsx` 编辑及预览 `project.controls`。`phone.ts` 在租约所属平台解析控件别名，资源 ID 复用 Android 前台及指纹校验，文字和类型通过 `phoneSteps.mappedControlId` 两次核对 `phoneControlLayout` 的完整控件区域。缺少控件映射在该设备的原步骤处停止。`LayoutComparison.tsx` 用主窗口 `phoneWorkflow` 的 `compare-layout` 和 `cancel-layout` 核对[同页布局](../../../../docs/scrcpy-plus/automation/workflows.md#对比同一页面的控件布局)。`main/automation/layoutComparison.ts` 只读设备、前台应用及层级。`automation/projectLayout.ts` 在同一份层级里查找锚点和所选控件，返回本次核对的名称、中心比例或待核实原因，不启动投屏或执行脚本。iOS 适配器沿用 WebDriverAgent 的临时采集流程。

[起始链接](../../../../docs/scrcpy-plus/automation/workflows.md#用应用链接启动场景)沿用版本 1 的 `project.apps` 和 `open_link` 步骤。`common/automation/workflowLink.ts` 校验模板和每平台首步，`WorkflowLinks.tsx` 编辑，`WorkflowRunButton.tsx` 在桌面、重试和套件启动前确认。CLI 要求 `--allow-links`，MCP 另需 `launch` 授权和 `linkConfirmed`。`projectPreflight.ts` 先按连接检查整批 `apps.link-check`，`automation/workflowLink.ts` 经 `apps.link` 只回传枚举结果。两个操作只在内部传输协议注册，`main/automation/workflowLinks.ts` 用工作流租约和启动队列保护派发。iOS 工作流使用 `sessions.start` 的内部 `existingOnly` 选项，禁止临时创建投屏。

[核对预期入口](../../../../docs/scrcpy-plus/automation/workflows.md#核对预期入口) 使用可选 `project.entries`。`EntryEditor.tsx` 复用应用、锚点和控件别名，`WorkflowEntries.tsx` 使用主窗口 `phoneWorkflow` 下的 `check-entries` 和 `cancel-layout`，通过 `LayoutComparison` 按页筛选适用设备和入口，各端独立确认方向与证据。例外只适用于可信缺席。复核仅留在当前对话框。CLI、分享导入、MCP 和脚本库共用项目解析器，脚本运行不会触发核对。

工作流通过 `common/deviceIdentity.ts` 的 `deviceIdentityStatus` 检查重跑资格，`workflowRetry.ts` 在会话获取后及重跑写入前核对连接和身份。`bindWorkflowTarget` 固定租约获取时的身份与连接，控制器在输入出队和派发前核对投屏与设备清单，应用启动还要核对适配器内部发现结果。Android 发现的 `androidAttachment` 跟踪 WebUSB 对象和本机 ADB 传输编号，独立于应用工具的短期 ADB 租约代次。更换、缺席或无法确认连续性会使旧标记失效。`androidTarget.ts` 定义可借用的目标，Android 自动化适配器将连接失效映射为 `NOT_FOUND` 并撤销重跑资格。发现历史冲突的设备不能沿用旧报告重跑。

Android 投屏通过 `lease.live()` 核对原 ADB 连接及传输身份。设备发现暂时失败时，只要原通道仍连接且当前画面已绘制，就能继续手动控制。自动化在写入前还通过 `lease.assertCurrent()` 核对发现时的连接标记。标记失效或画面切换后，原通道仍可释放已按下的触点。

多端投屏、概览选机和桌面自动化由 `devices/deviceProfiles.ts` 生成显示名。偏好经既有主窗口存储写入本机 `deviceProfiles`，仅含平台范围内的设备键、别名和收藏状态。`common/deviceIdentity.ts` 在无序列号的 USB 路径、已知占位、网络和身份冲突时禁止沿用偏好。三端应用收藏也在读写前检查身份，稳定设备沿用原有平台、设备键和 Android 用户分区。主进程发现重复身份后在本机 `deviceIdentityConflicts` 记住冲突键，拔掉其中一台或重启后仍禁用关联偏好。收藏排序作用于副本，启动、自动化与授权仍按设备键。换机、重启和清空偏好的模拟流程见[多端投屏验证](../../verify-scrcpy-plus/features/mirrors.md)。

- `src/renderer/main/store/index.ts` 是主窗口 MobX store，持有 targets、harmonyTarget、overviewTarget、mirrorTarget、panel，以及 settings/application/process/layout 子 store。
- `src/main/lib/store.ts` 使用 `JsonFileStore` 将工作区、设置与投屏状态保存到用户数据目录的 `data/main.json`、`settings.json` 和 `screencast.json`。共享 `getUserDataPath()` 决定目录路径。
- `src/renderer/lib/util.ts` 的 `setMainStore()` 将 MobX observable 转为普通 JS 值后传过 IPC。
- `src/renderer/main/App.tsx` 使用 `components/workspace/Workspace.tsx` 提供分组侧栏和公共页头。`workspace/Panel.tsx` 首次访问后保留子组件，隐藏时通过 visibility、inert 和 aria-hidden 隔离布局显示、焦点与辅助技术访问。隐藏不等于卸载；轮询仍需根据活动 panel 管理。应用级 settings 面板位于设备 key 边界外，设备变化不重建表单；设备初始化等待期间也可访问。
- store 保留八个既有设备 panel ID，并增加 settings；初始化和选择时将未知 ID 归一为 devices。`overview/Overview.tsx` 保留刷新代次隔离，已有详情刷新时仍显示，失败后清空并提供重试；字段复制按钮在未知值时禁用。概览与布局的文本复制共用顺序控制，过期设备或离开的面板不再执行迟到的剪贴板回退。
- 主面板容器按设备 key 重建。每个鸿蒙投屏文档经 `getScreencastTarget` 得到所属设备和文档代际，读取置顶与画质设置后建立捕获会话。捕获端通过 `reportScreencastState` 发送启动、首帧和失败状态，工作区按当前文档代际显示状态。工作区重试重新加载失效的投屏页面；页面卸载、导航和渲染进程退出使旧页面失效。不同设备使用各自的投屏文档。
- 应用内弹窗、确认框和详情侧栏的实现入口与组件选用见[通用 UI 样式规范](ui-style.md)。
- `overview/PortMappingModal.tsx` 只在弹窗可见且有目标时读取映射；关闭/目标变更使旧读取失效，同一会话仅接受最后发起的当前方向结果。读取失败清空列表和选择并提示，恢复依赖手动刷新或重开；写入成功后的读取绑定原可见期，不取消已发送 IPC。
- `process/Process.tsx` 仅活动页轮询，按设备/请求序号隔离结果；停止确认绑定原设备/进程，刷新保留有效选择。`shell/Shell.tsx` 使用语义标签和命令弹窗，最后一个标签关闭后可新建；`Term.tsx` 用代次清理迟到的 create/reset 会话、释放输入订阅和尺寸观察，隐藏仅暂停显示而保留会话。
- `deviceLogs/DeviceLogs.tsx` 通过 `workspace.ts` 的 `deviceLogsPage` 保留旧偏好与自动化选择器使用的 `hilog` 值。打开和重启绑定代次，迟到会话关闭；暂停/恢复在 effect 中执行，隐藏页不接收记录。`@scrcpy-plus/ui-log-viewer` 对保留记录和新日志按级别、进程名称或 PID、标签及完整正文组合筛选。面板通过 `hasMatches()` 判断空结果，Android 单行预览在搜索时显示首个命中行。`logHistory.ts` 将进程标签和筛选条件映射到查看器的 `processLabel`。Android 使用 PID 的字符串形式，鸿蒙优先使用 `processName`，缺失时显示 `pid-<进程号>`。原始数值 `pid` 独立保留。`@scrcpy-plus/ui-log-viewer` 是唯一保留缓存（达到 11,000 条时移除最早 1,000 条），`snapshot` 按所选范围复制当前命中或所有完整消息。清除清空保留记录，重启重新连接并清空桌面缓冲，不清除设备日志。主文档重载、崩溃或 HDC 路由失效将撤销旧 Shell/HiLog 与正在打开的连接。右键复制取实际触发行的字面消息，避免淘汰后旧行索引错位。
- `layout/Layout.tsx` 根据页面可用宽度（1000px阈值）在三栏与树/预览双栏之间切换；紧凑属性抽屉只有一个 Detail 实例，紧凑 resize 不覆盖三项已保存 weights。刷新串行完成截图解码与 XML 解析，按设备会话丢弃迟到结果；UiSplitPane 子元素先过滤空节点。xmldom0.9 已提供只读 children，不再写入该属性；节点变换只遍历元素。
- 布局预览在图片解码并设定 canvas 尺寸后挂载 image viewer，卸载清除 pointer/image 回调；树支持键盘选择，属性切换保留选中。WebView 保持活动页/目标双重检查、PID变更清选择，区分错误/无目标/无匹配，动作使用当前查询结果。
- [检查布局](../../../../docs/scrcpy-plus/integration.md#检查布局) 由 `layout/Inspection.tsx` 管理本次采集的逐项复核与原树定位。`lib/layoutInspection.ts` 校验坐标空间，按祖先、滚动视口和交集分类。Android 与鸿蒙复用 `Layout.tsx` 采集前后的截图比对。iOS 布局页通过 `ios:wdaSnapshot` 要求 `IosMirror` 在同一会话复核原图，`lib/iosInspection.ts` 将 XCTest 层级保留为屏幕点和原行号。自动化的层级读取不额外核对 PNG。
- [触点与名称](../../../../docs/scrcpy-plus/integration.md#触点与名称) 使用 `lib/layoutAccessibility.ts` 检查同一批可见节点。尺寸只用 XML 根节点密度、手填比例或 XCTest 屏幕点。名称只看同一交互区域的语义与文字，标识符不充当名称。`Inspection.tsx` 为两类检查分别保留当前采集的复核标记。
- [中英文对照](../../../../docs/scrcpy-plus/integration.md#中英文对照) 由设备与连接代次限定的 `useInspection` 在内存保留首张画面。`lib/layoutLocalization.ts` 只按唯一标识建议对应，`Localization.tsx` 在用户确认页面后展示两侧原始提示、手动对应和复核状态。每次刷新重建第二张结果。
- [文字对比度](../../../../docs/scrcpy-plus/integration.md#文字对比度) 的 `Contrast.tsx` 仅读取当前内存截图的原始像素，`lib/layoutContrast.ts` 在 5 × 5 邻域核对纯色与透明度，分开显示取样、人工校正和复核标记。无额外设备读取或持久化。
- [设备工具](../../../../docs/scrcpy-plus/device-tools.md)的一级入口为 `tools`，在 `workspace/DeviceTools.tsx` 使用 `DeviceSwitcher` 更改 `overviewTarget`。侧栏子入口与工具卡沿用 `workspace.ts` 的原页面，终端和日志仍由 `App.tsx` 的 `DeviceArea` 承载。USB iPhone 的文件卡跳到原 `shell` 页面，终端不可用。
- [测试项目](../../../../docs/scrcpy-plus/automation/workflows.md#从测试项目进入)保留 `projects` 和原 `devices` 两个偏好值。`App.tsx` 在同一位置切换 Panel 的 ID，`Devices` 持有唯一编辑器与会话轮询。入口间保持 `AutomationPanel.active`，不重新导入设备、订阅或自动结束录制。离开该编辑器时沿用既有清理逻辑。
- [首次投屏](../../../../docs/scrcpy-plus/first-mirror.md)由 `components/devices/FirstMirror.tsx` 复用 `Devices` 的发现结果、诊断和离线演示。初次恢复未设置 `panel` 的配置时内联显示，跳过和完成只额外保存 `firstMirrorDismissed`。已有 `getMirrorSessions` 可返回内存中的 `firstMirror` 阶段与连接代次。Android 匹配 `androidAttachment`，鸿蒙和 USB iPhone 匹配 `connectionGeneration`。`nativeMirror.ts` 核对画面确认和当前显示身份，`screencast.ts` 核对文档和有效采集租约。GUI 输入成功回执推进操作阶段，引导不记录坐标、文本或画面。
- 新增主面板通常需要同时修改 `App.tsx`、`workspace.ts` 的页面或分组定义、语言字典，状态逻辑按需要放入 `store/`。

## 投屏与输入链路

投屏工具的[按键映射](../../../../docs/scrcpy-plus/native-input.md#按键映射)共用 `screencast/components/MappedKeys.tsx` 和 `MappedKeysEditor.tsx`。只在本页面暂存按键和坐标。`screencast/lib/mappedKeyInput.ts` 在当前投屏输入面聚焦且未使用输入法或修饰键时接管已绑定的物理键。主进程通过 `nativeMirrorMappedKeys`、`screencastMappedKeys` 调用 `window/mappedKeys.ts`，按原文档、宿主、分栏版本和设备前台身份验证。每次启用签发独立 ID，后续按键不能指定设备或新坐标。`mappedKeysStopped` 通知原页面。适配器在既有 GUI 输入队列中复核，Android 与 iOS 见 `window/nativeMappedKeys.ts`，鸿蒙见 `hdc/captureSessions.ts` 的 `bindMappedCapture` 及 `mappedForeground.ts`。清理只针对原接触点，iOS 在松键时才提交手势。

USB Android 的「仅电脑显示」入口在 `native-mirror/DisplayPower.tsx`。`preload/main.ts` 将一次可信点击限定到对应方向。`window/nativeMirror.ts` 的 `androidDisplayPower` 按发送文档、焦点、分栏、GUI 生命周期及已绘制的画面代次选定后端。`devices/android.ts` 复核 USB 身份后，在原控制流上发送 scrcpy 显示电源指令。`devices/androidDisplayPower.ts` 按本次连接的写入结果与 scrcpy 3.3.3 的完整服务回执确认请求。恢复重试时先扣除先前未收到的同向回执。服务按序处理指令，确认恢复后才允许再次熄屏。结果由 `androidDisplayPowerState` 发回投屏，自动恢复无法确认时通过 `androidDisplayRecovery` 提醒主窗口。视频结束、GUI 被隐藏但自动化仍持有会话、后端关闭时都尝试恢复。异常断线另由手机端 scrcpy 清理进程尝试恢复。该功能没有自动化、CLI 或 MCP 入口。

USB Android 的反向复制入口在 `native-mirror/CopySelection.tsx`。`preload/main.ts` 只在可信的按钮点击分发期间转发一次读取，随时允许取消。主进程 `window/nativeMirror.ts` 的 `nativeMirrorSelection` 只接受本投屏页面的请求。`window/selectionCopy.ts` 在读取前和写入前检查焦点、分栏版本、会话、用户操作期限，写入电脑剪贴板后只返回状态。`devices/android.ts` 关闭 scrcpy 的剪贴板自动同步，复核 USB 连接、画面和 Android 用户。`devices/androidSelection.ts` 通过原连接临时运行随包的 `WorkspaceSelection.java`，仅读取前台允许复制的输入选区。清理时若连接身份无法复核，不会向另一台设备发送清理命令，原设备可能残留临时程序文件。没有自动化、CLI 或 MCP 读取入口。见[支持范围和验证方法](../../../../docs/scrcpy-plus/native-input.md)。

鸿蒙 USB 断连由 `devices/index.ts` 的 HDC 事件和设备发现结果交给 `window/screencast.ts` 的 `reconcileConnection`。只为仍由用户持有的窗口保留最多 60 秒等待期。旧页面、输入队列和自动化租约立即失效。设备键、型号、品牌和连接类型须匹配，对等待中的窗口，已接受的 HDC 跟踪轮询（含清单未变）通过 `trackerSnapshot` 触发设备参数复核。与常规发现共享正在进行的读取，每次实际读取只确认一次，无需等待 Android 或 iOS。全平台发现只返回本次读取的快照，不能用后续跟踪结果替换。等候期间断开或发生键冲突的目标从本次清单移除，自动化操作须重新发现后才能使用新连接。连续两次独立读取确认同一新连接代次就绪后立即重载原窗口。再次掉线、目标冲突或发现失败均中断连续确认。该规则仅适用于桌面自动恢复，真机脚本主动重投仍单独核实连接稳定和测试页。新页面导航提交后重新注册自动化会话。等待时关闭窗口、切换 HDC 服务或失去 GUI 所有权均不自动续播。

`captureDriver.ts` 在首次 JPEG 派发时记录控制通道。停止回执丢失后，最终关闭只在进程号、启动时间、设备路由、原生投屏占用和控制通道的独占性均可核实时补发一次停止。无法确认时保留原租约。恢复窗口或旧路由、旧通道的清理尚未确认时，`captureSessions.existingControlOnly` 约束 `uitestDriverPool.ts` 的共享初始化与写入，读界面也不能借此重置调试进程。鸿蒙自动化清理默认等待 15 秒。用 `test/echo-uitest-bootstrap.test.cjs` 和 `test/screencast-window-lifecycle.test.cjs` 覆盖相关时序。

掉线时，`CaptureRoutePending` 表示停止动作仍依赖新路由。仅恢复中的原窗口可暂缓核对旧租约。窗口销毁、主动关闭、退出和显式拒绝仍须报告无法确认的清理。重连首帧与旧租约停止分别记录，JPEG 预览早到不能解除启动期间的写保护。

`captureSessions.acquireCapture` 对恢复中的投屏只重试一次只读握手。两次 `UITEST_TRANSPORT` 后才考虑专用恢复。原窗口、原主文档持有者、新路由、独占的旧 JPEG 租约和无未释放触摸必须同时成立。`uitestDriverPool` 阻止并发控制请求。`controlRecovery` 核对开机标识（不可读时核对 `uptime -s` 的有效开机时间，允许秒级取整造成的 1 秒差异）、命令、进程号、启动时刻、控制连接与原生套接字。停止与启动前在设备端再检查，确认原进程消失后释放旧 JPEG 的停止责任。每个旧租约至多尝试一次，替代进程和通道须通过核对才能开始采集。普通查询、预热和后台自动化不能使用此恢复路径。

```text
src/renderer/screencast/store.ts 创建 ScreencastClient(connectKey)
  → main.createCaptureSession(connectKey) 核对发送窗口的目标键与 HDC 连接代际，签发绑定该路由的 token
  → main.startCaptureScreen(sessionId, scale, generation, preferVideo)
  → captureSessions.ts 校验原文档、按设备串行真实 stop/start
  → uitest.ts 单次初始化并缓存 CaptureUiDriver
  → CaptureUiDriver 优先 NativeVideo；不可用则 UiDriver JPEG
  → 回调经可释放 CaptureScope
  → 原 frame.send('captureScreen', sessionId, generation, image, metadata?)
  → H264Decoder/WebCodecs 或 JPEG loadImage → 共用 Canvas paint()

Canvas pointer 事件
  → getPointer() 计算设备坐标
  → main.touchDown / touchMove / touchUp
  → src/main/lib/hdc/uitest.ts → UiDriver
```

`getUiDriver()` 通过 `ScopedCaptureUiDriver` 向 `CaptureUiDriver` 传入 `uitestkit_sdk/uitest_agent_v1.1.3.so`、版本和 SHA-256，按设备缓存并合并并发初始化。文件名、版本和摘要由 `UiDriver.bundledAgentFile`、`bundledAgentVersion` 和 `bundledAgentSha256` 统一提供。待升级的活动守护先核对本地文件再进入前台恢复，发送前再次核对。

`captureSessions.ts` 的每设备队列等待真实 UiDriver 操作完成，不因 renderer 消失或超时 race 提前放行。`CaptureUiDriver` 通过公共 on/off 精确管理自身捕获监听；关闭、导航、崩溃和 stop 请求立即本地退订，迟到启动完成后再补偿停止。stop 拒绝保留待确认 lease；前台下一 start 遇到明确控制传输错误时可尝试一次受限恢复，其他错误继续保留 lease。stop 的 stopped/released/obsolete 分别表示本 lease 停止已确认、仅释放无 lease token、旧 token 已失效，不能混称设备已停。`test/capture-sessions.test.cjs` 与 handler 回归保留真实依赖方法验证这些边界。

`hdc/controlRecovery.ts` 记录普通控制 daemon 的 PID 和 `/proc` starttime，恢复前先结束本应用原生流和控制连接；拒绝替换后的进程、其他原生捕获或 TCP 8012 活跃连接。只终止仍匹配的单个控制进程，并确认消失后才由 `UiDriver.clearStoppedCapture` 清除私有捕获回调，再重新初始化。每条恢复检查通过 `finiteShell` 限制为 5 秒；ps 及独立 IPv4/IPv6 表要求命令完成标记并校验数据行，部分读取不能证明无其他客户端。后台准备、普通输入、关闭窗口均不主动重置控制服务，未知结果输入不重放。SDK 检查结果必须有明确标记，错误或空输出不能被当作 SDK 缺失。初始 HDC shell/转发仍无统一截止，不能将上述预算外推为完整启动期限。

投屏工具栏共用 `renderer/components/ReportTools.tsx`。每个文档通过 `setReportRewind` 单独开启[画面回溯](../../../../docs/scrcpy-plus/report-rewind.md)，`renderer/lib/rewindCapture.ts` 只从该分栏的报告画布采样。`rewindBuffer.ts` 限制时间、帧数和容量，`ReportClip.tsx` 预览选区。保存时仅将明确勾选的范围交给 `saveProblemReport`。主进程 `automation/reportActions.ts` 分开管理回溯与操作记录，文档退役时撤销两者，`reportRewindStopped` 通知投屏页释放画面并使旧附件失效。

[投屏复现草稿](../../../../docs/scrcpy-plus/mirror-reproduction.md)由 `renderer/components/MirrorDraft.tsx` 复用最近操作选区。`reportActions.ts` 区分隐藏的输入、按键和起止点重合的待确认手势。`reportDetails` 只为有效历史附加平台，`mirrorReproduction.ts` 按原编号取摘要并校验补录字段。复制前使用 `parseWorkflow` 校验完整脚本，投屏页不调用 `phoneWorkflow`。在主窗口应用带 `reproduction` 的 JSON 后，`AutomationPanel` 清空目标与变量绑定。

投屏工具栏的「记录问题」共用 `renderer/components/ProblemReport.tsx`。`window/problemReport.ts` 的 `reportDetails` 从发起投屏的主 frame 识别设备，并按后端实例或文档代次复核读取。`saveProblemReport` 接收预览文字、可选 PNG 和附件校验令牌，由主进程选择路径并原子保存离线 HTML。`window/reportLogs.ts` 的 `reportLogs` 通过 `requestReportLogs` / `replyReportLogs` 向工作区请求已筛选的消息，读取和写盘前都核对文档、ADB 连接或 HDC 代次。合并分栏复用原投屏文档，截图仅从当前分栏有效画布读取。`setReportRecording` 单独启停 `automation/reportActions.ts` 的内存记录。`nativeMirrorInput`、`screencastInput`、`screencastKey` 和鸿蒙触控在确认发送后才提交去除原文的动作。`reportDetails` 在查询环境前冻结最近 50 步，停用或文档退役后 `reportRecordingStopped` 清除预览，并使旧令牌失效。`ScreencastClient.subscribeState` 提供 loading/ready/failed；连续三次已结算启动仍无首图时停止自动重试，界面显示「暂时无法连接」和「重试」。`screencast/App.tsx` 的目标读取失败和 `components/Screencast.tsx` 的采集失败共用 `ScreencastStatus`，由公共 `MirrorStatus` 渲染标题、提示和操作。运行 `node script/check-harmony-mirror.mjs` 验证双语、双主题和重试。手动重试重新计数，真实画面绘制才进入 ready；只有启动成功结算且已绘图才清零失败次数，预览后的启动拒绝仍计入失败并恢复 loading。组件销毁退订状态；此上限不能处理底层 Promise 永不结算的 HDC 准备阶段。验证见 `docs/maintenance/screencast-control-timeout.md`。

`CaptureUiDriver` 先用只读 `getDisplaySize` 准备控制服务，再启动本会话的实时 JPEG 预览，原生取流成功后才停止该 JPEG。首帧静止沉默继续沿用 JPEG；不会发送无归属的 JPEG stop。JPEG 尝试发出即标记可能活动，stop 失败继续保留状态；原生与 JPEG 的停止独立尝试。HDC 客户端的 `UiDriver` 控制 RPC 默认 10 秒、JPEG stop 回复 3 秒、TCP 连接 3 秒、Driver.create 1 秒截止；断开/超时/主动关闭拒绝全部等待、销毁旧 socket，下次调用重新握手。未知结果命令不自动重发，不把超时当作停止确认。HDC shell/SDK 准备尚未全部有限化，不能将 RPC 截止外推为整个启动链路的总时限。证据见 `docs/maintenance/screencast-first-frame-recovery.md` 和 `docs/maintenance/screencast-static-start.md`。

原生首帧判定排除配置包。首帧 5 秒沉默使用专门错误，先尝试有 2 秒截止的 onEnd，随后按原有所有权规则确认清理；本次直接沿用 JPEG，不再扫描其余库，也不删除已成功的兼容提示。renderer 在收到非配置视频但尚未绘制 H.264 时保留独立的 5 秒恢复条件，JPEG 预览不取消该等待；真实 H.264 绘制后丢弃迟到 JPEG。此策略保障首图，不保证静止固件能输出原生视频。

`nativeVideo.ts` 用现有 HDC 命令创建会话独占的原生扩展副本/进程/转发，以 Node 内置 HTTP/2 读 gRPC；`nativeVideoProtocol.ts` 负责 8 MiB 上限的消息拆包和 protobuf 字段。正式应用传入 `resources/native-video`，由 `nativeVideoResources.ts` 检查设备 ABI/UITest 版本及本地 ELF/SHA-256，再按清单上传候选库到随机会话名称、核对手机端 SHA-256 并启动；失败后确认清理才试下一个，通过 nativeVideoPreference.ts 在桌面持久化已成功候选提示，按设备、ABI、UITest、固件及资源清单隔离；缓存命中仍校验 ELF/哈希和实际握手，失效时清除并重探。不依赖或覆盖手机预装库，手机端不保留永久库缓存；仅未传资源目录的旧调用兼容原有库路径。停止优先调用 onEnd，再终止并核对本会话随机扩展名的进程，最后移除自己的转发和副本；HDC 错误或清理不确认时保留 lease。 `nativeVideoOwnership.ts` 在用户数据目录按 HDC endpoint/target 分隔持久化桌面 PID、设备 PID/starttime、随机扩展名及转发端口；前台控制初始化/恢复可原子认领已退出桌面进程的记录，校验设备身份后精确回收。后台不回收；发现待回收记录时跳过 native 预热，前台复用缓存/初始化中的 driver 仍回收。活跃桌面 PID、身份变化或清单不完整均拒绝；损坏 JSON/字段隔离保留，不授权远端清理且不阻塞其他合法记录，I/O 失败仍拒绝。停止确认后才清除记录。恢复删除转发前要求完整 Unix socket 表确认没有其他 native listener。旧版无记录残留及首次记录写入前的崩溃不能自动认领，详见 `docs/maintenance/screencast-orphan-recovery.md`。桌面无 Java 运行时。`H264Decoder.ts` 缓存 SPS/PPS、等待关键帧，解码队列积压时重建并等待下一关键帧；Canvas 只保留一个待绘制最新 VideoFrame，并关闭被替换的帧。缺失 WebCodecs 时请求 JPEG；视频流中断时每个 ScreencastClient 经原设备队列重连一次 H.264，再次流错误才单向回退 JPEG；真正解码失败仍立即回退，旧 generation 的错误被忽略。原生服务请求帧率为 120，实际速率受设备/内容限制，不能当作实际 120 FPS 承诺；同分辨率的当前设备帧率与中断恢复证据见 `docs/maintenance/screencast-fps-tuning.md`。准备、候选探测与流错误在主进程保留原因日志。新 driver 先用 initializeControl 验证和复用健康控制服务；生产 CaptureUiDriver 始终禁止 UiDriver 广域停止，初始恢复和 SDK 更新统一通过已记录 PID/starttime 的受限恢复。SDK检查识别新版`@v兼容版本#实际版本`标记；按主/次版本区分1.1 TCP与1.2 Unix协议族，同族较新补丁复用；无活动daemon时异族切换到随包agent，存在任何UITest PID且协议族不兼容时抛出不可自动恢复的错误，避免TCP保护遗漏外部Unix客户端。未知/冲突标记拒绝更新。后台初始化及缓存 driver 准备重连不重置已有 daemon。自己的新 daemon 启动不再固定 sleep，而以 3 秒预算尝试初始握手，普通输入不重放。连续两次确认候选扩展已退出时快速结束套接字等待，活进程继续等待。设备版本查询必须排在控制准备之后，以免短暂 uitest --version 进程干扰 pidof 判断。详见 docs/maintenance/screencast-start-latency.md。

在 Windows 上，`nativeVideoOwnership.ts` 对每条待认领记录的规范路径求摘要，短时独占对应的命名管道。管道不传递数据。占用时跳过这条记录，其他监听错误中止恢复。读取并校验记录后，核对原持有者和前一次认领者的进程状态，再改名到当前 PID 并释放管道。后续设备清理仍由持久记录保护，清理失败可由当前进程或退出后的新进程重试。见[并发恢复记录](../../../../docs/maintenance/screencast-orphan-recovery.md#windows-并发认领2027-01-02)。

`vendor/native-video/manifest.json` 固定官方 SDK 归档和六个 ARM64 候选库的版本、大小及哈希；`script/native-video-resources.mjs` 使用 Node 解压指定条目，`script/build.mjs` 只复制清单内原生库和来源/许可文件。构建和运行均不执行 Java，归档 JAR 不进入应用包。兼容范围与验收见 `docs/maintenance/native-video-deployment.md`。

`nativeVideoRecovery.ts` 补充跨电脑受限恢复：仅前台调用 `recoverOrphans(true)`，在本机 journal 清理后、无自身 standby/其他活跃本机记录时检查完整启动命令、清单内库哈希、PID/starttime、单个空闲视频 listener 与 IPv4/IPv6 控制连接。一秒后确认相同身份，设备端 shell 再核对后精确终止；不依赖旧电脑 journal、awk 或 `/proc/<pid>/fd` 权限，不清理其他主机转发。后台不触发，当前实例并发检查合并。只读预检异常仅跳过跨电脑接管，让健康控制/JPEG 仍可使用；终止命令及后续清理失败继续阻断。socket 表头同时接受 Linux 与 HarmonyOS 的 Protocol/Proto、St/State；未知状态拒绝。控制恢复先关闭自己的失效连接，避免把它误判为另一个客户端。shell 检查到 kill 仍有极短竞态，无 pidfd 原子保证；范围见 `docs/maintenance/windows-cross-host-capture.md`。

HDC 跟踪或设备代次失效后，原生会话通过旧 gRPC 连接尝试停止，再从同端点的当前设备路由核对原资源。当前 HDC 上该设备没有指向原生视频套接字的转发，且随机扩展名、PID 和 starttime 均匹配时，设备端在终止前复核进程与 Unix socket 连接。能读取的 `boot_id` 变化时拒绝回收。固件拒绝读取时，发出终止前的进程身份只能在同一代路由上继续用于核对空进程表、停止回执丢失或临时库移除失败。进程退出和临时库移除均确认后释放主动回收的会话。回收路径不修改转发表。其他 HDC 主机不受本机转发表约束，设备端连接快照及 shell 的 PID 核对与信号之间仍有短暂竞态。

定位投屏问题时：

- 帧解码入口：`ScreencastClient.ts` 的 `videoFrame()` / `draw()`，共同进入 `paint()`；JPEG 只保留一张待解码最新帧。图像加载辅助在同目录 `util.ts`，视频解码在 `H264Decoder.ts`。性能与部署边界见 `docs/maintenance/screencast-video-design.md`。
- 触摸映射：`getPointer()` 先按帧宽高比算 CSS 容器内的实际图像区域，再按百分比映射到 `getDisplaySize()` 返回的设备尺寸。请求 `scale` 与实际流缩放可能不同。
- 首帧或帧尺寸变化时重新查询设备尺寸；尺寸必须是正整数。坐标上限为 width/height 减一。没有有效尺寸时不发送触摸。
- `isDrawing` 让绘制和尺寸查询串行进行，期间新帧会跳过；它不是帧队列。改动时注意异步旧帧覆盖新状态。
- 客户端用局部队列合并缩放，主进程提供跨 renderer 的设备顺序；帧须同时匹配 sessionId 与启动 generation。本次启动未出图或创建/start 拒绝后五秒重试，`ready` 只代表首次成功绘制。`destroy(): void` 清除重试、退订帧/指针监听、取消图片加载，并立即发送 session stop 以便主进程本地失效；创建回复迟到时也释放 token。不能撤销已发送的设备请求，永不返回时仍不能确认远端停止。
- `loadImage(url, signal?)` 清理图片处理器并支持取消；客户端在 finally 中释放 Blob URL。无设备生命周期回归见 `test/screencast-lifecycle.test.cjs`，真实捕获和原应用问题的验收边界见 `docs/maintenance/M2-3-recovery.md`。
- `src/renderer/screencast/components/Screencast.tsx` 等首帧 ready 后挂载 Canvas，并处理拖入 HAP；`lib/fitWindow.ts` 观察实际帧比例和容器尺寸，首帧/比例变化时通过 preload 的 `fitScreencast` 报告尺寸及实测窗口界面占用。主进程 `window/screencast.ts` 只接受当前投屏主文档，按当前窗口面积、画面比例和显示器可用 DIP 空间调整窗口；最大化/全屏保持不动。相同比例的帧、分辨率档位和普通手动缩放不反复调整窗口。Canvas 的 CSS 尺寸始终按比例计算，低分辨率画面也可填满适配后的窗口，触摸坐标由 `src/renderer/screencast/lib/pointerPosition.ts` 按实际画面矩形和设备显示尺寸换算，按下、移动和释放由 `ScreencastClient` 发送。卸载时取消尺寸观察与待执行回调。同目录的 `Toolbar.tsx` 提供缩放、按键、PNG 导出、置顶和全屏；文本输入由画面键盘与粘贴处理。
- `mirrors.capture` 从 `getMergedMirrorWindow` 取得当前合并窗口，通过系统窗口源 ID 选取含各 WebContentsView 与原生标题栏的整窗 PNG，经二进制 artifact 返回 CLI/MCP。
- Android、鸿蒙和 USB iPhone 投屏共用双滑杆按钮和工具面板。Android 的返回、主界面、音量加减复用 nativeMirrorInput，仅在已连接时启用。按钮通过 React portal 挂到 body，常驻标题栏。独立窗口在 macOS 靠右、Windows 靠左，距边缘 8 个逻辑像素；合并窗口的按钮靠各自分栏右侧。面板在按钮下方同侧展开，浮层空白处允许画面输入。Tab 可进入面板，Escape 收起并将焦点还给入口。鼠标离开工具区 2 秒后自动收起面板，键盘操作或编辑选择框期间暂停计时。
- 工具面板使用 160ms opacity 过渡；面板收起时立即设 inert/aria-hidden 并禁用指针，淡出结束后 CSS visibility 隐藏，不用 display:none 截断动画。快速反向切换由 CSS 接续当前透明度，减少动态效果偏好下取消过渡。
- 画质只提供原画（scale=1）和流畅（scale=0.5），不承诺固定FPS；选择框保留原生语义，使用可样式化picker统一毛玻璃外观。screencast/store.ts在初始化捕获前按原生整数缩放档位兼容旧比例（0.5/0.6→0.5，0.7～1→1），非法值默认原画；切换只保存规范值，同档位不重启。
- ScreencastClient.getCaptureStats返回当前generation的成功Canvas绘制计数和实际格式，start/destroy清空。Toolbar仅展开时按1秒interval与performance.now差值计算FPS，generation改变/未出帧显示等待或破折号，无新增帧归零；收起/卸载清理interval。它不是编码目标或显示器呈现速率，无额外设备采集/IPC或逐帧React更新。状态和画质成组换行，控件统一28px垂直居中；选择框禁用组件默认三角，仅使用单个可样式化picker箭头。
- 工具栏已移除 T 文本输入按钮、prompt 和等待状态，专用 `inputText` IPC/类型/preload 桥接也已删除；文本统一由局部键盘与 `screencastInput` 会话接口发送。`test/text-input-toolbar.test.cjs` 保留工具栏显隐、焦点和 FPS 回归，原弹窗相关用例随已删除功能移除。
- `ScreencastInput.ts` 在 Canvas 同容器挂载局部 textarea，获得焦点后接收 IME/键盘及原生 paste 事件，失焦、重新点击、失败和销毁时清理待发送内容。`ScreencastClient.input` 经 `screencastInput(sessionId, action)` 桥接；`captureSessions.withCaptureInput/withCaptureTouch` 校验当前文档与会话，触摸和文本串行，关闭/重启中止有限 shell 等待。输入队列上限 64，释放触摸不因满队列丢弃。`hdc/screencastInput.ts` 安全编码文本（UTF-8 64 KiB 上限、拒绝 NUL），按键校验后用 `uinput -K`，10 秒截止/错误检测且不重放。输入 IPC 直接注册以避免通用参数日志记录文本。
- Ctrl/Cmd+C/X 在手机内复制/剪切时只读电脑剪贴板快照，设备操作成功后标记手机来源；Ctrl/Cmd+V 在同一队列中自动选择手机内容，电脑剪贴板文本与快照不同则切回电脑文本。快照读取有 1.5 秒截止，焦点代次失效立即结束等待，迟到结果不改变路由。原生 paste 事件共用逻辑，键盘快捷键直接读取以支持电脑空剪贴板。右键菜单可复制、剪切、自动粘贴或显式选择电脑/手机来源；右键按下保留 textarea 焦点，取消菜单后仍可打字。旧 Shift+V 保留为手机粘贴兼容入口。没有后台轮询、桌面剪贴板写入或跨会话持久化；实体手机复制、电脑重复复制相同文本无法从快照检测，菜单可手动选择。当前仍不支持手机到电脑复制。
- 捕获 lease 记录已派发触摸的最后位置；关闭或换代时即使普通队列中的 touchUp 已失效，仍在真实 stop 前补发释放。释放失败保留 lease 并阻止替换捕获，后续清理可重试。`screencastEdit.ts` 将原生菜单的 selectAll/delete 通过主进程→renderer `screencastEdit` 事件交给投屏处理；键盘接管焦点时转发到手机，否则保留本地输入框编辑。其他窗口仍用 Electron 原生编辑。
- 全屏请求作用于 Canvas 的父容器，以保留 textarea 输入焦点；全屏只跳过窗口尺寸适配，仍更新 Canvas CSS 尺寸。验收与限制见 `docs/maintenance/screencast-input.md`。

## UI 和生成文件

- 使用 React 函数组件、`mobx-react-lite` 的 `observer`、UI 组件的 React 封装和局部 `.module.scss`；CSS Modules 配置为 `camelCaseOnly`。
- 主窗口门户反馈使用普通 `workspace/MainFeedback.scss`，由 `html[data-workspace-window='true']` 限定样式与主题；不要改成未消费导出的 CSS Module 副作用导入，生产构建可能移除这些规则。`script/check-main-feedback.cjs` 验证构建后的实际通知样式与作用域隔离。
- `src/common/util.ts` 注册独立 `en-US` / `zh-CN` 业务词典，与 `src/share/common/langs` 合并；`t()` 在缺词时兜底英文，未知 key 原样显示。主进程启动解析已保存/系统语言；renderer 在页面懒加载前同步 i18n、HTML lang 和 UiModal。设置页语言保存后，主进程广播有效语言，菜单与已打开窗口立即更新。开发步骤与检查器边界见[国际化开发流程](internationalization.md)。
- 主进程通过 `src/main/lib/JsonFileStore.ts` 保存工作区、设置、投屏、窗口布局、自动化脚本和文件恢复记录。`get`、`each` 和每个 `change` 订阅者都获得独立的对象副本。`set` 同步替换 JSON 文件后才更新内存并发布变更，IPC 处理器随后返回成功回执。写入失败时保留原值，不发通知。首次读取遇到权限或 I/O 错误时可暂用默认值，后续操作会重试读取，仍无法读取时拒绝写入。单个订阅者抛错会记录错误，其他订阅者和成功回执不受影响。窗口移动和缩放暂存最近的几何数据，平时合并写入，关闭或销毁时提交最后一份快照。回归见 `test/settings-persistence.test.cjs`、`test/desktop-profile-stores.test.cjs` 和 `test/shared-window-lifecycle.test.cjs`。
- 1.0.5 主窗口语义 token 集中在 `workspace/Workspace.module.scss`，由 workspace 根的 data-theme 选择；主窗口拥有的反馈由 `useMainFeedback` 加显式作用域。关于、应用日志和 Electron 进程管理器使用 `share/renderer/tool-window/` 局部 token；不向独立投屏/升级窗口或共享全局主题扩散。旧主 Toolbar/Tabs/Target/SettingsModal 已由工作台、DeviceSwitcher 与独立设置页替代。主窗口原生选择框统一使用 `workspace/SelectControl` 的 SVG 箭头与留白，设备摘要复用同一箭头；保留原生键盘和下拉行为。
- 本地 `@scrcpy-plus/ui-data-grid` 的可选 `rowHeight` 同步 CSS 与虚拟滚动位置；默认 20px 保持兼容，应用列表显式用 32px，调试列表和独立进程工具用 28px。不能只改行 CSS 高度。应用列表、设备进程、WebView 和独立进程工具通过 `rowAccessibility` 提供行标签和数据属性，表格负责虚拟滚动和键盘焦点。列格式化用 `format`，保留数值排序。详见[表格适配](../../../../vendor/README.md#数据表格-本地适配)。
- 独立进程工具的 store 由窗口组件显式启动/停止轮询，图表忽略卸载后的采样；应用日志卸载时取消订阅及待渲染帧，忽略迟到的快照。
- 共享主题源是 `src/common/theme.json`，`npm run gen:theme` 生成 `src/renderer/theme.scss` 与 `src/common/theme.ts`。
- 图标名来自 `src/renderer/icon/*.svg`；`npm run gen:icon` 用本仓 Node 脚本生成 `src/renderer/icon.css`。界面图标随文字颜色显示，Windows 正文与控件使用系统字体栈。
- Prettier 配置为无分号、单引号、80 列；避免为局部任务运行全仓库重写格式。

## 投屏后台准备与退出

Android 和鸿蒙只在前台投屏时请求保持亮屏。`devices/android.ts` 的 `AndroidMirror.start` 传入 `stayAwake` 和 `cleanup`，手机端 scrcpy 负责恢复接电策略。`hdc/captureSessions.ts` 创建采集 lease 时启动 `captureKeepAwake.ts`，JPEG 与原生视频共用这一任务。每次通过原设备路由调用 `power-shell timeout`，手机在同一条命令内覆盖并恢复运行时计时。按 `CaptureScope` 和路由的取消信号停用心跳，已发出的命令有独立截止。关闭或替换不跨设备补发命令。设置 `SCRCPY_PLUS_CAPTURE_TRACE=1` 后可查看 `keep-awake.refreshed` 和 `keep-awake.stopped`，前者只代表两步回执齐全，亮屏仍需真机确认。

`main/index.ts` 在 HDC 初始化后启动 `lib/screencastPreparation.ts`，监听已有主窗口/投屏 store 和 HDC 的内部 `deviceEvents`（列举、add/remove）。`hdc/captureWarmup.ts` 只对选中且在线设备每代准备一次，待用服务 TTL 为 60 秒；选择变化、断连和退出使代次失效，不循环预热，无新增 renderer IPC。

`captureSessions.prepareCapture` 与前台 start/stop 共用设备队列，记录待用资源的 owner/ready 状态；点击在准备后原子转移到 capture lease，取消/过期不得停止已接管的流，清理未确认则阻止再启动。`NativeVideo.prepare` 只校验/上传/加载候选和建立转发，不发 onStart；每个候选部署前重新核对 socket 占用，监听就绪、准备完成和正式 start 均核对本会话扩展进程仍存在后取流，尺寸不匹配重建。监听成功只记内存提示，真实流成功才持久化兼容提示。控制初始化必须先于 UITest 版本探测。

退出处理立即取消预热并调用 shutdownCaptures 撤销帧路由，等待两者全部结算。可选 HDC shutdown 进入 `will-quit` 后执行一次，核实本地进程确实拥有预期默认端口的 HDC 监听后再发送停止信号。共享 relaunch 使用 app.quit 参与清理，主窗口 before-quit 后不因投屏可见而隐藏阻断退出。控制 HDC 准备尚无统一总截止，因此退出最多等待 10 秒，超时记录清理未确认并 app.exit 真正终止进程，避免迟到任务继续部署；远端资源或外部 HDC 子进程可能遗留，不宣称清理成功。证据见 docs/maintenance/screencast-pr56-review.md。

跨电脑终止前脚本使用设备 `flock` 串行化恢复，锁文件固定保留防止 inode 分裂；Harmony shell 以 stdin 继承锁（所有 read 使用 here-doc）。不支持 flock 或锁忙时跳过接管，已被其他恢复移除则不重复清理。原生客户端未参与该锁，连接与信号之间仍有短竞态。

## Agent 自动化服务与 CLI

桌面 `phoneWorkflow` 的 `run`、MCP 的 `phone_test` 和 `phone_replay` 可在运行参数传 `requireAssertions`，CLI 对应 `workflow run --require-assertions`。这是可选的整批预检，不写入脚本。`common/automation/workflowProject.ts` 的 `workflowRequirements` 供编辑器和 `automation/projectPreflight.ts` 复用，按平台检查映射与业务断言。主进程或独立客户端使用本轮设备清单核对全部目标，缺少适用断言时返回 `missing-assertion`，不申请会话。见[严格断言](../../../../docs/scrcpy-plus/automation/workflows.md#要求每台设备都执行断言)。

桌面「安装项目应用」从 `AutomationPanel.tsx` 冻结所选目标，`DeploymentDialog.tsx` 通过 preload 的 `projectDeployment` 调用 `mcpDesktop.ts` 注册的主窗口 IPC。`src/main/lib/deployment/` 使用 `parseProject`、`mappedApp`、原生选包、受限 ZIP 元数据和一次性预览 ID。Android 上传及安装前复核连接与当前用户。鸿蒙 HAP 在 HDC 安装派发前复核连接代次，并在同一连接回读应用和版本。iPhone 接收用户已签名的 IPA，借助配套的 `native/ios-device/workspace.py` 对指定 Bundle ID 做配对查询，在连接应用服务、AFC 上传及安装派发前核对 USB 连接编号。默认安装路径与逐台结果仅在会话内使用。启用测试环境后，主进程在 `data/project-packages.json` 按环境 UUID、别名、平台与标识记录路径和摘要。打开部署时通过 `restore` 复核内容与目标，重新生成一次性预览。详见[项目部署](../../../../docs/scrcpy-plus/automation/deployment.md)。

部署结束后，`DeploymentDialog` 只预选 `smokeEvidence` 核实的设备。主窗口确认 `phoneWorkflow` 的 `run.deploymentId` 后，`ProjectDeployment.takeSmoke` 一次性移交原计划。`deploymentSmoke.ts` 复用工作流执行器，按原连接、系统用户、标识、版本和构建号逐台复查，`WorkflowRetry` 只为当前失败重跑保留同一计划。选择开启历史时，`workflowHistory.ts` 另投影部署序号、平台、版本、应用摘要和逐步状态，排除应用标识、设备标识和输入值。

`WorkflowHistory.tsx` 的「比较应用版本」将已读取的历史交给 `VersionComparison.tsx`。`common/automation/versionComparison.ts` 按完整脚本摘要和应用摘要筛选，要求显式确认同平台的设备或场景配对，按步骤保留两次原结论。部署序号只在单次部署内有效，缺测不推断为通过或失败。比较与复制不发设备命令、不写历史。

「多端投屏」的 `packages/PackageAnalysis.tsx` 打开[离线安装包分析](../../../../docs/scrcpy-plus/package-analysis.md)。`src/preload/main.ts` 仅通过 Electron `webUtils` 将原生 File 转为路径。`main/lib/packageAnalysis/ipc.ts` 限制主文档、单任务和请求编号，处理 `analyzePackage`、`cancelPackageAnalysis` 和退出清理。`archive.ts` 分块检查 ZIP 和摘要，`analyze.ts` 只返回元数据、包内路径和大小等静态信息，APK 与部署共用二进制清单读取逻辑。分析器拦截安装拖放。

安装包分析的 `packageAnalysis/hap.ts` 仅从 HAP 根 `module.json` 投影 Stage 字段和权限范围，复用部署的重复键校验。旧式 `config.json` 或缺少清单时保留文件分析结果，声明缺证与显式空列表分开。

`packageAnalysis/ipa.ts` 只从唯一顶层应用及其可识别扩展分别读取 `Info.plist`，`plist.ts` 复用部署的顶层字段投影，`mach.ts` 仅检查 Mach-O 头和架构表。无唯一主应用时保留包内文件分析，禁止借用其他应用的信息。

`packages/PackageAnalysis.tsx` 顺序读取两份本地包。第二份取消后保留首份报告。`packages/compare.ts` 按格式、标识和已知模块名限制比较，按权限名、路径和内容摘要分别计算变化。`PackageComparison.tsx` 展示可筛选的文件差异、体积来源及缺证，比较无需新 IPC 或历史存储。

`src/main/automation/profile.ts` 在主入口最先配置产品名和显式 profile，必须早于 store 和单实例锁。`src/main/index.ts` 在 ready 阶段建立 `runtime.ts`/`service.ts`，向 `lifecycle.ts` 注册 `server.ts` 的启动回调，然后绑定工作区设备事件，`lifecycle.ts` 负责启动中退出和正常关闭。GUI IPC 仍保持既有校验，自动化只通过已注册 schema 调用；已开放状态、发现、会话 lease、截图和输入。`controller.ts`/`sessions.ts` 共享 GUI 与自动化 owner；窗口通过注入的 hooks 保留 sender 检查，GUI 关窗若有 lease 则隐藏；实际销毁才释放。`frameBridge.ts` 仅向已注册当前 mainFrame 请求画布截图，renderer `AutomationFrameSource.ts` 记录真实呈现序号/时间，`frames.ts` 保留已导出引用与动作后屏障。Android/Harmony 输入进入同设备门禁，Harmony trusted API 绑定真实捕获 lease；不伪造 IPC event。`wire.ts` 的有界二进制响应由 CLI 原子落盘。`src/common/automation/` 为机器契约及能力，`src/automation/{discovery,client,phoneClient}.ts` 负责服务发现、鉴权请求和手机操作请求。`src/cli/` 与 `src/mcp/` 通过这些模块访问服务，不加载设备库。`script/build-cli.mjs` 生成独立客户端包，`script/build.mjs` 纳入该步骤。当前范围与定位见 [维护记录](../../../../docs/maintenance/agent-automation.md)。

设备工作区命令按发现记录中的平台和 transport 分派。`automation/adapters/androidTools.ts` 复用 Android GUI 后端，USB iOS 的 `automation/adapters/iosTools.ts` 通过 `devices/ios-workspace-operations.ts` 复用桌面的设备助手、应用写入锁和 IPA 暂存登记。自动化运行时在成功发现设备断连时取消该设备的工作区请求，退出时等待助手结束并清理本机暂存的安装包。概览使用 lockdown。WDA 截屏和布局复用 nativeMirrors 的会话协调。`screen.snapshot` 导出设备原图，`screen.capture` 生成会话 frameId。`mirrors.*` 复用主窗口的布局与聚焦函数。

Android/Harmony 的 `automation/adapters/webTools.ts` 通过设备前台进程列出可检查页面，`devices/webviewDom.ts` 读取选定页面并输出有大小上限的 HTML。iOS 使用设备助手的 Web Inspector。`directoryListing.ts` 解析设备 shell 的目录条目，USB iPhone 由 AFC 或共享文稿服务提供目录。`usbPorts.ts` 跟踪每个实例创建的 Android/iOS 回环 TCP 映射，在断连和退出时回收。独立 CLI 包携带[可随包复制的 Agent 文档](../../scrcpy-plus-automation/SKILL.md)，装包测试逐项检查命令表。

独立 CLI/MCP 的交付入口是 `script/check-automation-package.mjs`。它只运行一次 `npm pack`，先由 `script/check-cli-notices.mjs` 根据干净构建和输入图核对包内成员与许可，再由 `script/lib/automation-package-check.mjs` 比对离线安装后的文件摘要并运行两个入口。`script/check-release-attachments.mjs` 在列出上传文件前复查同一份 tgz 的 SHA-256。桌面 ASAR 仍由 `script/pack.mjs` 单独调用 `checkEmbeddedMcp` 比对暂存的两个入口和依赖声明。

鸿蒙前台应用查询与桌面 WebView 共用 `hdc/foregroundBundle.ts`。部分系统的 `aa dump -a` 只有 AbilityRecord，缺少进程记录时会在同一设备连接上补查 `aa dump -r`，从同一条前台进程记录取应用名和 PID。

自动化 Harmony 工具通过 `DeviceOperationContext` 把目标和有限 shell/host 调用传给原 hdc/bundle/base 业务函数。查询不另写解析器，apps.info 仅读设备元数据；应用写操作核对退出/成功标记，不自动重试。`hdc/hostCommand.ts` 使用参数数组、显式 endpoint/target 和有界子进程清理；`automation/adapters/installSource.ts` 从验证过的文件描述符创建私有 HAP 暂存。GUI 未传 context 时保留原业务路径。

`installSource.ts` 返回设备结果 value 与独立 cleanupConfirmed，清理异常不覆盖设备结果；harmonyTools 将确认安装和清理状态分别交付。GUI 遥控器键仍经过统一输入门禁，保留既有方向、确定及应用切换键码。

`AutomationSessions.inUse` 通过窗口观察器提供统一的使用权判断，覆盖 GUI、自动化租约和首次启动中等待取得租约的请求。最后一位使用者退出或强制停止时，`sessions.ts` 立即撤销输入并保留清理记录。即使后端关闭失败、状态回到 `error`，旧租约也只能用于重试释放。标题栏关闭、投屏页停止和最后一份租约释放都等待 `closeBackend` 对应的后端清理。`cleanupState` 同步等待与失败状态。超时后的重试等待同一项关闭操作，确认关闭后按 leaseId 保留重复释放记录五分钟。原生窗口和鸿蒙窗口通过 `getMirrorSessions` 的 `cleanupOnly` 标志区分待清理与连接失败。此时不再提供窗口聚焦、重连或布局入口，`stopMirrorSession` 可显式重试停止，原生窗口的 `nativeMirrorState` 也传递该标志。

`CaptureScope.signal` 在 dispose 时取消原生视频启动/升档，传入 `NativeVideo.start` 与 `connectNativeVideo`；取消首帧等待仍走 onEnd 和 owned 资源清理。首帧已成功时取消监听不得抢先销毁返回的 stream。`SCRCPY_PLUS_CAPTURE_TRACE=1` 可启用 close/队列、首帧、onEnd、资源回收的时间点日志，默认关闭，不包含设备标识、命令、画面或原始错误；单设备隔离复现便于对应阶段。`onEnd-ended` 仅表示等待结束，必须看到 cleanup/close confirmed 才能确认释放。

鸿蒙布局、尺寸和捕获的驱动按 HDC 客户端和设备连接复用。设备移除只撤回该键，跟踪器失去连续性或服务换代则撤回对应服务会话。冷启动的设置、守护进程和端口映射，以及 JPEG 启动，在实际派发时核对作用域。同键重连等待旧启动写入的结果；普通输入和帧在失效时撤回，原控制连接用于已发操作的回执及清理。见 [UITest 驱动与采集归属](../../../../docs/maintenance/echo-migration.md#鸿蒙-uitest-驱动与采集归属)。

USB 拔插后如果旧 JPEG 控制连接已丢失，`captureSessions.ts` 将同一设备队列的新驱动交给旧租约执行停止确认。`controlRecovery.ts` 核对原 daemon 的 PID、启动时间及唯一控制连接，`captureDriver.ts` 核对 HDC 服务和通道未变。只有收到停止确认才释放旧租约。如果停止回执丢失，后续手动重试须先确认原进程仍在且没有其他连接。当前驱动通过显示尺寸查询重建通道，再次核对进程和唯一连接后才能停止旧采集。原生视频、未确认的触摸释放仍走各自的清理路径。

自动化 Harmony 工具：`automation/adapters/harmonyTools.ts` 固定设备并注入 `DeviceOperationContext`；共享 hdc/{base,bundle,port,uitest,hilog} 业务接收显式 context。`hostCommand.ts` 管理单次 HDC 子进程，`layoutXml.ts` 有界 XML，`oneShotShell.ts` 退出标记与输出截断；日志/布局通过 blob 二进制响应交由客户端写文件。

`src/mcp/index.ts` 经 stdio 暴露完整协议、九个简化工具或多设备自动化模式的十七个工具。`common/automation/mcp.ts` 定义配置、工具与权限映射，`mcp/options.ts` 校验启动参数。`src/automation/phoneSession.ts` 管理选机、临时租约和应用解析，`phoneLayout.ts` 解析 XML 和 XCTest JSON，筛选控件并生成编号列表。`src/mcp/phoneImage.ts` 为 MCP 在 PNG 上绘制编号。`src/automation/phone.ts` 负责动作前复核、一次派发与回执后的再观察。Android 短英文数字使用 scrcpy 直接注入，其余文本沿用粘贴。`main/automation/phoneClients.ts` 管理异常断开后的临时租约回收，`activity.ts` 在分发时按目标与会话生成临时代号，最多保留 30 条脱敏回执。`common/automation/activityClaim.ts` 校验客户端声明，`automation/client.ts` 按工具调用隔离可选的 `x-scrcpy-activity` 请求头。声明与桌面实际核验的画面分开显示，不参与鉴权。`McpActivityPanel` 通过主窗口 `mcpSetup` 读取列表，确认后以独立的 `clear-activity` 命令清空并重置代号。普通 CLI 协议命令与完整 MCP 仍使用持久客户端身份。

`src/automation/phoneHit.ts` 统一控件边界投影、中心像素和反向命中校验。编号点击、脚本的文字和资源 ID 点击、录制推荐、同步点击的按控件预览与确认都核对原中心、截图像素和设备取整后的落点。`phoneLayout.ts` 为此保留可见控件的边界，包括禁用控件。Android 的视频宽高只要有一轴不同，两个坐标都沿用服务端的矩阵转换和截断。`ios-layout.ts` 将 WDA 的异常可见性或启用标志记作 `availabilityUnknown`，这份布局仍可查看，但无法确认控件点击。文字可用类型消歧，同步跟随仍要求名称全局唯一。显式坐标和滑动沿用各自的输入路径。

「AI 助手」与「设置」共用 `App.tsx` 中的一个 Panel、`SettingsContent` 和带固定 key 的 `McpSettings`。切换入口保留轮询和测试状态。助手只通过 `mcpSetup.pendingDrafts` 获取有效数量，点击「审核草稿」才挂载既有 `WorkflowDrafts` 对话框并核对剩余权限。保存后 `draftLibrary.ts` 仅递增当前窗口的版本号，已挂载的脚本库在返回时重读列表，保留搜索和名称。验证入口见[助手场景](../../verify-scrcpy-plus/features/assistant.md)。

`src/main/index.ts` 为主窗口注册 `mcpDesktop.ts` 中的 `mcpSetup`、`testMcp` 和 `phoneWorkflow`，只接受该窗口主帧和预期 URL。`src/preload/main.ts` 向 `McpSettings.tsx` 提供同名桥接。`mcpConfig.ts` 根据当前可执行文件、profile 和设置生成 TOML 或 JSON，不接受任意命令。`mcpProbe.ts` 以同一命令启动短时子进程，验证握手、工具清单与同实例 doctor。打包版的 AI 客户端设置 `ELECTRON_RUN_AS_NODE=1` 启动 `app.asar/cli/mcp.cjs`，可在需要时通过 `src/automation/start.ts` 拉起桌面进程。`script/build-cli.mjs` 构建独立包和桌面复用的入口及声明。见 [MCP 文档](../../../../docs/scrcpy-plus/automation/mcp.md)。

`main/automation/workflowRepair.ts` 在最近一次可核实的失败上处理主窗口 `phoneWorkflow` 的 `preview-repair`、`reject-repair` 和 `save-repair`。预览和另存时只读检查设备与控件。`WorkflowRepair.tsx` 使用 `common/automation/workflowRepair.ts` 限定用户主动复制的请求并验证回复，确认后仅新增脚本副本。见[复核找不到的点击目标](../../../../docs/scrcpy-plus/automation/workflows.md#复核找不到的点击目标)。

`ExploreShop.tsx` 使用主窗口专属 `exploreShop` IPC 授权设备、应用、预算和单步确认。`exploration.ts` 通过 `workflow.explore` 接收已配对连接的提议，独立验证单次票据。离线示例使用渲染回执。`androidExploration.ts` 只访问获准的 USB 调试应用，逐次核对连接、用户、Activity、页面修订和应用回执，停止时释放本次 ADB 租约。详见[限时探索](../../../../docs/scrcpy-plus/automation/exploration.md)。

失败分析从 `WorkflowIssue.tsx` 进入独立 `WorkflowAnalysis.tsx`。主窗口 `phoneWorkflow` 的 `analysis-preview`、`analysis-share`、`analysis-result` 和 `analysis-cancel` 经 `DesktopWorkflow` 转入 `issueAnalysis.ts`。`workflowExport.ts` 和 `analysisEvidence.ts` 以当前失败行、原编号、平台、日志快照及行签名为准，只生成勾选的脱敏证据。`reviewPairs.ts` 为分析和检查点分别管理独立配对。私有 `workflow.analysis` 仅给指定连接一次读取与一次带证据引用的分析提交。`PhoneAutomation` 在成功读取后将该连接限定为 `phone_analyze_failure`，直到断开。分析不进入脚本执行、报告导出或历史记录。

检查点人工复核经 `CheckpointResults.tsx` 进入 `CheckpointReview.tsx`。主窗口独占的 `phoneWorkflow` IPC 处理 `review-preview`、`review-share`、`review-result` 和 `review-cancel`。主进程 `checkpointReview.ts` 仅按当前运行的检查点索引处理图片。配对、逐图一次性读取和只交回结构化结论走私有 `workflow.review`，受桌面和 `phone_review` 所在 stdio 连接的平台范围约束，不进入脚本执行器。人工修改留在本地结果页。

`common/automation/workflow.ts` 负责版本 1 脚本和每一步的白名单、变量与权限校验。`mcp/workflowTools.ts` 维护每个 stdio 连接的多机观察、录制和并发占用。`phone_draft` 和 `phone_record` 的 `submit` 只通过已鉴权的内部 `workflow.draft` 投递。录制 ID 限当前连接一次提交，`source: 'recording'` 只作界面提示。主进程 `workflowDraft.ts` 按连接暂存并复核权限，主窗口 `WorkflowDrafts.tsx` 经 `phoneWorkflow` 的 `drafts`、`reject-draft` 和 `save-draft` 复核、拒绝或另存。桌面 `desktopWorkflow.ts` 保留重跑身份复核、进度和检查点读取，`cli/workflow.ts` 负责文件输入、JUnit 和退出码。`cli/visualWorkflow.ts` 在指定检查点调用 `cli/visualCapture.ts`，通过现有工作流会话读取新画面，按设备序号分别报告操作、断言和视觉结果。`automation/baselineFile.ts` 供独立 CLI 和桌面共用，只读指定修订时复核文件与摘要。`cli/visualPixels.ts` 和桌面 `visualDiff.ts` 复用 `common/automation/visualPixels.ts` 的分段像素与区域对齐逻辑。见[在 CI 中检查指定基准](../../../../docs/scrcpy-plus/automation/workflows.md#在-ci-中检查指定基准)。三者调用 `src/automation/workflowRunner.ts` 的 `runWorkflow`，每台设备有独立脚本控制器。执行器在取消和超时后停止排队步骤，按请求顺序返回结果，统一限制每次运行的画面总量为 32 MiB，并在诊断结束后释放本次租约。`phone_parallel` 通过 `runParallelStep` 借用交互控制器，脚本结束不会释放既有交互租约。

`WorkflowWait.tsx` 编辑[等待控件可点击](../../../../docs/scrcpy-plus/automation/workflows.md#等待控件可点击)。`phone.ts` 按原租约所属平台取得映射，`phoneWait.ts` 限时串行读取并在每轮后复核连接。`phoneWaitLayout` 拒绝不完整的层级，`mappedRegions` 和 `projectedTap` 与点击定位共用匹配和落点检查。结果中的 `waitReason` 仅为固定分类，等待不计入断言。

[等待加载遮罩消失](../../../../docs/scrcpy-plus/automation/workflows.md#等待加载遮罩消失)（`wait_gone`）与 `wait_clickable` 共用编辑器、串行轮询和连接复核。`phoneLayout.ts` 从原始可见节点匹配文字、静态指示器或控件别名，拒绝空页和不完整读数。`ios-layout.ts` 和 `layoutXml.ts` 分别在展平 XCTest 树和序列化鸿蒙 XML 时保留子树缺失标记。`androidInspection.ts` 严格解码层级，按资源 ID 确认消失还需层级中有该包的可见内容。纯文字模式无需项目映射，`workflowRunner.ts` 仍将它绑定到开始时的连接。

步骤的可选 `platform` 来自 `common/automation/phone.ts` 的枚举。先校验整份脚本的权限和变量，再按已授权设备清单确定平台，执行前与实际租约复核。跳过记录 `platformSkips` 和执行记录 `steps` 均保留原编号。`workflowVerdict.ts` 合并展示顺序，桌面和 HTML 按适用断言判定结果。检查点的 `platform` 状态没有图像。无适用步骤时 `noApplicableSteps` 对应未执行设备，不能发起失败重跑。

`src/automation/clientIdentity.ts` 统一生成 `phone.<uuid>` 交互身份和 `phone.workflow.<uuid>` 脚本身份，同步点击也用后者。服务鉴权和 v1 请求校验通过后按 `clientId` 识别角色，供请求上下文和租约复用。角色不作为请求字段或授权凭证。`sessions.ts` 拒绝竞争的脚本和其他输入，用户手动接管后停止余下的自动输入。iPhone 自动启动视频、断线恢复和解码失败回退通过 `AutomationWindowObserver.automaticVideo` 进入同一设备队列。只有用户输入或手动切换视频才走 `input` 触发接管。

`Devices.tsx` 打开 `AutomationPanel.tsx`，经 preload 同名 `phoneWorkflow` IPC 调用 `desktopWorkflow.ts`。脚本库使用单独的 `data/phone-workflows.json`，参数与运行时绑定不经通用日志。`nativeMirrorInput` 和鸿蒙的 `touchDown`、`touchUp`、`screencastInput`、投屏系统键成功后交给 `mirrorRecording.ts`，鸿蒙触摸额外携带已绘制的物理尺寸或取消标识。只收集已选 GUI 来源的动作，文本转变量，后端自动化输入不进入录制。Android 与 HarmonyOS 录制开始和状态轮询时，`recordingLayout.ts` 从 `runtime.ts` 绑定的同一投屏连接预读层级，只缓存短时命中区域和安全候选。iOS 的 WebDriverAgent 会串行处理层级读取与触控，录制时不预读。输入开始即消费快照，按下和松开都命中同一控件后，`phoneWorkflow` 的 `finish` 才在脚本外返回 `captured.suggestions`。编辑器按步骤对象关联推荐，只有用户确认的文字和类型能进入脚本。手动填写的 Android `resourceId` 由共享 `workflow.ts` 校验，`phoneLayout.ts` 按原始节点核对唯一目标，`phone.ts` 在派发前复核前台包与完整层级。见[脚本契约](../../../../docs/scrcpy-plus/automation/workflows.md)。

`WorkflowLibrary.tsx` 的 `RegressionDialog.tsx` 用只读 `regression-library` 取得当前脚本、对应内容摘要与已开启的历史。`common/automation/regressionPlan.ts` 按变更词及失败记录生成候选。`workflowHistory.ts` 在启用历史且脚本唯一、确认覆盖成功时可给旧记录附加 `successor` 摘要，只提示可能的旧版。`regressionSelection.ts` 单独投影逐项预览的复制内容，不触发执行和外部请求。见[规划回归测试](../../../../docs/scrcpy-plus/automation/workflows.md#规划回归测试)。

`WorkflowLibrary.tsx` 从当前文件夹打开 `WorkflowShare.tsx`。同一 IPC 的 `project-preview-export`、`project-preview-import` 由主进程 `projectTransfer.ts` 暂存一次预览，`project-save-export`、`project-save-import` 和 `project-discard` 只按此次编号操作。`workflowFiles.ts` 从主窗口系统对话框取得路径，`projectFiles.ts` 负责[项目清单](../../../../docs/scrcpy-plus/automation/project-files.md)和受限的脚本文件，`workflowLibrary.ts` 复查重名后一次写入本机脚本库。

桌面 `CheckpointPicker.tsx` 只为本轮 `phoneWorkflow` 请求设置单步 `run.checkpoint` 或多步 `run.checkpoints`，两者互斥。`workflowCheckpoints.ts` 在启动前按原步骤数验证选择并排序。`workflowRunner.ts` 仅在设备完成所选步骤后借原租约调用 `PhoneController.checkpoint` 等待新帧，所有组和失败截图共用 `MAX_IMAGE_BYTES`，未到达或平台排除的步骤不取图。响应保持原 `checkpoint` 结构，使用多步请求时仅返回 `checkpoints` 数组。`CheckpointResults.tsx` 向对比视图提供该步骤的静态画面，切换重新创建视图，不发起取图请求。图片不进入可复制报告。

[页面地图](../../../../docs/scrcpy-plus/automation/workflows.md#记录页面地图)由 `usePageMap.ts` 绑定单次选择。`phoneWorkflow` 的 `run` 和 `record` 可携带 `pageMap`，`finish.prefix` 用于核对追加后的版本与序号。`workflowPages.ts` 在前台应用核对之间提取结构摘要。脚本通过 `controller.pageReader` 固定原租约和呈现状态，`runtime.ts` 以同一物理连接调用只读适配器。手动录制由 `recordingLayout.ts` 和 `mirrorRecording.ts` 关联已确认的动作。`pageTrace` 和报告分开返回，`pageGraph.ts` 按每步两端的独立采样保存更正。关闭对话框仍保留，离开面板清空。

[预期页面](../../../../docs/scrcpy-plus/automation/workflows.md#核对预期页面的覆盖与异常)由 `ExpectedPages.tsx` 在当前应用的页面节点上标记。未观察到的页面只保留名称，手动合并后才关联来源。`pageCoverage.ts` 每次按修正后的路径重新统计，成功断言还要核对原始结构摘要和当前节点。预期范围随地图清除，不增加 IPC、额外采样或持久化字段。

[运行时间线](../../../../docs/scrcpy-plus/automation/workflows.md#对照多端运行时间线)由桌面 `desktopWorkflow.ts` 每轮分配独立的临时计时表。`workflowRunner.ts` 记录排队、调度、步骤、平台跳过和释放时刻，`phone.ts` 标记延时及动作起点。桌面响应中的 `timing` 按原报告行对齐，与可复制的报告分开。`runAxis.ts` 核对运行编号和时间范围，`RunTimeline.tsx` 复用步骤的原有结论。

[时间线日志](../../../../docs/scrcpy-plus/automation/workflows.md#查看某一步的日志与异常)由 `runLogs.ts` 按运行编号、报告行和原步骤保留已核对连接的时间窗与脚本目标。桌面 `phoneWorkflow` 的 `run-logs` 借用 `reportLogs.ts` 读取现有筛选缓冲，与问题报告使用独立授权。`check-run-logs` 复核连接和快照有效性。`RunLogs.tsx` 显示两端时钟、候选完整堆栈与供用户删减的文本，复制前再次核验，关闭后不保留内容。

[时间线画面](../../../../docs/scrcpy-plus/automation/workflows.md#从时间线回看画面)由 `RunFrames.tsx` 按设备和步骤复用本轮截图。`automation/runRewinds.ts` 在运行前固定已有回溯来源，确认实际连接后记录步骤结束时间。`phoneWorkflow` 的 `show-run-rewind` 和 `close-run-rewind` 仅接受运行编号、报告行和原步骤。`window/runRewind.ts` 对原投屏主文档发送 `showRunRewind` 和 `dismissRunRewind`，仅接收同一文档同一请求的 `replyRunRewind` 状态和时间差。`RunRewind.tsx` 在投屏内解码已保留的单帧，帧淘汰或会话撤销时关闭预览。

[步骤性能](../../../../docs/scrcpy-plus/automation/workflows.md#对齐步骤和性能曲线)仅在桌面启用。`WorkflowPerformancePicker` 通过 `androidLab` 预览前台应用并释放预览引用。`phoneWorkflow` 的 `run.performance` 接受用户勾选的设备、连接和进程身份。`desktopWorkflow.ts` 为每次运行创建独立的 `AndroidLab`，由 `workflowPerformance.ts` 按 `workflowRunner.ts` 的步骤起止事件异步采样。`WorkflowPerformance.tsx` 使用响应中的 `performance` 对齐本轮曲线，不通过可复制报告、历史、CLI 或 MCP 传递进程读数。

联合时间线通过 `runPerformance.ts` 匹配本次运行、设备与原步骤，按本机时钟将每个读取区间的中点映射到唯一步骤。只在瞬时响应 `WorkflowTimeline` 保留目标进程名、PID 与前台切换标记。`RunMetrics.tsx` 复用 `PerformanceHistory` 和 `PerformanceTrends`，选择曲线峰值只更新当前窗口的事件和游标。

`checkpointBaselines.ts` 在主进程按脚本内容和步骤编号计算检查点身份，平台来自取图租约。`baseline-save`、`visual-keep` 和 `review-preview` 按运行编号、原步骤号 `checkpointIndex` 和帧序号选取本轮图像。只有单步旧请求可省略步骤号。`baseline-list`、`baseline-read` 和 `baseline-delete` 管理本机 `data/checkpoint-baselines/` 下的基准图。`checkpoint-discard` 带 `checkpointIndex` 时只丢弃指定步骤及其复核授权，省略时按 `runId` 释放整轮。离开页面、重置窗口或开始下一次运行也会清除引用。

`baseline-regions` 接受基准编号、修订标识、忽略矩形 `regions` 和可选的必检矩形 `critical`，每类最多 16 个，原图坐标。每个必检矩形另有名称和百分比上限。主进程核对修订、规则和边界后连同原图原子写回，更换基准时清空旧规则。`visualDiff.ts` 只对匹配画面按条带排除忽略矩形并集，分别统计全图和各必检区，不改变运行断言。`visual-keep` 按本轮检查点和基准修订取回规则，校验同序 `local` 计数和有效面积。每次比较的 RGB 容差 `tolerance` 与全图、局部 `rawChanged` 一起留存，透明度始终精确比较。`changed` 和可选区域图只统计应用容差后的变化，旧记录缺少容差字段时保持精确比较。历史和预览共用 `visualLabels.ts`，离线报告仅随说明导出区域名称、随差异图导出位置。`visual-list` 和 `visual-delete` 管理 `data/checkpoint-baselines/visual-history/`。`preview-visual-report` 按所选记录及各自的区域图、说明开关生成离线 HTML，`save-visual-report` 只接受这份预览的临时标识。历史不保留原始截图。

配置项目控件后，`checkpointControls.ts` 在 `controller.checkpointPin` 固定的会话与显示代次内，对新帧前后的前台应用、层级与方向作双重核对。iOS 的 `layout.dump` 在 `withDisplay` 时附带旋转角度。各步骤、设备只在对应 `WorkflowCheckpoint.frames[i].anchors` 与显式保存的基准里携带映射别名和投影矩形或不可用原因。绑定 `critical[].control` 必须与基准内的完整控件框相符。渲染端仅对同尺寸控件分条对齐，`checkpointAnchors.ts` 统一排除两处命中的遮罩。留存前对照本轮控件核验 `local[].position`，仅位移后的局部计数允许超出全图差异子集。

`BaselineApproval.tsx` 在差异页核对旧新图、版本、变化范围和原因。主进程 `visual-approval-preview` 检查本轮帧、修订和可留存判定，返回绑定该步骤与帧的一次性标识。确认时 `visual-approve` 只接受标识，`visual-approval-cancel` 或释放该步取消授权。`checkpointBaselines.ts` 对同一目录串行写入，最终改名前再次检查原修订及运行有效性。批准时单个 `.spb` 同时提交新原图、保留的规则与最多 20 条 `approvals`，随控件移动的关键区按本轮重定位。已留存的 `.spv` 不改写。普通更换与批准不同，界面也要求修订和条件匹配，但会清空区域。

`ChangeBrowser.tsx` 只在浏览时将本轮有效差异掩码的副本交给 `changeGroups.ts` 做八邻域归并。按变化面积分桶，用外接矩形同步裁剪基准、本轮和高亮画面。按 Esc 或切换比较对象会取消归并并关闭临时位图，不重新取图或写入历史。

同一 IPC 的 `history`、`set-history-limit` 和 `clear-history` 由主进程 [workflowHistory.ts](../../../../src/main/automation/workflowHistory.ts) 处理。用户开启后，桌面执行结束时由主进程从本次报告生成摘要，写入独立的 `data/phone-workflow-history.json`。历史编号与运行会话编号分开，只在内存中关联本次可重跑的来源。历史记录不能授权重跑或取图。

USB iPhone 的自动化输入从 `automation/controller.ts` 经 `automation/runtime.ts` 和 `window/nativeMirror.ts` 进入 `lib/devices/ios.ts`。WDA 队列等待和 USB 建连后，发送前同步核对原租约、画面代际及显示版本。已派发的输入在转屏后继续等待回执，只有后续观察可以重试。

桌面 `phoneWorkflow` 的 `record` 仅在显式传入 `suggestAssertions: true` 时比较 Android 和 HarmonyOS 的页面文字。`phoneLayout.ts` 为完整且没有敏感字段的样本筛出可见静态文字。`recordingLayout.ts` 复用单次在途的录制读取，比较动作前后的文字，结束时有界补读。新输入、过期或连接变化会取消未确认的比较。收到文本输入后关闭后续推荐，`mirrorRecording.ts` 在交付前再次过滤回显。`finish` 将零基动作索引、文字和确认新文字所用的毫秒数以 `captured.assertions` 独立交给编辑器，`RecordedAssertions.tsx` 仅在用户采纳时生成带 `delayMs` 的 `assert_text`。未采纳的建议和撤销状态不进入脚本或报告。

桌面回放与失败重跑共用 `WorkflowRunButton.tsx`，按所选平台检查坐标点击。`phoneWorkflow` 的 `tap-orientations` 只接收设备键，由 `AutomationController.mirrorOrientation` 从当前 GUI 投屏帧记录按序返回方向或空值，不发起发现、采集或输入。风险列表用原步骤对象查录制建议，经 `WorkflowTap` 保存后回到可撤销的编辑器。预检结果不授予执行权限，回放仍由 `phoneSteps.ts` 重新校验方向和唯一控件。

自动化坐标校验延伸到派发点：AndroidMirror.input 的内部 expectedGeometry 由 nativeMirrors.inputBackend 绑定原截图尺寸，设备队列执行时再核对，释放不受新几何阻断；Harmony adapter 接受缩放但检查图像方向/比例，并在非释放触摸前有界读取实际尺寸。Android GUI 用已呈现帧的尺寸和几何代际防止旋转时的错位，已开始手势的释放仍能送达。自动化不伪造 GUI sender。

[Android USB 拔插恢复](../../../../docs/scrcpy-plus/android-usb-reconnect.md) 使用 `android.ts` 的 `androidUsbSource`、`androidAttachment` 和原传输证据。`devices/index.ts` 完成冲突标记后分设备调用 `nativeMirror.ts` 的 `reconcileAndroid`。确认丢失后关闭原后端及自动化租约，保留用户持有的窗口与合并视图。等待 60 秒期间，连续两份完整清单确认同一来源、同一身份的新代次才重载原生页面。原生页与多端投屏页用现有 `stopMirrorSession` 取消等待。首帧绘制由新后端确认。

[本机 Android 模拟器](../../../../docs/scrcpy-plus/android-emulator.md)和[已连接的无线 Android](../../../../docs/scrcpy-plus/android-wireless-mirroring.md) 可在多端投屏页单独启动。`androidServer.ts` 从已有本机 ADB 服务的 `host:devices-l` 区分端点和模拟器实例并核对 transport ID。模拟器另用 `host:track-devices-l` 监测服务重启和编号复用。`devices/index.ts` 仅在主窗口 `getDevices` 响应中单列 `temporaryAndroid`，不放入通用设备表。主文档用 `openTemporaryAndroidMirror(key, attachment)` 重新核验连接，`focusMirror` 需带同代次。`nativeMirror.ts` 隔离安装、录制和布局。无线端点不参加工作流。传输失效即撤销租约，过期会话按 ID 停止，重连须重新选择。

`android.ts` 在监测中的模拟器连接上分配随机 `workflowKey`，`common/automation/workflowEmulator.ts` 校验选择标识与实例编号。`getAutomationDevices` 另列 `workflowEmulators`，`automation/service.ts` 仅给工作流执行方合并候选，普通设备工具不选择模拟器。`workflowDevices.ts` 限制操作范围。控制器按选择标识租用会话，原生窗口和 ADB 按原始行标识与代次核对连接。`workflowRetry.ts` 将模拟器标为临时身份。`workflowRunner.ts` 逐实例固定目标，混跑结果保留 `source`。见[桌面、CLI 与 MCP 选择规则](../../../../docs/scrcpy-plus/automation/workflows.md#选择本机-android-模拟器)。

`devices/androidWireless.ts` 向活动主文档提供 `connectWirelessAndroid(address, port)`。`WirelessAndroid.tsx` 预览端点并等待确认。主进程复用 `common/androidEndpoint.ts` 严格校验 IP 和端口，通过本机已有 ADB 发出一次 `host:connect`，不启动或重启服务。`refreshTemporaryAndroid` 等待旧轮询并取新清单，仅向界面返回匹配端点且代次有效的行标识或分类状态。定位后仍由用户单独启动投屏。

首次配对通过 `pairWirelessAndroid(address, port, code, requestId)` 单次发给已有本机 ADB。配对码从非受控密码框读出即清除，不放入 React 状态或存储。`devices/androidWireless.ts` 只接受与该端点匹配的明确成功回执，避免将命令已受理误判为配对成功。只返回状态，禁止记录请求、异常和服务回显。`cancelWirelessAndroidPair(requestId)` 按文档和请求 ID 取消，超时或文档销毁也只关闭本次请求。返回连接阶段后须另行确认连接端口。

Android USB 投屏拖入 APK 时，`nativeMirror.ts` 以发送窗口、主文档和当前 `AndroidMirror` 实例校验批次。每个后端串行复用自己的 ADB 连接，通过 sync 上传独立临时文件，执行 `pm install --user … -r` 前再次核验批次，结束后清理临时文件。重连或切换画质会使旧批次失效，即使设备键和 ADB 连接未变也不例外。派发前失效返回 `connection-changed`，派发后断连且结果不明返回 `unconfirmed-after-disconnect`，已确认成功则返回 `installed-before-disconnect` 并刷新应用列表。三种情况均停止剩余文件。合并分栏沿用同一 WebContents。

多端投屏的设备行、运行中的会话行和概览卡片共用 `devices/DeviceIcon.tsx`，按当前就绪设备识别品牌。规则在 `devices/deviceBrands.ts`，iOS 按平台匹配 Apple，其余根据品牌、型号和名称判断。USB Android 在本机 ADB 已授权且序列号与 transport ID 均唯一时只读查询 `ro.product.brand`，与唯一匹配的 USB 厂商信息合并。鸿蒙从已有 `param get` 读取品牌或制造商。概览优先使用当前连接的详情。品牌图形静态导入自 `simple-icons`，未收录的品牌显示预设文字，无法识别时保留手机图标。增减图形时同步检查 `script/audit-echo-assets.mjs` 与[逐图说明](../../../../docs/maintenance/echo-asset-provenance.md#设备列表的第三方图案)。

Android 进程采样从 `process/AndroidPerformance.tsx` 发起 `sampleAndroidProcess`（`android:sampleProcess`）。`androidApps.ts` 的进程快照携带 ADB 连接代次、当前用户和 UID，`androidTools.ts` 只在原工作区连接上调用 `androidPerformance.ts` 的限时只读查询。不传目标会取消对应请求。投屏分栏按需响应 `androidDrawRequest`，以 `androidDraws` 返回实际绘制计数和最近绘制的帧序号，`nativeMirror.ts` 校验文档、请求和视频代次。`performanceHistory.ts` 将进程计数器与投屏计数器各自换算为速率，暂停或样本缺失后重新取基准。

[设备实验室](../../../../docs/scrcpy-plus/performance.md#本地设备实验室)从 `devices/DeviceLab.tsx` 按列调用主窗口专用的 `androidLab`（`android:lab`）。`androidLab.ts` 按列持有独立的 ADB 连接引用，并对应校验发现时的 `androidAttachment` 和连接代次。前台进程身份来自 `androidInspection.ts`。投屏绘制回执按请求标识分发。进程页与设备实验室共用 `PerformanceTrends.tsx`，仅进程页的「保存摘要」会写入 `performanceSummaries`。

在进程页勾选 [UID 网络用量](../../../../docs/scrcpy-plus/performance.md#查看网络用量)后，采样目标携带 `network: true`。`androidTools.ts` 仅为本轮主采样启用网络读取。`androidPerformance.ts` 在设备上筛选目标 UID 的收发计数，`performanceHistory.ts` 按设备时间计算增量和速率。设备实验室、帧检查的进程复核和版本摘要均不采集网络数据。

显式勾选[应用帧耗时](../../../../docs/scrcpy-plus/performance.md#查看应用帧耗时)后，采样目标另带 `bundle`。`androidFrameProbe.ts` 校验包、独占 UID 和进程起始计数，`androidFrameStats.ts` 只读解析对应 PID 的 gfxinfo 表。`process/frameWindow.ts` 按设备时间分离相邻采样的新帧，`FrameDetails.tsx` 按当前选点显示慢帧起止和投屏绘制读数。默认采样和本地版本摘要不采集或保存帧明细。

主窗口通过 `toolDevice` 选中就绪的 Android 设备。文件页使用 `deviceFiles.ts`，其余共用工具按操作类型路由。Preload 按设备 key 或流 ID 的 `android:` 前缀选用对应 IPC，`devices/androidTools.ts` 校验主窗口文档，注册应用/进程、截图/布局、终端/日志及 WebView 处理器。`devices/android.ts` 按 USB 设备共享连接，工作区、投屏和各操作独立持有并释放。应用元数据由内置 scrcpy JAR 中的 `WorkspaceApps` 分批读取；更新 Java 源码后运行 `npm run build:backends -- --android`。若设备限制该入口，应用面板回退为 shell 元数据与默认图标。布局导出保留 UI Automator XML；前台应用的可调试 WebView 通过窗口专用的本地回环 WebSocket 中继接入 DevTools。

设备终端的 `createShell` 返回 `ShellSessionId`，不与日志的 `DeviceLogStreamId` 混用。两端在渲染器绑定接收方并调用 `activateShell` 后才开始转发提示和 EOF。`writeShell` 只写入输入。Android 在激活前通过 `android:resizeShell` 同步 xterm 的行列数，窗口变化时继续更新 shell-v2 PTY。旧协议 PTY 继续支持读写。主窗口重载、崩溃或退出时，`androidStreams.ts` 取消仍在认证或打开的 Shell 和 Logcat，清理迟到的子进程，并释放各会话持有的 ADB 连接份额。

USB iOS 的 WDA 截图保存由主窗口调用 `ios:saveWdaScreenshot`。主进程拥有保存对话框和目的路径，主文档更换或同一请求取消时停止尚未提交的保存。该通道与应用日志窗口的导出共用 `src/share/main/lib/writeFileAtomically.ts`，在同卷暂存载荷后用重命名提交，从而在写入失败时保留旧文件。

Android 投屏通过独立的 scrcpy 会话 ID 和临时 JAR 路径启动。`AndroidMirrorAdb` 跟踪本次上传、服务进程、视频和控制连接的 ADB socket。关闭窗口或启动超时时会关闭这些 socket，迟到的打开结果也会关闭，工作区持有的连接可继续使用。

原生投屏失败的 `MirrorSession/NativeMirrorInfo.connectionIssue` 为固定分类，不承载原始异常：Android ACCESS/BUSY通过nativeMirrorState/info IPC给renderer双语提示；重试/恢复清除。直接 USB 仍由后端独占，不自动 detach 其他 ADB；有常规序列号时先经 `devices/androidServer.ts` 尝试复用已运行的本机 ADB，按序列号匹配并固定 transport ID，关闭只回收自己的 socket；服务不可用时才枚举并连接同一设备的原生 USB，开始 USB 认证／写入后不换通道。发现入口并行查询直接 USB 与本机 5037 服务，服务中的常规序列号去重后使用与直接 USB 一致的 `android:<serial>` 标识，连接不再要求先取得 USB 描述符；服务不可用不影响直接 USB 设备，查询三秒超时。共享window.ts的延迟位置保存及ready兜底必须先核对窗口存活。真实Codex宿主探针为 `script/check-automation-codex.mjs`，其结果与SDK模拟测试分开。

[合并分栏录制](../../../../docs/scrcpy-plus/merged-video.md)由主窗口的 `MergedVideoDialog` 发起。主进程在 `mcpDesktop.ts` 校验 `mergedVideo` 的主文档，通过 `pinMergedTile` 和 `controller.videoColumn` 固定所选视图及连接。各视图响应帧桥的 `video` 请求，只发送定尺寸画布像素。主窗口合成并编码 VP8，主进程封装并提交 WebM。入选分栏可通过 `stopMergedVideo` 请求停止。

[虚拟摄像头](../../../../docs/scrcpy-plus/virtual-camera.md)由主窗口 `VirtualCameraDialog` 发起。主文档的 `virtualCamera` 请求经 `mcpDesktop.ts` 绑定独立或合并投屏的 `videoColumn(key, id, 'camera')`。所选分栏只接收 `virtualCameraActive` 和帧请求，可用 `stopVirtualCamera` 停止。主进程 `automation/virtualCamera.ts` 控制连接、状态和背压，`lib/cameraProcess.ts` 管理固定助手和清帧回执。Windows 组件在 `native/virtual-camera/windows`，macOS 组件在 `native/virtual-camera/macos`，均独立构建。macOS 用户通过独立宿主的 SystemExtensions 界面启用或移除相机扩展。共享时宿主的 `--stream` 模式只向指定 Core Media I/O 接收流写帧，扩展独立检查写入者与帧时效。

合并投屏由 `main/window/mergedMirrors.ts` 把各独立窗口原有的 `mirrorView` 移入同一个 BrowserWindow，并按设备比例与 44 个逻辑像素的可见标题高度设置 bounds。macOS 将各视图顶边向上移 28 个逻辑像素，文档内部等量下移标题和按钮，AppKit 的标题栏命中区域落在可见内容外；HTML 全屏时视图填满宿主。独立与合并始终使用同一个 WebContents 绑定会话、解码、工具栏和输入队列。新建镜像时由 `main/window/mirrorTitle.ts` 根据设备名、型号和系统分配唯一标题，独立窗口使用 `MirrorTarget.mirrorTitle`，合并分栏使用 `MirrorSource.heading` 的设备名和型号／系统两行，主进程将标题高度一并发给视图。拆分时将视图挂回各自窗口并恢复标题与尺寸，批量显示后仅激活一个窗口。独立窗口的焦点通知只同步界面状态，避免再次激活镜像文档而争抢焦点。原生菜单回调发回打开菜单的文档，菜单坐标包含设备视图在宿主窗口内的偏移。

`mergedMirrorLabel` 同步栏号、数量、排列与布局版本。`renderer/lib/mergedPanes.ts` 在栏头捕获拖动和键盘操作，通过 `mergedPane` 提交位移或落点。主进程用活动视图主文档定位原栏，拒绝过期版本，在当前宿主内移动原视图。手动顺序随拆分清空，排序不会重新申请输入权限、改变同步组或重排已选的录制列。

合并窗口的三种排列由共享工具栏 `MirrorToolsPanel` 通过 `mergedPane` 切换。`main/window/paneGeometry.ts` 计算分栏边界与最小尺寸，macOS 多行额外预留 AppKit 区域。原生和鸿蒙输入共用 `screencast/lib/pointerPosition.ts` 的 `framePoint`，按画面比例计算可点范围，仅已开始的手势允许越界收尾。

`mergedMirrors` 只在当前合并会话中用 `spotlight` 引用放大的原分栏，和同步点击主设备、录制清单各自独立。`MirrorSource.live()` 使断线留帧退出放大，`mergedMirrorLabel` 同步主画面、缩略图及可用状态。预载将缩略图的应用设为 inert，`renderer/lib/mergedPanes.ts` 提供覆盖式选择按钮、还原和栏头快捷键。选择只走带版本号的 `mergedPane`，不发手机输入。

每个投屏文档的 `MirrorCrop` 用公共 `Dialog` 在内存快照上编辑选区。`screencast/lib/crop.ts` 只通过 CSS `object-view-box` 和画布的 `data-crop` 设置显示，保留原帧用于截图与录制。`pointerPosition.ts` 对裁剪后的可见区域执行坐标反算及边界检查，`native-mirror/App.tsx` 与 `ScreencastClient.ts` 传递方向或显示尺寸变化。原帧几何发生变化即清除旧选区，禁止把旧手势套到新画面。

`share/main/lib/window.ts` 按 `mirrorTarget` 和 `deviceId` 核对身份，写入前再次检查发现记录的冲突。稳定设备沿用 `data/window.json` 中按平台和设备键命名的记录，临时、网络和冲突身份不读写。`mergedMirrors.ts` 在转移视图前调用 `holdMirrorPlacement`，拆分时恢复独立几何。`main/window/screencastBounds.ts` 统一维护 `fitNativeMirror` 和 `fitScreencast` 的方向适配，重开或拆回时同方向首帧保留原尺寸。

独立窗口和合并宿主共用 [投屏窗口操作](../../../../docs/scrcpy-plus/mirror-windows.md)。`main/window/mirrorPin.ts` 通过 `mirrorPin` 核对发送文档和当前窗口，`share/main/lib/window.ts` 与 `mergedMirrors.ts` 在置顶或归属变化时通过 `mirrorPinChanged` 回传系统状态。鸿蒙只在创建独立窗口时恢复置顶偏好。

`main/window/mirrorOpacity.ts` 处理 `mirrorOpacity`。滑杆读取和调整均以当前宿主为准，`mirrorOpacityChanged` 将系统读回的百分比分发给同一窗口的投屏文档，`null` 表示系统无法调整。窗口不透明度不写入配置。

`main/window/mirrorFrame.ts` 只接受当前投屏主文档的 `mirrorFrame` 请求。独立或合并窗口的 `presentation` 保存临时无边框宿主，所有成员共用原有 WebContentsView。`mirrorFrameChanged` 同步当前宿主和边框状态。退出、换成员或拆分时先归还视图，`restoreFrame` 清理屏幕监听和临时宿主。三端工具栏的 `MirrorFrameControl` 在手机输入面之外提供移动、缩放和恢复按钮。

投屏来源的 `claimGui` 回调在聚焦现有窗口时声明 GUI 所有权。选择合并中的设备会恢复宿主、退出其他设备的 HTML 全屏，再将键盘焦点交给所选设备的 WebContents。F12 直接打开触发快捷键的文档的开发者工具。自动化最后一个 lease 释放后，GUI 已接管的会话继续运行。iPhone 手动准备期间，同一设备的自动重连暂停，准备成功后由设置对话框重新打开会话。Android 临时概览连接单独保留清理所有权，关闭失败后必须重试释放，其他读取或投屏连接才能再次取得 USB。

## iOS USB WDA / ReplayKit

iPhone 设置的 Apple 登录由 `src/main/lib/ios-provisioning/manager.ts` 维护状态，窗口轮询 `iosSetup(status)`。登录请求持续到认证结束；验证码、重发及切换渠道通过独立 IPC 回复同一个签名进程。`challenge` 等待用户，`verifying` / `sending` 等待服务；`helper.ts` 分别计时。认证失败保留可重试的登录态，只向界面传已知错误码，不传服务端原文。

团队选择和设备绑定在配置持久化后才生效。更新已有绑定前先写 `installPending`，启动时暂停仍待确认的自动续期。WDA 由签名器按次分配唯一上传目录，主进程通过 `SCRCPY_PLUS_WDA_STAGING` 传入分设备的日志目录。详见[签名链记录](../../../../docs/maintenance/ios-signing-migration.md)。

Android 和 USB iOS 共用的 `native-mirror` 窗口显式启用 Electron 的 `webSecurity`，以便本地页面使用 WebCodecs 解码 H.264。

USB iOS 以 `ios:<UDID>` 标识。`ios-usbmux.connectIos` 每次用 UDID 查找当前 USB DeviceID，返回暂停且保留尾随数据的 socket。`ios-wda.WdaClient` 用独立 USB socket 发送有界 HTTP 请求，不重试写入；`ios.IosMirror` 管理专用 WDA session、PNG 预览与逻辑点输入；`ios-video.IosVideo` 管理自有 capture ID 和 scrcpy H.264 数据流，不停止全局广播。

`IosMirror.readMirrorFrame` 只在前后方向变化或 PNG 比例不符时丢弃该帧与未完成手势，间隔 120 毫秒最多重新采样两次。工作区快照和输入写入不走此重试。读取到方向、逻辑尺寸变化或 PNG 比例不符时，`IosMirror` 立即使 `inputRevision` 失效，不等待下一次方向查询。视频解码失败时同样停用旧输入。缺少有效画面标记的松手只取消原后端缓冲的手势。几何信息稳定后分配新值，窗口仍须收到该版本的绘制确认才能开放输入。使用首个实际转发的帧序号作为 `geometryEpoch`，渲染器发送触控、滚轮、文字和按键时附上它。未转发的帧、普通消费回执、旧版本回执均不能开放输入。`NativeMirrors` 和 `AutomationController` 在进入共享队列时记录该值，后端在校验方向后和 WDA 发送前再次检查。失效的 GUI 操作本地取消，自动化返回 `UNAVAILABLE` 和 `not-started`。已经发送的操作保留回执。手机端 `FBTCPSocket` 从连接集合移除客户端后显式取消连接，避免独立请求持续占用 Runner 的文件描述符。该修复需要更新已签名的 Runner。

USB iOS 设备助手的 `inspect` 和工作区的应用、媒体、共享文稿读取使用 `native/ios-device/usb_services.py` 的已配对 USB 会话。WDA 状态探测复用该模块的端口连接。工作区进程和 Runner 通过 `developer_lockdown.py` 复用已配对设备，iOS 14 前的 Instruments 由 `usb_services.py` 复用配对身份并验证 TLS 1.2 完整握手，DTX 直接接收同一条已认证的流。USB 隧道由 `usb_rsd.py` 绑定设备，`usb_stream.py` 通过私有 ABI v1 调用 `native/ios-usb-stream` 的独立 Rust TCP 流，`rsd_session.py` 提供服务目录和原始流，`xpc_values.py` 及 `xpc_transport.py` 负责普通 RemoteXPC 消息和传输。RSD 会话在交付前比对已配对设备标识和系统版本。同一用户对同一设备的 `restart` 与 `recover` 从检查到确认结果共用互斥锁，竞争返回 `busy`。工作区和 Runner 通过 `instruments.py` 将拒绝区分为开发者信任（`developer-trust`）和锁屏（`device-locked`），电脑配对错误仍报 `trust-computer`。需要启动 Runner 时，该模块可通过 `LookupImage` 确认 iOS 17–26 的已挂载个性化 DDI。其余情况由 `usb_rsd.runner_rsd` 在启动前调用 `ddi_mount.ensure_developer_image`。镜像取自 `ddi_images.py` 校验的路径。`image_service.py` 处理传统和个性化镜像，iOS 27 起在同一 USB 隧道检查 `cryptex_service.py` 的支持情况。需要个性化时通过 `ddi_ticket.py` 请求 Apple 票据。

`NativeMirrors` 新建 USB iOS 会话默认请求视频；首张 PNG 建立几何后通过共享输入队列开启 ReplayKit。同一窗口重连保留用户模式选择，默认视频失败仅在后端确认清理完成且恢复 PNG 后保留截图回退。

`nativeMirrorVideo` 为单一窗口 owner 可调用的布尔 IPC，通过原自动化输入队列互斥；`NativeMirrorFrame.format=png` 与 H.264 共用 FrameGate。USB GUI 输入附 `display`（实际显示的尺寸/方向）；自动化走完整批次 `iosInput`，不模拟 GUI pointer 事件。`AutomationFrameSource` 保留方向用于拒绝过期坐标。源码构建脚本与使用限制见 [USB 文档](../../../../docs/scrcpy-plus/ios-usb-wda.md)。

连续视频中的已识别 iPhone 使用建流时校验的全屏尺寸。桌面点击和拖动提交前读取 WDA 当前方向；滚轮和自动化坐标手势完整复核尺寸与方向。截图模式收到桌面点击、拖动或滚轮的成功回执后立即安排下一次取帧。若回执与视频切换重叠，等切换结束后按实际模式安排取帧。

USB iOS 原生投屏的运行画面与 Android 共用无内边距布局，不常驻设备名/连接状态。`native-mirror/Toolbar.tsx` 与 Harmony 共用 `screencast/components/MirrorToolsPanel.tsx` 的操作区、状态区及样式，以标题栏的双滑杆图标作为常驻入口，提供 Home 和设置图标，在状态区通过下拉框显式选择 ReplayKit 视频或 WDA 截图；展开不改变 Canvas 布局或窗口 fit inset。错误/断连提示仍保留。

原生交互式投屏的连接中/失败/断连提示采用绝对定位浮层，不参与 Canvas fit inset；断连旧帧变暗。iOS 只读观察最多连续失败三次后停止，恢复不重放写入。旧 WDA session 清理失败时，必须由 GET status 确认 ready 且旧 session 已消失后才能释放归属，无法确认则继续保留失败。


USB iOS GUI 的 `NativeInputFlow` 在 renderer 保持一个在途输入 IPC，合并待发 wheel/move、保留 up/cancel；不允许前一个 release 未完成即开始新手势，失败丢弃队列且不重放。无 display metadata 仍允许释放。输入错误为不改变布局的底部提示；`nativeMirrorOpen(restart?: boolean)` 仅窗口 owner 可显式重建，先置 disconnected 废弃旧输入队列，再等待后端清理并打开；renderer 在连接状态换代时重建输入流，不能在 open Promise 返回时再次替换已承载手势的流。PNG 异步解码和 H.264 回调绑定连接 generation，旧回调不能绘制或发布新的帧元数据。

`renderer/components/MirrorStatus.tsx` 的 `StatusCard` 统一连接状态的图标、标题、说明、可折叠准备清单和重试按钮。原生投屏停止失败时，该组件只提供重试停止。断连状态优先于输入错误展示，避免重复提示。深浅主题和窄窗口样式仍使用 SCSS Modules，状态与工具面板均不改变 Canvas 几何。


成功的 iOS 发现结果由 `devices/index` 交给 `nativeMirrors.reconcileIos`。USB 缺席时保留在用窗口，同一 ready device key 重现后串行关闭旧后端、重开并按之前模式恢复视频（共享输入队列）。退出中的窗口和只待清理的记录不参与发现恢复。旧后端迟到的 frame/state 不得更新新会话。视频 stop 失败必须由 ready + standalone GET 确认精确 capture ID 不存在，不能凭 404 或换了 WDA session 就假定资源已清理。自动化 connected 恢复只解除 error/disconnected 至 starting，仍等待新的 renderer presentation；renderer 同步重置失败输入流。

USB iPhone 概览由 `devices/ios-usbmux.getIosOverview` 处理，仅通过 lockdown 获取固定字段，8 秒总超时，和 WDA/投屏生命周期独立。Store 恢复和选择允许 USB iPhone，USB iPhone 使用独立的 iOS 设备工具，安卓七项工具按设备 key 走 ADB；实际未返回的字段显示未知，不猜测硬件参数。

USB iPhone 侧栏通过 `components/ios/` 按设备及当前面板挂载。应用、进程、文件、日志和网页读取从 `ios:workspace` 经 `devices/ios-workspace.ts` 校验发起窗口、设备及参数，再启动随包的 `ios-device --workspace --cancel-on-eof`。日志事件按请求 ID 分批，离开页面、设备断开或渲染进程退出会取消读取。截图与布局通过 `ios:wdaSnapshot` 复用活动投屏的 WDA 会话，或临时取得并释放专用会话。同一 WDA 会话中的操作按发送次序执行，XCTest 布局采集期间的轮询从轮到该请求时开始计时。IPA 上传按配置与设备保存暂存文件标记，重新发现同一设备后可重试删除，原生文件锁隔离正在进行的上传。网页检查在 `native/ios-device/web_inspection.py` 中按目标读取 DOM。

[USB iPhone 常驻内存采样](../../../../docs/maintenance/ios-performance.md) 从 `IosPerformance.tsx` 复用 `ios:workspace` 的 `performance` 请求及取消通道。助手在 `workspace.py` 核对 USB 连接和用户应用，`instruments.py` 按进程身份读取 Sysmontap。共享的 `PerformanceTrends.tsx` 可以指定 `series` 和 `describe`，iOS 仅显示 RSS。

USB iOS 曾经连接成功后，即使 USB 发现始终在线，后端 disconnected/error 也标记 reconnectPending；设备轮询串行重建并保留 videoRequested。首次 WDA 准备失败不自动重复创建会话。已绑定的专用 WDA 在旧会话清理失败或连接准备返回状态未知时，由 nativeMirror 调用 ios-provisioning 的 recoverRunner。设备 helper 通过 USB 再次探测状态，仅在持续无响应时按设备绑定精确重启 Runner；普通巡检不触发替换。恢复仍需确认旧资源清理，再在同一窗口重建投屏。USB 投屏重建后，若请求了视频且后端已清理失败的 capture 并恢复截图，设备轮询可间隔至少五秒串行重试 ReplayKit，最多三次。nativeMirrorVideo IPC 的 decode-error 原因保留用户的视频选择；手动关闭视频则取消重试。

iPhone 设置将设备端投屏会话占用显示为 occupied。已绑定的专用 Runner 可通过 iosSetup 的 release 操作请求结束占用并投屏。主进程保存检查到的 Runner 和会话标识，确认框传回一次性令牌。释放前复核设备绑定、进程和会话，释放后重新检查并沿用准备和投屏流程。若已建立的投屏会话清理失败但状态查询仍可用，窗口核对原会话后显示服务无响应。用户确认修复时，设备助手在启动前复核绑定、Runner UUID 和会话 ID，仅重启匹配的服务并等待新进程就绪。后台巡检只报告占用。

WDA 使用固定源码加 `vendor/ios-wda/session-ownership.patch`：串行 session 创建入口原子拒绝已有会话，status 返回协议版本及进程 UUID，创建请求绑定该 UUID。`ios-ownership.WdaAllocation` 在分配请求发送前记录未知结果；响应丢失时 close 保留归属，只有 ready 的新 Runner UUID 可证明原资源已消失，不通过猜测 ID 删除资源。旧 Runner 被明确拒绝。`IosMirror.report` 在 disconnected/error 统一取消本代 GUI 输入，包括视频关闭和截图回退失败；每个 GUI 操作入队时捕获取消信号。

文件工作区在主进程维护每个传输 ID 对应的恢复记录。写入 `device-file-recoveries.json` 前，`deviceFiles.ts` 用 `JsonFileStore.getForUpdate('records')` 确认旧列表可读，再合并会话内的新记录。读取失败时仍可查看待保存记录，下次新增或确认时重试。确认操作只在写入成功后移除对应的提示。可信主窗口通过 `listDeviceFileRecoveries` 读取、`deviceFileRecovery` 接收新增记录、`dismissDeviceFileRecovery` 确认已读。上传与下载在发布前比对本地与设备暂存或源文件的 SHA-256。
