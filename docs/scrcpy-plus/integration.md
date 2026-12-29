# Scrcpy Plus：源码集成的跨平台投屏

最初基于 MonsterXia/scrcpy-harmony 的 codex/release-1.0.5-dev.0-evidence 分支，2026-11-05 已同步至上游 master `c53363659f8036336f44dc53eb8ab3a97c2022f8`，包含 v1.0.5-dev.1 发布源码 `c4bf7cf697585184e5613eaf51c3288526d44f86` 及后续发行证据。当时通过临时集成分支向 `master` 交付。Echo 保留上游版权与 AGPL-3.0 许可。1.0.5 桌面正式版的授权范围见[项目声明](../../NOTICE.md)。以下是当前源码模式；先前的外部工具模式已移除。

dev.1 合入商店空响应按应用缓存（避免后续图标被全局冷却抑制）、UITest 复合版本标记解析、TCP/Unix 协议系列兼容选择与外部活动服务保护。Plus 的产品标识、Android/iOS 源码集成、窗口隔离及安卓 USB 黑屏修复保持为本地改动。上游安装和真机证据属于 Scrcpy Harmony，不代表 Plus 已通过对应验收。

当前开发版本暂时停用无线 AirPlay。USB iPhone 仍可从设备列表启动，日常桌面安装包沿用现行许可和构建命令。见[迁移清单](../maintenance/mit-migration.md)。

## 功能入口

左侧顶部「多端投屏」保留独立入口，窄侧栏显示图标，展开侧栏显示名称。页面按“可用设备 → 勾选批量启动 → 正在投屏”组织；iOS 设备通过 USB 启动。明暗主题共用布局，仅改变语义颜色。

侧栏不再单独提供设备选择器，选择器位于「概览」和「文件」顶部，按 Android、HarmonyOS 和 USB iPhone 分组，组内以设备名称区分各台设备。`overviewTarget` 持久化概览选择。选中鸿蒙时同步 `harmonyTarget`，磁盘仍沿用 `target` 键。旧版无平台的设备偏好在恢复时按鸿蒙匹配，设备重新发现后才可使用。`toolDevice` 指当前供安卓或鸿蒙工具使用的设备。iPhone 使用独立的工具入口。选中安卓后可使用应用、文件、截图、Shell、Logcat、进程、布局和 WebView 八个工具，操作跟随概览所选的 USB 设备。USB iPhone 提供概览、投屏及独立的 iOS 设备工具。主界面按设备 key 和当前页面创建工具，离开页面时释放对应请求。旧 `mirrorTarget` 配置仍兼容保留，投屏页批量选择使用本页稳定 key 集合，不读写工具选择，也不因选择变化停止已有会话。

概览在设备键、平台、连接状态或连接代际变化时重置，同代轮询保留内容和正在读取的请求。`getDeviceOverview(key, generation)` 按平台分派。鸿蒙概览、遥控器、端口映射和文件操作携带发现时的 HDC 代际，设备移除或换代时拒绝旧请求。安卓执行固定只读 `getprop`、`uname -r`、`wm size`、`cat /proc/meminfo`。安卓有活动投屏时复用其 ADB 连接；无投屏时临时连接，读取后释放；停止中的连接清理后才允许临时连接。每条 shell 读取有超时与输出上限，超时仅取消该 shell。USB iPhone 经 usbmux + lockdown 逐项读取名称、系统/构建版本、产品/硬件型号、架构及序列号，总预算 8 秒。缺失字段显示未知。

### 安装包分析

无需连接设备。在「多端投屏」打开[安装包分析](package-analysis.md)，将本机安装包拖入弹窗，查看应用信息、声明、原生库和资源占用。分析期间不会安装或运行应用。

### 按设备收藏应用

在「应用」选中一个应用，点击工具栏的图钉，或从右键菜单、应用信息抽屉选择「添加到收藏」。USB iPhone 可直接使用应用行内的同名按钮。下次选择同一设备，在「常用应用」点击名称即可启动。使用旁边的移除按钮可取消收藏，设备上的应用会保留。

收藏只在本机当前配置中保存应用标识，按平台、设备键和 Android 系统用户分别记录。区分同名应用时请查看包名或 Bundle ID。启动前会在当前连接重新核对入口，iPhone 仍需开发者服务。卸载后可以移除失效收藏。重新安装或切换 Android 用户后请刷新列表。收藏的系统应用若被列表筛选隐藏，勾选「系统应用」即可重新显示。

### Android 进程性能

在「概览」选择 Android 设备，进入「进程」，点选当前用户已识别的应用进程并「开始采样」。CPU 和常驻内存只统计所选 PID，子进程可单独选择。可以暂停、继续或停止。停止后保留最近 120 条记录，重新开始会清空旧记录。切换进程、设备、用户、连接或离开进程页会停止旧采样。采样不会启动应用或投屏。

约每 2 秒读取一次。CPU 取进程用户态与内核态的时钟计数增量，除以每秒时钟计数和设备经过秒数，单核满载为 100%，多核可超过 100%。RSS 为该进程常驻内存，单位 MiB。投屏 FPS 来自同一连接的桌面画布实际绘制次数，不能表示应用自身的渲染帧率。已有投屏的静止画面可显示 0，未投屏、无绘制回执、缺少读取权限或时间间隔过长时缺失项显示「—」。旧版系统无法核对应用归属时不可采样。

