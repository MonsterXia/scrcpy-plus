# Electron 桌面运行库

## 发行 ZIP 的许可原文

基线 `21dbe0fe`，Electron 45.0.0，electron-builder 26.15.3。在 macOS arm64 上验证两份官方 ZIP 的 SHA-256 与锁定 npm 包的 `checksums.json` 相同。Windows dev.5 安装器（SHA-256 `1393c7b383f60550c4d7f6168c65bd34dc79fdacf6e2afd086652b80a99b7d46`）的内层 app-64.7z 已保留两份原文。macOS 打包器在应用改名时删除解包目录下的两份原文，本机已有 dev.5 开发包的 Contents/Resources 也缺这两份文件。[运行时下载](https://github.com/electron/electron/releases/tag/v45.0.0) · [打包器源码](https://github.com/electron-userland/electron-builder/blob/37802b5d11ee05b51e168eb6abdc12ab4db1f5d1/packages/app-builder-lib/src/electron/electronMac.ts)

| Electron 45.0.0 | 发行 ZIP SHA-256 | LICENSES.chromium.html 字节数 | HTML SHA-256 |
| --- | --- | ---: | --- |
| Windows x64 | `ae53887a23bb640369c93dbd38c408a2af5c0deb86f2fa76c6c244cb444b7f47` | 5705935 | `7dac8267ac6da8d959cfe88f5f055b18a397f10230380b5329125e167bf5639b` |
| macOS arm64 | `896c3a50b148e89a158dca08a6996a022ddf39b23aac871e107f5b4087f8caa9` | 5598206 | `214152f78cc0b611f63ff8faefcc6670c4605ffbff05f092bb671e6df80ce741` |

两份 ZIP 的 LICENSE 均为 1096 字节，SHA-256 均为 `5154e165bd6c2cc0cfbcd8916498c7abab0497923bafcd5cb07673fe8480087d`。两个 HTML 中均有 ffmpeg、DirectX-Shader-Compiler、SwiftShader 和 Vulkan Loader Components 条目。条目存在只证明上游收录相应声明；各平台最终链接的组件另需映射。

macOS 的 afterExtract 在签名前从本次实际解包目录复制原文到应用 Contents/Resources，文件名为 LICENSE.electron.txt 和 LICENSES.chromium.html。Windows 使用安装目录的同名文件。在 macOS arm64 用上述 ZIP、实际 hook 和 electron-builder 的 dir 目标封装最小 Electron 应用，两份输出逐字节匹配。正常项目安装验收从 NSIS 安装目录或 DMG 中安装的应用读取文件，核对 npm 的 Electron LICENSE 及该平台完整 HTML 的摘要。更新 Electron 时须从新 ZIP 重取摘要。[安装验收](../../script/smoke-app.mjs)

复验时用当前架构对应的 ZIP 运行以下命令。将 NOTICE_DIR 指向上述平台的实际安装目录或应用 Resources。Windows 可在 Git Bash 中执行。

```sh
shasum -a 256 "$ELECTRON_ZIP"
unzip -p "$ELECTRON_ZIP" LICENSE | cmp - "$NOTICE_DIR/LICENSE.electron.txt"
unzip -p "$ELECTRON_ZIP" LICENSES.chromium.html | cmp - "$NOTICE_DIR/LICENSES.chromium.html"
```

回退本项会恢复原 macOS 打包行为，并需同步撤销新增的安装包声明断言。锁定源码、共享库替换和最终签名包的验收仍按组件记录跟进。[dev.5 逐文件清单](dev5-native.tsv)
