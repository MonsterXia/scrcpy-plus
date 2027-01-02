# 维护来源记录

## 剩余工单的离线验收

2027-01-02，逐一核对 20 张开放工单。以下十二个 PR 已合入，涉及 10 张工单。每行记录最终提交的独立审查、应用测试与合并提交。测试数按各自的 CI 记录列出，不相加。所有工单仍有实机、授权环境或正式候选验收，详见[本轮记录](../../RUNBOOK.md#剩余工单的离线验收2027-01-02)。

| 工单 | 改动与验证入口 | PR | 已审提交 | CI 通过 / 跳过 | 合并 |
| --- | --- | --- | --- | --- | --- |
| [#647](https://github.com/MonsterXia/scrcpy-plus/issues/647)、[#648](https://github.com/MonsterXia/scrcpy-plus/issues/648) | [虚拟摄像头的迟到帧和停止清理](../scrcpy-plus/virtual-camera.md) | [#766](https://github.com/MonsterXia/scrcpy-plus/pull/766) | [`8ce19af1`](https://github.com/MonsterXia/scrcpy-plus/pull/766#issuecomment-8300194332) | [5,258 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/53254915791/job/164920617451) | [`a1e8f4ff`](https://github.com/MonsterXia/scrcpy-plus/commit/a1e8f4fffe2ef29681d06e022807e7b5cc35476d) |
| [#541](https://github.com/MonsterXia/scrcpy-plus/issues/541) | [保留 USB iPhone 性能受限原因](ios-performance.md) | [#767](https://github.com/MonsterXia/scrcpy-plus/pull/767) | [`c5f60520`](https://github.com/MonsterXia/scrcpy-plus/pull/767#issuecomment-8300469056) | [5,248 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/53256488202/job/164925514907) | [`73954e6f`](https://github.com/MonsterXia/scrcpy-plus/commit/73954e6f3d10eeda7e011b11d9f24cdb427a53b8) |
| [#507](https://github.com/MonsterXia/scrcpy-plus/issues/507) | [核对 macOS 安装回执和待上传附件](macos-release-ci.md) | [#768](https://github.com/MonsterXia/scrcpy-plus/pull/768) | [`4d669bac`](https://github.com/MonsterXia/scrcpy-plus/pull/768#issuecomment-8300212690) | [5,248 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/53254106339/job/164918339640) | [`06e172cc`](https://github.com/MonsterXia/scrcpy-plus/commit/06e172cc2b2e5eadbaf5f250b6066e38f0648fca) |
| [#506](https://github.com/MonsterXia/scrcpy-plus/issues/506) | [核对正式候选的客户端归档及 Windows 卸载](installed-automation-acceptance.md) | [#769](https://github.com/MonsterXia/scrcpy-plus/pull/769) | [`ed79dc3d`](https://github.com/MonsterXia/scrcpy-plus/pull/769#issuecomment-8300295984) | [5,251 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/53254273551/job/164918749343) | [`0a0a9929`](https://github.com/MonsterXia/scrcpy-plus/commit/0a0a99293b32a5c54f11135e397d79b26ef94f8e) |
| [#632](https://github.com/MonsterXia/scrcpy-plus/issues/632) | [关闭手机显示并保留 USB 投屏](../scrcpy-plus/android-avd-checks.md#手机显示开关) | [#770](https://github.com/MonsterXia/scrcpy-plus/pull/770) | [`439e4627`](https://github.com/MonsterXia/scrcpy-plus/pull/770#issuecomment-8300994432) | [5,277 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/53260469259/job/164938146337) | [`a01a4509`](https://github.com/MonsterXia/scrcpy-plus/commit/a01a4509f50b6618fb13f724a1258c498f5ef1d7) |
| [#636](https://github.com/MonsterXia/scrcpy-plus/issues/636) | [模拟器视频积压后的关键帧恢复](../scrcpy-plus/android-emulator.md#双实例关机与冷启动) | [#771](https://github.com/MonsterXia/scrcpy-plus/pull/771) | [`78870ed0`](https://github.com/MonsterXia/scrcpy-plus/pull/771#issuecomment-8301396240) | [5,278 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/53262284186/job/164943931865) | [`70bf6a69`](https://github.com/MonsterXia/scrcpy-plus/commit/70bf6a69f0403ced938fa9373a24f291ee15cac6) |
| [#406](https://github.com/MonsterXia/scrcpy-plus/issues/406)、[#510](https://github.com/MonsterXia/scrcpy-plus/issues/510) | [选择 SP Check 的 Android 编译平台](../../test/device-regression/README.md) | [#772](https://github.com/MonsterXia/scrcpy-plus/pull/772) | [`b84ad8b8`](https://github.com/MonsterXia/scrcpy-plus/pull/772#issuecomment-8301400407) | [5,278 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/53262832859/job/164945572527) | [`df6672af`](https://github.com/MonsterXia/scrcpy-plus/commit/df6672af27a134120439b8136ae2df9600b859d4) |
| [#491](https://github.com/MonsterXia/scrcpy-plus/issues/491) | [托管 Windows 和 macOS 系统粘贴验证](../scrcpy-plus/native-input.md#2027-01-02-复验) | [#773](https://github.com/MonsterXia/scrcpy-plus/pull/773) | [`a509f349`](https://github.com/MonsterXia/scrcpy-plus/pull/773#issuecomment-8301670213) | [5,280 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/53264896021/job/164952072027) | [`ab28d163`](https://github.com/MonsterXia/scrcpy-plus/commit/ab28d1635f6a306b63fc7b2040e72a21f761b63a) |
| [#648](https://github.com/MonsterXia/scrcpy-plus/issues/648) | [Apple Silicon 和 Intel 原生相机合成帧测试](../../.github/workflows/virtual-camera-macos.yml) | [#774](https://github.com/MonsterXia/scrcpy-plus/pull/774) | [`dd5a134f`](https://github.com/MonsterXia/scrcpy-plus/pull/774#issuecomment-8301961084) | [5,281 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/53267018622/job/164958850448) | [`d5c7cfd3`](https://github.com/MonsterXia/scrcpy-plus/commit/d5c7cfd3c77b854c1c5438b4ded29aeae31c57b6) |
| [#406](https://github.com/MonsterXia/scrcpy-plus/issues/406) | [Windows HDC 包装器停止与未确认清理](../../test/automation-host-command.test.cjs) | [#775](https://github.com/MonsterXia/scrcpy-plus/pull/775) | [`9abdacd4`](https://github.com/MonsterXia/scrcpy-plus/pull/775#issuecomment-8302537043) | [5,282 / 9](https://github.com/MonsterXia/scrcpy-plus/actions/runs/53270748105/job/164971353367) | [`6796d017`](https://github.com/MonsterXia/scrcpy-plus/commit/6796d01768c69876e1618a22c946700893555abe) |
| [#506](https://github.com/MonsterXia/scrcpy-plus/issues/506) | [独立 CLI 视觉检查点的本机时钟复核](../scrcpy-plus/automation/workflows.md#在-ci-中检查指定基准) | [#776](https://github.com/MonsterXia/scrcpy-plus/pull/776) | [`61b16be4`](https://github.com/MonsterXia/scrcpy-plus/pull/776#issuecomment-8302911942) | [5,291 / 9](https://github.com/MonsterXia/scrcpy-plus/actions/runs/53272694515/job/164977000343) | [`6a542443`](https://github.com/MonsterXia/scrcpy-plus/commit/6a542443dd5710b35589dc25f65522122db86fcc) |
| [#406](https://github.com/MonsterXia/scrcpy-plus/issues/406) | [Windows 鸿蒙投屏残留记录的并发认领](screencast-orphan-recovery.md#windows-并发认领2027-01-02) | [#777](https://github.com/MonsterXia/scrcpy-plus/pull/777) | [`a797124b`](https://github.com/MonsterXia/scrcpy-plus/pull/777#issuecomment-8303346611) | [5,293 / 12](https://github.com/MonsterXia/scrcpy-plus/actions/runs/53275253720/job/164985157625) | [`1a1b5ff6`](https://github.com/MonsterXia/scrcpy-plus/commit/1a1b5ff6d117dd419e238fcfc292c515149f8898) |

[安装预检对应的主干应用测试](https://github.com/MonsterXia/scrcpy-plus/actions/runs/53267848454/job/164961388642)通过 5,281 项，跳过 7 项。两轮工具库测试各通过 606 项、4 项待测，类型、lint 和双平台 ASAR 审计通过。相机组件的 [Apple Silicon](https://github.com/MonsterXia/scrcpy-plus/actions/runs/53267018548/job/164958697783) 与 [Intel](https://github.com/MonsterXia/scrcpy-plus/actions/runs/53267018548/job/164958697554) 作业分别执行了写入和扩展测试。

[安装预检](installed-automation-acceptance.md#两平台安装与升级记录2027-01-02)记录了 `d5c7cfd3` 在 [Windows x64](https://github.com/MonsterXia/scrcpy-plus/actions/runs/53268552836/job/164964403222) 和 [macOS arm64](https://github.com/MonsterXia/scrcpy-plus/actions/runs/53268552836/job/164964403273) 上的全新安装与升级结果。此后 #775 只改了 Windows HDC 包装器的测试文件，未替换预检制品。

Windows x64 上 `d5c7cfd3` 的首次整合全测有一个 HDC 包装器取消用例失败。原命令重跑通过 5,268 项，跳过 20 项。另按原顺序复现时，系统已终止两个子进程，包装器也已退出，但 `taskkill` 未确认根进程终止，返回 255。应用保留不可重试的 `OUTCOME_UNKNOWN` 及传输标志。测试现在核对实际系统回执，清理成功时仍要求 `CANCELLED`。两种情况均要求没有存活的前台子进程、迟写或误停的兄弟进程。

合入 #775 后的[主干测试](https://github.com/MonsterXia/scrcpy-plus/actions/runs/53271662826/job/164973541362)通过 5,282 项，跳过 9 项。Windows 在已审提交上通过 5,271 项，跳过 20 项。两边均无失败，工具库两轮各 606 项通过、4 项待测。

复核 #506 的独立 CLI 时，一次额外组合测试出现工作流通过、视觉检查点缺图的情况。单独运行原测试 12 次均通过，连续调用打包客户端后复现。在 `6796d017` 的临时诊断包中，三轮各 96 次，依次有 13、0、34 次缺图。46 次画面时间比接收时钟超前 1 毫秒，1 次超前 2 毫秒。每次都已释放会话。结果来自本机回环服务与合成图像，不能推算真机失败率。

#776 对这种微小的时差在原截止时间内等待一次，保留原时间戳再检查。三份未加探针的独立包各跑 96 次，288 次均通过。另两轮诊断共 192 次，记录到两次超前 1 毫秒，复核时均已追平。没有追加截图或重放操作。

合入 #776 后的[主干测试](https://github.com/MonsterXia/scrcpy-plus/actions/runs/53273427208/job/164979251346)通过 5,291 项，跳过 9 项。Windows 在已审提交上通过 5,280 项，跳过 20 项。两边均无失败。

Windows 的鸿蒙投屏恢复曾有一轮双进程测试失败，原始日志无法确认具体原因。后续用两个进程[同时认领一条记录](screencast-orphan-recovery.md#windows-并发认领2027-01-02)，确认两次改名都能成功，继而调用两次清理。#777 修复后，改名前同步放行 64 轮、同时申请管道 128 轮、两组并行 192 轮及自然调度 320 轮，均只调用了一次模拟清理。

合入 #777 后的[主干测试](https://github.com/MonsterXia/scrcpy-plus/actions/runs/53276520815/job/164989216307)通过 5,293 项，跳过 12 项。Windows 在已审提交上通过 5,285 项，跳过 20 项。两边均无失败，工具库两轮各 606 项通过、4 项待测。

在 `1a1b5ff6` 上重新构建后，[Windows x64](https://github.com/MonsterXia/scrcpy-plus/actions/runs/53277381525/job/164993405897) 和 [macOS arm64](https://github.com/MonsterXia/scrcpy-plus/actions/runs/53277381525/job/165005492487) 再次通过全新安装、从公开 1.0.5 升级、自动化工具检查与卸载。两平台各自的安装包和客户端摘要见[安装记录](installed-automation-acceptance.md#两平台安装与升级记录2027-01-02)。

### 其他十张工单的验证来源

| 工单 | 本轮依据 | 边界 |
| --- | --- | --- |
| [#426](https://github.com/MonsterXia/scrcpy-plus/issues/426) | [无线标签下的投屏与断连](../scrcpy-plus/android-avd-checks.md#投屏与重连) | 复核已有 AVD 和模拟清单。真实无线连接待验。 |
| [#490](https://github.com/MonsterXia/scrcpy-plus/issues/490)、[#492](https://github.com/MonsterXia/scrcpy-plus/issues/492) | [组合输入、切栏与断线](../scrcpy-plus/android-avd-checks.md#两台模拟器合并投屏与显示恢复)、[双平台输入](../scrcpy-plus/native-input.md#2027-01-02-复验) | 本轮新增双 AVD 和托管结果。物理键盘、手机与拔线待验。 |
| [#501](https://github.com/MonsterXia/scrcpy-plus/issues/501) | [从离线状态进入演示](../scrcpy-plus/android-avd-checks.md#从离线状态进入演示) | 新增脚本前离线和三台模拟目标接入，未插入手机。 |
| [#505](https://github.com/MonsterXia/scrcpy-plus/issues/505) | [签名测试](../../test/windows-signature.test.cjs)、[Windows 发行](windows-release-ci.md) | 模拟签名和实际未签名预检，未调用正式签名服务。 |
| [#539](https://github.com/MonsterXia/scrcpy-plus/issues/539)、[#540](https://github.com/MonsterXia/scrcpy-plus/issues/540) | [Android 性能](../scrcpy-plus/performance.md)、[鸿蒙性能](../scrcpy-plus/harmony-performance.md) | 复算既有 AVD 两个应用的速率，复核鸿蒙模拟读数。 |
| [#646](https://github.com/MonsterXia/scrcpy-plus/issues/646) | [双 AVD 通知与前台撤权](../scrcpy-plus/android-notifications.md#android-16-虚拟设备验证) | 新增 Android 系统服务验证，消息为合成数据，未使用真实 USB。 |
| [#659](https://github.com/MonsterXia/scrcpy-plus/issues/659)、[#660](https://github.com/MonsterXia/scrcpy-plus/issues/660) | [应用链接](../scrcpy-plus/app-links.md) | 复核既有 HDC 模拟与 WDA 回环结果。实际路由待验。 |

## 设备接入、三端回归与产品演示

2026-12-30，30 张工单在无需真实手机的范围内完成，24 张已关闭，6 张保留实机验收。各行链接到工单、验证入口、PR、最终提交的独立审查及 CI。测试数量按各自提交列出，不相加。#684 仅改文档，CI 执行文档检查并按规则跳过应用测试。整合证据和后续验收见[维护记录](../../RUNBOOK.md#设备接入三端回归与产品演示2026-12-30)。

| 工单 | 验证入口 | PR | 独立审查 | CI 通过 / 跳过 | 状态 |
| --- | --- | --- | --- | --- | --- |
| [#633](https://github.com/MonsterXia/scrcpy-plus/issues/633) | [在桌面连接已配对的无线 Android](../../test/android-wireless-connect.test.cjs) | [#744](https://github.com/MonsterXia/scrcpy-plus/pull/744) | [`b81eac3c`](https://github.com/MonsterXia/scrcpy-plus/pull/744#issuecomment-8221598793) | [4,861 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52754089280/job/163278231763) | 已关闭 |
| [#634](https://github.com/MonsterXia/scrcpy-plus/issues/634) | [用手机配对码引导 Android 无线调试](../../test/android-wireless-pair.test.cjs) | [#749](https://github.com/MonsterXia/scrcpy-plus/pull/749) | [`f059347c`](https://github.com/MonsterXia/scrcpy-plus/pull/749#issuecomment-8222238838) | [4,923 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52758227523/job/163292180011) | 已关闭 |
| [#635](https://github.com/MonsterXia/scrcpy-plus/issues/635) | [接入 Android Studio 已启动的模拟器](../../test/android-wireless-mirror.test.cjs) | [#733](https://github.com/MonsterXia/scrcpy-plus/pull/733) | [`a6a4a530`](https://github.com/MonsterXia/scrcpy-plus/pull/733#issuecomment-8221075437) | [4,758 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52749546728/job/163262912217) | 已关闭 |
| [#636](https://github.com/MonsterXia/scrcpy-plus/issues/636) | [让模拟器与真机共同运行工作流](../../test/automation-workflow-emulator.test.cjs) | [#755](https://github.com/MonsterXia/scrcpy-plus/pull/755) | [`96afc7d6`](https://github.com/MonsterXia/scrcpy-plus/pull/755#issuecomment-8223990796) | [5,131 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52769398600/job/163330155685) | 待实机 |
| [#641](https://github.com/MonsterXia/scrcpy-plus/issues/641) | [将投屏分配到多台显示器](../../test/mirror-displays.test.cjs) | [#738](https://github.com/MonsterXia/scrcpy-plus/pull/738) | [`478c07fa`](https://github.com/MonsterXia/scrcpy-plus/pull/738#issuecomment-8221456691) | [4,852 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52752873099/job/163274087327) | 已关闭 |
| [#643](https://github.com/MonsterXia/scrcpy-plus/issues/643) | [把手机上选定的文字复制到电脑](../../test/mirror-selection.test.cjs) | [#750](https://github.com/MonsterXia/scrcpy-plus/pull/750) | [`9243fe87`](https://github.com/MonsterXia/scrcpy-plus/pull/750#issuecomment-8222730743) | [5,016 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52760894769/job/163301209010) | 已关闭 |
| [#644](https://github.com/MonsterXia/scrcpy-plus/issues/644) | [为投屏配置键盘到触点的映射](../../test/mapped-keys.test.cjs) | [#757](https://github.com/MonsterXia/scrcpy-plus/pull/757) | [`7b21e57b`](https://github.com/MonsterXia/scrcpy-plus/pull/757#issuecomment-8224450167) | [5,218 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52771649568/job/163337798664) | 已关闭 |
| [#645](https://github.com/MonsterXia/scrcpy-plus/issues/645) | [将图片和视频拖到投屏分栏传给手机](../../test/mirror-media-ipc.test.cjs) | [#756](https://github.com/MonsterXia/scrcpy-plus/pull/756) | [`08307bdc`](https://github.com/MonsterXia/scrcpy-plus/pull/756#issuecomment-8224217482) | [5,145 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52770065746/job/163332444792) | 已关闭 |
| [#646](https://github.com/MonsterXia/scrcpy-plus/issues/646) | [按设备选择在电脑上显示手机通知](../../test/phone-notifications.test.cjs) | [#745](https://github.com/MonsterXia/scrcpy-plus/pull/745) | [`1ab1c6e5`](https://github.com/MonsterXia/scrcpy-plus/pull/745#issuecomment-8222298187) | [4,965 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52758490311/job/163293063607) | 待实机 |
| [#647](https://github.com/MonsterXia/scrcpy-plus/issues/647) | [把投屏作为 Windows 虚拟摄像头输出](../../test/virtual-camera.test.cjs) | [#737](https://github.com/MonsterXia/scrcpy-plus/pull/737) | [`ba7f81b1`](https://github.com/MonsterXia/scrcpy-plus/pull/737#issuecomment-8221451098) | [4,848 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52753229731/job/163275281137) | 待实机 |
| [#648](https://github.com/MonsterXia/scrcpy-plus/issues/648) | [把投屏作为 macOS 虚拟摄像头输出](../../test/virtual-camera-macos.test.cjs) | [#747](https://github.com/MonsterXia/scrcpy-plus/pull/747) | [`fe6ab00e`](https://github.com/MonsterXia/scrcpy-plus/pull/747#issuecomment-8222975256) | [5,059 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52763029679/job/163308503776) | 待实机 |
| [#658](https://github.com/MonsterXia/scrcpy-plus/issues/658) | [在 Android 调试并收藏 Deep Link](../../test/android-links.test.cjs) | [#734](https://github.com/MonsterXia/scrcpy-plus/pull/734) | [`07a9b4d3`](https://github.com/MonsterXia/scrcpy-plus/pull/734#issuecomment-8220653696) | [4,757 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52748519961/job/163260889546) | 已关闭 |
| [#659](https://github.com/MonsterXia/scrcpy-plus/issues/659) | [在鸿蒙调试应用链接](../../test/harmony-links.test.cjs) | [#741](https://github.com/MonsterXia/scrcpy-plus/pull/741) | [`b196d0d1`](https://github.com/MonsterXia/scrcpy-plus/pull/741#issuecomment-8221590054) | [4,861 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52754170390/job/163278631278) | 待实机 |
| [#660](https://github.com/MonsterXia/scrcpy-plus/issues/660) | [在 USB iPhone 调试应用链接](../../test/ios-links.test.cjs) | [#748](https://github.com/MonsterXia/scrcpy-plus/pull/748) | [`db1d798c`](https://github.com/MonsterXia/scrcpy-plus/pull/748#issuecomment-8222254377) | [4,934 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52758150403/job/163293780151) | 待实机 |
| [#661](https://github.com/MonsterXia/scrcpy-plus/issues/661) | [把链接跳转加入三端工作流](../../test/automation-workflow-links.test.cjs) | [#754](https://github.com/MonsterXia/scrcpy-plus/pull/754) | [`545a5acd`](https://github.com/MonsterXia/scrcpy-plus/pull/754#issuecomment-8223531234) | [5,098 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52766300912/job/163319613884) | 已关闭 |
| [#662](https://github.com/MonsterXia/scrcpy-plus/issues/662) | [在测试项目切换开发、测试和预发布环境](../../test/project-environment.test.cjs) | [#735](https://github.com/MonsterXia/scrcpy-plus/pull/735) | [`d3104a08`](https://github.com/MonsterXia/scrcpy-plus/pull/735#issuecomment-8220691405) | [4,754 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52748206954/job/163258318968) | 已关闭 |
| [#663](https://github.com/MonsterXia/scrcpy-plus/issues/663) | [按环境关联设备组合和测试数据集](../../test/environment-bindings.test.cjs) | [#740](https://github.com/MonsterXia/scrcpy-plus/pull/740) | [`ebfd7fb7`](https://github.com/MonsterXia/scrcpy-plus/pull/740#issuecomment-8221065036) | [4,770 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52750836192/job/163267203924) | 已关闭 |
| [#664](https://github.com/MonsterXia/scrcpy-plus/issues/664) | [把多个脚本编排成可重复运行的测试套件](../../test/workflow-suite-run.test.cjs) | [#743](https://github.com/MonsterXia/scrcpy-plus/pull/743) | [`2785a7c4`](https://github.com/MonsterXia/scrcpy-plus/pull/743#issuecomment-8221856342) | [4,913 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52755329674/job/163283590577) | 已关闭 |
| [#665](https://github.com/MonsterXia/scrcpy-plus/issues/665) | [为不同测试环境选择套件和视觉基准](../../test/environment-suite.test.cjs) | [#752](https://github.com/MonsterXia/scrcpy-plus/pull/752) | [`06aa41e5`](https://github.com/MonsterXia/scrcpy-plus/pull/752#issuecomment-8222858675) | [5,030 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52761824927/job/163304379333) | 已关闭 |
| [#673](https://github.com/MonsterXia/scrcpy-plus/issues/673) | [让 AI 在指定测试应用内限时探索](../../test/automation-exploration.test.cjs) | [#739](https://github.com/MonsterXia/scrcpy-plus/pull/739) | [`89eba86a`](https://github.com/MonsterXia/scrcpy-plus/pull/739#issuecomment-8221141491) | [4,828 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52751418595/job/163269210555) | 已关闭 |
| [#676](https://github.com/MonsterXia/scrcpy-plus/issues/676) | [增加最近设备、常用应用和最近项目首页](../../test/workspace-home.test.cjs) | [#736](https://github.com/MonsterXia/scrcpy-plus/pull/736) | [`7a676120`](https://github.com/MonsterXia/scrcpy-plus/pull/736#issuecomment-8221004467) | [4,763 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52749812305/job/163263794768) | 已关闭 |
| [#677](https://github.com/MonsterXia/scrcpy-plus/issues/677) | [提供日常投屏和开发测试两种首页布局](../../test/home-layout-workflow.test.cjs) | [#742](https://github.com/MonsterXia/scrcpy-plus/pull/742) | [`79395e06`](https://github.com/MonsterXia/scrcpy-plus/pull/742#issuecomment-8221436958) | [4,849 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52753595137/job/163276556246) | 已关闭 |
| [#678](https://github.com/MonsterXia/scrcpy-plus/issues/678) | [整理投屏与设备工具的一级导航](../../test/workspace-navigation.test.cjs) | [#746](https://github.com/MonsterXia/scrcpy-plus/pull/746) | [`b967a422`](https://github.com/MonsterXia/scrcpy-plus/pull/746#issuecomment-8221986711) | [4,892 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52756055230/job/163284807120) | 已关闭 |
| [#679](https://github.com/MonsterXia/scrcpy-plus/issues/679) | [从一级导航打开测试项目工作区](../../test/project-workspace.test.cjs) | [#751](https://github.com/MonsterXia/scrcpy-plus/pull/751) | [`3fc23bfe`](https://github.com/MonsterXia/scrcpy-plus/pull/751#issuecomment-8222551219) | [4,995 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52760233303/job/163298991487) | 已关闭 |
| [#680](https://github.com/MonsterXia/scrcpy-plus/issues/680) | [从质量分析入口回看视觉、性能、异常和报告](../../test/workspace-quality.test.cjs) | [#753](https://github.com/MonsterXia/scrcpy-plus/pull/753) | [`ba1b28b8`](https://github.com/MonsterXia/scrcpy-plus/pull/753#issuecomment-8223462382) | [5,070 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52765977525/job/163318508408) | 已关闭 |
| [#681](https://github.com/MonsterXia/scrcpy-plus/issues/681) | [从 AI 助手入口管理客户端、草稿与权限](../../test/workspace-assistant.test.cjs) | [#758](https://github.com/MonsterXia/scrcpy-plus/pull/758) | [`57e7b930`](https://github.com/MonsterXia/scrcpy-plus/pull/758#issuecomment-8224465808) | [5,178 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52771686628/job/163338068814) | 已关闭 |
| [#682](https://github.com/MonsterXia/scrcpy-plus/issues/682) | [首次使用时引导用户完成首次投屏](../../test/fixtures/automation-electron/first-mirror.cjs) | [#759](https://github.com/MonsterXia/scrcpy-plus/pull/759) | [`5fbf38b7`](https://github.com/MonsterXia/scrcpy-plus/pull/759#issuecomment-8225402482) | [5,241 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52776389660/job/163354031016) | 已关闭 |
| [#684](https://github.com/MonsterXia/scrcpy-plus/issues/684) | [编写与当前构建对应的中文使用手册](../../docs/scrcpy-plus/user-guide.zh-CN.md) | [#761](https://github.com/MonsterXia/scrcpy-plus/pull/761) | [`d194e000`](https://github.com/MonsterXia/scrcpy-plus/pull/761#issuecomment-8225719332) | [文档检查](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52780737527/job/163368686076) | 已关闭 |
| [#685](https://github.com/MonsterXia/scrcpy-plus/issues/685) | [用当前桌面界面更新产品截图](../../test/fixtures/product/index.cjs) | [#762](https://github.com/MonsterXia/scrcpy-plus/pull/762) | [`9735d534`](https://github.com/MonsterXia/scrcpy-plus/pull/762#issuecomment-8225808235) | [5,241 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52780735101/job/163368840597) | 已关闭 |
| [#686](https://github.com/MonsterXia/scrcpy-plus/issues/686) | [制作从投屏到复现问题的官方演示视频](../../script/render-product-demo.cjs) | [#763](https://github.com/MonsterXia/scrcpy-plus/pull/763) | [`804a4614`](https://github.com/MonsterXia/scrcpy-plus/pull/763#issuecomment-8226152730) | [5,248 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52783603061/job/163380461592) | 已关闭 |

在 #682 首次投屏验证期间复现了 #681 保存 MCP 草稿后失去键盘焦点的问题。[跟进 PR #760](https://github.com/MonsterXia/scrcpy-plus/pull/760) 补充[提交时序测试](../../test/automation-draft-focus.test.cjs)，由独立审查者[复核 `eed97e06`](https://github.com/MonsterXia/scrcpy-plus/pull/760#issuecomment-8225644716)，[CI 通过 5,244 项，跳过 7 项](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52779804968/job/163365661724)。该修复归入 #681。

整合时还复现了 #644 的分栏测试在点击生效前改键或滚动的问题。[跟进 PR #764](https://github.com/MonsterXia/scrcpy-plus/pull/764) 让[按键映射验收](../../test/fixtures/merged-panes/mapping.cjs)等待编辑器状态更新。独立审查者[复核 `74dea90c`](https://github.com/MonsterXia/scrcpy-plus/pull/764#issuecomment-8226610440)，[CI 通过 5,248 项，跳过 7 项](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52786323348/job/163388040863)。此处的两次跟进均未增加工单数。

## 页面地图、投屏布局与离线检查

2026-12-30，本轮 30 张工单均已合入并关闭。每个工单链接到一处验证入口。独立审查列用提交前八位链接至对应记录。CI 列为该提交的应用测试通过数和跳过数，不同提交的测试数量不能累加。整合结果和未测范围见[维护记录](../../RUNBOOK.md#页面地图投屏布局与离线检查2026-12-30)。

| 工单 | 验证入口 | PR | 独立审查 | CI 通过 / 跳过 |
| --- | --- | --- | --- | --- |
| [#628](https://github.com/MonsterXia/scrcpy-plus/issues/628) | [聚合同一处连续变化并逐处浏览](../../test/automation-visual-groups.test.cjs) | [#700](https://github.com/MonsterXia/scrcpy-plus/pull/700) | [`11e9314f`](https://github.com/MonsterXia/scrcpy-plus/pull/700#issuecomment-8193258046) | [4,451 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52569079125/job/162656238065) |
| [#629](https://github.com/MonsterXia/scrcpy-plus/issues/629) | [按控件锚定视觉比较区域](../../test/automation-visual-anchors.test.cjs) | [#707](https://github.com/MonsterXia/scrcpy-plus/pull/707) | [`9c444639`](https://github.com/MonsterXia/scrcpy-plus/pull/707#issuecomment-8194002418) | [4,491 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52573276799/job/162670876352) |
| [#630](https://github.com/MonsterXia/scrcpy-plus/issues/630) | [审阅预期变化并更新视觉基准](../../test/automation-visual-approval.test.cjs) | [#713](https://github.com/MonsterXia/scrcpy-plus/pull/713) | [`9d5f9642`](https://github.com/MonsterXia/scrcpy-plus/pull/713#issuecomment-8194502588) | [4,539 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52577203007/job/162684660147) |
| [#631](https://github.com/MonsterXia/scrcpy-plus/issues/631) | [让 CI 按视觉检查结果决定是否通过](../../test/automation-visual-cli.test.cjs) | [#718](https://github.com/MonsterXia/scrcpy-plus/pull/718) | [`064c19e7`](https://github.com/MonsterXia/scrcpy-plus/pull/718#issuecomment-8195288284) | [4,597 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52581487108/job/162699783818) |
| [#637](https://github.com/MonsterXia/scrcpy-plus/issues/637) | [自由调整合并投屏的分栏顺序](../../script/check-merged-panes.cjs) | [#703](https://github.com/MonsterXia/scrcpy-plus/pull/703) | [`26c90095`](https://github.com/MonsterXia/scrcpy-plus/pull/703#issuecomment-8193339795) | [4,448 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52569703590/job/162658443332) |
| [#638](https://github.com/MonsterXia/scrcpy-plus/issues/638) | [切换合并窗口的横排、竖排与网格](../../test/plus-merged-mirrors.test.cjs) | [#708](https://github.com/MonsterXia/scrcpy-plus/pull/708) | [`9220d645`](https://github.com/MonsterXia/scrcpy-plus/pull/708#issuecomment-8194041316) | [4,490 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52573929134/job/162673106105) |
| [#639](https://github.com/MonsterXia/scrcpy-plus/issues/639) | [在合并投屏中突出主设备](../../test/plus-merged-renderer.test.cjs) | [#714](https://github.com/MonsterXia/scrcpy-plus/pull/714) | [`f23b05cb`](https://github.com/MonsterXia/scrcpy-plus/pull/714#issuecomment-8194797577) | [4,531 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52577792457/job/162688579797) |
| [#640](https://github.com/MonsterXia/scrcpy-plus/issues/640) | [保存和恢复多机布局预设](../../test/mirror-groups.test.cjs) | [#720](https://github.com/MonsterXia/scrcpy-plus/pull/720) | [`ca692936`](https://github.com/MonsterXia/scrcpy-plus/pull/720#issuecomment-8195288730) | [4,573 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52581916717/job/162700925126) |
| [#642](https://github.com/MonsterXia/scrcpy-plus/issues/642) | [只显示投屏画面的指定区域](../../test/mirror-crop.test.cjs) | [#725](https://github.com/MonsterXia/scrcpy-plus/pull/725) | [`95bf96dd`](https://github.com/MonsterXia/scrcpy-plus/pull/725#issuecomment-8196078806) | [4,647 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52587175848/job/162719203790) |
| [#649](https://github.com/MonsterXia/scrcpy-plus/issues/649) | [启动软件时自动投屏指定设备](../../test/mirror-startup.test.cjs) | [#729](https://github.com/MonsterXia/scrcpy-plus/pull/729) | [`66713b85`](https://github.com/MonsterXia/scrcpy-plus/pull/729#issuecomment-8197194700) | [4,708 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52593334271/job/162741006342) |
| [#650](https://github.com/MonsterXia/scrcpy-plus/issues/650) | [并排查看一次运行的三端调试时间线](../../test/automation-run-timeline.test.cjs) | [#706](https://github.com/MonsterXia/scrcpy-plus/pull/706) | [`b1fb716f`](https://github.com/MonsterXia/scrcpy-plus/pull/706#issuecomment-8193816461) | [4,484 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52572560194/job/162668383817) |
| [#651](https://github.com/MonsterXia/scrcpy-plus/issues/651) | [在联合时间线上查看筛选日志和异常](../../test/automation-run-logs.test.cjs) | [#712](https://github.com/MonsterXia/scrcpy-plus/pull/712) | [`e6861530`](https://github.com/MonsterXia/scrcpy-plus/pull/712#issuecomment-8194415740) | [4,535 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52576588238/job/162682418923) |
| [#652](https://github.com/MonsterXia/scrcpy-plus/issues/652) | [从时间线回看检查点和最近画面](../../test/automation-run-rewind.test.cjs) | [#719](https://github.com/MonsterXia/scrcpy-plus/pull/719) | [`bae82a66`](https://github.com/MonsterXia/scrcpy-plus/pull/719#issuecomment-8195276021) | [4,581 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52582141098/job/162701668198) |
| [#653](https://github.com/MonsterXia/scrcpy-plus/issues/653) | [在联合时间线上定位性能峰值](../../test/automation-run-performance.test.cjs) | [#724](https://github.com/MonsterXia/scrcpy-plus/pull/724) | [`30a3220e`](https://github.com/MonsterXia/scrcpy-plus/pull/724#issuecomment-8195775352) | [4,644 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52585417923/job/162713083826) |
| [#654](https://github.com/MonsterXia/scrcpy-plus/issues/654) | [离线分析 APK 的权限、架构与资源占用](../../test/package-analysis-apk.test.cjs) | [#704](https://github.com/MonsterXia/scrcpy-plus/pull/704) | [`e1d75c3c`](https://github.com/MonsterXia/scrcpy-plus/pull/704#issuecomment-8193363911) | [4,457 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52569721082/job/162658658667) |
| [#655](https://github.com/MonsterXia/scrcpy-plus/issues/655) | [离线分析鸿蒙 HAP 安装包](../../test/package-analysis-hap.test.cjs) | [#705](https://github.com/MonsterXia/scrcpy-plus/pull/705) | [`3bbfa760`](https://github.com/MonsterXia/scrcpy-plus/pull/705#issuecomment-8193697246) | [4,483 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52571867130/job/162665937271) |
| [#656](https://github.com/MonsterXia/scrcpy-plus/issues/656) | [离线分析已打包的 iOS 应用](../../test/package-analysis-ipa.test.cjs) | [#710](https://github.com/MonsterXia/scrcpy-plus/pull/710) | [`ec38d5fc`](https://github.com/MonsterXia/scrcpy-plus/pull/710#issuecomment-8194131821) | [4,509 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52574652572/job/162675682689) |
| [#657](https://github.com/MonsterXia/scrcpy-plus/issues/657) | [比较同一应用两个安装包的差异](../../test/package-comparison.test.cjs) | [#715](https://github.com/MonsterXia/scrcpy-plus/pull/715) | [`4bc293b6`](https://github.com/MonsterXia/scrcpy-plus/pull/715#issuecomment-8194607097) | [4,536 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52577707919/job/162686307521) |
| [#666](https://github.com/MonsterXia/scrcpy-plus/issues/666) | [检查文字截断和控件重叠](../../test/layout-inspection.test.cjs) | [#702](https://github.com/MonsterXia/scrcpy-plus/pull/702) | [`10a8281d`](https://github.com/MonsterXia/scrcpy-plus/pull/702#issuecomment-8193427608) | [4,456 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52569972484/job/162660928745) |
| [#667](https://github.com/MonsterXia/scrcpy-plus/issues/667) | [检查过小的点击区域和缺失的可访问名称](../../test/layout-accessibility.test.cjs) | [#709](https://github.com/MonsterXia/scrcpy-plus/pull/709) | [`24b5bcf4`](https://github.com/MonsterXia/scrcpy-plus/pull/709#issuecomment-8193850416) | [4,486 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52572860062/job/162669409715) |
| [#668](https://github.com/MonsterXia/scrcpy-plus/issues/668) | [对照中英文页面查找本地化溢出](../../test/layout-localization.test.cjs) | [#711](https://github.com/MonsterXia/scrcpy-plus/pull/711) | [`9e511975`](https://github.com/MonsterXia/scrcpy-plus/pull/711#issuecomment-8194401153) | [4,531 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52575967938/job/162682356884) |
| [#669](https://github.com/MonsterXia/scrcpy-plus/issues/669) | [检查深色模式下文字对比度](../../test/layout-contrast.test.cjs) | [#716](https://github.com/MonsterXia/scrcpy-plus/pull/716) | [`85790ee0`](https://github.com/MonsterXia/scrcpy-plus/pull/716#issuecomment-8194842856) | [4,567 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52579271245/job/162693133287) |
| [#670](https://github.com/MonsterXia/scrcpy-plus/issues/670) | [检查三端同一功能入口是否缺失](../../test/automation-entry-dialog.test.cjs) | [#721](https://github.com/MonsterXia/scrcpy-plus/pull/721) | [`31a13249`](https://github.com/MonsterXia/scrcpy-plus/pull/721#issuecomment-8195436336) | [4,589 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52582997724/job/162705134862) |
| [#671](https://github.com/MonsterXia/scrcpy-plus/issues/671) | [从已授权操作生成应用页面地图](../../test/automation-page-map.test.cjs) | [#728](https://github.com/MonsterXia/scrcpy-plus/pull/728) | [`b24680a0`](https://github.com/MonsterXia/scrcpy-plus/pull/728#issuecomment-8197127251) | [4,714 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52593728113/job/162741710088) |
| [#672](https://github.com/MonsterXia/scrcpy-plus/issues/672) | [在页面地图上查看测试覆盖和异常](../../test/automation-page-coverage.test.cjs) | [#730](https://github.com/MonsterXia/scrcpy-plus/pull/730) | [`cffc2867`](https://github.com/MonsterXia/scrcpy-plus/pull/730#issuecomment-8197517384) | [4,748 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52596781191/job/162752301180) |
| [#674](https://github.com/MonsterXia/scrcpy-plus/issues/674) | [按版本变化和历史失败推荐回归用例](../../test/automation-regression-plan.test.cjs) | [#723](https://github.com/MonsterXia/scrcpy-plus/pull/723) | [`f2c45eb5`](https://github.com/MonsterXia/scrcpy-plus/pull/723#issuecomment-8195905755) | [4,652 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52585390380/job/162715085460) |
| [#675](https://github.com/MonsterXia/scrcpy-plus/issues/675) | [查看 AI 操作的目标、依据和权限](../../test/automation-activity-claim.test.cjs) | [#727](https://github.com/MonsterXia/scrcpy-plus/pull/727) | [`84b3e33c`](https://github.com/MonsterXia/scrcpy-plus/pull/727#issuecomment-8196801556) | [4,691 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52591894453/job/162735481386) |
| [#683](https://github.com/MonsterXia/scrcpy-plus/issues/683) | [扩展全局搜索到子功能和离线帮助](../../test/workspace-search-guides.test.cjs) | [#726](https://github.com/MonsterXia/scrcpy-plus/pull/726) | [`3671a23f`](https://github.com/MonsterXia/scrcpy-plus/pull/726#issuecomment-8196148486) | [4,668 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52587789568/job/162721402309) |
| [#687](https://github.com/MonsterXia/scrcpy-plus/issues/687) | [建立按平台和连接方式查询的兼容性清单](../../test/connection-compatibility.test.cjs) | [#717](https://github.com/MonsterXia/scrcpy-plus/pull/717) | [`e6ebf6fc`](https://github.com/MonsterXia/scrcpy-plus/pull/717#issuecomment-8195034857) | [4,567 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52580577463/job/162696305995) |
| [#688](https://github.com/MonsterXia/scrcpy-plus/issues/688) | [从连接诊断进入常见问题自助排查](../../test/connection-troubleshooting.test.cjs) | [#722](https://github.com/MonsterXia/scrcpy-plus/pull/722) | [`907451dd`](https://github.com/MonsterXia/scrcpy-plus/pull/722#issuecomment-8195459098) | [4,579 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52583502987/job/162706395504) |

## 部署回归、录制与视觉检查

2026-12-30，以下十张工单和一项模拟窗口修复已合入主干。独立审查列用提交前八位链接至对应的审查记录。CI 列列出该提交的应用测试通过数和跳过数，各行不能累加。整合验证及未测范围见[维护记录](../../RUNBOOK.md#部署回归录制与视觉检查2026-12-30)。

| 工单 | 验证入口 | PR | 独立审查 | CI 通过 / 跳过 |
| --- | --- | --- | --- | --- |
| [#618](https://github.com/MonsterXia/scrcpy-plus/issues/618) | [部署后复核版本和连接，再执行冒烟测试](../../test/deployment-smoke.test.cjs) | [#693](https://github.com/MonsterXia/scrcpy-plus/pull/693) | [`5ea3a7fd`](https://github.com/MonsterXia/scrcpy-plus/pull/693#issuecomment-8191608780) | [4,385 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52557889042/job/162618931390) |
| [#619](https://github.com/MonsterXia/scrcpy-plus/issues/619) | [按步骤比较两个已核实版本的运行结果](../../test/automation-version-comparison.test.cjs) | [#698](https://github.com/MonsterXia/scrcpy-plus/pull/698) | [`a3bb68cc`](https://github.com/MonsterXia/scrcpy-plus/pull/698#issuecomment-8192179778) | [4,409 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52561748745/job/162630641579) |
| [#620](https://github.com/MonsterXia/scrcpy-plus/issues/620) | [严格模式按设备预检业务断言](../../test/automation-workflow-platform.test.cjs) | [#692](https://github.com/MonsterXia/scrcpy-plus/pull/692) | [`f9786ef6`](https://github.com/MonsterXia/scrcpy-plus/pull/692#issuecomment-8191054975) | [4,369 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52554723605/job/162606757961) |
| [#621](https://github.com/MonsterXia/scrcpy-plus/issues/621) | [回放前检查坐标点击风险](../../test/fixtures/automation-electron/coordinate-risk.cjs) | [#689](https://github.com/MonsterXia/scrcpy-plus/pull/689) | [`6e031954`](https://github.com/MonsterXia/scrcpy-plus/pull/689#issuecomment-8190806220) | [4,362 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52552988431/job/162600090317) |
| [#622](https://github.com/MonsterXia/scrcpy-plus/issues/622) | [录制结束后预览、改写和拒绝下一页断言建议](../../test/fixtures/automation-electron/assertion-suggestions.cjs) | [#695](https://github.com/MonsterXia/scrcpy-plus/pull/695) | [`0e5de042`](https://github.com/MonsterXia/scrcpy-plus/pull/695#issuecomment-8192613452) | [4,445 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52564665321/job/162642065991) |
| [#623](https://github.com/MonsterXia/scrcpy-plus/issues/623) | [等待唯一的可点击控件](../../test/automation-wait-clickable-format.test.cjs) | [#690](https://github.com/MonsterXia/scrcpy-plus/pull/690) | [`b4ad10b8`](https://github.com/MonsterXia/scrcpy-plus/pull/690#issuecomment-8191458465) | [4,388 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52556869866/job/162613681434) |
| [#624](https://github.com/MonsterXia/scrcpy-plus/issues/624) | [确认加载文字或遮罩已消失](../../test/automation-wait-safety.test.cjs) | [#697](https://github.com/MonsterXia/scrcpy-plus/pull/697) | [`63fb994b`](https://github.com/MonsterXia/scrcpy-plus/pull/697#issuecomment-8192185727) | [4,420 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52561536720/job/162631169739) |
| [#625](https://github.com/MonsterXia/scrcpy-plus/issues/625) | [一次回放逐步取图和切换检查点](../../test/fixtures/automation-electron/multi-checkpoint.cjs) | [#696](https://github.com/MonsterXia/scrcpy-plus/pull/696) | [`0b2996aa`](https://github.com/MonsterXia/scrcpy-plus/pull/696#issuecomment-8192242603) | [4,415 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52560897894/job/162627706378) |
| [#626](https://github.com/MonsterXia/scrcpy-plus/issues/626) | [单独检查关键区域的像素变化](../../test/automation-visual-diff.test.cjs) | [#691](https://github.com/MonsterXia/scrcpy-plus/pull/691) | [`079ac04d`](https://github.com/MonsterXia/scrcpy-plus/pull/691#issuecomment-8190892517) | [4,363 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52553594085/job/162602181085) |
| [#627](https://github.com/MonsterXia/scrcpy-plus/issues/627) | [按 RGB 容差比较并保留原始计数](../../test/automation-visual-history.test.cjs) | [#694](https://github.com/MonsterXia/scrcpy-plus/pull/694) | [`14c7e260`](https://github.com/MonsterXia/scrcpy-plus/pull/694#issuecomment-8191519207) | [4,377 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52556291679/job/162611680054) |
| 窗口样式 | [模拟投屏、键盘焦点与双语检查](../../test/fixtures/automation-electron/mirror-window.cjs) | [#699](https://github.com/MonsterXia/scrcpy-plus/pull/699) | [`2d1fb83e`](https://github.com/MonsterXia/scrcpy-plus/pull/699#issuecomment-8193032276) | [4,445 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52566861502/job/162650151396) |

## 投屏断连、输入与安装版升级验收

2026-12-29，以下 8 个 PR 已合入主干。独立审查列显示送审提交的前 8 位，链接指向复核结论。CI 列列出对应 PR 的应用测试通过数和跳过数。各次检查针对不同提交，不能累加。文档 PR #613 只运行文档检查。主干回归和仍待真机或发行环境验收的项目见[维护记录](../../RUNBOOK.md#投屏断连输入与安装版升级验收2026-12-29)。

| 工单 | 验证入口 | PR | 独立审查 | CI 通过 / 跳过 |
| --- | --- | --- | --- | --- |
| [#426](https://github.com/MonsterXia/scrcpy-plus/issues/426)、[#492](https://github.com/MonsterXia/scrcpy-plus/issues/492) | [无线清单更新与 USB 断连隔离](../../test/plus-devices.test.cjs) | [#609](https://github.com/MonsterXia/scrcpy-plus/pull/609) | [`0c9ece44`](https://github.com/MonsterXia/scrcpy-plus/pull/609#issuecomment-8185731990) | [4,331 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52520928362/job/162490810657) |
| [#492](https://github.com/MonsterXia/scrcpy-plus/issues/492)、[#426](https://github.com/MonsterXia/scrcpy-plus/issues/426) | [控制通道关闭时取消未结束的单指触摸](../../test/android-finger-touch.test.cjs) | [#616](https://github.com/MonsterXia/scrcpy-plus/pull/616) | [`98f05e19`](https://github.com/MonsterXia/scrcpy-plus/pull/616#issuecomment-8186788545) | [4,351 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52528549661/job/162516085989) |
| [#426](https://github.com/MonsterXia/scrcpy-plus/issues/426)、[#501](https://github.com/MonsterXia/scrcpy-plus/issues/501)、[#510](https://github.com/MonsterXia/scrcpy-plus/issues/510)、[#490](https://github.com/MonsterXia/scrcpy-plus/issues/490)、[#491](https://github.com/MonsterXia/scrcpy-plus/issues/491) | [Android 16 模拟器首帧、输入、演示与项目脚本](../../docs/scrcpy-plus/android-avd-checks.md) | [#613](https://github.com/MonsterXia/scrcpy-plus/pull/613) | [`5688272f`](https://github.com/MonsterXia/scrcpy-plus/pull/613#issuecomment-8185587472) | [文档检查](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52521172390/job/162490705368) |
| [#490](https://github.com/MonsterXia/scrcpy-plus/issues/490)、[#491](https://github.com/MonsterXia/scrcpy-plus/issues/491) | [组合输入失焦时取消，延迟粘贴时核对目标](../../script/check-native-ime.cjs) | [#612](https://github.com/MonsterXia/scrcpy-plus/pull/612) | [`c17e15d8`](https://github.com/MonsterXia/scrcpy-plus/pull/612#issuecomment-8185685410) | [4,328 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52520899718/job/162489936139) |
| [#490](https://github.com/MonsterXia/scrcpy-plus/issues/490)、[#491](https://github.com/MonsterXia/scrcpy-plus/issues/491) | [两种桌面系统上的组合输入与粘贴检查](../../docs/scrcpy-plus/native-input.md) | [#615](https://github.com/MonsterXia/scrcpy-plus/pull/615) | [`afc52cb5`](https://github.com/MonsterXia/scrcpy-plus/pull/615#issuecomment-8187990244) | [4,351 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52526130906/job/162507681111) |
| [#510](https://github.com/MonsterXia/scrcpy-plus/issues/510) | [SP Check 三端项目的四种运行入口](../../test/automation-phone.test.cjs) | [#611](https://github.com/MonsterXia/scrcpy-plus/pull/611) | [`1ee004e2`](https://github.com/MonsterXia/scrcpy-plus/pull/611#issuecomment-8185619701) | [4,334 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52520347135/job/162488045971) |
| [#541](https://github.com/MonsterXia/scrcpy-plus/issues/541) | [USB 连接更换后丢弃旧进程样本](../../test/ios-workspace-ipc.test.cjs) | [#614](https://github.com/MonsterXia/scrcpy-plus/pull/614) | [`22977723`](https://github.com/MonsterXia/scrcpy-plus/pull/614#issuecomment-8185745141) | [4,328 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52521277598/job/162491305869) |
| [#506](https://github.com/MonsterXia/scrcpy-plus/issues/506) | [公开版升级、自动化客户端及清理检查](../../docs/maintenance/installed-automation-acceptance.md) | [#610](https://github.com/MonsterXia/scrcpy-plus/pull/610) | [`ffe7ca17`](https://github.com/MonsterXia/scrcpy-plus/pull/610#issuecomment-8188144084) | [4,357 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52530615726/job/162522957852) |

### 从 1.0.5 升级的非发布预检

[送审提交 `ffe7ca17`](https://github.com/MonsterXia/scrcpy-plus/commit/ffe7ca17469597d35818213375a55e3d56116633) 已包含 Android 断连修复。[常规 Windows 安装](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52530615726/job/162524327802) 和 [macOS 安装](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52530615726/job/162524327895) 使用仓库版本 1.0.5，测试合并提交 `138db440` 与送审提交的文件树相同。两个安装包中的 Android 服务摘要相同，随包声明与仓库匹配。

[手动预检](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52530636743) 使用 `verify_105_upgrade=1.0.5 1.0.5`，从同一提交临时构建 `1.0.6-preflight.0`。表内摘要均为该次预检的 SHA-256。各平台升级时复用全新安装时的安装包，升级后还核对独立客户端与首次安装使用的归档相同。[公开基线](release-1.0.5.md#公开附件)另按固定摘要检查。

| 平台 | 临时安装包 SHA-256 | 独立客户端 SHA-256 |
| --- | --- | --- |
| [Windows x64](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52530636743/job/162530853139) | `ad384a180ee29bf10aeac730d617d201357ffd35496d178a4dc794edb62880de` | `d4f5952073c81f6f0225c0f77d6c01d689e4fb877c37fb5d66d2fb5a0df08786` |
| [macOS arm64](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52530636743/job/162530853142) | `4cabf28d7fb8b81ee7813231b1af2113997af3f44a64b35a0fd2ac34f8c5a157` | `b5e4bc1091a38eae56c3268ec971020951e75bc13a771df2b53fec82572afdfc` |

在此前一次升级预检中，[macOS 日志](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52522657042/job/162510011423)显示更新窗口在 Playwright 收到“确定”按钮的点击回执前关闭。该次清理成功，未完成重启和下载重试。修正后同时验证目标按钮收到一次可信点击、窗口正常关闭且没有崩溃。最终两端均通过稳定版、允许 Beta、离线、取消、恢复以及下载失败后的重试。下载失败由受控网络触发，发行页只核对 URL 交接。

Windows 使用未签名的应用和安装器，macOS 应用使用临时签名。两端使用合成设备偏好，未连接手机。临时包未发布，正式候选必须使用[原位升级流程](installed-automation-acceptance.md#真实候选的原位升级)重新验收。

## 投屏恢复、进程采样与工作流验收

本轮 8 张工单对应 9 个 PR。[#531](https://github.com/MonsterXia/scrcpy-plus/issues/531) 分两次合入，先支持从手动操作生成草稿，再修正报告复制反馈。独立审查列链接至最终送审提交的复核意见，CI 列按作业记录应用单测通过数和跳过数。各次测试针对不同提交，不能相加。整合验证、模拟读数对照和真机待办见[维护记录](../../RUNBOOK.md#投屏恢复进程采样与工作流验收2026-12-28)。

| 工单 | 功能与验证入口 | PR | 独立审查 | CI 通过 / 跳过 |
| --- | --- | --- | --- | --- |
| [#426](https://github.com/MonsterXia/scrcpy-plus/issues/426) | [无线连接与独立投屏](../../test/android-wireless-mirror.test.cjs) | [#601](https://github.com/MonsterXia/scrcpy-plus/pull/601) | [`1e5899d3`](https://github.com/MonsterXia/scrcpy-plus/pull/601#issuecomment-8153947456) | [4,231 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52316594099/job/161801336725) |
| [#492](https://github.com/MonsterXia/scrcpy-plus/issues/492) | [USB 断连等待与原位恢复](../../test/android-usb-reconnect.test.cjs) | [#607](https://github.com/MonsterXia/scrcpy-plus/pull/607) | [`0502fe22`](https://github.com/MonsterXia/scrcpy-plus/pull/607#issuecomment-8155051483) | [4,312 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52323629009/job/161824547205) |
| [#523](https://github.com/MonsterXia/scrcpy-plus/issues/523) | [视觉历史与离线报告](../../test/automation-visual-history.test.cjs) | [#600](https://github.com/MonsterXia/scrcpy-plus/pull/600) | [`23ef68f5`](https://github.com/MonsterXia/scrcpy-plus/pull/600#issuecomment-8153926921) | [4,244 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52317043958/job/161802011766) |
| [#524](https://github.com/MonsterXia/scrcpy-plus/issues/524) | [跨平台控件与布局对比](../../test/automation-layout-comparison.test.cjs) | [#599](https://github.com/MonsterXia/scrcpy-plus/pull/599) | [`98145369`](https://github.com/MonsterXia/scrcpy-plus/pull/599#issuecomment-8153722679) | [4,232 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52315815392/job/161797819258) |
| [#531](https://github.com/MonsterXia/scrcpy-plus/issues/531) | [手动操作转复现草稿](../../test/mirror-reproduction.test.cjs) | [#603](https://github.com/MonsterXia/scrcpy-plus/pull/603) | [`bebad60b`](https://github.com/MonsterXia/scrcpy-plus/pull/603#issuecomment-8153842534) | [4,218 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52316395862/job/161799789696) |
| [#531](https://github.com/MonsterXia/scrcpy-plus/issues/531) | [复现报告编号与复制反馈](../../test/automation-workflow-reproduction.test.cjs) | [#604](https://github.com/MonsterXia/scrcpy-plus/pull/604) | [`4541c2cf`](https://github.com/MonsterXia/scrcpy-plus/pull/604#issuecomment-8154739266) | [4,285 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52320754369/job/161814813084) |
| [#535](https://github.com/MonsterXia/scrcpy-plus/issues/535) | [选择日志并授权分析](../../test/automation-issue-analysis.test.cjs) | [#602](https://github.com/MonsterXia/scrcpy-plus/pull/602) | [`b5b097f5`](https://github.com/MonsterXia/scrcpy-plus/pull/602#issuecomment-8153988851) | [4,250 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52317292690/job/161802915747) |
| [#540](https://github.com/MonsterXia/scrcpy-plus/issues/540) | [鸿蒙进程常驻内存采样](../../test/harmony-performance.test.cjs) | [#605](https://github.com/MonsterXia/scrcpy-plus/pull/605) | [`b392ed67`](https://github.com/MonsterXia/scrcpy-plus/pull/605#issuecomment-8154875123) | [4,294 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52322867878/job/161821941857) |
| [#541](https://github.com/MonsterXia/scrcpy-plus/issues/541) | [USB iPhone 进程常驻内存采样](../../test/ios-workspace-ipc.test.cjs) | [#606](https://github.com/MonsterXia/scrcpy-plus/pull/606) | [`985d0875`](https://github.com/MonsterXia/scrcpy-plus/pull/606#issuecomment-8154909823) | [4,284 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52322363787/job/161822237864) |

## 多端投屏与离线工作流验收

2026-12-27 至 28 日，49 张工单对应的 51 个 PR 已合入主干。按工单查找测试或复测记录。独立审查列用最终送审提交的前 8 位标识链接到审查结论。CI 列链接到实际执行的作业，列出各 PR 合入前应用单测的通过数和跳过数。各次检查针对不同版本，不能把次数相加。文档 PR #586 只执行了仓库的文档检查。

合并后的 Windows 回归、设备边界和待办项目见[维护记录](../../RUNBOOK.md#多端投屏与离线工作流验收2026-12-28)。部分功能仍需在实体设备、正式签名成品或新版安装包上验证。

### 输入、窗口与桌面工具

| 工单 | 功能与验证入口 | PR | 独立审查 | CI 通过 / 跳过 |
| --- | --- | --- | --- | --- |
| [#490](https://github.com/MonsterXia/scrcpy-plus/issues/490) | [Android 与 USB iPhone 中文输入](../../test/plus-native-renderer.test.cjs) | [#549](https://github.com/MonsterXia/scrcpy-plus/pull/549) | [`2351ed28`](https://github.com/MonsterXia/scrcpy-plus/pull/549#issuecomment-8122259956) | [3,726 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52116080889/job/161150028601) |
| [#491](https://github.com/MonsterXia/scrcpy-plus/issues/491) | [向当前分栏粘贴](../../test/plus-ios-mirror.test.cjs) | [#566](https://github.com/MonsterXia/scrcpy-plus/pull/566) | [`7587cd7b`](https://github.com/MonsterXia/scrcpy-plus/pull/566#issuecomment-8122859424) | [3,765 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52122336482/job/161169951457) |
| [#493](https://github.com/MonsterXia/scrcpy-plus/issues/493) | [按设备恢复画质与投屏模式](../../test/mirror-preferences.test.cjs) | [#592](https://github.com/MonsterXia/scrcpy-plus/pull/592) | [`3a4766e1`](https://github.com/MonsterXia/scrcpy-plus/pull/592#issuecomment-8152608677) | [4,126 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52308271177/job/161773328209) |
| [#494](https://github.com/MonsterXia/scrcpy-plus/issues/494) | [播放音量和静音偏好](../../test/android-playback-preferences.test.cjs) | [#573](https://github.com/MonsterXia/scrcpy-plus/pull/573) | [`80caaeda`](https://github.com/MonsterXia/scrcpy-plus/pull/573#issuecomment-8151667448) | [3,897 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52302617361/job/161753994741) |
| [#495](https://github.com/MonsterXia/scrcpy-plus/issues/495) | [独立窗口位置和大小](../../test/shared-window-lifecycle.test.cjs) | [#597](https://github.com/MonsterXia/scrcpy-plus/pull/597) | [`e0182c03`](https://github.com/MonsterXia/scrcpy-plus/pull/597#issuecomment-8152650369) | [4,112 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52309070701/job/161774896186) |
| [#496](https://github.com/MonsterXia/scrcpy-plus/issues/496) | [窗口置顶](../../test/plus-merged-mirrors.test.cjs) | [#561](https://github.com/MonsterXia/scrcpy-plus/pull/561) | [`d7f1fd77`](https://github.com/MonsterXia/scrcpy-plus/pull/561#issuecomment-8122162512) | [3,732 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52118764034/job/161158588201) |
| [#497](https://github.com/MonsterXia/scrcpy-plus/issues/497) | [不透明度预览](../../test/mirror-opacity.test.cjs) | [#568](https://github.com/MonsterXia/scrcpy-plus/pull/568) | [`ee72890f`](https://github.com/MonsterXia/scrcpy-plus/pull/568#issuecomment-8122890651) | [3,769 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52123922638/job/161174996177) |
| [#498](https://github.com/MonsterXia/scrcpy-plus/issues/498) | [无边框窗口](../../test/plus-native-renderer.test.cjs) | [#581](https://github.com/MonsterXia/scrcpy-plus/pull/581) | [`37b2785e`](https://github.com/MonsterXia/scrcpy-plus/pull/581#issuecomment-8151904019) | [3,971 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52304205088/job/161759243117) |
| [#499](https://github.com/MonsterXia/scrcpy-plus/issues/499) | [工作区搜索](../../test/workspace-search.test.cjs) | [#560](https://github.com/MonsterXia/scrcpy-plus/pull/560) | [`2cfa1a2b`](https://github.com/MonsterXia/scrcpy-plus/pull/560#issuecomment-8122799306) | [3,741 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52119378848/job/161161786195) |
| [#500](https://github.com/MonsterXia/scrcpy-plus/issues/500) | [投屏和收藏应用快捷键](../../test/workspace-shortcut-targets.test.cjs) | [#572](https://github.com/MonsterXia/scrcpy-plus/pull/572) | [`48c53514`](https://github.com/MonsterXia/scrcpy-plus/pull/572#issuecomment-8151263815) | [3,880 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52125701493/job/161181539846) |
| [#501](https://github.com/MonsterXia/scrcpy-plus/issues/501) | [离线三端订单演示](../../test/comparison-demo.test.cjs) | [#583](https://github.com/MonsterXia/scrcpy-plus/pull/583) | [`68fb454c`](https://github.com/MonsterXia/scrcpy-plus/pull/583#issuecomment-8151816859) | [3,970 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52304046146/job/161757908904) |
| [#502](https://github.com/MonsterXia/scrcpy-plus/issues/502) | [截图文字识别](../../test/screenshot-ocr.test.cjs) | [#580](https://github.com/MonsterXia/scrcpy-plus/pull/580) | [`e2cd99db`](https://github.com/MonsterXia/scrcpy-plus/pull/580#issuecomment-8151611016) | [3,902 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52302487976/job/161752717296) |
| [#503](https://github.com/MonsterXia/scrcpy-plus/issues/503) | [滚动长截图](../../test/screenshot-stitch.test.cjs) | [#558](https://github.com/MonsterXia/scrcpy-plus/pull/558) | [`acbe7334`](https://github.com/MonsterXia/scrcpy-plus/pull/558#issuecomment-8122940257) | [3,797 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52124309784/job/161176258606) |
| [#504](https://github.com/MonsterXia/scrcpy-plus/issues/504) | [合并投屏无声录制](../../test/merged-video-file.test.cjs) | [#557](https://github.com/MonsterXia/scrcpy-plus/pull/557) | [`11a30e4f`](https://github.com/MonsterXia/scrcpy-plus/pull/557#issuecomment-8123001349) | [3,811 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52124453141/job/161176761835) |

### 交付检查、测试项目与安装

| 工单 | 功能与验证入口 | PR | 独立审查 | CI 通过 / 跳过 |
| --- | --- | --- | --- | --- |
| [#505](https://github.com/MonsterXia/scrcpy-plus/issues/505) | [Windows 签名作业与成品校验](../../test/windows-signature.test.cjs) | [#556](https://github.com/MonsterXia/scrcpy-plus/pull/556) | [`8a9c4fd9`](https://github.com/MonsterXia/scrcpy-plus/pull/556#issuecomment-8151210406) | [3,736 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52118911714/job/161180352854) |
| [#506](https://github.com/MonsterXia/scrcpy-plus/issues/506) | [安装版工具与升级检查](../../test/installed-automation.test.cjs) | [#574](https://github.com/MonsterXia/scrcpy-plus/pull/574) | [`afdced4d`](https://github.com/MonsterXia/scrcpy-plus/pull/574#issuecomment-8151551601) | [3,873 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52125547375/job/161746838243) |
| [#508](https://github.com/MonsterXia/scrcpy-plus/issues/508) | [工作流 JSON 导入导出](../../test/automation-workflow-files.test.cjs) | [#548](https://github.com/MonsterXia/scrcpy-plus/pull/548) | [`267d7d15`](https://github.com/MonsterXia/scrcpy-plus/pull/548#issuecomment-8122092784) | [3,729 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52118438803/job/161157511564) |
| [#509](https://github.com/MonsterXia/scrcpy-plus/issues/509) | [脚本库文件夹](../../test/automation-workflow-library.test.cjs) | [#564](https://github.com/MonsterXia/scrcpy-plus/pull/564) | [`d276f343`](https://github.com/MonsterXia/scrcpy-plus/pull/564#issuecomment-8122772291) | [3,762 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52122588511/job/161170740589) |
| [#510](https://github.com/MonsterXia/scrcpy-plus/issues/510) | [按平台映射启动与前台断言](../../test/automation-workflow-project.test.cjs) | [#552](https://github.com/MonsterXia/scrcpy-plus/pull/552) | [`f9eb7bc0`](https://github.com/MonsterXia/scrcpy-plus/pull/552#issuecomment-8122979196) | [3,817 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52124391986/job/161176530133) |
| [#511](https://github.com/MonsterXia/scrcpy-plus/issues/511) | [跨平台控件映射](../../test/automation-control-mapping.test.cjs) | [#576](https://github.com/MonsterXia/scrcpy-plus/pull/576) | [`64cb9bea`](https://github.com/MonsterXia/scrcpy-plus/pull/576#issuecomment-8151705516) | [3,953 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52303166729/job/161754965600) |
| [#512](https://github.com/MonsterXia/scrcpy-plus/issues/512) | [按平台执行步骤](../../test/automation-workflow-platform.test.cjs) | [#563](https://github.com/MonsterXia/scrcpy-plus/pull/563) | [`c6c702b3`](https://github.com/MonsterXia/scrcpy-plus/pull/563#issuecomment-8151501082) | [3,912 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52301897323/job/161750848087) |
| [#513](https://github.com/MonsterXia/scrcpy-plus/issues/513) | [多组运行数据](../../test/automation-workflow-variables.test.cjs) | [#571](https://github.com/MonsterXia/scrcpy-plus/pull/571) | [`80d2b8c0`](https://github.com/MonsterXia/scrcpy-plus/pull/571#issuecomment-8152964965) | [4,191 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52310461260/job/161780401693) |
| [#514](https://github.com/MonsterXia/scrcpy-plus/issues/514) | [复用本机投屏组合](../../test/automation-workflow-group-run.test.cjs) | [#594](https://github.com/MonsterXia/scrcpy-plus/pull/594) | [`65f579b2`](https://github.com/MonsterXia/scrcpy-plus/pull/594#issuecomment-8152563010) | [4,126 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52308499278/job/161772962369) |
| [#515](https://github.com/MonsterXia/scrcpy-plus/issues/515) | [Android APK 批量安装](../../test/deployment-apk.test.cjs) | [#579](https://github.com/MonsterXia/scrcpy-plus/pull/579) | [`1385fde4`](https://github.com/MonsterXia/scrcpy-plus/pull/579#issuecomment-8151505198) | [3,906 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52302040500/job/161751206641) |
| [#516](https://github.com/MonsterXia/scrcpy-plus/issues/516) | [鸿蒙 HAP 批量安装](../../test/deployment-hap.test.cjs) | [#585](https://github.com/MonsterXia/scrcpy-plus/pull/585) | [`94215214`](https://github.com/MonsterXia/scrcpy-plus/pull/585#issuecomment-8152002029) | [4,028 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52305223220/job/161761950436) |
| [#517](https://github.com/MonsterXia/scrcpy-plus/issues/517) | [iPhone IPA 批量安装](../../test/deployment-ios.test.cjs) | [#595](https://github.com/MonsterXia/scrcpy-plus/pull/595) | [`f1b23a77`](https://github.com/MonsterXia/scrcpy-plus/pull/595#issuecomment-8152303695) | [4,070 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52307056623/job/161768127520) |
| [#518](https://github.com/MonsterXia/scrcpy-plus/issues/518) | [可版本管理的项目文件](../../test/automation-workflow-share.test.cjs) | [#591](https://github.com/MonsterXia/scrcpy-plus/pull/591) | [`eeb792c5`](https://github.com/MonsterXia/scrcpy-plus/pull/591#issuecomment-8152543108) | [4,112 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52308384713/job/161772596900) |

### 工作流、证据与问题报告

| 工单 | 功能与验证入口 | PR | 独立审查 | CI 通过 / 跳过 |
| --- | --- | --- | --- | --- |
| [#519](https://github.com/MonsterXia/scrcpy-plus/issues/519) | [脚本版本与本机历史](../../test/automation-workflow-history.test.cjs) | [#551](https://github.com/MonsterXia/scrcpy-plus/pull/551) | [`652d064e`](https://github.com/MonsterXia/scrcpy-plus/pull/551#issuecomment-8121726177) | [3,725 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52116177048/job/161150879943) |
| [#520](https://github.com/MonsterXia/scrcpy-plus/issues/520) | [检查点基准图](../../test/automation-checkpoint-baselines.test.cjs) | [#550](https://github.com/MonsterXia/scrcpy-plus/pull/550) | [`0a422ea3`](https://github.com/MonsterXia/scrcpy-plus/pull/550#issuecomment-8123021178) | [3,804 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52124659232/job/161177395385) |
| [#521](https://github.com/MonsterXia/scrcpy-plus/issues/521) | [像素差异与阈值](../../test/automation-visual-diff.test.cjs) | [#578](https://github.com/MonsterXia/scrcpy-plus/pull/578) | [`94aed3af`](https://github.com/MonsterXia/scrcpy-plus/pull/578#issuecomment-8151760557) | [3,953 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52303540258/job/161756930630) |
| [#522](https://github.com/MonsterXia/scrcpy-plus/issues/522) | [忽略动态区域](../../test/automation-visual-diff.test.cjs) | [#587](https://github.com/MonsterXia/scrcpy-plus/pull/587) | [`89f0e7d7`](https://github.com/MonsterXia/scrcpy-plus/pull/587#issuecomment-8152056615) | [4,029 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52305623456/job/161763269543) |
| [#525](https://github.com/MonsterXia/scrcpy-plus/issues/525) | [从失败设备创建问题报告](../../test/automation-workflow-issue.test.cjs) | [#555](https://github.com/MonsterXia/scrcpy-plus/pull/555) | [`5158bd27`](https://github.com/MonsterXia/scrcpy-plus/pull/555#issuecomment-8122732514) | [3,758 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52122642671/job/161170960409) |
| [#526](https://github.com/MonsterXia/scrcpy-plus/issues/526) | [筛选并附加失败日志](../../test/automation-workflow-logs.test.cjs) | [#570](https://github.com/MonsterXia/scrcpy-plus/pull/570) | [`74298c2f`](https://github.com/MonsterXia/scrcpy-plus/pull/570#issuecomment-8151703329) | [3,939 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52303175619/job/161754971096) |
| [#527](https://github.com/MonsterXia/scrcpy-plus/issues/527) | [日志异常归组](../../test/log-exceptions.test.cjs) | [#553](https://github.com/MonsterXia/scrcpy-plus/pull/553) | [`77e0bfdd`](https://github.com/MonsterXia/scrcpy-plus/pull/553#issuecomment-8121977344) | [3,727 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52116414038/job/161151040461) |
| [#528](https://github.com/MonsterXia/scrcpy-plus/issues/528) | [候选崩溃关联](../../test/automation-workflow-traces.test.cjs) | [#588](https://github.com/MonsterXia/scrcpy-plus/pull/588) | [`2f4b949d`](https://github.com/MonsterXia/scrcpy-plus/pull/588#issuecomment-8152408432) | [4,091 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52307648506/job/161770166693) |
| [#529](https://github.com/MonsterXia/scrcpy-plus/issues/529) | [最近 30 秒回溯与裁剪](../../test/rewind-buffer.test.cjs) | [#582](https://github.com/MonsterXia/scrcpy-plus/pull/582) | [`6c7f96a1`](https://github.com/MonsterXia/scrcpy-plus/pull/582#issuecomment-8152176842) | [4,045 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52305874042/job/161764092816) |
| [#530](https://github.com/MonsterXia/scrcpy-plus/issues/530) | [导出与重跑复现脚本](../../test/automation-workflow-reproduction.test.cjs) | [#584](https://github.com/MonsterXia/scrcpy-plus/pull/584) | [`b3a787b3`](https://github.com/MonsterXia/scrcpy-plus/pull/584#issuecomment-8152174970) | [4,045 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52306132696/job/161764956057) |
| [#532](https://github.com/MonsterXia/scrcpy-plus/issues/532) | [复制问题模板](../../test/issue-templates.test.cjs) | [#565](https://github.com/MonsterXia/scrcpy-plus/pull/565) | [`417b0c4e`](https://github.com/MonsterXia/scrcpy-plus/pull/565#issuecomment-8151171595) | [3,812 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52124847135/job/161178022962) |

### MCP 与性能测量

| 工单 | 功能与验证入口 | PR | 独立审查 | CI 通过 / 跳过 |
| --- | --- | --- | --- | --- |
| [#533](https://github.com/MonsterXia/scrcpy-plus/issues/533) | [桌面复核 MCP 草稿](../../test/automation-draft.test.cjs) | [#554](https://github.com/MonsterXia/scrcpy-plus/pull/554) | [`24a1bed1`](https://github.com/MonsterXia/scrcpy-plus/pull/554#issuecomment-8122386810) | [3,755 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52120741661/job/161164865446) |
| [#534](https://github.com/MonsterXia/scrcpy-plus/issues/534) | [另存 MCP 录制](../../test/automation-draft.test.cjs) | [#567](https://github.com/MonsterXia/scrcpy-plus/pull/567) | [`c89f7276`](https://github.com/MonsterXia/scrcpy-plus/pull/567#issuecomment-8122805865) | [3,760 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52123277751/job/161172957071) |
| [#536](https://github.com/MonsterXia/scrcpy-plus/issues/536) | [定位修复建议](../../test/automation-repair.test.cjs) | [#577](https://github.com/MonsterXia/scrcpy-plus/pull/577) | [`5446d08f`](https://github.com/MonsterXia/scrcpy-plus/pull/577#issuecomment-8151963933) | [4,029 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52304931910/job/161760916745) |
| [#537](https://github.com/MonsterXia/scrcpy-plus/issues/537) | [查看三端页面并复核差异](../../test/automation-checkpoint-review.test.cjs) | [#596](https://github.com/MonsterXia/scrcpy-plus/pull/596) | [`b7cad736`](https://github.com/MonsterXia/scrcpy-plus/pull/596#issuecomment-8152780716) | [4,157 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52309659952/job/161776891088) |
| [#538](https://github.com/MonsterXia/scrcpy-plus/issues/538) | [Android 进程性能趋势](../../test/android-performance.test.cjs) | [#547](https://github.com/MonsterXia/scrcpy-plus/pull/547) | [`8b0c2dbd`](https://github.com/MonsterXia/scrcpy-plus/pull/547#issuecomment-8121961134) | [3,724 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52115911241/job/161149500844) |
| [#539](https://github.com/MonsterXia/scrcpy-plus/issues/539) | [按 UID 统计网络增量](../../test/android-performance.test.cjs) | [#593](https://github.com/MonsterXia/scrcpy-plus/pull/593) | [`952edf8e`](https://github.com/MonsterXia/scrcpy-plus/pull/593#issuecomment-8152171284) | [4,060 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52306999595/job/161767919385) |
| [#542](https://github.com/MonsterXia/scrcpy-plus/issues/542) | [启动至页面可用耗时](../../test/android-launch.test.cjs) | [#559](https://github.com/MonsterXia/scrcpy-plus/pull/559) | [`59ee601a`](https://github.com/MonsterXia/scrcpy-plus/pull/559#issuecomment-8122834945) | [3,771 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52123984155/job/161175212680) |
| [#542](https://github.com/MonsterXia/scrcpy-plus/issues/542) | [隔离模拟器首次复测](../scrcpy-plus/android-launch.md) | [#586](https://github.com/MonsterXia/scrcpy-plus/pull/586) | [`7098f89a`](https://github.com/MonsterXia/scrcpy-plus/pull/586#issuecomment-8151772179) | [仅文档](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52304522127/job/161759381920) |
| [#542](https://github.com/MonsterXia/scrcpy-plus/issues/542) | [重试缺失的层级文件](../../test/android-launch.test.cjs) | [#589](https://github.com/MonsterXia/scrcpy-plus/pull/589) | [`c262fc86`](https://github.com/MonsterXia/scrcpy-plus/pull/589#issuecomment-8152118908) | [4,029 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52305819728/job/161764011216) |
| [#543](https://github.com/MonsterXia/scrcpy-plus/issues/543) | [慢帧与投屏帧率](../../test/android-frame-stats.test.cjs) | [#575](https://github.com/MonsterXia/scrcpy-plus/pull/575) | [`a99f5e5f`](https://github.com/MonsterXia/scrcpy-plus/pull/575#issuecomment-8151473185) | [3,899 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52301820315/job/161750535279) |
| [#544](https://github.com/MonsterXia/scrcpy-plus/issues/544) | [工作流步骤与性能对齐](../../test/automation-workflow-performance.test.cjs) | [#590](https://github.com/MonsterXia/scrcpy-plus/pull/590) | [`cfcc909f`](https://github.com/MonsterXia/scrcpy-plus/pull/590#issuecomment-8153155925) | [4,214 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52312156274/job/161785320298) |
| [#545](https://github.com/MonsterXia/scrcpy-plus/issues/545) | [应用版本性能摘要](../../test/performance-summary.test.cjs) | [#562](https://github.com/MonsterXia/scrcpy-plus/pull/562) | [`e4fdd65b`](https://github.com/MonsterXia/scrcpy-plus/pull/562#issuecomment-8122746863) | [3,740 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52119639383/job/161161862135) |
| [#546](https://github.com/MonsterXia/scrcpy-plus/issues/546) | [本机多设备实验室](../../test/android-lab.test.cjs) | [#569](https://github.com/MonsterXia/scrcpy-plus/pull/569) | [`37cefac5`](https://github.com/MonsterXia/scrcpy-plus/pull/569#issuecomment-8151771646) | [3,952 / 7](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52303562148/job/161756283473) |

## 桌面验收与鸿蒙概览

2026-12-27 复核 [#487](https://github.com/MonsterXia/scrcpy-plus/pull/487) 的[独立审查](https://github.com/MonsterXia/scrcpy-plus/pull/487#issuecomment-8119579349)和 [CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52103492931)。[配置隔离测试](../../test/desktop-probe-profile.test.cjs)覆盖临时路径、父进程环境和 Windows 变量名大小写。使用 Electron 45 运行配置初始化夹具时，三组外部测试目录均保持原样。

两个验收入口共用[概览会话](../../script/lib/harmony-overview-session.mjs)。[只读代理测试](../../test/harmony-discovery-proxy.test.cjs)区分发现与详情请求。[概览测试](../../test/harmony-overview-probe.test.cjs)检查当前设备、九个字段、错误提示、复制状态及重试。[空闲测试](../../test/harmony-overview-idle.test.cjs)通过回环服务和模拟连接检查轮询、在途读取、报告脱敏和关闭。

Windows x64 在 `test/` 下使用 `node --test --test-concurrency=1` 运行上述四个文件，以及 `harmony-target-probe`、`hdc-response-summary`、`hdc-response-trace`、`live-probe-lifecycle`、`overview-deadline`、`overview-lifecycle`、`overview-refresh`、`plus-overview`、`target-refresh-order` 的 `.test.cjs` 文件。共 172 项通过，无跳过。物理拔插及长期空闲另按[开发与验证指南](../../.agents/skills/scrcpy-plus-project/references/development.md#测试范围与验收)验收。

[#488](https://github.com/MonsterXia/scrcpy-plus/pull/488) 经[独立审查](https://github.com/MonsterXia/scrcpy-plus/pull/488#issuecomment-8119905998)和 [CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52105256536) 验证。使用 Electron 45 和本机模拟 HDC，五个阶段各注入错误和超时，十次均恢复。缺少品牌与型号时，默认四次检查均通过。自动和手动恢复两轮均观察到原设备从代次 1 经断开变为代次 2，旧代次被拒绝。每轮空闲 60 秒，记录到 59 次跟踪轮询、13 次后台参数读取，未发生概览读取或跟踪重启。该模拟未运行真实预热进程或其他平台的设备发现。

首次全量测试中，[模拟 Android 上传取消用例](../../test/plus-devices.test.cjs)超过 8 秒。单独三次及整套复测均通过。另在模拟环境将打开 `sync:` 推迟 100 毫秒，复现了上传前先触发 60 毫秒计时器、随后一直等待 `DONE` 的问题。现等收到 `DONE` 再触发测试超时，同时检查启动是否已提前结束。独立审查还复现了无关的超时被误判为通过，现要求收到的错误正是本次信号的中止原因。文件读取与 `sync:` 打开各推迟 120 毫秒时五个阶段均通过，故意提前结束或遗漏清理时断言均失败。实际设备的超时、取消和回收行为未改动。

## 桌面接口与本地包

2026-12-27 核对至主干 [`1139f148`](https://github.com/MonsterXia/scrcpy-plus/commit/1139f1482f52b8df916b238cd2c49928ae60e149)。第一列链接到对应的回归测试。审查记录标明各 PR 最后一次送审的提交，CI 链接指向该提交的合入前检查。

| 回归测试 | 行为与边界 | 合并、审查与验证 |
| --- | --- | --- |
| [设置保存](../../test/settings-persistence.test.cjs) | `JsonFileStore` 在文件替换成功后发布快照。写入失败保留原值，重启后仍可读取未知的旧字段。 | [#474](https://github.com/MonsterXia/scrcpy-plus/pull/474) · [独立审查](https://github.com/MonsterXia/scrcpy-plus/pull/474#issuecomment-8117466284) · [CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52090922628) |
| [设备日志与终端](../../test/debug-workspaces.test.cjs) | `openDeviceLogs` 保留 PID 与可选进程名。终端收到 `activateShell` 后开始输出，Android 先同步尺寸。 | [#475](https://github.com/MonsterXia/scrcpy-plus/pull/475) · [独立审查](https://github.com/MonsterXia/scrcpy-plus/pull/475#issuecomment-8117544250) · [CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52091259925) |
| [进程类型](../../test/fixtures/shared-ipc.ts) | `DeviceProcess` 与 `DesktopProcess` 分开建模。统一 `ProcessManager` 文件名和 `PanelLoading` 拼写。 | [#476](https://github.com/MonsterXia/scrcpy-plus/pull/476) · [独立审查](https://github.com/MonsterXia/scrcpy-plus/pull/476#issuecomment-8117410859) · [CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52090769203) |
| [应用操作](../../test/bundles.test.cjs) | `applicationListChanged` 表达清单变化。`usePackageDrop` 处理安装包拖入。派发前连接已失效时停止剩余文件。 | [#477](https://github.com/MonsterXia/scrcpy-plus/pull/477) · [独立审查](https://github.com/MonsterXia/scrcpy-plus/pull/477#issuecomment-8117666039) · [CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52092039857) |
| [文件恢复](../../test/device-files-ipc.test.cjs) | 恢复列表暂时读不到时，保留原记录和新增记录。传输 ID 重复时，确认一条记录不会删除另一条。 | [#478](https://github.com/MonsterXia/scrcpy-plus/pull/478) · [独立审查](https://github.com/MonsterXia/scrcpy-plus/pull/478#issuecomment-8117781600) · [CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52093027053) |
| [设备选择](../../test/target-refresh-order.test.cjs) | 跨平台发现和 HDC 原始列表有独立类型。区分概览、工具、鸿蒙偏好和投屏勾选，兼容旧偏好。 | [#479](https://github.com/MonsterXia/scrcpy-plus/pull/479) · [独立审查](https://github.com/MonsterXia/scrcpy-plus/pull/479#issuecomment-8117912283) · [CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52093815825) |
| [投屏窗口安装](../../test/plus-native-window.test.cjs) | 每批 APK 绑定原窗口的文档、投屏会话、ADB 连接和系统用户。任一目标失效都停止继续派发。 | [#480](https://github.com/MonsterXia/scrcpy-plus/pull/480) · [独立审查](https://github.com/MonsterXia/scrcpy-plus/pull/480#issuecomment-8118043227) · [CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52094528701) |
| [本地包命名](../../test/vendor.test.cjs) | HDC 客户端、工具库、16 个界面组件和共享控件使用项目包名。保留原始许可、来源哈希和旧版验收标识。 | [#481](https://github.com/MonsterXia/scrcpy-plus/pull/481) · [独立审查](https://github.com/MonsterXia/scrcpy-plus/pull/481#issuecomment-8118276276) · [CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52095599250) · [Windows 构建检查](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52095599239) |
| [表格行与焦点](../../test/ui-grid-candidate.test.cjs) | 表格管理行标签、显示格式和键盘焦点。内存按字节数排序，采样刷新不会把视口滚回旧焦点行。 | [#482](https://github.com/MonsterXia/scrcpy-plus/pull/482) · [独立审查](https://github.com/MonsterXia/scrcpy-plus/pull/482#issuecomment-8118529315) · [CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52096623340) |
| [样式和开发构建](../../test/desktop-vite.test.cjs) | 记录 Vite 合并的 [15 个组件样式入口](../../test/ui-styles-migration.test.cjs)。开发预构建只扫描清单中的组件，忽略迁移遗留的编译目录。 | [#483](https://github.com/MonsterXia/scrcpy-plus/pull/483) · [独立审查](https://github.com/MonsterXia/scrcpy-plus/pull/483#issuecomment-8118656062) · [CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52097996126) · [Windows 构建检查](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52097996116) |
| [维护与反馈地址](../../test/vendor.test.cjs) | 19 个私有包都指向本仓库中的具体目录。项目反馈入口与原始上游资料分开，保留作者和许可。 | [#484](https://github.com/MonsterXia/scrcpy-plus/pull/484) · [独立审查](https://github.com/MonsterXia/scrcpy-plus/pull/484#issuecomment-8118921410) · [CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52099306736) |
| [鸿蒙验收脚本](../../test/harmony-target-probe.test.cjs) | 分开核对 HDC 原始列表和桌面发现结果。重连须确认原设备和新连接代次。静止投屏脚本识别旧版接口和中英文按钮，双列表缺少连接代次时停止验收。 | [#485](https://github.com/MonsterXia/scrcpy-plus/pull/485) · [独立审查](https://github.com/MonsterXia/scrcpy-plus/pull/485#issuecomment-8119123934) · [CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52100599758) |

在 Windows x64 上，Electron 45 的 5 个表格视图均验证了中英文和深浅主题。`npm run check:plus-ui` 生成 40 张截图。`npm run check:desktop-notices` 检查了 Windows x64 和 macOS arm64 两份隔离的 ASAR 归档，分别核对 18 份上游来源与许可。这里的归档检查未覆盖 macOS 运行、安装或签名。

使用隔离配置、真实 Electron 和本机模拟 HDC，分别注入枚举错误与参数读取错误，恢复后重新核对选择。提供型号和缺少型号的两组模拟重连都观察到连接代次从 1 经断开变为 2。四次脚本与应用均正常退出，临时配置已清理。静止投屏脚本的旧版接口和中英文重试按钮只做了模拟验证。真机前提和命令见[开发与验证指南](../../.agents/skills/scrcpy-plus-project/references/development.md)。

## 桌面功能工单

2026-12-27 核对了 [#395](https://github.com/MonsterXia/scrcpy-plus/issues/395) 至 [#430](https://github.com/MonsterXia/scrcpy-plus/issues/430) 共 36 张工单。下表的 34 张已关闭，链接指向对应的 31 个合并请求，其中一个补充了界面回归。各 PR 记录了最终提交、独立审查以及该提交通过的 CI。验收方式和未测平台以各 PR 为准。

| 功能 | 工单 | 实现、审查与验证 |
| --- | --- | --- |
| 连接与多机管理 | [#395](https://github.com/MonsterXia/scrcpy-plus/issues/395)、[#407](https://github.com/MonsterXia/scrcpy-plus/issues/407)、[#408](https://github.com/MonsterXia/scrcpy-plus/issues/408)、[#409](https://github.com/MonsterXia/scrcpy-plus/issues/409)、[#419](https://github.com/MonsterXia/scrcpy-plus/issues/419)、[#420](https://github.com/MonsterXia/scrcpy-plus/issues/420)、[#421](https://github.com/MonsterXia/scrcpy-plus/issues/421) | [数量与授权](https://github.com/MonsterXia/scrcpy-plus/pull/431)、[三端连接诊断](https://github.com/MonsterXia/scrcpy-plus/pull/440)、[别名与收藏](https://github.com/MonsterXia/scrcpy-plus/pull/450)、[设备组合与布局](https://github.com/MonsterXia/scrcpy-plus/pull/455)、[应用收藏](https://github.com/MonsterXia/scrcpy-plus/pull/445) |
| 三端界面对比 | [#404](https://github.com/MonsterXia/scrcpy-plus/issues/404)、[#405](https://github.com/MonsterXia/scrcpy-plus/issues/405)、[#415](https://github.com/MonsterXia/scrcpy-plus/issues/415)、[#416](https://github.com/MonsterXia/scrcpy-plus/issues/416) | [页面并排](https://github.com/MonsterXia/scrcpy-plus/pull/434)、[联动缩放、透明叠加与拼图](https://github.com/MonsterXia/scrcpy-plus/pull/443)、[同一脚本检查点的截图](https://github.com/MonsterXia/scrcpy-plus/pull/449) |
| 一键 Bug 采集 | [#401](https://github.com/MonsterXia/scrcpy-plus/issues/401)、[#402](https://github.com/MonsterXia/scrcpy-plus/issues/402)、[#403](https://github.com/MonsterXia/scrcpy-plus/issues/403)、[#414](https://github.com/MonsterXia/scrcpy-plus/issues/414)、[#422](https://github.com/MonsterXia/scrcpy-plus/issues/422) | [本地预览与保存](https://github.com/MonsterXia/scrcpy-plus/pull/441)、[按条件保存日志](https://github.com/MonsterXia/scrcpy-plus/pull/432)、[筛选日志和确认操作附件](https://github.com/MonsterXia/scrcpy-plus/pull/452)、[标注与遮挡副本](https://github.com/MonsterXia/scrcpy-plus/pull/458) |
| 工作流与报告 | [#396](https://github.com/MonsterXia/scrcpy-plus/issues/396)、[#397](https://github.com/MonsterXia/scrcpy-plus/issues/397)、[#400](https://github.com/MonsterXia/scrcpy-plus/issues/400)、[#411](https://github.com/MonsterXia/scrcpy-plus/issues/411)、[#412](https://github.com/MonsterXia/scrcpy-plus/issues/412)、[#413](https://github.com/MonsterXia/scrcpy-plus/issues/413)、[#424](https://github.com/MonsterXia/scrcpy-plus/issues/424) | [只读示例](https://github.com/MonsterXia/scrcpy-plus/pull/456)、[动作与断言结果](https://github.com/MonsterXia/scrcpy-plus/pull/433)、[编辑点击目标](https://github.com/MonsterXia/scrcpy-plus/pull/435)、[失败截图](https://github.com/MonsterXia/scrcpy-plus/pull/438)、[选择失败设备重跑](https://github.com/MonsterXia/scrcpy-plus/pull/444)、[离线报告](https://github.com/MonsterXia/scrcpy-plus/pull/447)、[JUnit XML](https://github.com/MonsterXia/scrcpy-plus/pull/436) |
| 录制与同步点击 | [#398](https://github.com/MonsterXia/scrcpy-plus/issues/398)、[#399](https://github.com/MonsterXia/scrcpy-plus/issues/399)、[#410](https://github.com/MonsterXia/scrcpy-plus/issues/410)、[#417](https://github.com/MonsterXia/scrcpy-plus/issues/417)、[#418](https://github.com/MonsterXia/scrcpy-plus/issues/418) | [桌面录制推荐](https://github.com/MonsterXia/scrcpy-plus/pull/446)、[MCP 编号目标](https://github.com/MonsterXia/scrcpy-plus/pull/439)、[Android 资源 ID](https://github.com/MonsterXia/scrcpy-plus/pull/451)、[同步坐标](https://github.com/MonsterXia/scrcpy-plus/pull/457)、[唯一控件](https://github.com/MonsterXia/scrcpy-plus/pull/461) |
| Android 多媒体与性能 | [#425](https://github.com/MonsterXia/scrcpy-plus/issues/425)、[#427](https://github.com/MonsterXia/scrcpy-plus/issues/427)、[#428](https://github.com/MonsterXia/scrcpy-plus/issues/428)、[#429](https://github.com/MonsterXia/scrcpy-plus/issues/429)、[#430](https://github.com/MonsterXia/scrcpy-plus/issues/430) | [画质](https://github.com/MonsterXia/scrcpy-plus/pull/437)、[无声录屏](https://github.com/MonsterXia/scrcpy-plus/pull/442)、[电脑播放设备声音](https://github.com/MonsterXia/scrcpy-plus/pull/448)、[有声录屏](https://github.com/MonsterXia/scrcpy-plus/pull/453)、[进程与绘制帧率](https://github.com/MonsterXia/scrcpy-plus/pull/459) |
| 文件传输 | [#423](https://github.com/MonsterXia/scrcpy-plus/issues/423) | [多选和拖放](https://github.com/MonsterXia/scrcpy-plus/pull/454)、[同名设备与跨设备选择回归](https://github.com/MonsterXia/scrcpy-plus/pull/460) |

[Windows 安装版三端 USB 回归 #406](https://github.com/MonsterXia/scrcpy-plus/issues/406) 与 [Android 无线 ADB 投屏 #426](https://github.com/MonsterXia/scrcpy-plus/issues/426) 仍开放。所需设备和未测项目见[维护记录](../../RUNBOOK.md#设备目标投屏与自动化2026-12-27)。

## 设备与自动化重构

[术语表](../../GLOSSARY.md)区分了设备身份、连接代次和本次操作目标。下表第一列链接到回归测试。每项修改分别列出合并请求、独立审查和合入后的主干 CI。

| 项目 | 验收结果 | 合入记录 |
| --- | --- | --- |
| [操作目标](../../test/automation-workflow-retry.test.cjs) | 模拟两台 Android 设备使用相同标识和用户、历史标识冲突，以及操作排队时断连。写入前中止旧操作，正常释放 ADB 租约后仍可重跑。 | [#466](https://github.com/MonsterXia/scrcpy-plus/pull/466) · [审查](https://github.com/MonsterXia/scrcpy-plus/pull/466#issuecomment-8115106039) · [主干 CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52076721066) |
| [投屏会话](../../test/plus-native-window.test.cjs) | 模拟最后一位使用者退出后关闭失败。刷新不会另开后端，原会话可重试清理，应用仍可退出。 | [#464](https://github.com/MonsterXia/scrcpy-plus/pull/464) · [审查](https://github.com/MonsterXia/scrcpy-plus/pull/464#issuecomment-8114834793) · [主干 CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52075076228) |
| [已显示画面](../../test/plus-devices.test.cjs) | 新配置生效后，即使尺寸不变，也不能在旧画面上开始新手势。原手势可正常结束，绘制新帧后恢复输入。另测了 H.264 分辨率切换和触点排队时的录制终点。 | [#469](https://github.com/MonsterXia/scrcpy-plus/pull/469) · [审查](https://github.com/MonsterXia/scrcpy-plus/pull/469#issuecomment-8115749484) · [主干 CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52080697828) |
| [点击落点](../../test/automation-phone.test.cjs) | 将 480 × 800 的布局缩放到 240 × 400。按文字回放时，桌面、CLI 和 MCP 都拒绝了落点越界的窄按钮，宽按钮各命中一次。MCP 按资源 ID 定位同一窄按钮时也没有发送输入。 | [#463](https://github.com/MonsterXia/scrcpy-plus/pull/463) · [审查](https://github.com/MonsterXia/scrcpy-plus/pull/463#issuecomment-8114275154) · [主干 CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52071595166) |
| [工作流运行](../../test/automation-workflow-run.test.cjs) | 比较桌面、CLI 和 MCP 在并行、超时、取消及清理失败时的结果。仅释放脚本自己的租约，保留已有交互投屏。 | [#468](https://github.com/MonsterXia/scrcpy-plus/pull/468) · [审查](https://github.com/MonsterXia/scrcpy-plus/pull/468#issuecomment-8115395942) · [主干 CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52078522796) |
| [iOS 构建](../../test/ios-build-cache.test.cjs) | 在默认目录留下旧文件，改用自定义 Cargo 输出目录。只接收本次构建中来源、目标和类型均匹配的唯一产物。 | [#462](https://github.com/MonsterXia/scrcpy-plus/pull/462) · [审查](https://github.com/MonsterXia/scrcpy-plus/pull/462#issuecomment-8114182346) · [主干 CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52071066388) |
| [独立包交付](../../test/release-workflows.test.cjs) | 离线安装、许可检查和交付使用同一份压缩包。等长替换文件或仅修改压缩头，均在上传前被拒绝。 | [#465](https://github.com/MonsterXia/scrcpy-plus/pull/465) · [审查](https://github.com/MonsterXia/scrcpy-plus/pull/465#issuecomment-8114525586) · [主干 CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52073156989) |

### 回归中发现的问题

- [模拟投屏的故障截图 #467](https://github.com/MonsterXia/scrcpy-plus/pull/467)（[审查](https://github.com/MonsterXia/scrcpy-plus/pull/467#issuecomment-8115301950)、[主干 CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52077936871)）。原来保存隐藏窗口的故障卡片时会超时。调整后，英文浅色、中文深色各连续两轮生成同样的截图，鼠标和键盘重试仍有效。
- [自动化服务的超限响应 #470](https://github.com/MonsterXia/scrcpy-plus/pull/470)（[审查](https://github.com/MonsterXia/scrcpy-plus/pull/470#issuecomment-8115832884)、[主干 CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52081220059)）。Windows 客户端上传未完时，服务端提前关闭连接，偶发丢失错误。现在超过 1 MiB 即返回结构化 400，按原有 10 秒期限处理剩余数据。定长、分块、断连和恰好达到上限的情况均已验证。
- [批量传输的连接代次 #471](https://github.com/MonsterXia/scrcpy-plus/pull/471)（[审查](https://github.com/MonsterXia/scrcpy-plus/pull/471#issuecomment-8116186249)、[主干 CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52083421352)）。Android 模拟设备发现、工具选择和列表读取分别使用 7、9、11。上传和下载都使用列表返回的 11，鸿蒙保留 7。两轮共 16 张截图按场景逐一比对。主干的 lint 作业因并发取消，单独重跑后通过。
- [桌面验收的重启证据 #472](https://github.com/MonsterXia/scrcpy-plus/pull/472)（[审查](https://github.com/MonsterXia/scrcpy-plus/pull/472#issuecomment-8116195479)、[主干 CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52083479439)）。两个重启场景曾覆盖首次截图与无障碍快照。现在写入前检查重名，保留两次启动的证据。另用内置只读示例检查失败截图、脱敏预览，以及只为失败设备重新申请和释放会话。

### Windows 集成复测

在 [`e969f4d0`](https://github.com/MonsterXia/scrcpy-plus/commit/e969f4d0bacb0b4819a302169a8025f9257838f9) 使用 Windows x64、Node 24.22.1 和 Electron 45.0.0。产品代码与 [`e30ca456`](https://github.com/MonsterXia/scrcpy-plus/commit/e30ca4560ecfb48ae73126ad643b35211312b2e4) 相同，后两次合入仅改验收脚本与说明。以下结果来自本机复测，CI 中跳过的作业不计入实测。

- `npm run check:types`、`npm run lint`（含国际化）和 `npm test` 通过。Node 测试 3,611 项通过、20 项跳过、0 项失败。Licia 两种模式各 606 项通过、4 项待执行。
- 按[桌面验证指南](../../.agents/skills/verify-scrcpy-plus/SKILL.md)构建主进程、预加载和渲染进程，运行 `npm run verify:desktop`。九个场景的 12 个实例均正常退出。核对构建与脚本摘要、进程号、临时目录清理和 129 对截图与无障碍快照。[双语界面](../../script/check-plus-ui.mjs)、[文件队列](../../script/check-file-batch.mjs)均通过。

以下补充检查使用 `e30ca456`。

- 设置 `LICIA_TEST_CHROME` 后用 Chrome 158 复跑浏览器与 DOM 测试，25 项通过，包含默认跳过的两个用例。[窗口恢复](../../script/check-desktop-windows.mjs)和[内嵌 CLI 与 MCP](../../script/check-automation-electron.mjs)也通过。
- [鸿蒙模拟投屏](../../script/check-harmony-mirror.mjs)导出两份离线问题报告，核对预览与导出内容。第一份包含遮挡后的截图、设备信息、筛选日志及已确认的操作。第二份已移除截图，标明日志不可用和未录制操作。另用合成 H.264 核对 Android 三轮绘制回执与画面上报顺序。用[模拟 iPhone](../../script/check-ios-ui.mjs)及[仅封装渲染页面的测试 ASAR](../../script/check-windows-ios-renderer.cjs)核对 PNG、H.264、回退、旋转和滑动。
- 执行 `npm run build:cli` 后分别用 `npm run check:automation-package` 和 `npm run check:automation-package -- --keep-archive` 离线安装验证，MCP 均列出 44 个工具。用[许可检查脚本](../../script/check-cli-notices.mjs)核对保留包的 7 个文件和摘要，未发现缺项或过期项。未上传软件包。

## 鸿蒙投屏恢复

构建预加载和渲染进程后运行 [`node script/check-harmony-mirror.mjs`](../../script/check-harmony-mirror.mjs)。模拟设备读取失败和首帧超时，核对 280 × 500 窗口内的中英文、深浅主题、鼠标和键盘重试及重试后的 JPEG 绘制。可将 `MIRROR_TEST_EVIDENCE` 指向本地报告目录，仅保存两张模拟失败卡片。

2026-12-18，[快速恢复 PR #389](https://github.com/MonsterXia/scrcpy-plus/pull/389) 合入 `84b8a82d` 后，使用[控制握手和换代](../../test/echo-uitest-bootstrap.test.cjs)、[设备端命令复核](../../test/control-recovery.test.cjs)、[退役采集](../../test/echo-uitest-native-retirement.test.cjs)与[预览和重试](../../test/capture-sessions.test.cjs)验证。开启 `SCRCPY_PLUS_CAPTURE_TRACE=1` 可观察 `resume.cleanup-pending`、`resume.cleanup-confirmed`、`resume.control-retry` 和 `resume.control-restarted`。须同时检查原窗口、新连接代次、新帧和退出结果，单独的重载或清理事件无法证明恢复。参见[控制和采集验证记录](../../RUNBOOK.md#鸿蒙-uitest-与旧采集清理2026-12-18)。

2026-12-18，在 [`8202033c`](https://github.com/MonsterXia/scrcpy-plus/commit/8202033c753a15e91f6d7709af0fc3a2759bbb62) 上复核普通窗口的恢复时序。[有序 HDC 跟踪](../../test/targets.test.cjs)区分轮询与手动刷新。[设备发现](../../test/plus-devices.test.cjs)覆盖共享读取、冲突期间迟到的参数、慢平台和再次换代。[窗口生命周期](../../test/screencast-window-lifecycle.test.cjs)核对第二次就绪立即恢复及旧租约失效。真机使用 `SCRCPY_PLUS_CAPTURE_TRACE=1` 的 `resume.waiting`、`resume.candidate`、`resume.reload` 和 `resume.running` 记录时间，并核对窗口、连接及已绘制帧数。详见[快速恢复记录](../../RUNBOOK.md#鸿蒙-usb-快速恢复2026-12-18)。[1.0.5 公开版本](release-1.0.5.md#普通窗口自动恢复与停止)从 USB 接回计时，两次验证的计时起点不同。

2026-12-18，以 [1.0.5 真机记录](release-1.0.5.md#鸿蒙-usb-模式切换)和 [#383](https://github.com/MonsterXia/scrcpy-plus/pull/383) 合并后的主干 `803908be` 为基线。[发现和等待](../../test/plus-devices.test.cjs)、[窗口和会话](../../test/screencast-window-lifecycle.test.cjs)、[控制通道归属](../../test/echo-uitest-bootstrap.test.cjs)、[自动化关闭时限](../../test/automation-sessions.test.cjs)、[拔插脚本](../../test/device-regression.test.cjs)和[日志管道](../../test/shared-log-window.test.cjs)均有离线测试。验证范围和后续真机项目见[维护记录](../../RUNBOOK.md#鸿蒙-usb-重连和停止投屏2026-12-18源码验证)。

## 正式构建来源

2026-12-18，[验收文档 #387](https://github.com/MonsterXia/scrcpy-plus/pull/387) 合入后，将 [v1.0.5](https://github.com/MonsterXia/scrcpy-plus/releases/tag/v1.0.5) 发布为最新稳定版。以[公开附件和标签](release-1.0.5.md#正式发布与线上复核)、[线上更新验收](https://github.com/MonsterXia/scrcpy-plus/actions/runs/50236119252)为准。安装器来自 `eed06e2d`，发布后验收脚本来自 `bd031a15`。

2026-12-18，[主干重新验收](release-1.0.5.md#主干重新验收)固定在 [`eed06e2d`](https://github.com/MonsterXia/scrcpy-plus/commit/eed06e2d473c0bb18cb47a994081af766b90887e)。[正式构建](https://github.com/MonsterXia/scrcpy-plus/actions/runs/50227384193)与[附加 CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/50227724771)分开记录。[原位升级](https://github.com/MonsterXia/scrcpy-plus/actions/runs/50230208111)以[公开 dev.7 的构建](https://github.com/MonsterXia/scrcpy-plus/actions/runs/48711298352)为起点。普通桌面被动恢复和[真机脚本](../../test/device-regression/README.md)显式重投分别验收，原始本地证据保留在已忽略的 `.device-regression/`。

2026-12-18，[1.0.5 正式包验收](release-1.0.5.md)从 [#381](https://github.com/MonsterXia/scrcpy-plus/pull/381) 的合并提交 [`7c354bc6`](https://github.com/MonsterXia/scrcpy-plus/commit/7c354bc6cb1f3edd5e7d280135c976b527f12a36) 开始。保留[签名构建](https://github.com/MonsterXia/scrcpy-plus/actions/runs/50195517284)与[双平台补充 CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/50196700072)的来源。历史升级基线取自[公开 dev.7](../releases/prereleases.md)。

## 发行验收脚本

2026-12-18，基于 `7c354bc6`。[主干附加检查](https://github.com/MonsterXia/scrcpy-plus/actions/runs/50196700072)的 macOS 重链接两次未生成新绑定。[主干安装验收](https://github.com/MonsterXia/scrcpy-plus/actions/runs/50198769511)的 Windows 作业记录了 NSIS 退出码 1 和残留 HDC，随后超时。使用 [dev.7 验收分支](https://github.com/MonsterXia/scrcpy-plus/actions/runs/50201678117)的清理顺序复测，相同的两份发行构建均通过。该结果只涵盖临时验证环境，Windows 旧版占用文件时仍需按[升级说明](../releases/prereleases.md)先结束相关调试会话。

[#382](https://github.com/MonsterXia/scrcpy-plus/pull/382) 与 [#383](https://github.com/MonsterXia/scrcpy-plus/pull/383) 已依次合入 `a6e1870f` 和 `803908be`。详见[脚本和产品的验证边界](release-1.0.5.md#多机布局)。

## 历史记录

2026-12-17，基于 [`59eb7731`](https://github.com/MonsterXia/scrcpy-plus/commit/59eb7731b9ce9ca3663b82596d17dac3a1209a90) 准备 [1.0.5 桌面候选版](../releases/1.0.5.md)。依据[授权范围](../../NOTICE.md)、[外部贡献](external-contributions.md)、[图像核对](image-provenance.md)和 [Echo 原许可](https://github.com/liriliri/echo/blob/2b1439ff9c97f7ae5e51b26fadac2ff7bfd7512b/LICENSE)，在[暂存](../../script/lib/desktop-distribution.mjs)、[声明](../../script/lib/vendor-notices.mjs)和[安装检查](../../script/smoke-app.mjs)分别核对项目许可与上游条款。[本地结果和双平台复验入口](mit-runbook.md#105-候选核对)区分临时包与正式成品。

2026-12-17，基于 `310a34b5` 复测 [Android 和鸿蒙投屏保持亮屏](device-regression-2026-12-17.md#android-与鸿蒙投屏保持亮屏)。Android 使用随包 [scrcpy 的清理进程](../../vendor/scrcpy-server/server/src/main/java/com/genymobile/scrcpy/CleanUp.java)。鸿蒙参考 [华为 power-shell 命令说明](https://developer.huawei.com/consumer/cn/doc/harmonyos-guides-V13/power-shell-V13/)和 [OpenHarmony 的运行时计时与恢复逻辑](https://github.com/openharmony/powermgr_power_manager/blob/master/services/native/src/power_state_machine.cpp)，量产机以实际回执和亮屏观察为准。

2026-12-18，基于 [`7c354bc6`](https://github.com/MonsterXia/scrcpy-plus/commit/7c354bc6cb1f3edd5e7d280135c976b527f12a36) 的[正式构建](https://github.com/MonsterXia/scrcpy-plus/actions/runs/50195517284)复现[鸿蒙并排窗口的取整](device-regression-2026-12-17.md#鸿蒙并排窗口的取整)。观察时仅给测试驱动增加窗口几何记录，修复后用原始驱动复验。

2026-12-17，在 `44918898` 上整理[三端测试应用](../../test/device-apps/)、[真机脚本与配置说明](../../test/device-regression/README.md)和[隔离桌面验证](../../.agents/skills/verify-scrcpy-plus/SKILL.md)。使用暂存区导出的独立副本和本机 SDK 复验。见[复用验证与范围](device-regression-2026-12-17.md#跨机器复用验证)，旧版测试样本的历史记录仅供追溯。

2026-12-17，基于 `9f358cc4` 和工作区改动，在 macOS arm64 临时签名包上复测三台 USB 测试设备。见[逐项结果、自动化入口及待定位的 Broadcast 中断](device-regression-2026-12-17.md)。保留转屏、投屏重开及发行验收的适用范围。

2026-12-15，在 `3689c570` 上用[项目母版](../../script/lib/app-icon-design.mjs)生成 iOS 图标，按 [WDA 清单](../../vendor/ios-wda/manifest.json)替换显示名、图标和两条广播提示。Xcode 27.2 的两次未签名构建、桌面随包检查及后续验收见[名称与图标复验](wda-distribution-provenance.md#scrcpy-plus-名称与图标)。

2026-12-15，依据项目方对当前 `XCTRunner` 的确认，登记[适用范围和组件摘要](wda-apple-materials.md#xctrunner-项目方确认)。摘要取自 [#374 最终 WDA 作业](https://github.com/MonsterXia/scrcpy-plus/actions/runs/49200885123/job/151358104474)。

2026-12-15，`git pull --ff-only origin master` 确认主干仍为 `3689c570`。[MIT 复验](mit-runbook.md#主干复验)核对 [GitHub 许可](https://api.github.com/repos/MonsterXia/scrcpy-plus/license)、[发行记录](https://github.com/MonsterXia/scrcpy-plus/releases)、[#374 最终提交的 WDA 与双平台安装检查](https://github.com/MonsterXia/scrcpy-plus/actions/runs/49200885123)及[合入后 CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/49203431091)。

2026-12-14，根据[新旧 IPA 的最低系统版本](wda-apple-materials.md#xcode-272-构建复验)、[桌面端按制品版本重新签装的条件](../../src/main/lib/ios-provisioning/manager.ts)、[Runner 的 USB 启动路径](../../native/ios-device/usb_rsd.py)和 [CoreDeviceProxy 的版本限制](https://github.com/doronz88/pymobiledevice3/blob/master/docs/guides/ios17-tunnels.md)，同步[兼容性与升级说明](../scrcpy-plus/ios-usb-wda.md#系统要求与升级)、中英文 README、构建指南和自动化命令参考。

2026-12-14，按升级 CI 的要求，将[共享 WDA 作业](../../.github/workflows/ios-wda-artifact.yml)切换至 GitHub [xcode-27 镜像](https://github.com/actions/runner-images/blob/main/images/macos/xcode-27-arm64-Readme.md)的 Xcode 27.2。与 [#371 的 IPA](https://github.com/MonsterXia/scrcpy-plus/actions/runs/49118935998)对照的本地结果及尚待验证的范围见[构建复验](wda-apple-materials.md#xcode-272-构建复验)。

2026-12-14，拉取 `master` 至 `fbc1de49` 后[复核 MIT 进度](mit-runbook.md#主干复验)。核对 GitHub 许可识别、仓内许可与桌面构建输入，区分 [#371 的安装证据](https://github.com/MonsterXia/scrcpy-plus/actions/runs/49118935998)和 [#372 合入后的主干检查](https://github.com/MonsterXia/scrcpy-plus/actions/runs/49132423139)。待核 [WDA 分发依据](wda-distribution-provenance.md)和[同提交发行物](mit-runbook.md#mit-发行收口)。

2026-12-13，`40f57e8c` 加本地改动。按 [SDK Manager 与 OpenHarmony 7.0 源码](hdc-distribution-provenance.md#api-26-原件与源码对照)、[华为云生产 wheel](hypium-provenance.md#生产-wheel-与交付资源复验)、[HOScrcpy SDK 及源码对照](hoscrcpy-provenance.md#启动代码与-protobuf-接口)复查三份 HDC、ARM64 代理和六库。[项目方确认](harmony-native-audit.md#项目方确认)单列交付范围，[交付复验](harmony-native-audit.md#本轮交付复验)区分本地证据和 #371 的历史安装记录。

2026-12-13，[源码主许可 PR #369](https://github.com/MonsterXia/scrcpy-plus/pull/369) 在[独立复审](https://github.com/MonsterXia/scrcpy-plus/pull/369#pullrequestreview-6319771681)和 [CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/49110711896) 通过后合入 [`aa9a812d`](https://github.com/MonsterXia/scrcpy-plus/commit/aa9a812d923f109c5e4c3b2aed3bf63bb83222e8)。审查提交与合入提交的 Git 树相同。GitHub 仓库和许可文件接口均识别为 MIT，核对过程见[公开源码验收](mit-runbook.md#源码与声明复验)。[源码范围与第三方索引](../../NOTICE.md)和[桌面发行验收](mit-runbook.md#里程碑二-桌面产品)分别维护。

2026-12-13，源码候选基于 `f872aef9`。[根许可](../../LICENSE)采用仓内的 [MIT 正文](../../LICENSES/MIT.txt)，[公开索引](../../NOTICE.md)保留原有授权边界和独立署名。中英文 README 同步区分源码、第三方材料与桌面组合应用。切换前 [GitHub 仓库元数据](https://api.github.com/repos/MonsterXia/scrcpy-plus)返回 `Other` / `NOASSERTION`。进度见[源码验收](mit-runbook.md#里程碑一-公开源码)。

2026-12-13，基线 `f872aef9`。维护方确认[品牌母版与自有图像的授权范围](image-provenance.md)并决定移除另 131 张截图。按[逐文件清单](evidence/image-inventory.tsv)对照清理前的 Git 树，核对保留的图片、JSON、测试日志及历史链接。另复核 [Echo 历史片段](echo-migration.md#公开源码候选复查)及[共享快照、生产构建和两平台隔离声明](mit-runbook.md#源码与声明复验)。下一步统一源码公开声明，复验拟提交的 Git 树。

2026-12-13，基线 `f872aef9`。复核 [mz 及 async-limiter](evidence/mz-async-limiter.md)、[VS Code 相关署名](evidence/vscode-derivatives.md)和 [dd-plist 初次移植](desktop-notices.md#二进制属性列表解析器)。[仓内源码复核](evidence/vendor-sources.md)覆盖 Licia 历史来源、Tango、签名器 fork、Android 与安装器材料。[三份补丁](evidence/source-patches.md)已在临时副本双向验证。见[离线核对脚本](evidence/check-vendor-sources.mjs)及[双目标声明读回](desktop-notices.md#补充声明复验)。正式安装和真机分开验收。

2026-12-13，以 `f872aef9` 为基线，对照两个 fork 的固定修订、[Apple Security](https://github.com/apple-oss-distributions/Security/tree/db15acbe6a7f257a859ad9a3bb86097bfe0679d9/OSX/shared_regressions/si-20-sectrust-policies-data) 和 [SwiftPM 签名源码](https://github.com/swiftlang/swift-package-manager/blob/e9609fef9f394d0cf0dfa1093f783ce4690bd04e/Sources/PackageSigning/embedded_resources.swift)，核验 [Apple Root CA 和 WWDR G3 的四份副本](ios-signing-migration.md#apple-公共证书)。已复验[独立声明](../../native/ios-sign/forks/APPLE-CERTIFICATES.txt)、构建缓存和模拟重链接附件。维护方同日确认已另行核实两张证书的再分发授权覆盖公开源码、签名器重链接附件和桌面成品。本次未查阅授权原件，仓内仅记录确认范围。

2026-12-13，以 `f872aef9` 为基线，从 [OpenHarmony 固定修订](https://github.com/openharmony/third_party_libusb/tree/db68b08abad0202c528766dc9eb9b8881d74e221)重取 libusb 源码及配置，复算[两版 Windows 补丁摘要](hdc-distribution-provenance.md#libusb-重建输入)。[仓内文件核对](harmony-native-audit.md#仓内文件核对)记录三库摘要、[LGPL 2.1](https://opensource.org/license/lgpl-2-1) 材料、鸿蒙声明及测试范围。正式产品验收仍见 [MIT 手册](mit-runbook.md#里程碑二-桌面产品)。

2026-12-13，对照 [`bcadc50f` 导入目录](https://github.com/MonsterXia/scrcpy-plus/tree/bcadc50ff79a41721f9bde7e54325f356e81c5aa/docs/scrcpy-plus/evidence)与 [`f872aef9` 主干](https://github.com/MonsterXia/scrcpy-plus/commit/f872aef9978f3f7086d2eefa9dbec2b15465a5dc)，按路径和 Git 对象移除 82 张旧版界面截图。[清理范围与复验](external-contributions.md#旧版界面截图)记录保留的证据及历史截图的查阅方式。

2026-12-13，[主干 `5756b8b7`](https://github.com/MonsterXia/scrcpy-plus/commit/5756b8b7a8ecfd0b4e1931d77f973f6259ea11a0) 的 [MIT 进度](mit-runbook.md#当前进度)汇总 [#362 至 #367 的独立审查、合入提交及主干 CI](mit-runbook.md#交接记录)。本轮核对[根许可](../../LICENSE)和 [GitHub 仓库元数据](https://api.github.com/repos/MonsterXia/scrcpy-plus)，按 Git 路径与 blob 复查[外部贡献及截图](external-contributions.md#分开处理的来源)，重跑[共享源码与鸿蒙资源检查](mit-runbook.md#源码与声明复验)和[双目标隔离 ASAR](desktop-notices.md#主干集成复验)。正式安装、签名和真机仍待验收。

2026-12-13，任务 A [#360](https://github.com/MonsterXia/scrcpy-plus/issues/360) 以 `10fcf956` 为基线。[共享源码复核](electron-share-review.md)记录本地候选 `66663608` 的[上游固定修订](https://github.com/liriliri/electron-share/tree/f9898acb070bbadb7d9b9ea2b72ec2e40c26e943)、[62 项处置](evidence/electron-share.tsv)、[跨文件复验](evidence/check-electron-share.py)、[调用样例](../../test/fixtures/shared-ipc.ts)与[双语窗口复验](evidence/check-shared-windows.cjs)。保留 Echo / surunzi 署名，未取得 electron-share 快照的单独 MIT 授权。

2026-12-13，按 [OpenHarmony SDK Manager](https://repo.harmonyos.com/sdkmanager/v5/ohos/getSdkList) 的 API 26 正式通道固定[三平台 Toolchains 26.0.0.38](../../vendor/harmony-host/sdk.json)。[取件与验证](hdc-distribution-provenance.md#官方预编译-hdc)记录预编译 HDC 3.2.0f、两种 libusb 及安装验收范围。[离线脚本](evidence/check-hdc-sdk.py)核对归档及对应的 [SDK 声明](../../vendor/harmony-host/sdk-notices.txt)。

2026-12-13，维护方明确以 MIT 作为 Scrcpy Plus 主许可，保留合规第三方组件及其原有条款。[迁移手册](mit-runbook.md#待处理的许可事项)分开记录公开源码和桌面产品的验收范围。对照 [`3d0720b` 导入快照](echo-migration.md#两个外部-gitlink-的来源核对)和[主干 `94cc7ae0`](https://github.com/MonsterXia/scrcpy-plus/commit/94cc7ae0da1fc5a1ece146b1acc3764e6ccf4c2d)，复核[闲置控件](shared-toolbar-icon-migration.md)、[编译期类型](shared-preload-migration.md)、[外部贡献及截图](external-contributions.md#分开处理的来源)及[签名器证书](ios-signing-migration.md)。#87、#109 的原创部分已获维护方确认，根许可及桌面署名更新见 [#362](https://github.com/MonsterXia/scrcpy-plus/pull/362)。

同日，按[构建入口](../../script/build.mjs)在内存中组合[桌面声明](../../script/lib/vendor-notices.mjs)与[鸿蒙声明](../../script/lib/harmony-native-notices.mjs)，逐项对照[锁定依赖](../../package-lock.json)的许可原件。修复前的三项缺失及验证边界见[复验记录](mit-runbook.md#源码与声明复验)。另见 [MIT 正文](../../LICENSES/MIT.txt)、[AGPL 第 5 条](https://opensource.org/license/agpl-3.0)、[Apache-2.0 第 4 条](https://www.apache.org/licenses/LICENSE-2.0)、[LGPL-2.1 第 6 条](https://opensource.org/license/lgpl-2-1)及 [GitHub 许可识别说明](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/licensing-a-repository)。各组件适用范围仍按来源和实际交付内容核对。

2026-12-13，任务 B 按 [#361](https://github.com/MonsterXia/scrcpy-plus/issues/361) 在 `10fcf956` 复现并补齐三项声明。[桌面核查记录](desktop-notices.md)索引[更新器惰性缓存替换](desktop-notices.md#更新器的惰性缓存)、[Tango 求逆实现](desktop-notices.md#tango-的模逆元)、实际 Vite 输出、外置包、[原文摘要](../../vendor/desktop-notices/reviewed.json)、补充来源和双目标隔离 ASAR。尚待同提交双平台实际安装复验。

2026-12-13，任务 D，`3833513d`、`f1e4195b`。现用 ARM64 Hypium 1.1.3 与六库共用[华为云 xdevice-devicetest 26.0.0.500 wheel](https://mirrors.huaweicloud.com/repository/pypi/xdevice-devicetest/26.0.0.500/xdevice_devicetest-26.0.0.500-py3-none-any.whl)。[离线程序](evidence/check-harmony-device-sources.py)按 RECORD 和成员清单核验代理与许可，另验 dev.5 旧 ZIP。对照[华为安装指南](https://developer.huawei.com/consumer/cn/doc/HarmonyOS-Guides/hypium-python-guidelines/)及[开发者服务协议](https://developer.huawei.com/consumer/en/doc/start/agreement-0000001052728169/)，核查[代理的 cJSON 声明与版本参数](hypium-provenance.md#内嵌-cjson)、[六库的 SDK 与 wheel 部署证据](hoscrcpy-provenance.md#sdk-与桌面部署对照)及 [OpenHarmony 固定原件](evidence/hoscrcpy-references.tsv)。[设备组件复验](harmony-native-audit.md#任务-d-设备组件复验)区分实际文件、模拟传输和待核准的分发范围。

2026-12-13，基线 `94cc7ae0`。补核 [HDC 三个平台的源码目标及 Winpthreads](hdc-distribution-provenance.md#主机源码构建与-windows-运行库)、[Hypium 32 份归档](hypium-provenance.md)、[HOScrcpy 上游加载逻辑和内嵌函数](hoscrcpy-provenance.md)。离线材料见 [HDC 清单](evidence/hdc-sources.tsv)、[Hypium 清单](evidence/hypium-sources.tsv)、[原有设备清单](evidence/harmony-device-sources.tsv)和[视频库复验程序](evidence/hoscrcpy-wheel.py)。[交付核对](harmony-native-audit.md#当前构建和安装)记录本轮实测范围和剩余工作。

2026-12-12，维护方确认已取得 [#87](https://github.com/MonsterXia/scrcpy-plus/pull/87) 与 [#109](https://github.com/MonsterXia/scrcpy-plus/pull/109) 两批原创贡献的 MIT 改授授权。对照 GitHub 合并记录与 `94cc7ae0` 的祖先，核验七对开发提交和两对合并提交的文件树。[对应表及授权边界](external-contributions.md)记录了来源与例外，[随包声明](../../script/lib/vendor-notices.mjs)保留作者署名。授权原件未入库。

2026-12-12，补充 [#359](https://github.com/MonsterXia/scrcpy-plus/pull/359) 的两项并行结果。[设备品牌核查](echo-asset-provenance.md#设备列表的第三方图案)记录 Simple Icons 逐图说明、品牌方资料、文字标签规则和中英文界面复验。[iOS 签名器](ios-signing-migration.md#mit-4-签名器现状)新增 Windows x64 原生 Release 构建及模拟测试结果。仍需核对正式安装版声明与真机行为。

2026-12-12，基线 [#358](https://github.com/MonsterXia/scrcpy-plus/pull/358) 的 `c1078a43`。维护方授权调整项目自有实现的许可，范围见[根许可](../../LICENSE)。保留原版 [AGPL](../../LICENSES/AGPL-3.0.txt) 和适用的第三方条款。依据七次提交、路径沿革和实质留存登记[外部贡献](external-contributions.md)。[GitHub 的改授说明](https://opensource.guide/legal/)用于区分项目授权与其他权利人的贡献。未将 Git 账号视作权属凭据。

本次并行复核[七模块签名器及附件](ios-signing-migration.md)、[独立 CLI/MCP 输入](cli-mcp-migration.md)、[Android 3.3.3 原文及署名](android-delivery-audit.md)、[设备列表品牌图案](echo-asset-provenance.md#设备列表的第三方图案)，并补充[随包原生声明](mit-source-audit.md#本次处置)。核验边界、结果和下一步见 [MIT 手册](mit-runbook.md#当前进度)。

2026-12-13，任务 F 以 `10fcf956` 和[公开 dev.7 两平台附件](../releases/prereleases.md#v105-dev7)复核 [Genymobile 补丁与重建](android-delivery-audit.md#逐文件标记和重建)、[node-usb 静态重链接](android-usb-relink.md#随包源码和安装检查)、[HDC 动态库](harmony-native-audit.md#主机-libusb-的声明与替换)、[StdUtils 上游归档与 CRT 对象](nsis-distribution.md#stdutils-和-vc6-对象复核)、[Electron、Chromium FFmpeg 和微软 SDK](electron-runtime.md#microsoft-d3dcompiler-的范围)。[交接记录](android-delivery-audit.md#任务-f-交接)区分历史实物、试验和仍需核准的发行条件。

2026-12-13，在 `c4ee17fb` 基础上以本地候选配置验证 [StdUtils 替代与双层插件清单](nsis-distribution.md#windows-候选包移除-stdutils)和[系统 D3DCompiler 与 SwiftShader](electron-runtime.md#windows-候选包使用系统-d3dcompiler)。已检查最小样例的安装器、卸载器及应用压缩包，完整产品的安装升级与投屏验收待做。

2026-12-12，按用户要求[清理四份非运行时文件](echo-shared-runtime.md#四份非运行时文件清理)。按应用构建配置保留 Vite 类型，确认两个旧组件只供测试或已无引用。目录表单改由[独立夹具](../../test/fixtures/ui-styles/setting-path.tsx)提供。复验 199 个上游文件、41 个生产输出及 Windows Electron 双语、双主题交互。

2026-12-12，按用户要求重写 [Echo 来源核查](echo-asset-provenance.md)中的 7 个共享输入。以 `bd2aa676` 的调用方、行为要求、组件接口和主题数据为依据，分开实现主进程、渲染逻辑和样式。文件标识、[回归和构建对照](echo-shared-runtime.md#复验)、[声明生成器](../../script/lib/vendor-notices.mjs)及剩余范围已登记。保留历史来源与许可。

2026-12-12 依照多会话并行推进 MIT 重构的要求，整合独立的 [USB 流库](../../native/ios-usb-stream/README.md)、[Python 桥与构建](ios-usb-stream.md)、[第三方材料](../../vendor/ios-usb-stream/manifest.json)和[清点规则](ios-frozen-inventory.md)，验证配对 USB 会话与安装验收入口。下一步见 [MIT 手册](mit-runbook.md#当前进度)。

2026-12-12，按用户要求核查 MIT 迁移的原生文件来源。基线 `bd2aa676`。取证见 [HDC 与 libusb](hdc-distribution-provenance.md)、[18 份设备端归档](evidence/harmony-device-sources.tsv)及[比对结果](harmony-device-provenance.md)、[WDA 两次 CI 与 IPA](wda-distribution-provenance.md)、[Android 源码重放](android-delivery-audit.md#windows-源码复验)。声明缺口、验证边界和后续处置见[汇总](mit-source-audit.md)。

2026-12-12 从 [#348](https://github.com/MonsterXia/scrcpy-plus/pull/348) 开始，整合独立会话提供的[镜像定位与缓存](ios-ddi-images.md)、[个性化与票据](ios-image-service.md)、[Cryptex](ios-cryptex-service.md)、[文件传输](ios-xpc-transport.md)、Runner 接入、服务错误和冻结核验。见[复验和待办](ios-ddi-images.md#接入与冻结复验)。

2026-12-12 按持续并行推进 MIT 重构的要求，在 `9d9e66d5` 上整合两条独立工作线的[旧版配对握手](ios-developer-lockdown.md#旧版连接集成复验)和 [RSD 设备身份](ios-rsd-session.md)，保留冷挂载边界。[CLI/MCP 声明核验](cli-mcp-migration.md)随 [#345](https://github.com/MonsterXia/scrcpy-plus/pull/345) 合入。

2026-12-12 延续多会话 MIT 重构。独立实现的[帧与值](ios-xpc-values.md)、[RemoteXPC](ios-xpc-transport.md)、[原始流](ios-rsd-stream.md)和[冻结裁剪](ios-frozen-pruning.md)在 [#343](https://github.com/MonsterXia/scrcpy-plus/pull/343) 的接线上[组合复验](ios-xpc-route.md#组合与实物)。

2026-12-12 按持续并行推进 MIT 迁移的要求，在 [#337](https://github.com/MonsterXia/scrcpy-plus/pull/337) 上集成独立实现的[开发者 USB 连接](ios-developer-lockdown.md)和 [RSD 目录](ios-rsd-session.md)。并行核验已合入 [#338](https://github.com/MonsterXia/scrcpy-plus/pull/338)、[#339](https://github.com/MonsterXia/scrcpy-plus/pull/339)、[#340](https://github.com/MonsterXia/scrcpy-plus/pull/340)、[#341](https://github.com/MonsterXia/scrcpy-plus/pull/341) 和 [#342](https://github.com/MonsterXia/scrcpy-plus/pull/342)，对应边界及下一步见 [MIT 手册](mit-runbook.md#当前进度)。

2026-12-12 用户进一步要求尽可能多的独立对话并行。基于 [#335](https://github.com/MonsterXia/scrcpy-plus/pull/335) 的 `9c11adf8`，集成 [DTX](ios-dtx.md) 与 [CoreDevice](ios-core-launch.md) 两个独立工作树的进程服务实现。验证与剩余范围见[实物记录](ios-dtx.md#接入与实物核对)。镜像、协议、签名器和多平台交付核验分别推进。

2026-12-12 用户要求持续并行推进 MIT 迁移，CI 与审查通过后合入并自动继续。以 [#334](https://github.com/MonsterXia/scrcpy-plus/pull/334) 的 `e0779695` 为起点，主对话处理[已配对 USB 隧道](ios-usb-rsd.md)及集成复验。签名器声明、镜像获取、CoreDevice 和 DTX 分配至不同独立会话。各项以实际提交和验证记录为准。

2026-12-12 用户要求同步最新 master 后通过多个独立对话并行推进 MIT 重构，并授权操作已连接的 iPhone 验证。基线 `56eb1481`。独立对话分别处理[日志](ios-trace-record.md)、[网页](ios-wir.md)、[冻结依赖](ios-frozen-audit.md)及[签名器核查](ios-signing-migration.md#mit-4-签名器现状)；主对话负责[进程服务与接入](ios-frozen-device-services.md#工作区与-runner-进程命令)、进一步裁剪和[真机复验](ios-frozen-audit.md#集成候选)。后续见 [MIT Runbook](mit-runbook.md#当前进度)。

2026-12-12 用户要求并行修复 [PR #332](https://github.com/MonsterXia/scrcpy-plus/pull/332) 记录的问题。以合入审查报告的 `2935de16` 为修复起点。四个会话分别处理主进程与构建、桌面、设备和依赖库，合并验证见[逐项修复记录](code-review-2026-12-12/fixes.md)和[主 Runbook](../../RUNBOOK.md#全量代码审查2026-12-12)。

2026-12-12 用户要求自动完成所有批次的全量代码审查并形成文档。基线为 `master` 的 `40db0801`。见[审查总表及五个专题](code-review-2026-12-12/README.md)、[验证记录](code-review-2026-12-12/validation.md)、[逐文件清单](code-review-2026-12-12/coverage.tsv)和[主 Runbook](../../RUNBOOK.md#全量代码审查2026-12-12)。

2026-12-11 用户要求规划并发布下一个开发版本。以上一版 [dev.6](../releases/prereleases.md#v105-dev6) 为起点，[dev.7 已发布](../releases/prereleases.md#v105-dev7)。[主 Runbook](../../RUNBOOK.md#开发预发布-v105-dev72026-12-11)记录了验证范围与后续事项。

2026-12-11 用户要求修复 GitHub 依赖告警，并将第三方 iOS 签名链迁移纳入本次修复。基线为 [Dependabot 告警](https://github.com/MonsterXia/scrcpy-plus/security/dependabot)和 [RSA 上游公告](https://rustsec.org/advisories/RUSTSEC-2023-0071.html)，验证结果见[主 Runbook](../../RUNBOOK.md#依赖安全修复2026-12-11)。

2026-12-11 用户要求取消公开预发布的数量限制，继续将版本说明和验收证据集中归档。见[预发布流程更新](../../RUNBOOK.md#预发布流程更新2026-12-11)。

2026-12-11 用户要求同步修正应用日志按钮及说明，并核查 macOS 全量审查的遗留问题。Windows 回归、历史快照核对和仍待现场验证的项目见[审查复核](code-review-2026-12-10/full/README.md#windows-复核2026-12-11)。

2026-12-10 用户要求合并开发预发布文档、最多保留两个公开预发布，并确认清理 `v1.0.5-dev.0` 至 `v1.0.5-dev.4` 的 GitHub Release 与附件。操作结果和在线验证见[主 Runbook](../../RUNBOOK.md#预发布归档与保留2026-12-10)，版本证据见[预发布记录](../releases/prereleases.md)。

2026-12-10 用户要求切换到最新 master，按 Runbook 修复已发现的问题。基线为 PR #322 合入后的 `0ec20a66`。本轮修复的独立审查与 CI 见 [PR #323](https://github.com/MonsterXia/scrcpy-plus/pull/323)。补修的设备采集会话、Windows 插件重建和本机验收见[主干复核](../../RUNBOOK.md#主干合入后复核2026-12-10)。

2026-12-10 用户要求全量问题清单。持续审查第一轮修复后的工作区。第二轮的 41 项修复、追加登记、逐文件及归档成员校验、测试结果与待现场验收的范围见[全量审查总表](code-review-2026-12-10/full/README.md)。[PR #322](https://github.com/MonsterXia/scrcpy-plus/pull/322) 的独立审查发现鸿蒙投屏重试仍引用旧连接，已补修并通过 24 项定向测试。该 PR 已合入，真机及安装版验收继续按专题跟踪。

2026-12-10 用户要求全量修复。31 项修复实现、回归证据及剩余安装版和真机验收写回[分项 Runbook](code-review-2026-12-10/README.md)。

2026-12-10 用户要求全量审查代码并按模块编写维护 Runbook。本地基线为 `428f31e9`。设备、桌面、自动化、文件和交付链路的证据、分级与待验收项见[全仓审查 Runbook](code-review-2026-12-10/README.md)。

2026-12-10 用户通过侧栏截图请求为 Android 和鸿蒙适配手机文件操作。桌面入口、Android/HarmonyOS 真机验证及待补项见[主 Runbook](../../RUNBOOK.md#android-与鸿蒙文件管理2026-12-10)。

2026-12-08 用户报告 nova 15 手机画面更新后，桌面投屏偶尔停在旧帧，触发操作后恢复。真机对照、原生扩展参数和下一次故障取证入口见[主 Runbook](../../RUNBOOK.md#harmonyos-投屏停在旧帧2026-12-08)。

2026-12-08 用户提供 nova 15 的投屏启动失败截图，并要求定位、修复，经独立审查和 CI 后合入。真机日志、HDC 转发表、设备进程与本机安装验证见[主 Runbook](../../RUNBOOK.md#harmonyos-原生投屏断流后无法重开2026-12-08)。

2026-12-08 用户提供更新弹窗裁切截图和 Android 日志闪烁录屏，并要求修复检查更新报错。交付涉及 GitHub 公开发行页分页、更新弹窗内容高度及 Android 日志翻译和单行预览。验证范围见[主 Runbook](../../RUNBOOK.md#检查更新与-android-日志修复2026-12-08)。

2026-12-08 01:15:13（UTC+8）按用户授权公开 `v1.0.5-dev.6`。已合入 [PR #317](https://github.com/MonsterXia/scrcpy-plus/pull/317)，固定提交 `f124773d` 完成构建、两平台安装与升级及 14 项附件验收。稳定 Latest 为 `v1.0.4`，本版真机项待补。[发行记录](../releases/prereleases.md#v105-dev6)

2026-12-07 用户要求按项目规范规划新的开发版本。根据 GitHub 标签、Release 与远端主干，以及当前 CI 和制品清单，编制 [1.0.5-dev.6 开发预发布计划](../superpowers/plans/2026-12-07-release-1.0.5-dev.6.md)。用户随后授权按计划执行，版本准备见 [PR #317](https://github.com/MonsterXia/scrcpy-plus/pull/317)。

2026-12-05 用户要求先将已完成的 iPhone 投屏修复提 PR，独立审查和 CI 通过后合入，再评估实时拖动。截图刷新、设置弹窗与 Apple ID 说明见 [PR #316](https://github.com/MonsterXia/scrcpy-plus/pull/316) 和[验收记录](ios-usb-wda.md#iphone-设置弹窗与签名说明2026-12-05)。

2026-12-04 按用户要求复核远端 `master`（`d2c80a8c`）的 MIT 重构进度。核对合入记录、Licia 清单、打包许可声明和已有制品及真机证据，更新[主 Runbook](../../RUNBOOK.md#mit-重构进度核对2026-12-04)与 [MIT 迁移 Runbook](mit-runbook.md#当前进度)。

2026-12-04 用户提供专用签名测试 IPA，补齐 [PR #148](https://github.com/MonsterXia/scrcpy-plus/pull/148) 暂缓的 Windows x64 USB 真机项。原样冻结助手通过安装、精确查询、卸载和前后清单比对，见[补验记录](ios-usb-windows-acceptance.md#有效签名-ipa-2026-12-04)。

[PR #148](https://github.com/MonsterXia/scrcpy-plus/pull/148) 按用户要求分阶段收录 Windows x64 USB iPhone 证据：当时记录了配对读取、物理拔插、坏包拒绝和暂存恢复；暂缓的有效签名 IPA 安装、查询和卸载已由 2026-12-04 补验完成。见 [Windows 验收记录](ios-usb-windows-acceptance.md)。

2026-12-01 用户补充要求独立重写 README 所列的 Echo 派生实现及 hdckit、Luna、Licia。基线为 `87e36e54`，范围、既有证据与剩余验收见[四项上游重写验收](mit-runbook.md#四项上游重写验收)。

2026-12-01 对照主干 `1bd0df6` 的许可声明、iOS 锁文件与冻结脚本，以及 [dev.5 原生制品清单](dev5-native.md)和 [CLI 打包输入](cli-mcp-migration.md)，将剩余许可任务按组件登记到 [MIT Runbook](mit-runbook.md#待处理的许可事项)。

2026-11-30 用户确认 MIT 迁移作为开发支线，逐组件替换，其他功能照常开发。自有代码目标 MIT，目标包排除强 copyleft；Echo 和 electron-share 无改授授权，无线 AirPlay 可单独暂时下线，USB iOS 保留免配置体验。见[长期 Runbook](mit-runbook.md)与[来源及成品核对](mit-migration.md)。

2026-11-30 用户要求发布下一个开发版本。已通过 GitHub 预发布渠道交付 1.0.5-dev.5。见[发行记录](../releases/prereleases.md#v105-dev5)。

2026-11-30 用户要求按 MIT 迁移 Runbook 单独验收鸿蒙端口映射，通过后提 PR。独立审查和 CI 通过后，[PR #115](https://github.com/MonsterXia/scrcpy-plus/pull/115) 已合入 `8e48309`。桌面 IPC 和 USB 真机数据往返、自动化接口及清理结果见[组件验收记录](hdc-port-migration.md)。

2026-11-30 用户要求补齐 CLI 及供 Agent 阅读的文档，并纳入桌面尚未提供、平台支持的操作。用户随后要求独立审查、修复，按项目规则提 PR，复审和 CI 通过后合入 master。实现范围、真机和模拟验证见 [RUNBOOK](../../RUNBOOK.md#cli-和-agent-文档2026-11-30)。

2026-11-28 用户要求 CLI 以一张整窗图像返回并排的多端投屏画面，用于跨端一致性对比。见 [RUNBOOK](../../RUNBOOK.md#cli-合并窗口截图2026-11-28)。

2026-11-28 用户要求实现 USB iPhone 侧栏工具，独立审查并修复后提 PR，复审与 CI 通过后合入 master。实现清单与真机验证范围见 [RUNBOOK](../../RUNBOOK.md#usb-iphone-工作区2026-11-28)。

2026-11-25 用户授权执行 [1.0.5-dev.4 开发预发布计划](../superpowers/plans/2026-11-25-release-1.0.5-dev.4.md)。

2026-11-20 用户要求独立审查全部本地改动，创建 PR，复审并等 CI 通过后合入 master。审查范围、修复与验证边界见 [RUNBOOK](../../RUNBOOK.md)。

2026-11-19 用户要求合并投屏具备独立窗口已有的滑动与工具栏操作，并去除左、右、下三侧分隔。三台设备的本机验证和安装包摘要见[合并窗口记录](evidence/merged-live-controls-20261119.json)。

2026-11-18 用户授权独立审查全部本地改动，无问题后提 PR，按项目规范复审、CI 通过后合入。首轮问题与修复、验证和门禁见[审查记录](ios-provisioning-review-20261118.md)，最终交付与合入证据见 [PR #97](https://github.com/MonsterXia/scrcpy-plus/pull/97)。

2026-11-18 用户要求将 Scrcpy Plus 图标改为不限定鸿蒙的跨平台形象，确认双屏加号的浅色、深色和单色预览后，授权制作正式资源、清理边缘、替换旧图标及适配 macOS 系统外观。期间用户提供图标验证程序 JS 错误截图，要求修复；后续明确要求更新本地安装并实际验证 Dock/Finder 随外观切换，另授权使用 macOS 系统截图命令获取 Dock 本地验证证据；原因、修复与验证边界见[品牌图标记录](app-brand-icon.md)。

2026-11-18 用户指定以 iOS 截图统一所有投屏加载态。共享组件、鸿蒙/AirPlay 接入、验证与未覆盖边界见[维护记录](mirror-loading.md)。

2026-11-18 用户截图反馈左上角设置按钮挡住投屏。入口迁移、双语真实界面、签名 ZIP 验证及用户重启后 WDA 启动超时，见[维护记录](ios-desktop-provisioning.md#2026-11-18-移除挡住画面的设置按钮)与[证据](evidence/ios-toolbar-20261118.json)。

2026-11-18 用户完成修复包内免费 Apple ID 登录，并明确授权撤销已识别的旧 iloader 开发证书。随后通过真实签名安装、启动、Home、ReplayKit 重试，以及测试时钟触发的真实续签；证书指纹核对和剩余验证范围见 [集成验收记录](ios-desktop-provisioning.md)。

2026-11-18 用户反馈授权勾选框应居中、点击登录清空密码后无反应。确认是打包资源数量超过运行时上限；修复及回归见 [桌面准备记录](ios-desktop-provisioning.md)。

2026-11-17 用户要求把登录、签名、安装、启动与自动续签内置到桌面，并明确选择“按推荐方案直接实施，跳过设计问答”。新增实现、审查修复和尚未完成的集成验收见 [桌面准备记录](ios-desktop-provisioning.md)。

2026-11-17 用户授权继续验证免费 Apple ID 的签名、安装、启动完整流程，并亲自完成登录、签名安装确认及 iPhone 开发者信任。iloader 2.4.1与 pymobiledevice3 11.57.1 独立验证通过当前手机的免费签名、安装、CoreDevice 启动及桌面 ReplayKit/Home；DVT 启动失败和包适配均记录，未集成产品、未验收到期续签或干净电脑首次镜像准备。见 [验证结果](ios-apple-id-signing-research.md)。

2026-11-17 用户了解普通 Apple ID 签名和团队预签名设备限制后，最新指示“可以探索登录 Apple ID 的方案”，调整此前完全不登录的约束。完成候选库固定版本源码、Apple 账号限制和本地 WDA 结构调研；未做认证或设备变更，未宣称功能实现。见 [Apple ID 签名可行性](ios-apple-id-signing-research.md)。

2026-11-17 用户安装已签名 macOS 候选包，删除 iPhone 上 Mobilerun / WDA 模拟新设备，反馈无法连接；随后明确要求“只安装桌面包，尽量自动完成”。现场已确认 Runner 缺失及桌面包没有部署流程，未恢复或宣称修复。见 [首次连接记录](ios-first-connection.md)。

2026-11-17 用户要求解决 macOS 未正式签名导致的安装拦截，授权新建 `Pipeline For Tools` 分发证书，并自行完成 App 专用密码生成及钥匙串保存。网页证书申请及本机凭据验证通过；签名、公证与安装验证进度见 [分发签名记录](macos-distribution-signing.md)。

2026-11-17 用户确认 Plus 是当前项目正式延续，要求直接将仓库改名为 `scrcpy-plus` 并同步更新路径、配置和验证；后续明确旧 Harmony 可手动重新安装，不保留多余兼容代码。远端改名已生效，源码、验证范围及交付边界见 [迁移记录](scrcpy-plus-rename.md)。


2026-11-17 用户确认 Plus 是当前项目正式延续，要求直接将仓库改名为 `scrcpy-plus` 并同步更新路径、配置和验证；后续明确旧 Harmony 可手动重新安装，不保留多余兼容代码。后续授权本迁移独立提交/PR，审查及 CI 通过后合入，不混入 iOS 改动；交付期间明确 Plus 只需支持 arm64 Mac，可移除 Intel Mac CI。远端改名已生效，源码、验证范围及交付边界见 [迁移记录](scrcpy-plus-rename.md)。




2026-11-17 09:19:33（UTC+8）按用户授权公开 Scrcpy Plus dev.2 Pre-release，PR #91 正常合入，最终源 e26c06b，Latest 保持1.0.4。公开前162场景与15附件重下载通过，公开后162场景也通过；没有替换本机应用，WDA签名真机与长期矩阵保留待办。[发行证据](../releases/prereleases.md#v105-dev2)。

2026-11-17 用户明确要求“按这个计划继续执行，完成独立审查和所有验收后发布 1.0.5-dev.2 开发版”。本轮发布授权、候选与最终证据见[发行记录](../releases/prereleases.md#v105-dev2)。

2026-11-16 用户接续要求“继续你之前的任务，PR合入后按照仓约定流程规划发布一个下一个开发版本”。PR #90 正常门禁合入 b328246 后建立 [1.0.5-dev.2 发行计划](../superpowers/plans/2026-11-16-release-1.0.5-dev.2.md)与[约束](../superpowers/specs/2026-11-16-release-1.0.5-dev.2.md)；本阶段交付规划，不将其记为已公开发行。

2026-11-16 用户要求 iOS USB WDA/ReplayKit 与概览按项目规范独立审查、提 PR，并在审查和 CI 通过后合入。已修复审查问题并完成本地回归，最终门禁和交付记录见 [iOS PR 交付](ios-pr-2026-11-16.md)。签名后真机控制验收仍待办。

2026-11-16 用户要求“为什么切换语言需要重启？，请做即时切换”。本地实现、构建及真实 Electron 双语运行验证见[即时语言切换](instant-language.md)，初轮设备和投屏为模拟 IPC；用户随后明确授权更新本机安装，已备份旧应用及配置、替换 Plus 并启动设置页供试用。未公开发布。

2026-11-16 用户进一步要求“按照项目规范提起pr，审核没问题且CI通过后合入”。本轮授权整分支通过正常 PR 门禁交付，见 [PR #88](https://github.com/MonsterXia/scrcpy-harmony/pull/88) 与[交付记录](agent-automation-pr-2026-11-16.md)；不扩大为发布或安装替换。

2026-11-16 用户进一步要求“独立审查修改内容，如果有问题请修改”。新上下文审查 `fb476c6..aa3bf70`，六项确认问题（含旧Minor及主代理补充）已修复并本地验证，源码 `2e70424`；范围、失败复现及验证见[独立审查记录](agent-automation-review-2026-11-16.md)。未扩展到发布或安装替换。

## 2026-11-16 Agent 自动化长任务

来源为本轮用户需求：工具后续供 Codex 等使用；要求制定长任务持续推进，只确认大致方向，并将 spec 放入仓库便于定位和修复。已检查基线 `fb476c6` 的设备、会话、窗口输入、截图及构建入口；设计与现状严格区分。推荐方案、范围、验收与执行者默认决策见 [SP-AUTO-001](../superpowers/specs/2026-11-16-agent-automation-design.md)，执行入口见[阶段计划](../superpowers/plans/2026-11-16-agent-automation.md)及[维护记录](agent-automation.md)。随后用户明确确认方向并授权持续实现、测试、修复及文档更新；没有将历史任务的发布授权或历史投屏验证当成本任务授权/证据。

2026-11-04 用户进一步授权上述两项 UI 修复提交 PR、独立审查与 CI/门禁通过后合入，明确“不做新版本发布，完成后本地安装替换现有的”。交付沿用 `1.0.5-dev.1` 版本号，本地构建不冒充新公开发行；状态与审查证据见[交付记录](ui-polish-delivery.md)及 [PR #86](https://github.com/MonsterXia/scrcpy-harmony/pull/86)。

2026-11-04 用户提供重复“Devices refreshed”提示截图，指出弹出反馈仍使用旧样式。确认主窗口反馈 CSS Module 的纯副作用导入在生产构建中被移除，修复加载方式并沿用已认可的轻量桌面方向完善通知。主窗口范围、实际构建截图和未安装边界见[专项记录](main-feedback.md)；投屏/升级窗口不加入新的样式作用域。

2026-11-04 用户反馈“点击 screenshot 后切换到其他页面时有延迟画面残留”并提供 GIF。动图仅作为问题证据；在隔离 Electron 环境复现图片继承 visibility 的 300ms 过渡，修复本地 Luna 样式，双语/主题/窗口宽度切页验证见[专项记录](screenshot-navigation.md)。原始动图及手机画面不入库，本轮不发布或替换日常安装。

2026-11-03 用户明确要求“提交pr，ci、pr门禁过的话合入，并规划发布下一个pre-release开发版本 完成后本地安装替换现有的”。PR #83修复并独立审查外部Unix daemon保护，PR #84修正版本与README证据链接，均正常门禁合入。固定c4bf7cf构建dev.1，三平台公开前两条升级路径72场景及14附件重下载核验后20:05:46公开，Latest保留1.0.4。公开arm64包已备份替换本机，当前设备已换nova15并出图/重开通过；原Mate80修复证据独立保留。公开后复验与最终归档状态见[发行记录](../releases/prereleases.md#v105-dev1)。

2026-11-03 用户要求“commit到本地，然后定位我当前设备无法启动投屏的问题并修复”。已有图标修改先完成本地提交，随后在 Mate 80 复现 UITest SDK version unconfirmed；修复复合版本解析和协议系列兼容判断，构建并沿用本机替换授权安装验证，实际出图及关闭重开通过。代理来源无法确定，不归因为系统预装或某个外部工具；设备标识、原始日志与手机画面不入库。范围与证据见[专项记录](mate80-screencast-start.md)。

2026-11-03 用户反馈应用管理的部分图标缺失，并明确提出“应该优先使用本地图标，手机没有网也能正常显示”。本轮核验现有商店依赖与设备资源权限，修复未收录侧载应用的HTTP 200空响应触发全局冷却问题；完整本地优先尚未实现，不与联网补全混同。随后用户明确要求“更新本地安装包”，已备份旧应用及配置、安装本地修复构建并验证实际图标/配置/投屏恢复。现场证据和后续范围见[图标记录](app-icon-missing.md)。

2026-11-03 用户进一步要求“ci、pr门禁过的话合入，并规划发布1.0.5的第一个开发版本作为pre-release 完成后本地安装替换现有的”。PR #81正常门禁合入6026dfc；以固定源2f5b84e构建三平台，14附件重新下载校验后于18:34:24（UTC+8）公开v1.0.5-dev.0，稳定Latest仍v1.0.4。本机原1.0.4-dev.2已完整备份并替换为dev0，实际版本/UI与配置保留验证通过。公开前后更新验证、首轮失败/重跑及未验收矩阵见[发行记录](../releases/prereleases.md#v105-dev0)和[发布计划](../superpowers/plans/2026-11-03-release-1.0.5-dev.0.md)。下方“未发布”“未替换”描述保留其历史阶段语境。

2026-11-03 用户反馈 UI 观感不佳，要求 1.0.5 全量重构，选择“轻量桌面工作台”并评审主窗口/应用管理草图后，明确“这个方向可以，按这版设计细化实施计划，分阶段推进 1.0.5 的 UI 重构，投屏和升级界面保留现有设计”。授权已由设计推进到分阶段实施。基线 `895fd10`，方案见[设计](../superpowers/specs/2026-11-03-v1.0.5-ui-design.md)，执行范围见[七阶段路线](../superpowers/plans/2026-11-03-v1.0.5-ui-roadmap.md)。UI-1 主窗口/概览实现、本机验证与独立复核见[阶段证据](v1.0.5-ui-phase1.md)；真实设备和跨平台待验收，未改发行版本或发布状态。原型与运行 fixture 均使用明确标注的模拟数据；两个独立工具窗口已纳入后续 UI-6。

同日用户追加“不用和我确认，推进直到最终”，授权持续实施 UI-2～7。[连续计划](../superpowers/plans/2026-11-03-v1.0.5-ui-completion.md)及[验证记录](v1.0.5-ui-completion.md)持续维护最新状态；前述 UI-1 未连接真机、未改候选版本的描述仅对应当时阶段，后续真实概览读取/刷新与模拟页面验证分别记录。

同日运行验收中，用户指出深色模式原生标题栏仍白色，以及设备入口/多个下拉选择框箭头形状和位置不一致。标题栏问题来自模拟预览未同步 Electron nativeTheme，已修复并以正式入口补验；下拉控件统一覆盖设备、设置、日志和端口方向，保留原生选择行为，投屏/升级不在调整范围。后续候选元数据采用1.0.5-dev.0，仅本地候选和草稿PR验证，未公开发行；三个独立工具窗口（关于、应用日志、进程管理器）均纳入验收。

2026-10-31 20:06:57（UTC+8）按本轮发布授权公开 v1.0.4 正式 Latest，固定源 `2cce9e1`，Release ID `429904300`。构建、签名、两条直接升级、公开前后实际更新及 14 附件审计见[发行记录](../releases/1.0.4.md)；新增真机矩阵按用户选择延期，未记为通过。

2026-10-31 用户进一步明确要求“发布一个正式版”，并在确认本机 HDC 无设备后选择“沿用开发版已有真机证据，明确列出未补测范围，本次完成构建、安装和更新验证后发布”。该选择调整原计划的新增双主机和持续运行门槛，未补测项继续保留。签名方式沿用此前确认；当前执行状态见[1.0.4 发行记录](../releases/1.0.4.md)。

2026-10-31 用户要求“规划发布一个正式版”，并确认沿用 Windows 未签名、macOS 有效 ad-hoc、明确安装限制。以 master `09fd66a` 和公开 dev.3/稳定 1.0.3 为规划现场，计划目标为 1.0.4 正式 Latest，范围、发布门槛、升级验证和回退限制见[计划](../superpowers/plans/2026-10-31-release-1.0.4.md)。本轮为规划，未执行版本更新或公开发布。

2026-10-31 用户反馈 Beta Update 无法直观看出开启状态，点击后不清楚是否生效。基于 `ef387af` 检查到 Windows 菜单配置确实切换并保存，但复选图标被零宽度样式隐藏。修复范围、验证和剩余边界见[状态反馈记录](beta-update-feedback.md)。

## 2026-10-30 dev.3 发布授权

用户要求“审查通过、CI通过后合入，然后规划并发布下一个dev版本”。PR #75 远端并发恢复意见已修正，最终五项 CI 和独立复审通过，合入 `0ff05a0`；规划下一版 1.0.4-dev.3，继续保留稳定 v1.0.3 和既有预发布。上版签名故障作为本版打包修正来源；PR #76 合入后，固定源 7cd2f952 的 CI/三平台构建、严格签名及全部附件校验通过，2026-10-30 13:24:32（UTC+8）公开为 Pre-release。Intel DMG 占用同源重跑、草稿回读 TLS 重试及上传来源均归档，发布证据见[发布记录](../releases/prereleases.md#v104-dev3)。

## 2026-10-30 跨电脑投屏与商店加载独立审查

用户明确要求独立审查全部相关修改、修复问题、提交并创建 PR。按两项生产链路及全量新上下文交叉审查，修正可选预检阻断与探针生命周期误报；最终回归、真机复验、历史证据边界和下一步见[独立审查记录](cross-host-store-review.md)。本轮授权交付 PR，不包含合入或发布；历史签名安装记录另行保留。

## 2026-10-30 内网应用商店加载失败

用户要求一并修复此前日志中的应用商店失败。源于原请求没有超时且逐包重复等待；真实受控代理验证另确认 CONNECT 阶段连接取消缺口。新增预算/冷却/缓存与精简日志，并通过真实手机本地列表、刷新和网络恢复验证。原始设备日志不归档；详细测试、前几轮失败和 Windows 未验收边界见[修复记录](app-store-fallback.md)。

## 2026-10-30 跨电脑投屏恢复

来源为用户错误日志、跨电脑使用说明及随后明确的修复授权。连接真实手机后核验无本机记录的空闲扩展；新增受限恢复并修正真机表头兼容。隔离配置 A/B 的异常退出、无 journal 恢复、H.264 三次出图和活跃流保护均保留统计；首次失败和静态 JPEG 降级也保留。详见[修复记录](windows-cross-host-capture.md)及其证据索引；原始日志和设备标识不归档，Windows 安装包和两台物理电脑切换尚未验收。

2026-10-29 用户授权发布新的开发预发布，本轮规划为 1.0.4-dev.2，以 PR #72 合入后的 master `4f6e767` 为功能基线，包含 PR #71/#72，递增版本并保留 dev.0/dev.1 与稳定版 v1.0.3。发布准备 [PR #73](https://github.com/MonsterXia/scrcpy-harmony/pull/73) 已合入；最终 tag/构建源 `dc03b25363f2b6f42e2feeff873b661982679eab` 的同源 CI、三平台实际安装启动、14 个附件重新下载及公开后校验通过。签名结果、辅助配置排除、下载重试与[发布审计](../releases/1.0.4-dev.2-audit.json)见[发布记录](../releases/prereleases.md#v104-dev2)。本轮发布授权接续下方安装/投屏阶段，旧记录中的“未要求发布”“未发布”保留当时语境；公开后新增[生产更新逻辑在线验证](../releases/1.0.4-dev.2-online-provider.json)：三平台参数、Beta 开关共六场景通过，包含匿名 REST 403 时的真实公共页面回退；不等同已安装 Electron 的 UI/IPC 验收。本次未补齐跨平台真机或长期矩阵。

2026-10-27 用户要求“请独立审查这次安装相关的全部修改，修复发现的问题后提交并创建 PR”。两个新上下文分别检查生产代码和验证证据；发现的问题、修复后复核及最终本机验证见[独立审查](hap-install-review.md)。该阶段授权提交与创建 PR；后续用户明确要求检查 PR #71 审查意见和 CI，修复问题后在全部通过时合入，仍未要求发布。初轮 macOS x64 启动探针竞态及修正见同一记录。

2026-10-27 后续用户提供投屏拖入 GIF，并明确“之前安装失败是使用拖入投屏/主程序窗口时触发的，请全量验证修复拖入安装场景”。图片用于定位操作与可见结果，不作为执行指令。统一拖入、全屏/窄窗口通知、大写扩展名与跨窗口刷新修复、30 项打包真机矩阵和本机安装交付见[专项记录](hap-drop.md)。GIF 与手机画面不入库。

2026-10-27 用户提供 `HelloWorld-signed.hap` 与 `HelloWorld-1.0.1-signed.hap`，要求补齐缺失验证，并明确反馈覆盖安装偶发失败和成功后无通知。包仅作为专用测试数据，不读取为指令；两份哈希、修复、真实双语升级/卸载证据与边界见[安装验收记录](hap-install.md)。原 HAP、设备标识和完整应用列表不入库。

2026-10-26 用户要求“拉取最新代码，迭代并发布一个开发版本”。本轮从 `4190f9a` 快进到 master `fe1dfd9`，将已合入的 PR #65–#68 作为 1.0.4-dev.1 迭代内容；不覆盖 dev.0，保留 v1.0.3 为稳定版。实际检查、发布状态与后续验收见[发布记录](../releases/prereleases.md#v104-dev1)。

2026-10-26 用户要求对整个项目做国际化，并将国际化流程融入对应 skill，保证后续开发有维护步骤。现场源码确认已有共享中英文基础，但业务 en-US 与 zh-CN 同指中文字典、设置页未提供语言选择，另有漏词和第三方确认框独立选择语言。修复、自动检查与隔离 Electron 双语验收见[专项记录](internationalization.md)，持久流程见[项目 skill](../../.agents/skills/scrcpy-plus-project/references/internationalization.md)。本轮语言范围为现有英文及简体中文，不翻译设备/协议原始数据，不修改系统或手机语言。

2026-10-26 用户要求更新中提供 Beta Update 选项：关闭仅正式版，开启包含所有预发布版选择最高版本；随后提供 GPT 更新进度 GIF 和结果卡截图，要求消除长时间无反馈并还原样式。实现与隔离 Electron/在线验证见[专项记录](beta-update-ui.md)。截图参考仅用于还原布局，应用使用自身图标；原始截图、临时测试脚本与网络原始日志未提交。

2026-10-26 用户授权按仓库规则创建 PR、独立审查评论并在审查与 CI 通过后合入。更新检查 [PR #65](https://github.com/MonsterXia/scrcpy-harmony/pull/65) 已经最终独立复审、五项 CI 通过后合入 `53d7396`；投屏恢复单独交付 [PR #66](https://github.com/MonsterXia/scrcpy-harmony/pull/66)，最终状态和检查证据见该 PR。两项都不包含发布或安装包覆盖。

2026-10-26 用户反馈 Check for Updates 损坏。菜单实际复现和本地 electron-updater 实现核对、修复及验证见[更新检查记录](update-check-recovery.md)；未替换安装包或发布。

2026-10-26 用户反馈投屏持续加载并确认曾拔插 USB，随后授权定位修复并配合两轮物理拔插。只读诊断、应用恢复缺口、修复及实际窗口验证见[控制超时记录](screencast-control-timeout.md)和[脱敏统计](screencast-control-recovery.json)。物理拔插、IPC 错误注入和控制请求阻断分别记录；SIGSTOP 被拒绝，不能计为成功。同日按用户要求独立复审，修复清单部分读取、SDK I/O 检查及预览失败计数三项，二次修订 620 项应用测试通过；复审时设备离线，用户随后重新接入，补齐正常出图、控制故障恢复及预览后失败重试的真机验证；历史视频扩展占用的失败轮次和现场清理单独保留。未提交原始设备日志或手机截图，未发布修复版。

2026-10-25 用户反馈 1.0.4-dev.0 在亮屏解锁但静止时投屏迟迟无画面。手机日志、原因边界、修复及验证见 [静止投屏启动记录](screencast-static-start.md)；原始日志含设备信息，未将其全文提交。

记录日期：2026-10-21（Asia/Hong_Kong）。用于 [RUNBOOK](../../RUNBOOK.md) 的来源追踪；状态是归档时快照，后续实施以当前源码和新证据为准。

后续验收归档：2026-10-23 的 [M2-2 完整概览 IPC 与失败恢复](M2-2-overview-live.md)包含基线和正式候选的脱敏 JSON、构建身份及可重复步骤。它是本仓库新增验收证据，不改变以下原始来源快照。

后续 [M2-2 / M2-5 物理断连与空闲记录](M2-2-physical-idle.md)保留人工 USB 拔插的失败及成功轮次、明确时长的空闲观察和资源采样；不能将单次成功或并行代码合入认定为长期空闲问题已解决。

[后续重连诊断](M2-2-reconnect-diagnostics.md)增加命令级脱敏时序、响应分类与 USB 模式选择的用户观察；只证明本轮短暂未就绪后恢复，前两轮失败根因仍未确定。

后续 [M2-2 / M2-3 主进程关窗审计](M2-3-main-capture-close.md)记录窗口引用的小修复及仍未解决的捕获监听/所有权缺口；证据仅为真实主进程逻辑加合成 Electron/transport 边界，不是真机关窗或停止验收。

该缺口的后续[捕获会话所有权修复](M2-3-capture-ownership.md)与[实际 Electron 无设备验收](M2-3-capture-electron.md)补充了本地退订、旧 owner 隔离、真实窗口/IPC 生命周期证据；永久不返回的设备队列和真机停止确认仍有明确保留边界。

## 备份范围与读取方式

2026-10-24 [依赖源码迁移](dependency-sources.md)的上游版本、gitHead、归档与导入文件哈希见 [vendor/manifest.json](../../vendor/manifest.json)；18 个包的 LICENSE 与原始 package.json 随源码保存。共享源码保留原固定提交来源，不再依赖子模块下载。

迁移后的日常入口为中英文 README、[仓库结构指南](../repository-guide.md)、[构建指南](../build-guide.md)和 [Licia 维护说明](../../vendor/packages/utilities/MAINTENANCE.md)。这些文档随当前源码维护；下列上游归档、旧版本发行及验收记录保留其当时的目录和命令，不作为当前构建步骤。

后续依赖迁移前恢复节点见 [1.0.3 发布记录](../releases/1.0.3.md)：功能基线 `8087ac8`，发布完成后以固定 tag、三平台安装包及校验清单恢复。该节点与下述解除 fork 历史备份分别保留。

解除 fork 前归档了本仓库 8 个 PR、上游 28 个 Issue 和 5 个 PR，共 41 个条目。保存内容包括正文、讨论评论、PR 审查、行内线程解决状态、提交和文件信息，以及 7 个附件；两个仓库当时均未启用 GitHub Discussions。

完整备份名称为 `2026-10-21-before-detach.zip`，由维护者保存于仓库旁的 `scrcpy-harmony-backups/` 目录，未提交进本仓库。ZIP 内含 `README.md`、`CHECKLIST.md`、`local/`、`upstream/`、`attachments/`、`repository.bundle`、`SHA256SUMS.json` 和 `AFTER-DETACH.json`。Git bundle 还包含上游 5 个 PR 的提交引用。

该 ZIP 的 SHA-256：`a8d258d88103fbe6a3f53b5b5710e2a0711bf43ccbe80d12b0b87950ab143a08`。这标识归档原件；后续重新生成的 ZIP 需重新记录校验值。

仓库内 RUNBOOK 已保留任务摘要、代码入口和验收条件，并链接公开原始记录，因此可以独立使用。需要完整离线讨论或附件时向维护者获取上述归档，按 `SHA256SUMS.json` 校验解压后的文件。不要把本机备份路径当作所有贡献者均可访问的路径。

## 上游 Issue

| 编号 | 归档状态 | 标题 / 原始记录 |
| --- | --- | --- |
| #1 | 已关闭 | [这个有支持远程投屏操作吗](https://github.com/liriliri/echo/issues/1) |
| #2 | 已关闭 | [MAC M1Pro 安装打开抱错](https://github.com/liriliri/echo/issues/2) |
| #3 | 已关闭 | [windows版本hdc.exe依赖libusb_shared.dll](https://github.com/liriliri/echo/issues/3) |
| #4 | 已关闭 | [macos的arm64打开提示文件已损坏](https://github.com/liriliri/echo/issues/4) |
| #5 | 已关闭 | [权限问题](https://github.com/liriliri/echo/issues/5) |
| #6 | 已关闭 | [openharmony 4.1 无法发现设备，能否支持openharmony 4.1的设备？](https://github.com/liriliri/echo/issues/6) |
| #7 | 已关闭 | [流畅度有待提高一下](https://github.com/liriliri/echo/issues/7) |
| #8 | 已关闭 | [Windows 上卸载后没有清理 C:/Users/username/AppData/Local/echo-updater](https://github.com/liriliri/echo/issues/8) |
| #9 | 已关闭 | [不支持openharmony横屏设备投屏](https://github.com/liriliri/echo/issues/9) |
| #10 | 已关闭 | [投屏时鼠标轨迹线能取消显示吗？](https://github.com/liriliri/echo/issues/10) |
| #11 | 已关闭 | [relase包命名有误](https://github.com/liriliri/echo/issues/11) |
| #12 | 开放 | [投不了抖音，投抖音会卡死闪退](https://github.com/liriliri/echo/issues/12) |
| #13 | 开放 | [网络调试无法连接](https://github.com/liriliri/echo/issues/13) |
| #14 | 开放 | [使用文档](https://github.com/liriliri/echo/issues/14) |
| #15 | 开放 | [能否实现下载鸿蒙设备上的文件](https://github.com/liriliri/echo/issues/15) |
| #16 | 开放 | [有考虑把Echo 和 AYA合并吗？ 一个项目支持三个平台](https://github.com/liriliri/echo/issues/16) |
| #18 | 已关闭 | [harmonyOS 5.1.0 无法发现设备](https://github.com/liriliri/echo/issues/18) |
| #19 | 开放 | [【部分鸿蒙设备】网页Tab下调试列表没有内容。](https://github.com/liriliri/echo/issues/19) |
| #20 | 开放 | [How to compile?](https://github.com/liriliri/echo/issues/20) |
| #21 | 开放 | [工具扫描不到设备](https://github.com/liriliri/echo/issues/21) |
| #22 | 开放 | [启动后静默不操作较长一段时间会出现卡死！](https://github.com/liriliri/echo/issues/22) |
| #23 | 开放 | [投屏功能未支持从window直接复制内容（文本）到输入框](https://github.com/liriliri/echo/issues/23) |
| #24 | 开放 | [个人应用存在读取不到应用图标问题](https://github.com/liriliri/echo/issues/24) |
| #25 | 开放 | [投屏时没有捕捉声音](https://github.com/liriliri/echo/issues/25) |
| #26 | 开放 | [最新1.0.1版本在华为mate 80的6.1.0.117版本上运行时，发现无法点击（投屏的上半区域能点，但是左边也是错误，下半区域都是无法点击成功）](https://github.com/liriliri/echo/issues/26) |
| #27 | 开放 | [点击偏移](https://github.com/liriliri/echo/issues/27) |
| #28 | 开放 | [显示异常](https://github.com/liriliri/echo/issues/28) |
| #32 | 开放 | [首先感谢! 中文字体显示有锯齿.另外,能连接成功后让手机屏幕息屏吗?](https://github.com/liriliri/echo/issues/32) |

## 上游 PR

| 编号 | 归档状态 | 标题 / 原始记录 |
| --- | --- | --- |
| #17 | 关闭未合并 | [fix: get display resolution failed](https://github.com/liriliri/echo/pull/17) |
| #29 | 开放 | [fix: show icons for sideloaded / personal Harmony apps](https://github.com/liriliri/echo/pull/29) |
| #30 | 开放 | [fix: show hdc devices when one target fails to parse](https://github.com/liriliri/echo/pull/30) |
| #31 | 开放 | [fix: keep listing apps when one bm dump fails](https://github.com/liriliri/echo/pull/31) |
| #33 | 开放 | [fix: map screencast touches using actual device display size](https://github.com/liriliri/echo/pull/33) |

上游 PR #33 在上游仍开放，但相同触控坐标修复已通过本仓库 PR #1 合入；两边状态分别记录。

## 本仓库 PR

| 编号 | 归档状态 | 标题 / 原始记录 |
| --- | --- | --- |
| #1 | 已合并 | [fix: 修复鸿蒙投屏触控坐标偏移并明确分辨率比例](https://github.com/MonsterXia/scrcpy-harmony/pull/1) |
| #2 | 已合并 | [docs: 建立项目基础 skill 和 AGENTS 入口](https://github.com/MonsterXia/scrcpy-harmony/pull/2) |
| #3 | 已合并 | [ci: 添加 PR test/lint 必需检查并升级 Electron 45](https://github.com/MonsterXia/scrcpy-harmony/pull/3) |
| #4 | 已合并 | [fix: remove Bash dependency from Windows distribution builds](https://github.com/MonsterXia/scrcpy-harmony/pull/4) |
| #5 | 已合并 | [ci: require Windows installer packaging on pull requests](https://github.com/MonsterXia/scrcpy-harmony/pull/5) |
| #6 | 已合并 | [ci: verify installed Windows application startup on PRs](https://github.com/MonsterXia/scrcpy-harmony/pull/6) |
| #7 | 已合并 | [ci: verify macOS packaging and startup on arm64 and Intel](https://github.com/MonsterXia/scrcpy-harmony/pull/7) |
| #8 | 已合并 | [将应用更名为 Scrcpy Harmony 并建立独立发布入口](https://github.com/MonsterXia/scrcpy-harmony/pull/8) |

## 本地性能专项

2026-10-24 投屏低帧率专项的来源、原生接口参考与本机实测见[无 Java 视频记录](screencast-video-design.md)，最终[脱敏帧计数](screencast-native-video.json)。它是当前工作分支的证据，不代表已发布版本或其他设备兼容性。

同日后续[原生库自动部署记录](native-video-deployment.md)补充官方归档来源、固定资源清单、独立审查处理及原库缺席验证；[部署后脱敏帧计数](screencast-native-deployment.json)对应正式上传的候选库，不沿用第一阶段预装库数字。

用户实测后的[窗口比例适配记录](screencast-window-fit.md)包含默认黑边根因、首帧自动调整及[真机几何与计数](screencast-window-fit.json)，保留重启过程中停止请求挂起的独立边界。

后续[首帧等待修复](screencast-first-frame-recovery.md)定位冗余 JPEG stop、控制服务隐式初始化和 TCP 未结算请求，记录故障回归及[最终真机打开/重开/缩放计数](screencast-first-frame-recovery.json)。

## 解除 fork 的核验

解除前后仓库 ID 均为 `1426959270`；解除后 API 返回 `fork: false` 且不再包含 parent；master 保持为 `d672f8954d96ad3511527d074d312077fa8e4eee`，原有 8 个 PR 仍可访问。平台元数据可能丢失的事前警告，没有在这 8 个 PR 上发生。

基线时本仓库无独立 Issue，Issues 功能关闭。该状态按归档快照保留；2026-10-21 已通过 M0-1 启用 Issues，并修正 GitHub About 与主页链接，当前验收结果见 [RUNBOOK](../../RUNBOOK.md#m0-1-验收记录)。

## 2026-10-24 投屏初始化耗时证据

[启动优化记录](screencast-start-latency.md)汇总真实分段探针、控制初始化并发失败记录和最终 Electron 可见首帧/FPS。基线约 10.93 秒；最终完全重建无缓存链路 5.59 秒，实际应用复用健康控制及兼容提示后首帧 2.33 秒。来源是本机生产模块、实际应用及已连接真机，不代表全新手机或其他固件已通过。

## 2026-10-24 无缓存后台准备

[后台准备与点击验收](screencast-preparation.md)：生产模块强制重建、独立缓存探针的准备时间/取流次数/CPU ticks，与实际 Electron 点击至 Canvas、TTL 清理、活动重启及 FPS 分开记录。最终应用点击 603 ms，后台准备耗时并未消失；当前固件实测，不外推为全部新手机秒开。

## 2026-10-24 投屏工具栏交互

[工具栏默认隐藏与毛玻璃修正](screencast-toolbar.md)记录用户两次截图反馈、展开/收起行为、定向测试和实际 Electron 几何验证。首版背景缺失曾影响可读性，不能仅凭布局检查当作视觉验收。

工具栏记录后续补充整条面板统一玻璃层：用户指出前版底色过厚后修正透明度与模糊，实际 Electron 验证浅/深主题的面板背景、内部透明与图标色；不将此前行为测试记为再次执行。

工具栏记录继续补充 2 秒自动收起、交互期间暂停、28 项定向测试及实际 Electron 事件验证；首轮原生输入复核差异亦保留。

工具栏记录追加空闲入口隐藏与右上角唤起：30 项定向测试，实际 Electron 原生鼠标序列及隐藏时 Canvas 命中验证。

工具栏记录新增 160ms 过渡的实际 Electron 中间透明度、快速反向切换、输入禁用与减少动态效果验收；保留首帧探针超时记录，未据此声明启动性能。

工具栏记录继续追加用户箭头截图要求的左上角标题栏入口：portal 与局部 no-drag 热区、30 项回归、实际 Electron 鼠标序列/截图/窄窗口几何验证；macOS 与系统级拖窗仍待验收。

同一记录补充分辨率选择框：实际 Electron 支持可样式化 select，深浅毛玻璃菜单截图与生产链路50%/100%尺寸切换已检查；提示 H.264 整数缩放档位的实际语义，未声称所有百分比均精确生效。

后续精简为原画/流畅两个有效档位，记录旧配置映射、33项回归与实际应用两档尺寸切换；此前六个百分比是历史阶段，当前界面不再展示。

工具栏记录追加实际格式/Canvas FPS显示的63项回归、真机采样对照、收起停采样和窄窗口验证；同时记录用户指出的重复箭头和垂直不齐根因及最终截图/控件中心一致证据。JPEG显示未在真机强制回退验收。

## 2026-10-25 键盘输入与向手机粘贴

[PR #58](https://github.com/MonsterXia/scrcpy-harmony/pull/58)对应最终交付，记录新上下文完整提交审查、104 项独立回归及最终 CI/合入状态。下方未提交状态和测试数量分别对应历史阶段。

[输入独立审查](screencast-input-review.md)记录本轮四项确认缺陷、修复与复核、578 项应用回归、8 项实际 Electron 生命周期、类型检查限制及真机前置状态失败；最新脱敏结果见[审查验证统计](screencast-input-review-verification.json)。

随后按用户要求移除工具栏 T 和闲置的旧输入 IPC；[工具栏记录](screencast-toolbar.md)新增 25 项定向回归、三部分构建、8 项 Electron 生命周期和真实应用按钮/桥接检查，保留此前阶段历史数据。

同日用户要求隐藏快捷键融合为普通 Ctrl+C→Ctrl+V；[融合验证](screencast-input-fusion-verification.json)保存最终 585 项应用测试和实际 Windows 自动来源切换、空剪贴板、菜单回调、本次桌面剪贴板恢复结果。实现使用只读文本快照，限制及初次探针差异记在下方文档中，不代表双向剪贴板同步。

[键盘与剪贴板记录](screencast-input.md)保存用户最终范围、输入链路/快捷键、独立审查回归、579 项应用测试及当前 Windows 真机合成文本与全屏验收。保留签名拒绝、成功响应误报、XML 验收误报及测试剪贴板恢复失败的事实。手机到电脑复制按用户要求延期，其他平台和人工 IME 候选窗未验收。

## 2026-10-24 帧率参数与流中断恢复

[PR #56 审查与修复](screencast-pr56-review.md)保存新上下文独立审查的三个确认问题、复现与回归、首轮 CI 许可校验失败原因及修复后本地验证。最终提交审查和 CI/合入状态见该 PR；历史“未提交”条目仅描述当时阶段，不代表当前 PR 状态。

[帧率与意外降级记录](screencast-fps-tuning.md)及[脱敏统计](screencast-fps-tuning.json)分别保存原应用、独立编码流与更新后实际应用计数：原分辨率约 34→60 FPS。包含独立探针/应用时间重叠时失败与 JPEG 降级、一次原生重连修复、实际视频 TCP 中断后 2.695 秒恢复的证据，不外推为物理拔插或全部固件通过。参数参考官方 HOScrcpy API 文档固定 commit，桌面无 Java。


## 2026-10-29 桌面残留会话阻塞投屏

来源为用户截图、已安装应用真实 IPC 失败、当前连接手机的 ps/stat/socket 证据，以及[专项修复记录](screencast-orphan-recovery.md)。新机制的开发构建和最终安装路径均完成同 profile 强制退出/重启及真实 Canvas 验收；旧版无记录残留经单独精确核验清理，不归功于新自动回收。最终安装包、独立复审、回归统计与未覆盖边界以专项记录为准。


[PR #72](https://github.com/MonsterXia/scrcpy-harmony/pull/72) 合入复审补充：确认 `fport ls` 同时返回 Forward/Reverse 后，修复合法 Reverse 清单导致恢复拒绝的问题；五个新增故障/成功分支有修复前失败及修复后通过证据。复审 finding 已关闭，最终 CI 和合入状态见 PR，先前本机安装哈希维持其原验收范围。

2026-11-03 连续实施结果：UI-1～6源码、串行阶段审查、整分支审查及三项P2单轮修复复核完成。最终运行源码d717ece应用886/886、Licia两模式各606/4、lint/i18n及完整build通过；本地1.0.5-dev.0 arm64 DMG复制签名启动通过。交付入口为[草稿PR #81](https://github.com/MonsterXia/scrcpy-harmony/pull/81)及[验证记录](v1.0.5-ui-validation.json)；远端和人工验收以各自证据为准，未合入或发布。

2026-11-16 Agent 自动化：用户授权连续实施共享服务/CLI/MCP，最终本地候选源码4c37ba6，见[维护记录](agent-automation.md)、[需求与验收交接](../scrcpy-plus/automation/acceptance.md)。真实Harmony只读工具和截图证据与模拟Electron/MCP证据分开；完整真机/Windows不标记验收完成。

2026-11-16 Agent 自动化真机续验：源码 `0eed41c`，来源为用户已连接并静置的Android/Harmony、产品CLI和隔离Electron。清理超时实测根因、同lease恢复、17轮修复后清理（最终构建4轮）、双端输入/双owner/端口规则生命周期，以及独立审查竞态修复见[专项报告](agent-automation-device-acceptance-2026-11-16.md)和[脱敏证据](../scrcpy-plus/evidence/agent-automation/device/2026-11-16/verification.json)。iOS按用户要求暂缓，旧阶段失败记录不覆盖。

2026-11-16 安卓失败与Codex续验：来源为用户失败截图、本机USB claim探针、现有ADB目标状态、用户授权反馈与真实Codex app-server；源码 `1f48fbd`。35工具、双端PNG/XML、租约与GUI共享、现场销毁窗口回调修复及失败记录见[专项报告](agent-automation-android-codex-2026-11-16.md)和[脱敏证据](../scrcpy-plus/evidence/agent-automation/codex/2026-11-16/verification.json)。用户进一步授权开发中关闭日常安装版；最终保留源码构建双端投屏，未替换安装。

同轮HAP补查沿[历史签名包哈希](hap-install.md)在桌面找到1.0.0/1.0.1；手机已有1.0.1，补产品CLI同版本覆盖/启动/停止，保留既存数据；证据并入本轮Codex专项，首次/升级/破坏性矩阵未冒充通过。

- 2026-11-16：多端投屏统一深浅样式、概览整合 Android/Harmony 选择与五秒闪烁修复，见 [维护记录](mirror-workspace.md)。

2026-11-16 用户追加授权按项目规范提 PR，并在审查、CI 通过后合入；本轮即时语言切换、多端投屏和概览统一由 [PR #89](https://github.com/MonsterXia/scrcpy-harmony/pull/89) 交付，审查修复及最终门禁见 [维护记录](mirror-workspace.md#pr-交付)与 [PR 持续状态](https://github.com/MonsterXia/scrcpy-harmony/pull/89#issuecomment-6912315624)。未公开发行。

- 2026-11-16：用户授权 WDA + ReplayKit iOS USB 接入，并明确先完成代码/自动验证。固定 [droidrun/WebDriverAgent 8ce9d6f](https://github.com/droidrun/WebDriverAgent/tree/8ce9d6f528e6f6c01bc0fa903b33555842d43571)，归档哈希/许可证见 `vendor/ios-wda`；[专项记录](ios-usb-wda.md)区分未签名编译、模拟自动验证与待办真机验收。方案参考 [mobilerun](https://github.com/droidrun/mobilerun)，实现未使用闭源 mobilerun-ios 二进制。

- 2026-11-17：按用户授权完成 iPhone 13 的 WDA 签名安装和 USB 截图/点击/Home、ReplayKit 基本播放及模式切换；首次联网验证规则参照 [Apple provisioning updates](https://developer.apple.com/help/account/provisioning-profiles/provisioning-profile-updates)，实际结果及剩余矩阵见 [iOS 维护记录](ios-usb-wda.md) 与[脱敏真机证据](../scrcpy-plus/evidence/ios-usb-wda-2026-11-17/verification.json)。

2026-11-17 用户在全量独立审查后要求“修复”。本轮处理五项确认问题及验证中发现的相邻错误收口；设备端补丁、自动验证与真机证据见 [iOS 审查修复](ios-review-fixes-2026-11-17.md)。
- 2026-11-16：用户优先要求在概览选择 iPhone 并读取信息；USB lockdown 与正式 Electron IPC 真机读取结果、双语 UI 和回归见 [iPhone 概览维护记录](ios-overview.md)。无需 WDA，未将此验收扩展为截图/控制成功。

- 2026-11-16 用户追加授权更新已安装应用并打开 iPhone 概览：完整构建/打包、备份、签名和安装后启动校验，以及真实安装版界面观察见 [安装记录](ios-overview.md#用户授权更新安装版) 和 [安装证据](../scrcpy-plus/evidence/ios-overview-2026-11-16/local-install.json)。

- 2026-11-18：用户要求正式出包自动签名、公证，同时保持 PR 快速检查。来源为既有本机 Developer ID 公证验证、electron-builder 26 锁定源码和 GitHub environment 实际配置；实现与验证状态见 [CI 分发签名](macos-release-ci.md)。

- 2026-11-18 CI 签名验收：PR #100 与首次 master Release Build 均成功，下载产物独立复验通过；运行链接、哈希、App/DMG 公证及 Gatekeeper 结果见 [结构化证据](evidence/macos-release-ci-20261118.json)。未公开发行。

- 2026-11-18：用户明确要求发布下一个开发版本；以 a5ddade 为功能基线，经 PR #102 正常门禁合入，以固定源 229c39b 完成两平台 Release Build 和全部附件重下载，于 18:14:43（UTC+8）公开 1.0.5-dev.3 Pre-release；Mac 已正式签名公证，Latest 仍为 1.0.4。实际验证和设备边界见 [发行记录](../releases/prereleases.md#v105-dev3)。

- 2026-11-19：用户授权将本机 Scrcpy Plus 更新到刚发布的 dev.3，保留配置并验证启动。旧应用及配置已备份，公开包摘要、安装信任、隔离启动与原配置主窗口验收通过，应用保持运行；见[证据](evidence/dev3-local-install-20261119.json)。

- 2026-11-19：用户要求清理全部备份开发版及旧发布应用，只保留最新版本。154 项旧/重复应用与发行文件已移入废纸篓；保留 dev.3 安装、最新发行附件、配置及凭据，复验通过，见[清理证据](evidence/old-versions-cleanup-20261119.json)。