开始前可勾选「UID 网络用量」查看接收和发送速率及每段字节增量，统计共享同一 UID 的全部应用和进程。各曲线共用时间轴，各行从零到该指标在窗口内的峰值。点击曲线，或聚焦滑块后按左右方向键，查看同一采样点的读数和采样状态。按 End 回到最新读数。暂停、超时和缺测会断开相应曲线。详见[性能采样与验证](performance.md)。

### Android 与鸿蒙设备日志

在「概览」选中设备，打开「日志」，在「搜索日志内容」中输入关键词。搜索会检查已保留和新收到的日志正文，忽略英文大小写和关键词首尾的空白，按字面匹配。可以同时指定最低级别、标签以及 Android 的进程 ID 或鸿蒙的进程名称。鸿蒙进程名称可包含 `:worker` 等后缀，未查到进程名称时可用 `pid-42` 这样的标识筛选。清空关键词会保留其他筛选条件。

Android 的多行日志在关闭自动换行时预览首个命中行。清空搜索后恢复首行预览，开启自动换行可查看完整堆栈。Logcat 和 HiLog 的「保存筛选结果」按接收顺序导出所有命中记录的完整原始消息，包括屏幕外的记录，无命中时禁用。「保存全部」包含所有保留记录。两者均从 `@scrcpy-plus/ui-log-viewer` 的 `snapshot` 读取，清空、暂停和淘汰与列表同步。

### Android 与鸿蒙文件管理

在侧栏「设备 → 文件」中选择设备，浏览目录、传输文件、新建文件夹、重命名普通文件和确认删除。Android 默认打开 `/sdcard`。鸿蒙默认打开调试目录 `/data/local/tmp`，「文档」快捷入口指向主用户的 `/storage/media/100/local/files/Docs`。也可输入绝对路径直接前往。访问范围由设备现有 ADB/HDC 权限决定，部分鸿蒙商业设备的文档目录可浏览但禁止写入。删除目录只接受空目录，同名上传、下载或重命名会提示换名。

勾选多个普通文件后点击「下载」并选择本机目录。单个文件仍可在保存对话框中改名。点击「上传」可一次选取多个文件，也可把本机文件拖入文件页，APK 和 HAP 在此只会上传。开始前核对清单中的设备、目录和每一项本机路径。目录、链接、特殊文件和无法安全寻址的条目会显示跳过原因。队列逐项处理，同名或失败不影响下一项。完成后可展开查看成功、失败、跳过和待确认的文件，移除本次清单不影响待恢复记录。

主窗口通过 `runDeviceFiles` 在打开原生对话框前绑定设备连接。原生对话框内用系统按钮取消，单文件阶段由 `deviceFilePhase` 通知。批量操作通过 `deviceFileBatch` 发送预览和逐项进度，收到同一请求的 `confirmDeviceFileBatch` 才开始。文件页的 `cancelDeviceFiles` 中止可安全取消的传输，进入最终写入后等待该项结果，并跳过剩余项。换机或连接变化时不续传到新连接。Android 复用 ADB 流式传输，鸿蒙沿本次绑定的 HDC 端点和代际执行传输。HDC 遇到含双引号或控制字符的传输路径会提示更换。

上传和下载逐块计算本地 SHA-256，并使用设备端的 `sha256sum` 对照源与暂存副本。下载校验通过后尝试用硬链接或系统提供的无覆盖重命名保存。目标卷不支持这两种方式时，保留校验后的文件并提示本地恢复路径。上传先写入设备暂存目录，再通过硬链接或排他创建发布。取消后等待 ADB 同步通道或 HDC 子进程停止。无法确认传输停止、清理完成或发布结果时，应用会提示恢复位置。主进程将待确认的恢复记录写入当前配置目录，重启后仍可查看。关闭该提示会确认并移除相应记录。重命名遇到冲突时尝试恢复原路径，原路径被占用时保留暂存副本并提示位置。

Android 文件操作分别记录业务结果和连接关闭错误。若重命名无法确认，文件页仍能查询原文件的暂存路径。后续租用前先重试关闭原连接。

### USB iPhone 工具

