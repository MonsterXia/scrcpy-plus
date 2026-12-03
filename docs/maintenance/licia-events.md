# Licia 事件与就绪模块

## Emitter

基线 `58226997`。主进程 HDC shell、hdckit 的连接、跟踪、日志和 UiDriver，以及 Luna toolbar、modal、logcat、virtual-list、performance-monitor 均使用此深路径。Logger、Store、State 等遗留模块通过 `extend` 和 `callSuper` 初始化。独立的事件方法复用现有 Class 构造协议和已迁移的 once，保留 Licia 的 MIT 声明和来源。

每次派发使用当时的监听器快照，重入派发可以看到刚登记或移除的监听器。off 只删除第一个相同引用。once 包装器在进入用户回调前消耗调用机会，抛错也不再运行。已清空数组与尚未登记的事件有不同的 emit/off 返回值。类型入口沿用既有的链式签名。

macOS arm64、Node 22.22.3 的复验如下。

| 范围 | 方法与结果 |
| --- | --- |
| 基线与候选 | `node --test test/licia-emitter.test.cjs` 在旧输入、独立实现和另外生成的 fallback 包各通过 3 项。覆盖同步递归、回调接收者、异常、重复引用、空键清理、mixin、旧式构造及子类。 |
| 实际包 | 加上 Luna toolbar、modal、stream-entries、performance-monitor 和 hdckit hilog、channel、discovery 的契约共 31 项通过。由 jsdom 驱动组件的 CJS/ESM 入口。 |
| 生成与类型 | `npm run build:vendor` 生成深路径 JS 和声明。严格 TS 消费样例通过深路径、node、browser、根类型导入及继承。Node 索引与深路径引用相同。无头 Chrome 分别加载常规和 fallback 的完整 browser 索引并执行递归 once。 |
| 构建 | 主进程、preload、renderer 三个 Vite 生产配置和 lint、i18n 通过。Licia 常规和 fallback 各 606 项通过、4 项外部夹具待执行。 |

回退本批并重建 vendor 可恢复旧 Emitter。下一项为投屏窗口等待首个 captureScreen 信号的 Readiness。Dispatcher 与 State 的公开调用契约另批验证。

## Readiness

基线 `247bb078` 已包含 Emitter 的合入提交 `365b362d`（[#252](https://github.com/MonsterXia/scrcpy-plus/pull/252)）。投屏窗口在构造 ScreencastClient 时等待 captureScreen，画布实际绘制首帧后发信号。每个实例按任务名共享等待状态；同名信号可重复发送。状态查询同步返回，等待者通过原生 Promise 按微任务顺序恢复；回调接收与输入等长的结果数组。回调的返回值、异步结果及异常通过各自的 Promise 传递。

| 复验 | 结果 |
| --- | --- |
| 旧输入与新包 | 4 项专项覆盖跨任务等待、重复信号、迟到订阅、回调失败、空任务、普通对象继承键以及逐项取值时发生重入的数组。保留 CommonJS Class 构造协议与既有签名。 |
| 投屏调用 | `node --test test/licia-readiness.test.cjs test/screencast-lifecycle.test.cjs` 共 43 项通过。运行真实客户端，通过合成事件覆盖首帧绘制与销毁后迟到的帧。 |
| 生成入口 | 常规及独立 fallback 包分别通过 4 项专项、深路径及三个索引的严格 TS 消费检查、Node 索引引用核对和无头 Chrome 完整 browser 索引的等待/信号测试。 |

单独回退本批并重建 vendor 即可恢复旧 Readiness。后续验证 Dispatcher 的分发顺序、嵌套调用和错误状态，以及 State 的动态转换和 Promise、Tween 消费者。

## Dispatcher

本批从 `50d5d7dc` 开始，在主干 `23baf8da` 上复验。该基线已包含 [Readiness #260](https://github.com/MonsterXia/scrcpy-plus/pull/260) 的合入提交 `d74c7b24`。Dispatcher 通过 Licia 深路径、Node 与 browser 索引公开。应用、hdckit、Luna 和构建脚本中未找到直接调用。

注册令牌沿用全包的 uniqId 序列。分发和 waitFor 共享本次已调用的令牌，循环依赖只调用一次。回调以注册表为接收者。嵌套分发复用同一实例的状态；回调抛错后仍可观察到分发中，下一次成功分发会清除该状态。JS 的 register 返回字符串，已有 TypeScript 声明为 void，本批保留了这两个入口各自的行为。

在旧输入、常规及独立 fallback 运行 `test/licia-dispatcher.test.cjs`，各通过 6 项。覆盖注册顺序、waitFor、嵌套、取消注册、异常恢复、分发外调用、冻结注册表后的注册与移除，以及接收者拒绝写入载荷时的状态。常规与 fallback 的严格类型样例覆盖深路径及三个索引，并在 Node 和无头 Chrome 通过完整索引运行实际 Dispatcher。回退本批并重建 vendor 可恢复旧 Dispatcher。

## State

基线为 `20838966`。Licia Promise 通过 State 记录是否已兑现或拒绝，Tween 用它控制播放和暂停。构造器按配置创建实例方法。调用转换方法时读取接收者的当前状态，转换成功后先写入新状态，再同步派发事件；非法转换向同一实例派发 error。构造时保存目标状态和来源数组的引用。

6 项契约测试覆盖代理数组遍历、事件重入、转借方法、修改来源数组、取值器的执行顺序、监听器抛错和两个实际消费者。旧版、常规构建和隔离的 fallback 构建均通过。两种候选构建分别通过严格 TypeScript 深路径、Node、browser 与根类型消费检查，Node 索引和 Chrome 的完整 browser 索引也能使用同一构造器。全量应用测试 1894 项通过，Licia 的两种模式各通过 606 项，另有 4 项依赖外部夹具。回退本批后重新构建 vendor 即可恢复原有实现。
