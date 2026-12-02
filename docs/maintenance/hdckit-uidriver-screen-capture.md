# UiDriver 的 JPEG 捕获命令

基线为 #186 合入后的 `0a0c86679a9e41fb10a0409857686f0f2c94b1a6`。本批依据 hdckit 0.12.1 的生成声明、桌面 CaptureUiDriver 的启动预览与恢复调用，以及基线包的受控 RPC 应答，独立实现 ScreenCapture。范围包括 UiDriver.startCaptureScreen、stopCaptureScreen 及 clearStoppedCapture 的监听清理。新模块和这三处捕获接线列入 MIT notices。其余 UiDriver 代码、Licia 事件接口及设备代理的历史来源仍见 vendor/manifest.json。

## 命令契约

| 行为 | 基线与候选共同结果 |
| --- | --- |
| 开始 | 向 hypiumApiHelper 发送 Captures.startCaptureScreen。默认超时 10 秒。省略参数时发送空 options，按原有 TypeScript 声明，显式配置为 `{ scale: number }`。JavaScript 运行时保留所传对象身份与附带字段。scale 小于等于 0 或大于等于 1 时原地删除，小数 0.25 原样发送。 |
| 帧与并发开始 | 收到开始应答才订阅 message，以应答的 sessionId 匹配并传递原 Buffer。两个在途开始均发送请求，先应答者取得监听，后应答者收到原有重复开始错误。开始失败可再试。 |
| 停止 | 即使没有监听也发送 Captures.stopCaptureScreen，参数为空对象、超时 3 秒。等待期间或失败后仍投递旧会话帧，成功时只移除本次捕获的监听。两个公开方法成功时均返回 Promise<void>。 |
| 恢复与对照脚本 | 桌面在确认旧控制进程已结束后调用 clearStoppedCapture。原事件总线仍接收订阅，子类可跟踪监听的所有权。JPEG 对照脚本按它自己收到的开始和停止确认决定最终清理。在模拟驱动上，开始失败、首次停止失败、正常结束三条路径分别调用停止 0、2、1 次。 |

## 主机验证与复现

2026-12-02，macOS arm64，Node 22.22.3，npm 10.9.8。在专用工作树重新编译基线包后，先运行新增的三个契约用例，全部通过。基线 dist/hdc/UiDriver.js 的 SHA-256 为 `10f1ce038e0abb0b6081716eaa879bf9ed4fa9314d540c04fa4fe03aa50cfeaf`。复查基线时将候选的 test/hdckit-screen-capture.test.cjs 复制到有本地依赖的基线检出，执行以下首条命令及该单套测试即可。

```sh
node --input-type=module -e "import {buildPackage} from './script/lib/vendor-build.mjs'; await buildPackage('vendor/packages/hdckit')"
npm run build:main
npm run lint
node --test --test-concurrency=1 test/{hdckit-screen-capture,uitest-stream,uitest-connection,capture-sessions,native-video-stream,native-video-protocol,probe-forward}.test.cjs
```

候选七套共 111/111 通过，无跳过。新契约从包入口构造 UiDriver，在 sendMessage 边界控制应答、异常及顺序。现有回归补充本机回环 TCP、控制超时、桌面捕获会话和原生视频切换。lint 和主进程生产构建通过。本次 dist/main/index.js 的 SHA-256 为 `4ab8fc8495bdb24445e52ca232e09cc8a4f4fe36628d1bdd28de03f7cf35f07a`。

以下命令从 tgz 重跑同一契约，只从检出目录解析两个运行依赖。实测解包入口 3/3 通过。严格 TypeScript 检查覆盖新模块及解包声明的两个公开方法签名（回调 Buffer、可选 scale 配置和 Promise<void>）。

```sh
pkgdir=$(mktemp -d)
npm pack ./vendor/packages/hdckit --ignore-scripts --pack-destination "$pkgdir"
mkdir -p "$pkgdir/node_modules/hdckit"
tar -xzf "$pkgdir/hdckit-0.12.1.tgz" --strip-components=1 -C "$pkgdir/node_modules/hdckit"
for pkg in execa licia; do ln -s "$PWD/node_modules/$pkg" "$pkgdir/node_modules/$pkg"; done
cp test/hdckit-screen-capture.test.cjs "$pkgdir/"
node --test "$pkgdir/hdckit-screen-capture.test.cjs"
shasum -a 256 "$pkgdir/hdckit-0.12.1.tgz"
```

本次 tgz 的 SHA-256 为 `231a017da8410b2845d1e18c074b9d1f10abe60211e76127c0d038d3791b06b2`。后续批次可处理布局、屏幕尺寸、手势、输入及连接和 daemon 生命周期。Windows、真实设备 JPEG 流、断连恢复及安装版仍待验证。回退本组件提交并重建 hdckit 和主进程即可恢复基线路径。

PR 复核补充了同时停止同一会话的回归：较早发出的停止请求迟到时，只能解绑发起时的监听。新会话已取得的监听继续接收其帧。探针遇到开始应答的传输错误会提示先核实设备状态；全局停止命令没有会话参数，在没有取得捕获确认的情况下可能中断其他客户端。
