# 桌面 preload 入口与设备扩展

## 三个公开桥的初始化

基线 `ff70e6f6` 的 `src/preload/index.ts` 和 Echo `2b1439ff` 的同路径 blob 均为 `466a8e6124e6ead351fe12fea78bd0d40b315016`。共享桥已由 [#120](https://github.com/MonsterXia/scrcpy-plus/pull/120) 交付，详见[共享 preload 契约](shared-preload-migration.md)。本批依据 renderer 的全局变量、共享模块的默认导出、窗口配置及基线首段页面脚本观察，独立编写桌面注册入口。一个静态对象列出三个公开名字和对应实现，入口同步逐项调用 Electron contextBridge，renderer 的全局声明从同一对象推导类型。入口与新增探针遵循[组件 MIT 文本](../../LICENSES/MIT.txt)。桌面扩展 `src/preload/main.ts` 的来源另行追踪。

在 macOS 27.2.1 arm64、Node 22.22.3 和 Electron 45.0.0 上，以相同 Vite 配置分别重建基线与候选。生产文件 `dist/preload/index.js` 的 SHA-256 如下。

| 源码 | SHA-256 |
| --- | --- |
| 基线 | `f7fb62d7ba4fa0caa254aab6a536c96980eb52130e148c51162dde54158c2425` |
| 入口 blob `c7c9916e` | `281a95f126a96b85ab81ebe45d85e3c1d2b089aea5bdd3fc72a87f5053e81eab` |

```sh
node --test test/shared-preload.test.cjs
node --test --test-name-pattern='production preload' test/desktop-vite.test.cjs
npx --no-install vite build --config vite.preload.ts
npx --no-install electron script/check-desktop-preload.cjs
```

首段页面脚本在两次导航中均读到 preload 2、main 108、node 9 个成员，基线与候选输出的完整名称逐字节一致。两个版本均完成跨世界标题修改、临时目录存在检查、IPC 单次调用与拒绝传播、同一回调独立退订。关闭 preload 的对照窗口中，三个全局属性均不存在。两个窗口都开启 contextIsolation、关闭 nodeIntegration，页面读不到 require、process 和 ipcRenderer。设备和失败应答由本地 ipcMain 夹具提供。候选通过 8 项桥接测试、生产 preload 构建测试及 lint/i18n。

还原本批差异并重建 preload 即可回退。下一项按通道分派方式迁移桌面 IPC 扩展，在两个版本上逐项比较方法、参数、类型与应答。Windows Electron 实窗与物理设备仍待对应平台复验。