**安装新版内置 WDA Runner 需要 iOS 17.0 或更高版本，桌面端通过 USB 自动启动它需要 iOS 17.4 或更高版本。** USB 设备发现与概览读取不依赖 WDA。投屏、输入、独立截屏和布局查看都需要它。设备已显示在列表中时，仍需确认 Runner 可以安装和启动，具体见[系统要求与升级](ios-usb-wda.md#系统要求与升级)。

| 侧栏 | 可用操作与前提 |
| --- | --- |
| 应用 | 浏览应用、启动应用、从本机选择已签名 IPA 安装、确认卸载用户应用。启动需要可用的开发者服务。iOS 17.0–17.3 缺少此工具使用的 USB 隧道服务，该系列版本从 17.4 起可启动应用。 |
| 截屏 | 通过运行中的 WDA 获取并保存 PNG；投屏时复用本应用持有的会话。 |
| 文件 | AFC 媒体目录或已开启文件共享的应用文稿，支持逐级浏览与文件大小。 |
| 设备日志 | 读取 USB 设备日志，按内容、进程、PID 或级别筛选。页面保留最近 1000 条。 |
| 进程 | 显示进程与 PID。开发者服务可用且能验证用户应用归属时可结束进程。iOS 17.0–17.3 支持只读进程列表。 |
| 布局 | 查看 XCTest 辅助功能元素及其在截图中的位置。需运行已签名 WDA。 |
| 网页 | 枚举 Safari 和允许检查的 WKWebView，手动刷新页面及只读 DOM。需开启网页检查器。 |

应用、文件、日志、进程和网页使用主窗口专用 IPC `ios:workspace` 与 `ios:cancelWorkspace`；主进程验证所选 USB 设备，再为每个操作启动随包的 `ios-device --workspace --cancel-on-eof`。日志分批发送。截屏与布局使用 `ios:wdaSnapshot` 与 `ios:cancelWdaSnapshot`。

助手的 `workspace.py` 通过 `usb_services.py` 打开选定设备的已配对 USB 服务，日志记录交给 `trace_record.py`，网页列举与只读 DOM 交给 `web_inspection.py`。工作区和 Runner 共用 `instruments.py` 的进程命令。[usb_rsd.py](../maintenance/ios-usb-rsd.md) 管理配对 USB 开发者隧道。[DTX 会话](../maintenance/ios-dtx.md)处理 Instruments 服务，[CoreDevice 启动](../maintenance/ios-core-launch.md)用于 iOS 26。lockdown、RSD、RemoteXPC 和用户态 TCP 栈仍依赖旧后端。构建输入、裁剪及复验见[助手清单](../maintenance/ios-frozen-audit.md#集成候选)。

导航入口为 `workspace/Workspace.tsx`；设备选择为 `workspace/DeviceSwitcher.tsx`；状态与生命周期见 `store/index.ts`、`overview/Overview.tsx`、`main/lib/devices/androidOverview.ts`。此次模拟设备的 Electron、中英文、宽窄窗口与明暗主题证据见 [工作区验证](evidence/mirror-workspace-2026-11-16/ui.json)。早期独立选择/九种组合记录是历史实现证据，不代表当前 UI。

### 标注截图副本

在截图页选择「标注副本」以原始像素开启编辑器，原图的保存和复制功能保持不变。可旋转、缩放后绘制箭头、框选、放置文字或用实色遮挡隐私区域。键盘用户可用 Tab 聚焦画布，方向键移动，Shift 配合方向键逐像素微调，回车确认起止位置。撤销可删除上一步，取消会丢弃编辑。

确认预览后另存 PNG。旋转 90° 或 270° 后输出宽高互换，缩放只改变预览。副本只写入合成像素，不带原图或编辑历史。实色遮挡覆盖选区，分享前仍需检查选区边缘与其他可见内容。报告中的「标注副本」只替换当前草稿的截图，保存报告后才会写入文件。

### 从投屏记录问题

在独立投屏或合并窗口的设备工具栏选择「记录问题」。草稿按该分栏读取采集时间、客户端版本、设备系统、型号和可用的前台应用信息。系统没有返回版本或投屏已断开时，预览会标明原因。描述可编辑，在「选择报告字段」取消不想分享的字段。

操作记录默认关闭。在要复现问题的投屏工具栏单独开启，状态标记在收起工具栏后仍可见。仅在内存中保留该会话最近 50 步确认发送的触控、滚动、系统按键及隐藏内容的输入占位。时间从开启记录起算，坐标按屏幕百分比显示。发送成功不代表应用已经响应。停止、断开或更换投屏文档会清空记录。

选择「记录问题」时锁定最近操作，展开「最近操作」调整范围、取消单步或移除整组。可同时选择截图和筛选日志，保存前核对完整预览。未开启或没有可用记录时仍可导出其余内容。

选中操作后可以[生成复现草稿](mirror-reproduction.md)。先补齐记录中缺失的参数，核对预览后再复制脚本。投屏窗口不会执行脚本。

需要复现短时故障时，在目标设备的工具栏单独开启[画面回溯](report-rewind.md)。选择「记录问题」会停止采样，显示本次实际保留的时长。调整起止时间并预览后，勾选「附加所选无声片段」才会将这段视频写入本地报告。关闭报告后，如需继续回溯请重新开启。

日志默认关闭。打开同一设备的 Logcat 或 HiLog 筛选日志，再勾选「附加设备筛选日志」。只读取当前连接的匹配快照，使用 UTC 起止时间（含边界）筛选整条消息。检查并删除敏感片段后会锁定时间范围。连接变化或工作区更换设备会使旧附件失效，可取消勾选后继续保存。日志上限为约 200 万个字符，超限时请先缩小筛选条件。

截图默认不附加，选择「附加当前画面」才读取本分栏当前已绘制的画面。确认预览后选择「保存本地报告」，选择位置保存一份可离线打开的 HTML。取消保存保留草稿，关闭报告丢弃草稿。应用不会自动打开文件或提交到外部服务。

## 运行结构

| 平台 | 应用内实现 | 设备发现 | 投屏及操作 |
| --- | --- | --- | --- |
| Android | 本地 Tango TypeScript ADB/scrcpy 协议源码 + USB 库 + 从源码编译的 scrcpy 3.3.3 手机端服务 | 直接枚举 USB ADB 接口，并合并本机已有 ADB 服务中的设备 | 应用内 H.264 投屏与输入控制。USB 支持 APK 拖入安装及设备工具，无线仅限单独投屏 |
| Harmony | 保留原 HDC/uitestkit 与原生视频/JPEG 实现 | 原 HDC 监听 | 保留原投屏和输入能力；窗口绑定独立设备 |
| iOS USB | 直接 usbmux + 固定源码 WDA/ReplayKit Runner | UDID 绑定的 USB 发现与连接 | 默认 H.264 连续视频，回退到 PNG 截图仍需 WDA。支持点击、手势和文字。新版 Runner 待真机复验。 |

Android/iOS 的运行代码不启动 adb、scrcpy、UxPlay、idevice_id 或 ideviceinfo 可执行文件，也不查找它们的路径。原“工具路径”设置已移除。安卓通过选定的 ADB 传输在手机端启动自带采集服务，不启动电脑端 scrcpy 程序。

`discoverAndroid()` 分别记录直连 USB 和本机 ADB 的枚举结果。某一来源失败时用 `partial` 标明清单不完整，只展示这次实际发现的设备。USB 投屏由 `canConfirmAbsence(key)` 判断其连接来源能否确认设备离线。无线投屏一旦失去唯一、就绪的传输证据，即撤销该连接的操作权限。

多端投屏列表、运行中的会话和设备概览使用[同一套品牌规则](../../src/renderer/main/components/devices/deviceBrands.ts)。图标随桌面端离线打包。已识别但图标库未收录的品牌显示品牌名称，未识别或未就绪的设备显示通用手机图标。概览优先使用当前设备的详情，遇到 `Android`、`unknown` 等占位值时沿用已识别的品牌或型号。品牌仅用于显示，不参与设备选择、授权或重连判断。

Android 直连 USB 读取厂商描述，不为品牌识别发起 USB 认证。已有本机 ADB 服务报告的已授权 USB 设备，在序列号和 transport ID 均唯一时，按 transport ID 只读查询 `getprop ro.product.brand`。查询限时 500 毫秒，计入三秒发现预算。成功结果只在序列号、transport ID 和型号连续匹配时复用，设备消失或失去授权后清除。查询失败仍保留设备，优先采用唯一匹配的 USB 厂商信息。鸿蒙从已有参数读取品牌或制造商，iOS 按平台识别 Apple。

鸿蒙的手动枚举和 HDC 客户端跟踪器在发起查询时取得顺序号，旧回复不能撤销较新的连接。自动化安装 HAP 在暂存前绑定发现时的设备代际与服务端点，派发时再次检查。自动化输入持有原租约的取消信号，释放后重新获取同一会话也不能继续之前排队的按键。已派发的触控保留抬起清理。

Android 发现也会查询 `127.0.0.1:5037` 上已经运行的 ADB 服务，补齐 Windows 下 ADB／Android Studio 可见而直接 USB 枚举不可见的设备。对 USB 设备，相同序列号只显示一次，两种来源使用相同的 `android:<serial>` 标识，连接优先按 transport ID 复用已有 ADB；服务不可用则匹配同一序列号使用应用自身的 USB 协议实现，仅服务可见的设备保留未授权与离线状态；活跃应用连接或可见的直接 USB 保持可用，外部服务的离线记录不使其断连。重复服务序列号仅显示一条不可用记录，连接时不任意选择多个同序列号 USB。查询有三秒期限，不启动或停止 ADB 服务，不调用 adb 可执行文件，也不接管其他客户端的 USB 句柄。已有 ADB 无线连接走[单独投屏入口](android-wireless-mirroring.md)，不支持自定义 ADB 服务端口。Windows 真机验收仍待完成。

USB 库是应用的生产依赖，当前固定 `usb@2.19.1` 的 libusb 后端。安卓读写端点设置一秒超时，读取空闲超时继续等待；清理按成功 claim 的接口记录释放，断连后不再读取配置描述符，并始终尝试关闭原生句柄。已有失败／断连窗口再次启动时会重试后端。2026-11-05 已验证三星实际拔插后无需重启应用即可恢复，鸿蒙继续运行且双端合并出图；见 [恢复证据](evidence/samsung-usb-reconnect-2026-11-05/verification.json)。

iOS 的 USB 信息查询使用系统 Apple USB 服务：macOS 的 `/var/run/usbmuxd`，Windows 的本机 27015 端口。Windows 仍需 Apple 设备驱动/服务，安卓需可用的 USB 驱动。这属于操作系统访问条件，应用不安装或替换系统驱动。

## 从源码开发

```sh
npm ci
npm run runtime
npm run build:backends
npm run dev
# 首次编译完成后，在第二个终端执行：
npm start
```

`npm run runtime` 显式下载锁定的 Electron 45；其 npm 包不在依赖安装时自动下载运行时。

`npm run build:backends` 编译 Android 手机端服务。需要 JDK、Android SDK Platform 35 和 Build Tools 35.0.0，可通过 `ANDROID_HOME`、`ANDROID_PLATFORM`、`ANDROID_BUILD_TOOLS`、`JAVA_HOME` 指定。

`npm run build:vendor` 同时从 `vendor/tango/*/src` 重建协议模块。上游附带的类型声明保留在 `esm`；运行 JavaScript 从源码生成，不将生成的 JavaScript 当维护入口。

鸿蒙原生资源仍通过 `npm run init` 的既有流程准备。完整 `npm run build` 会编译新后端、验证版本/架构/SHA-256 并复制资源，保留鸿蒙原生资源的严格校验。不能用空文件或关闭完整性校验来绕过缺失资源。

输出：

- `resources/android/scrcpy-server`：基于 3.3.3，从仓库内 Java/AIDL 源码编译，含读取应用名称、图标和启动 Activity 的 `WorkspaceApps` 入口。

- `resources/platform-backends.json`：服务版本、源码提交、文件大小及 SHA-256，供打包检查。

## 使用与能力边界

[Android USB 拔插恢复](android-usb-reconnect.md)会为已投屏且身份可核验的设备保留原窗口或合并分栏，最多等待 60 秒。连续两次完整清单确认同一来源、同一设备的新连接后重建画面。首帧绘制前禁止输入，旧手势、安装、声音、录制与自动化租约不会随窗口恢复。可以取消等待。超时、来源变化或身份冲突后请重新选择设备。无线 Android 仍须手动重选。

在可用设备列表勾选 USB Android／HarmonyOS／USB iOS 设备后点击「启动所选」，或使用行内单台启动。已存在的会话只显示在正在投屏区；失败/断开的会话可重试，单台失败不丢失其他启动结果。关闭一台不会停止其他会话。无线 Android 在对应端点行单独启动，断开后须重新选择。无线 AirPlay 接收器已在 MIT 迁移期间停用。

鸿蒙 USB 投屏断开时，桌面最多保留原窗口 60 秒。本分支在 HDC 连续两次确认同一设备的新连接就绪后立即开始恢复投屏，无需等待其他平台刷新。首帧仍需采集和解码。选择「传输文件」可能使设备再次断开，此时重新确认新连接。关闭窗口可取消等待。已发布的 1.0.5 仍要求连接持续就绪至少 5 秒。

原窗口重连时，旧采集会保留到确认停止。若 UITest 控制通道握手失败，客户端先重新连接一次。连续两次传输失败时，只有原窗口仍由用户持有、旧 JPEG 会话的设备和进程身份可核实、无其他控制连接和原生投屏、无待释放触摸时，才允许恢复一次原 UITest 进程。此路径不安装代理、不更改测试模式。核对失败会中止恢复。关闭窗口或退出时，未能确认的清理仍会报错。

自动化客户端的旧会话随断线结束，需要重新申请投屏并取得新帧才能继续输入。若无法确认上次采集已停止，客户端会保留清理状态，避免干扰其他控制端。

投屏启动后，Android 和鸿蒙默认请求保持亮屏。设备发现、后台预热和单次截图不启用此功能。两端都保留手机设置中的自动休眠时长，保持亮屏的逻辑不发送按键或触摸。

- Android 使用 scrcpy 的 `stay_awake`，在设备接通电源时生效。手机端服务退出时恢复原来的充电亮屏策略。
- 鸿蒙投屏每次收到确认后等待 6 秒再刷新空闲计时。每次使用 [power-shell](https://developer.huawei.com/consumer/cn/doc/harmonyos-guides-V13/power-shell-V13/) 临时覆盖运行中的计时，并在同一条设备命令退出时立即恢复。请避免同时用其他工具覆盖熄屏计时。命令不受支持或回执不完整时，本次采集停止刷新，投屏仍可使用。

停止对应投屏后，手机按自身策略自动休眠。若鸿蒙手机在命令执行中意外断开，停止投屏后仍未按原时长休眠，请先确认没有其他工具在管理该机的熄屏计时，再在该设备的 Shell 中执行 `power-shell timeout -r` 取消临时覆盖。

「独立窗口／合并」直接调用 `applyMirrorLayout`，作用于全部实际活动窗口，与勾选待启动设备无关。后端保留带 key 过滤的接口兼容调用方，但本页不发送过滤范围。兼容接口返回旧的并排布局时，面板选中「独立窗口」。`getMirrorLayout` 读取合并窗口是否存在及上次排列后的窗口几何；窗口移动、数量变化或关闭合并窗口后不会继续显示失效的排列状态。「打开窗口」通过 `focusMirror(key)` 恢复/聚焦已有窗口；属于合并视图的设备聚焦合并窗口，不重新启动后端。实现为 `devices/Devices.tsx`、`main/window/mirrorLayout.ts`。

合并窗口运行期间，在「多端投屏」点击「录制分栏」，勾选两至三台并确认保存位置，可将所选画面录为一个无声 WebM。断开的分栏保留原位置。操作与验证边界见[合并投屏录制](merged-video.md)。

2026-11-05 三台真机同时出图与安卓独立重开的历史后端证据见 [并发证据](evidence/three-platform/live.json)；本次 UI 改造的模拟验收不替代新的真机验证。

「合并」把每个独立窗口正在使用的 Electron `WebContentsView` 移入同一个窗口。Android、HarmonyOS、iOS 默认按此顺序共用画面高度，同系统多台设备各占一栏。视图贴齐内容区左、右和下边缘，相邻设备之间留 12 个逻辑像素。设备首帧、方向或数量变化时按实际比例调整窗口。每栏保留原解码器、输入焦点和平台工具栏，支持该连接在独立窗口中已有的点按、拖动、滚轮和键盘操作。独立窗口标题显示设备名称、可用型号和系统。合并分栏首行显示设备名，次行显示型号和系统，相同字段只显示一次。重名窗口按打开顺序加上 #2、#3 等编号，切换布局时保留。合并栏头高 44 个逻辑像素，窄栏可悬停查看完整标题。Android、鸿蒙和 USB iPhone 共用常驻的双滑杆按钮。Android 面板提供返回、主界面和音量加减，按键通过所属窗口的 scrcpy 控制通道发送。合并时按钮位于各栏右侧，独立时在 macOS 右上角、Windows 左上角，点按在按钮下方同侧展开面板，再点收起。Android 画布获得焦点时，Tab 发送给手机，Shift+Tab 将焦点移到本栏的投屏工具按钮。鸿蒙可以选择画质，USB iPhone 可以从「模式」下拉框切换 ReplayKit 视频和 WDA 截图，圆圈和齿轮分别用于返回主屏幕和打开 iPhone 设置。切回独立窗口或关闭合并窗口时，原视图回到对应窗口，会话继续运行。实现见 `src/main/window/mergedMirrors.ts` 和 `src/share/main/lib/window.ts`。见[三机真机验证](../maintenance/evidence/merged-live-controls-20261119.json)。

拖动带编号的栏头到另一栏可调整顺序。也可以用 Tab 聚焦栏头后按 Alt + 左右方向键移动，拖动中按 Esc 取消。焦点与工具随原设备移动，排好顺序后新加入的设备放在末尾。排序不改同步点击主设备，已打开的录制清单和正在录制的视频保持原顺序。拆分后清除本次排序。

安卓设备开启 USB 调试，插入后自动列出；选择设备并打开投屏窗口，在手机上确认首次 RSA 授权。主机私钥以受限权限持久化于应用配置目录，写完临时文件后原子发布，避免两台手机首次同时授权时读取到半写入密钥。直接 USB 接口不可被多进程同时占用。连接时优先尝试本机 `127.0.0.1:5037` 已运行的 ADB 服务，严格匹配唯一在线序列号并固定 transport ID。没有可用服务或服务在设备发现后退出时，重新枚举并匹配同一设备的 USB 接口，由应用内 Tango 协议完成授权和连接。带物理端口标识的无序列号 USB 设备直接走本地实现。共享服务只关闭自己的 socket，不启动／停止服务，不 detach 设备；USB 认证或操作开始后不会重放到另一通道。直接 USB 的 ACCESS/BUSY 仍通过固定 connectionIssue 显示 USB 提示。2026-11-16用户报告的接口占用和授权恢复见[专项记录](../maintenance/agent-automation-android-codex-2026-11-16.md)。

有序列号的设备按序列号区分；无序列号的 USB 设备使用总线/物理端口作为连接标识，不凭型号合并。[已连接的无线 Android](android-wireless-mirroring.md) 按端点和传输代次区分。应用不扫描网络、不发起配对或连接、不接管 TLS 或访问远程 ADB 服务。

安卓画面位于应用内 Canvas，触摸坐标按实际视频区域换算，避开留白；只跟踪一个主指针。切换设备不改变已有窗口的目标。文本使用手机端剪贴板粘贴，可发送中文；此操作会改变手机剪贴板。Android 13 及以上的 USB 投屏可以在工具栏选择「播放设备声音」。只采集允许转发的媒体播放，保留手机端播放，不使用麦克风。每台设备默认关闭。选择「本机静音」仅静音该分栏，选择「关闭声音转发」释放音频通道。应用可能限制采集，长时间收到零样本会显示无声提示。重连或重新配置采集后需要手动开启。

原生投屏窗口通过 `nativeMirrorFit` 按实际解码尺寸适配窗口与拖动比例，计入标题栏、控制区和页面留白，布局换行时重算，保持完整画面且不拉伸；全屏／最大化时保留等比显示。适配 IPC 与输入一样校验会话窗口及主文档归属。投屏页直接显示统一设备列表，可选择已经识别的鸿蒙手机，不必依赖侧栏折叠菜单。

Android 独立和合并投屏均可在工具栏点「无声录屏」，为当前手机选择新文件名。若要保留设备声音，先开启本设备的声音转发，再选「录制画面和设备声音」。本机静音不影响录制。声音转发中断或关闭后，画面继续录制，新连接的声音不会加入旧文件。录屏结束后可单独关闭转发。原始立体声轨每分钟约增加 11.5 MB。应用从下一个关键帧开始把设备的 H.264 画面保存到 MKV，不采集桌面或麦克风。等待关键帧时可以停止，15 秒无有效首帧会结束。底部显示录制时间和停止按钮。转屏导致编码格式变化、切换画质、断线或关闭分栏时结束当前文件，继续录制需重新开始。已存在的文件不会覆盖。写入失败时请按提示检查已写入的片段。

Android 投屏工具栏的「画质预设」仅作用于当前分栏和会话。默认请求长边 1920 像素、60 FPS、8 Mbps。流畅为 1280、30 FPS、4 Mbps，高清为 2560、60 FPS、16 Mbps。选择后点「应用」重启采集，等新画面出现后再操作。启动失败时可以重试或恢复上次成功显示的预设。编码器可能调整分辨率，静止画面可能长时间没有新帧。工具栏显示的是解码尺寸与桌面画布每秒实际绘制次数。

安卓 USB 投屏支持从电脑拖入一个或多个独立 APK 安装或覆盖更新。在合并窗口中，拖到哪台安卓设备的画面就安装到哪台；按拖入顺序逐个显示结果。在 Android 13 真机上验证了首次安装、覆盖更新，以及混合拖入时跳过安装失败的 APK 后继续安装下一个。手机出现 USB 安装确认时，点「继续安装」。见[真机验证记录](evidence/android-apk-drop-2026-11-24.json)。

应用、进程和文件清单记住读取时的 ADB 连接。断开后即使另一台设备使用相同标识和用户，旧清单也不能在新连接上停止应用、清理数据、卸载或改动文件。请重新读取清单并确认操作。

每批 APK 固定同一连接和 Android 用户。应用页拖放和选择文件都沿用当前清单的 `connectionGeneration` 和 `androidUserId`。其他主窗口入口在选择文件前调用 `android:beginInstall`，结束时调用 `android:endInstall`。投屏拖入调用 `beginMirrorApkBatch`，由主进程将当前投屏后端和 Android 用户绑定到发送文档。渲染进程按顺序调用 `installMirrorApk`，结束时调用 `endMirrorApkBatch`。用户切换、重连或切换画质导致后端重开时，剩余文件停止安装。若连接在安装命令发出后中断且结果不明，先检查应用列表再决定是否重试。

投屏画面取得键盘焦点后，Tab 发给设备，Shift+Tab 将焦点移到本机工具栏按钮。鸿蒙全屏时先退出全屏。鸿蒙只在本轮首帧绘制后接受触控，手势归发起按下的指针所有。

Android 工具可在投屏关闭时使用，也能与已打开的投屏共享 ADB 连接。应用页支持选择或拖入 APK、查看详情、启动、停止、清除数据和卸载；设备支持按包清理缓存时显示对应操作。截图页可保存或复制 PNG。Shell 支持交互式终端；Logcat 支持实时读取、暂停、筛选和导出。进程页可对与当前用户已安装包匹配的进程执行停止应用。布局页显示截图、UI Automator 节点、属性和屏幕坐标。WebView 页列出前台应用已开启调试的 WebView，选择页面后可打开 DevTools。设备应用自行决定是否启用 WebView 调试。见[安卓工具验证记录](evidence/android-workspace-tools-2026-11-24.json)。

安卓正常投屏时与鸿蒙保持简洁的画面布局：设备名放在窗口标题，隐藏常驻头部状态、底部系统键和文字输入栏，保留画面上的触控、滚动与键盘事件。连接／授权／错误提示仍显示。2026-11-05 用户已确认两平台投屏与触控正常，三星真实画面及精简布局验证见 [live.json](evidence/android-clean-window-2026-11-05/live.json)。

iPhone 使用 USB 连接。WDA 部署和 ReplayKit 验证范围见 [iOS USB 接入](ios-usb-wda.md)。旧发行版的 AirPlay 真机数据见[历史记录](evidence/ios-airplay-2026-11-05/live.json)。

## 代码入口

- `vendor/tango/`：原始 MIT TypeScript 协议源码、匹配声明与来源版本记录。
- `vendor/scrcpy-server/`：固定 scrcpy 3.3.3 服务端源码、构建脚本和上游提交号。

- `src/main/lib/devices/android.ts`：USB 发现、ADB 身份/认证、部署内置服务、视频及输入控制。
- `src/main/lib/devices/ios-usbmux.ts`：分帧 usbmux/lockdown 协议、超时、设备信息、待信任状态及按 UDID 连接端口。
- `src/main/lib/devices/ios{,-wda,-video}.ts`：WDA 会话、PNG/输入、HTTP USB 传输、ReplayKit H.264 分帧及自有 capture 清理。
- `script/ios-wda.mjs` / `vendor/ios-wda/manifest.json`：固定源码获取、校验、Xcode 构建和专用 Runner 启动。

- `src/main/lib/devices/media.ts`：每窗口最多两张未确认帧；丢帧或编码参数变化后等待关键帧并恢复配置。
- `src/main/window/nativeMirror.ts`：按设备绑定窗口、独立启动/停止、校验 IPC sender/mainFrame、输入与帧确认路由。
- `src/renderer/native-mirror/`：应用内画面、状态、鼠标/键盘/文字控件；USB iOS 支持输入与 `nativeMirrorVideo` 开关；PNG/H.264 共用帧流。
- 原鸿蒙 `window/screencast.ts` 和 `hdc/captureSessions.ts` 保留独立窗口/owner 管理。

已删除外部工具启动、查找和路径设置代码。Plus 作为本项目的正式延续，发行仓库为 `MonsterXia/scrcpy-plus`；更新查询、主页、问题反馈及打包目标已切换，检查更新与预发布选项已启用。运行时和打包共用 `package.json.publish`。默认打包不上传，显式 `npm run pack -- --publish` 才发布。保持现有 Plus 应用 ID 与配置目录；Harmony 用户手动安装 Plus，不提供旧仓库解析或配置迁移分支。迁移状态与验证见 [仓库改名记录](../maintenance/scrcpy-plus-rename.md)。

## 验证

2026-11-05 集成阶段全量应用回归为 965/965，两种基础库模式各 606 passing / 4 pending；证据见 [verification.json](evidence/verification.json)。补查已复现并修复连续手势漏发抬起、首次并发授权读取半写入密钥，以及停止/启动清理失败后无法重试的问题。覆盖：源码编译、同名/无序列号 USB 设备识别、两台设备路由隔离、输入坐标、RSA 身份持久化、帧背压和重同步、直接 usbmux/lockdown 的真实回环 I/O，以及源码编译 AirPlay 模块的真实 RTSP `/info`、单实例保护、停止/重启和 worker 清理。

`npm run check:plus-ui` 是真实 Electron 外壳配合模拟设备/会话 IPC 的双语 UI 检查，不能代替后端或真机验收。

2026-11-04 已补齐 macOS arm64 Electron 45 运行时并核对官方 SHA-256。鸿蒙库从上游官方 v1.0.5-dev.0 arm64 DMG 提取，六个库及许可证逐项通过仓库固定清单校验。实际运行发现主进程误选 plist 浏览器导出，已在 `vite.main.ts` 指定 Node 导出条件，修复 iOS USB 枚举依赖 DOMParser 的问题。

真实 Electron 双语设备选择/会话界面检查通过（模拟设备 IPC）；另一轮保留真实后端的启动检查通过：设备发现无错误、原生 AirPlay 窗口进入等待状态并正常停止。证据分别在 [双语 UI](evidence/mac-local/ui/ui.json) 和 [真实后端](evidence/mac-local/live.json)。本机未连接手机，没有真实视频/输入验收；旧的下载及启动失败记录保留，但不再是当前运行阻碍。严格 TypeScript 检查仍有继承基线诊断。

本机已构建的版本可在项目根目录执行 `npm start` 运行，无需启动 Vite。修改源码后重新构建，再启动：

```sh
npm_config_registry=https://registry.npmjs.org npm_config_prefer_offline=true npm run build
npm start
```

这里显式指定 registry 是为了覆盖本机失效的全局 npm 镜像；不修改用户的全局配置。Windows、Intel Mac 和旧系统的安装包留待本机真机验证后构建验收。

## 源码后端的 CI 工具链

CI 和手动 Build 共用 `.github/actions/platform-toolchain` 准备 JDK 17、Android 35 和 Build Tools 35.0.0。安卓编译使用 `script/lib/android-server-build.mjs` 调用 AIDL、javac 和 D8。

## Agent 自动化入口（开发中）

当前源码在「设置 → AI 与自动化」提供[内置 MCP](automation/mcp.md)的连接测试、客户端配置、工具权限和本次运行的操作记录。安装版使用自身的 Electron 可执行文件和 `app.asar/cli/mcp.cjs`。简化模式提供九个 `phone_*` 工具，自动管理投屏、编号和输入后的观察。[多设备自动化](automation/workflows.md)在「多端投屏 → 自动化」、MCP 和内置命令行之间复用声明式脚本、断言和按设备报告。完整模式和独立 CLI 继续共用本地协议。USB iPhone 的屏幕与操作仍需 WDA。

`src/main/automation/` 在持有设备的 Electron 进程提供 loopback 鉴权服务。`src/automation/` 为桌面、`src/cli/` 和 `src/mcp/` 提供本地连接、手机控制与[工作流执行](automation/workflows.md)。独立 Node 客户端不连接 USB。当前服务状态、诊断、发现、会话 lease、画布截图与 Android/Harmony 输入已实现，真实 Electron 模拟闭环通过；Android/Harmony核心点击/滑动/文字闭环已通过，11 月 16 日的本机 Codex app-server 实际 35 工具/双端PNG/Harmony XML/租约验收通过；Windows及剩余物理矩阵pending。Harmony同版本HAP覆盖/启动/停止也已补真机证据；首次/升级/清空卸载保留待验收。现有Harmony工具和MCP已完成本地候选，见[验收交接](automation/acceptance.md)。`npm run build:cli` 输出 `dist/cli`；完整 build 同时生成客户端包。显式 `SCRCPY_PLUS_PROFILE` 在单实例锁和 store 初始化前生效。协议、使用方法与验证边界见[自动化指南](automation/README.md)和[维护记录](../maintenance/agent-automation.md)。

自动化最新验证源码 `1f48fbd`：应用1094pass/2skip、Licia各606/4、lint/fullbuild/包检查/Electron模拟通过；实际Codex app-server及双真机结果见[续验记录](../maintenance/agent-automation-android-codex-2026-11-16.md)。tsc既有诊断保留，iOS按用户要求暂缓；这些结果不回写上方历史集成阶段计数。

2026-11-16 新增 iOS USB WDA + ReplayKit 代码接入与自动验收；取代上方历史阶段的“iOS 暂缓”范围，未取得真机证据。见[专项维护记录](../maintenance/ios-usb-wda.md)。

## 桌面 iPhone 准备（本地开发中）

`src/main/lib/ios-provisioning/` 通过内置 Rust 签名 helper 与冻结 Python 设备 helper 提供 Apple ID 登录、安装、启动和续签。IPC `iosSetup` 仅接受所属 USB 投屏窗口的动作，设备由主进程解析。已管理设备在创建投屏前检查，后台每分钟调度，临近到期且空闲时续签。内置 `WDA.ipa` 的 SHA-256 变化后，即使原签名仍有效，下次准备时也可能重新签名安装。

`IosSetup.tsx` 提供双语进度与系统授权引导，入口位于 USB 投屏窗口的工具面板，首次 WDA 连接失败时自动打开。密码不写配置。WDA 状态包含实际 bundle 身份，安装前有会话预约和持久恢复记录。[此前的 macOS 验证](../maintenance/ios-desktop-provisioning.md)覆盖应用内登录、签名安装、启动及受控时钟触发的真实续签。新版 Runner 的首次安装和旧绑定升级、干净环境、实际七天到期及 Windows 仍待验收。

### 投屏加载态

`src/renderer/components/MirrorStatus.tsx` 和 `MirrorStatus.module.scss` 定义共享连接卡片及主题，native-mirror（Android/iOS USB）和鸿蒙 Screencast 在加载期间使用。设备授权指导仍由各入口提供；加载完成沿用原有会话/首帧状态。实现及验收范围见[加载态维护记录](../maintenance/mirror-loading.md)。

当前 CLI 与 MCP 覆盖 Android、Harmony、USB iOS 的设备工作区、目录、独立截图、UI 层级、网页与合并窗口。主机与设备端口映射按平台和方向提供。独立客户端包包含供 Agent 使用的 skill 和命令参考。示例和平台限制见[自动化命令参考](automation/cli.md)。
