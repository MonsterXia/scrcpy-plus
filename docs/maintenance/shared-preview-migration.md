# 文件与视频预览

从主干 `ae55c78` 拆出共享文件预览、视频工具窗和渲染入口。公开桌面方法 `main.showVideo(url)`、`page=video`、初始参数 `videoUrl` 和后续事件 `setVideoUrl` 沿用。基线中从真实主窗口传入可解码 WebM 会创建视频窗，但渲染路由落到设备工作区。现在这一入口加载播放器。通用文件预览此前没有仓库内调用点，新播放器复用它的视频展示。

## 来源和范围

历史 `src/share` 入口来自 electron-share 的 `3d0720b` 导入。实现者只使用公开接口、消费者和行为规格编写了六个含 MIT 标识的文件，范围为 `src/share/main/window/video.ts`、`src/share/renderer/video/` 和 `src/share/renderer/components/FilePreview.{tsx,module.scss}`。[组件许可](../../LICENSES/MIT.txt)随桌面 notices 交付。既有 `src/renderer/main.tsx` 只增加视频路由接线。

图片缩放复用仓库内 Luna Image Viewer 1.1.0，其与 Licia 1.49.0 的来源、提交和原始 MIT 声明随包保留。音频和视频使用 Electron 的 HTML 媒体控件，PDF 使用 Chromium 的 PDF 阅读器。此次变更没有增加锁文件依赖，Electron 及其媒体运行时的分发审计继续由对应发行批次登记。

## 行为和验收

- 同一视频窗更新到最后一次选择的媒体。语言初始化前先接受事件，文档重载后拿到当前 URL。重复打开会还原最小化状态；关闭或直接销毁后可重新打开。正常关闭过程中收到的请求会在关窗完成后打开最新媒体。主进程或页面取消关闭时复用存活的文档。
- 图片滚轮缩放，音频保留播放控制和频谱，视频尺寸按可用窗口适配。PDF 从类型固定的 Blob 打开，替换时回收。文本流按 UTF-8 解码，最多显示十万个 UTF-16 单元；只有超过上限才把末三个单元换成 `...`。切换文件会终止旧请求并释放媒体。
- macOS 27.2.1 arm64、Electron 45、Node 22。用隔离配置和合成文件实测真实桌面 `showVideo`、160×90 VP8 解码、首次加载前连续打开、同文档更新、重载、关闭重开与特殊字符标题。另在组件实窗验收了图片滚轮、WAV 暂停恢复后的频谱、PDF 红色矢量的实际像素、切换后的 Blob 回收、十万字符边界和 HTTP 读取取消。
- 中文和英文空态、错误提示，以及明暗外观均用实际组件核验。Chromium 原生媒体控件的操作标签使用宿主语言。Windows 原生控件、系统编解码器差异和外部设备产生的文件仍待平台抽查。

运行 `node --test test/shared-video-window.test.cjs test/shared-preview-route.test.cjs test/shared-file-preview.test.cjs test/build.test.cjs` 可复验路由与订阅、关窗竞争、文本边界、PDF 类型与回收及桌面声明。实窗可从独立配置的开发实例调用 `main.showVideo` 传入本机合成视频的 file URL，连续打开不同文件、最小化、重载、关闭和重开，从页面实际播放状态核对结果。

单独回退本 PR 并重建 main 和 renderer 即恢复原路由、窗口及预览组件。无用户数据或持久化格式迁移。
