# 通过测试项目安装应用

在「多端投屏 → 自动化」载入或编辑[测试项目](workflows.md)，勾选最多八台设备，打开「安装项目应用」。若项目有多个应用，先按别名选择一个。混选设备时，分别为 Android、鸿蒙和 USB iPhone 选择本地 APK、HAP 和已签名 IPA，逐台核对文件名、项目标识、包名、版本、连接标识和 Android 系统用户。重新选包只改变对应平台的预览。没有对应映射、标识不符或无法核实连接的设备不会收到安装命令。

点「确认安装」后按清单顺序处理就绪的设备。取消会跳过尚未派发的安装，已派发的安装会继续核验。成功项不会自动重装或卸载。结果未知时先检查设备。关闭窗口后，若要重试，只勾选仍需处理的设备，重新选包并确认。

在[测试环境](workflows.md#切换测试环境)中，匹配的安装包由主进程在本机 `data/project-packages.json` 保存路径与 SHA-256，按环境、应用别名、平台和标识分别查找。重新打开部署窗口时再次核对文件与连接。文件丢失或内容变化时请重新选择。切换环境后须重新预览和确认，不能沿用上一次的安装清单。路径和安装包不进入分享项目。

## 核验后运行冒烟测试

载入含项目映射和测试步骤的脚本。安装结束后逐行查看目标与回读的版本、构建号。只有安装回执成功、应用标识正确且两项版本证据都齐全并相符的设备会预选。版本和构建号各限 64 位，以字母或数字开头，只接受 ASCII 字母、数字、点、下划线、加号和连字符。资源引用、缺少短版本或构建号时不能据此验证版本。可取消勾选；需要变量的脚本在这里重新输入。检查脚本中启动和断言的应用均指向所选应用。

点「确认在 … 台设备上运行冒烟测试」后逐台执行。主进程在每台开始前及结束后通过安装时的连接回读应用，Android 还核对当时的系统用户。读取布局前后和发送输入前要求部署目标在前台。发送输入或启动应用前再次回读版本；启动时还会检查解析后的应用标识和 Android 用户。可在脚本中显式启动目标应用。原连接失效、换用户、版本不符或证据不足均列为未测。尚未选择或未成功安装的设备不会收到脚本操作。冒烟测试不保留失败截图、检查点或性能数据。失败设备仍需手动确认才能重跑，重跑会再次核验原部署目标。

开启严格断言后，所有勾选设备都必须有适用的业务断言。脚本含适用的坐标点击时，仍需在风险提示中复核并确认。展开结果或预览 HTML，核对部署序号、实测版本与未测原因。未测和不适用均不计入验证通过数。复制 JSON 与 HTML 使用匿名设备编号。部署序号只表示本次安装清单的位置。开启[运行历史](workflows.md#按脚本版本查看运行历史)后保留脱敏版本、步骤状态与重跑来源。[模拟回归](../../../test/deployment-smoke.test.cjs)覆盖两台升级成功、一台仍在旧版，及前台应用、构建号、系统用户和连接变化。

## 文件与设备边界

- 由主窗口的原生文件对话框提供本机路径。安装包、路径、用户和设备清单不写入工作流或脚本库。单个 ZIP32 文件最大 512 MiB，中央目录最大 16 MiB，元数据成员限 4 MiB，支持存储或 Deflate。预览和逐台安装都使用独立临时副本，只有与预览时 SHA-256 摘要相同的副本可派发。
- APK 读取二进制 `AndroidManifest.xml` 的应用标识和版本。版本名引用资源时显示版本号。按预览的 USB 连接及系统用户执行 `pm install --user … -r`。通过同一 ADB 连接回读包名、用户安装状态、版本名及可用的版本号。版本或用户不符、超时和派发后掉线都不能计作成功。
- HAP 支持单个 Stage 包，从根目录唯一的 `module.json` 读取 `app.bundleName`、`versionName` 和 `versionCode`。派发前复核预览时的 HDC 连接代次。同名设备重连后需要重新预览。HDC 安装命令限时 150 秒，超时后停止本次客户端进程，当前项列为结果未知，清理后继续处理其余设备。安装后通过原连接执行 `bm dump -n`，核对应用标识、版本名和构建号。设备明确拒绝签名时单独提示，派发后掉线或回读不符时列为结果未知。多模块组合包和旧式 `config.json` 不在支持范围内。
- [主进程部署服务](../../../src/main/lib/deployment/deployment.ts)按预览 ID 处理一次确认。[桌面 IPC](../../../src/main/automation/mcpDesktop.ts)只接受主窗口主框架的请求。切换应用、重新选包或关闭预览后，旧的确认不再有效。

## USB iPhone

请自备适用于目标设备的已签名 IPA。用 USB 连接并解锁 iPhone，信任此电脑。预览读取唯一主应用 `Payload/*.app/Info.plist` 的 Bundle ID、短版本号与构建号，分别核对包内提供的字段。缺少短版本号时只显示构建号，旧版助手无法提供构建号时请更新配套助手。支持 XML 和二进制 plist，限 512 KiB。预览不会申请、生成或验证签名。签名和描述文件是否获设备接受，以安装回执为准。

预览和安装前通过已配对的应用服务检查信任。设备助手会在连接应用服务、上传及安装派发前核对同一 USB 设备标识和连接编号。助手不支持该核对时，当前项不可安装，请使用与桌面端配套的新版助手。助手启动上传后，取消只跳过后续目标。

安装完成后从同一 USB 连接回读应用列表，要求实际 Bundle ID 和版本均匹配。派发前若设备断开、信任失效或有其他操作占用，当前项跳过。设备明确拒绝签名时提示签名问题。派发后丢失回执、断线或无法核实应用时列为结果未知，不会自动重装。

## 模拟验证

Windows x64、Node 22.22.2、Electron 45。运行 `node --test --test-concurrency=1`，参数为 `test/` 下的 `deployment-apk`、`project-deployment`、`deployment-dialog`、`shared-preload`、`automation-workflow-project`、`plus-mirror-workspace`、`automation-install-source` 和 `plus-devices` 的 `.test.cjs` 文件，164 项通过。类型、lint、词条、三部分构建和桌面 doctor 通过。

隔离 Electron 使用临时配置，分别在 960 × 640 英文浅色和中文深色下，从自动化编辑 JSON 载入项目，勾选两台模拟 Android。错误包禁用确认，改选正确 APK 后显示两个系统用户和版本。Tab 和 Shift+Tab 不离开弹窗，确认后两台均核验成功。再次打开，第一台已派发时取消，第一台成功，第二台未派发，Esc 关闭后焦点回到入口。每种语言 10 对截图与无障碍记录，实例均正常退出，临时目录已清理，意外 HDC 请求为零。真实界面、preload 和部署服务参与验证，原生文件框与设备适配器由测试替代。

[APK 夹具](../../../test/fixtures/deployment-apk.cjs)仅含自建二进制清单，无可执行程序及签名。通过 [APK 读取测试](../../../test/deployment-apk.test.cjs)和[逐台安装测试](../../../test/project-deployment.test.cjs)复核包替换、同标识重连、用户变化、拒绝、结果未知、取消及重复确认。设备请求、选择文件和安装回执使用模拟服务。未使用真机或实际安装包。

### Android 与鸿蒙混选

在上述 Windows 环境下，沿用同一条定向命令，将末尾的 `plus-devices` 换为 [deployment-hap](../../../test/deployment-hap.test.cjs) 和 [bundles](../../../test/bundles.test.cjs)。137 项通过，1 项设备 shell 的美元符号转义测试按 Windows 条件跳过。自建 HAP 仅含 `module.json`。模拟 HDC 连接、安装与回读，覆盖三台成功、单台签名拒绝、普通拒绝、重连、回读不符、重复元数据、包名不符及派发前后取消。另用 `node --test --test-name-pattern="deadline terminates|native HDC" test/automation-host-command.test.cjs` 验证限时终止、进程关闭与清理，4 项通过。模拟客户端挂起时当前项结果未知，后续 APK 和 HAP 均成功。

隔离 Electron 在同样的两种语言、主题与窗口大小下勾选一台模拟 Android 和两台模拟鸿蒙。选择错误 APK 时无法确认，分别选择正确 APK 和 HAP 后，逐行核对标识、版本、文件和设备。三轮分别验证全部成功、一台鸿蒙拒绝签名而其余两台成功、首台派发后取消剩余两台。核对键盘焦点和 Esc 返回入口，每种语言 12 对截图与无障碍记录，实例正常退出、临时目录清理成功、意外 HDC 请求为零。未连接真机，未执行实际安装或签名。

### Android 与 iPhone 混选

在相同 Windows 环境下，沿用 Android 与鸿蒙混选的九个定向文件，追加 [deployment-ipa](../../../test/deployment-ipa.test.cjs)、[deployment-ios](../../../test/deployment-ios.test.cjs) 和 [ios-workspace-ipc](../../../test/ios-workspace-ipc.test.cjs)。173 项通过，1 项按 Windows 条件跳过。只构造含主应用与扩展 plist 的微型 ZIP，未使用真实 IPA、描述文件或私钥。覆盖平台文件筛选、二进制与 XML 解析、首次安装前查询无匹配、未信任、断线重连、设备忙、安装回执丢失、签名拒绝、回读不符及取消。

在 `native/ios-device` 内运行以下模拟测试，Python 3.13.5 共 14 项通过。配对、USB 发现、应用服务与文件上传均在内存中模拟，使用临时目录。覆盖重复 USB 编号、代理与上传前重连、上传后重连、签名错误脱敏、回执丢失、收到成功或签名拒绝后本机暂存标记改名失败和原工作区行为。

```sh
python -B -m unittest -v test_workspace.ProjectDeploymentTests \
  test_workspace.ProtocolTests.test_apps_report_explicit_system_and_file_sharing_metadata \
  test_workspace.DeviceWorkspaceTests.test_partial_ipa_install_removes_only_its_own_staging_file \
  test_workspace.DeviceWorkspaceTests.test_cancelled_install_after_dispatch_keeps_stage_until_device_confirms_absence \
  test_workspace.DeviceWorkspaceTests.test_uninstall_rechecks_user_classification_for_exact_bundle
```

隔离 Electron 在相同窗口大小、两种语言和主题下混选一台模拟 Android 和一台模拟 USB iPhone。错误 APK 和未信任的 iPhone 同时出现时确认不可用。模拟恢复信任后，分别选择匹配的 APK 和 IPA，核对目标、版本、Bundle ID 与已签名 IPA 提示。验证全部成功、签名被拒但 Android 成功、首台派发后取消第二台。Tab、Shift+Tab、Esc 和焦点恢复通过，每种语言 13 对截图与无障碍记录，实例正常退出并清理，意外 HDC 请求为零。首次运行在部署场景完成后误进入另一项控件修复验收，因英文配置下查找中文语言选择器而超时。将部署注册为独立场景后，在两种语言下重新运行均通过。未连接真机、实际安装、申请或执行签名，未构建或验证分发版设备助手。
