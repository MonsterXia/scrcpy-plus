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
