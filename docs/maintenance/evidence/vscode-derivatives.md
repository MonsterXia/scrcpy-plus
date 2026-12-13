# 终端与标题栏中的 Microsoft 署名

2026-12-13，基线 `f872aef9`。按[桌面声明清单](../../../vendor/desktop-notices/reviewed.json)和[锁文件](../../../package-lock.json)核查。**六个包的七份入口源码映射中，25 处 Microsoft MIT 头对应 21 份不同的源文件，全部与直接上游的固定发布提交相符。** 现有[终端补充署名](../../../vendor/desktop-notices/embedded/@xterm+xterm@5.5.0.txt)、[标题栏补充署名](../../../vendor/desktop-notices/embedded/custom-electron-titlebar@4.4.1.txt)及包级许可继续保留。

## 实际使用范围

[终端组件](../../../src/renderer/main/components/shell/Term.tsx)加载 xterm 及四个插件。[主进程](../../../src/share/main/index.ts)和[窗口入口](../../../src/share/main/lib/window.ts)使用标题栏的 `/main` 导出，[预加载](../../../src/share/preload/preload.ts)使用根导出。计数对应 npm 入口的源码映射，压缩和摇树后具体保留的代码仍以[成品检查](../desktop-notices.md)为准。

| 锁定版本 | 映射 | Microsoft MIT 头 / 映射项 | 核对结果 |
| --- | --- | ---: | --- |
| @xterm/xterm 5.5.0 | `lib/xterm.js.map` | 5 / 87 | 两个依赖注入文件及三个装饰渲染文件 |
| @xterm/addon-canvas 0.7.0 | `lib/addon-canvas.js.map` | 1 / 34 | 与主包同一份 [ServiceRegistry.ts](https://github.com/xtermjs/xterm.js/blob/9ba6c00a195c95fcf8292a2b9084d91450e5daae/src/common/services/ServiceRegistry.ts) |
| @xterm/addon-webgl 0.18.0 | `lib/addon-webgl.js.map` | 1 / 34 | 与主包同一份 ServiceRegistry.ts |
| @xterm/addon-fit 0.10.0 | `lib/addon-fit.js.map` | 0 / 2 | 未检出 Microsoft 头 |
| @xterm/addon-unicode11 0.8.0 | `lib/addon-unicode11.js.map` | 0 / 7 | 未检出 Microsoft 头 |
| custom-electron-titlebar 4.4.1 | `main/index.mjs.map` | 2 / 8 | color.ts 和 platform.ts 均在下一行中重复 |
| custom-electron-titlebar 4.4.1 | `index.mjs.map` | 16 / 29 | `src/base/browser` 4 份、`src/base/common` 11 份及 `src/titlebar/themebar.ts` |

## VS Code 的对照范围

- xterm 的 ServiceRegistry.ts 和 [InstantiationService.ts](https://github.com/xtermjs/xterm.js/blob/9ba6c00a195c95fcf8292a2b9084d91450e5daae/src/common/services/InstantiationService.ts)明确说明设计参考 VS Code。可对照 [createDecorator](https://github.com/microsoft/vscode/blob/07f8a514cd947d774e8c77664fd2a223d5407878/src/vs/platform/instantiation/common/instantiation.ts)、[ServiceCollection](https://github.com/microsoft/vscode/blob/07f8a514cd947d774e8c77664fd2a223d5407878/src/vs/platform/instantiation/common/serviceCollection.ts) 和 [InstantiationService](https://github.com/microsoft/vscode/blob/07f8a514cd947d774e8c77664fd2a223d5407878/src/vs/platform/instantiation/common/instantiationService.ts) 的依赖登记、服务集合及构造参数处理。另三个装饰渲染文件保留 Microsoft 署名，文件头未标明来自 VS Code。
- 标题栏的 [color.ts 第 526–605 行](https://github.com/AlexTorresDev/custom-electron-titlebar/blob/89dee39a7c91c40ad2dbc83b37f734db4137fe30/src/base/common/color.ts#L526-L605)与 [VS Code 第 863–942 行](https://github.com/microsoft/vscode/blob/07f8a514cd947d774e8c77664fd2a223d5407878/src/vs/base/common/color.ts#L863-L942)逐行去除首尾空白及末尾分号、跳过空行和以 `/` 或 `*` 开头的行后，连续 65 行一致。[linkedList.ts 第 36–48 行](https://github.com/AlexTorresDev/custom-electron-titlebar/blob/89dee39a7c91c40ad2dbc83b37f734db4137fe30/src/base/common/linkedList.ts#L36-L48)与 [VS Code 第 46–58 行](https://github.com/microsoft/vscode/blob/07f8a514cd947d774e8c77664fd2a223d5407878/src/vs/base/common/linkedList.ts#L46-L58)同法匹配 10 行。
- xterm 插件的 TextureAtlas.ts 和标题栏菜单包含 VS Code 问题链接。仅凭问题链接不推定代码复制。其余受查桌面依赖中搜索 `microsoft/vscode`、`Visual Studio Code` 和 `VS Code`，另见 Vite 的编辑器启动路径。字符串扫描无法识别所有无署名片段。

两个直接上游未指明采用的 VS Code 历史提交。[VS Code 许可原文](https://github.com/microsoft/vscode/blob/07f8a514cd947d774e8c77664fd2a223d5407878/LICENSE.txt)的 Git blob 为 `0ac28ee234d232ac0691f39cebf95bf6b2a763a5`，全文已收入终端补充署名。此修订用于比对。21 份实际源码各自带有 Microsoft 版权行和 MIT 许可头。

## 复验方法

1. 读取 npm 对应版本元数据的 `gitHead`。按锁文件 `resolved` 获取归档，核对六个 `integrity` 的 SHA-512。各包的 LICENSE、上述七份映射及对应 JS 或 MJS 均与本地安装内容逐字节相同。直接上游为 [xterm.js 9ba6c00a](https://github.com/xtermjs/xterm.js/blob/9ba6c00a195c95fcf8292a2b9084d91450e5daae/LICENSE) 和 [custom-electron-titlebar 89dee39a](https://github.com/AlexTorresDev/custom-electron-titlebar/blob/89dee39a7c91c40ad2dbc83b37f734db4137fe30/LICENSE)，两项目的 LICENSE 与各自包内原件一致。
2. 按映射中 `sources` 与 `sourcesContent` 的对应下标取出含 `Microsoft Corporation` 的文件。保留从 `src/` 起的路径，核对补充署名内有该路径，原文件头含 Microsoft MIT 声明。将 UTF-8 原文用 Git blob 算法计算 SHA-1，逐一对照固定提交的同路径对象。
3. 用 `路径 + 一个空格 + 小写 Git blob ID` 拼接每行，去重后按字典序排序，行尾均用 LF，含末行。21 行 UTF-8 文本的 SHA-256 为 `8cbdf561466fed6feb346b02139fab8fb564adaf379ab4c6a43f62883d25fe10`。
