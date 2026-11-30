# 临时停用无线 AirPlay 接收器

基线 `d4b4be2`。从联合候选 `3976cba` 仅提取无线组件。在设备发现、桌面窗口和自动化会话三个入口移除等待接收器。缓存的非 USB iOS 目标没有可用能力，不能创建接收窗口。USB iPhone 保留原设备 key、工作区、WDA 和 ReplayKit 链路。

构建继续编译并校验 Android scrcpy-server。已退出的 UxPlay、PlayFair、libplist 和专用构建桥接可从基线追溯。日常安装包依旧包含 USB binding、三平台设备后端和原许可。构建会清理旧 dist 的接收器，封装器额外排除旧资源路径。上一个版本及其原始第三方声明见[历史制品核对](mit-migration.md)。

## 组件验收

- macOS arm64、Node 22：基线的发现、自动化、窗口及投屏工作区四组测试 96 项通过。候选运行下列六组共 114 项，涵盖旧接收器 key、失败的发现提供方、拒绝打开窗口、USB 会话及夹带旧资源的 dist。主进程、preload 和 renderer 生产构建、i18n 检查通过。独立 CLI tgz 安装通过，MCP stdio 列出 44 项工具。
- 在隔离用户数据和动态 HDC 端口运行双语 Electron UI，英文、简体中文均无接收器按钮，并可选择 USB iPhone。设备及会话 IPC 使用 fixture；运行前将测试进程的 usbmux 连接重定向至临时空 socket。
- USB 真机证据复用 USB 支线的**基线助手复测**。其在同一台已配对 iPhone 上复测基线助手，成功读应用、媒体、共享文稿、Runner 身份和到期状态。本组件对照 `11c9e42` 核过 Python 助手、签名器、WDA 源、usbmux、USB 镜像后端和准备协议的输入，均无差异。候选桌面入口在以上测试中覆盖。此次未独立重测真机视频首帧、首次配对和 Windows Apple USB 服务。[对应版本证据](https://github.com/MonsterXia/scrcpy-plus/pull/123)
- 普通 PR CI 从干净 NSIS 和 DMG 安装并启动应用，检查已安装资源中没有 airplay 目录，Android 服务与 manifest 哈希一致。手动运行相同源码的 CI 并选 `verify_dev5_upgrade`，先核 SHA-256，再实际安装 dev.5，确认旧接收器存在。Windows 对同一安装目录运行新 NSIS；macOS 从新 DMG 替换旧应用包。最后运行相同的安装后检查。结果以该组件 PR 的运行记录为准。

```sh
node --test test/build.test.cjs test/release-pack.test.cjs test/plus-devices.test.cjs \
  test/plus-native-window.test.cjs test/automation-protocol.test.cjs test/plus-mirror-workspace.test.cjs
npm run check:i18n
```

**回退**：撤销本组件，使用恢复后的原生工具链重新构建。旧接收器源代码、随附条款和启动入口随提交恢复；此次未迁移设置或配对数据。发布 MIT 安装包仍须独立验收。
