# mz 和 async-limiter 的改编来源

2026-12-13，基线 `f872aef9`。[锁文件](../../../package-lock.json)和[桌面声明清单](../../../vendor/desktop-notices/reviewed.json)中没有独立安装的 mz 或 async-limiter。两处改编分别随 fs-extra 和 ws 进入主进程，现有声明已包含相应 MIT 原文。下表列出本次用 Windows x64、Vite 6.4.6 的 [main 配置](../../../vite.main.ts)和 `build.write: false` 复验的输入。四项在 `main/index.js` 的 `renderedLength` 均大于零。

| 锁定包位置 | npm 发布修订中的实际文件 | Git blob |
| --- | --- | --- |
| `node_modules/electron-updater/node_modules/fs-extra` 10.1.0 | [lib/fs/index.js](https://github.com/jprichardson/node-fs-extra/blob/0220eac966d7d6b9a595d69b1242ab8a397fba7f/lib/fs/index.js) | `7b025e294cedd546371a5b98fc30c1ae91e4bb00` |
| `node_modules/fs-extra` 11.4.1 | [lib/fs/index.js](https://github.com/jprichardson/node-fs-extra/blob/1e223d3b1e26b7ebef7f402acf0e3b5533cc5833/lib/fs/index.js) | `2dae81843a0d0b89ab5dd2b23488ed2a825a48a9` |
| `node_modules/ws` 8.23.2 | [lib/limiter.js](https://github.com/websockets/ws/blob/b83b6fd762fb4069b1bc24f8aadf77224c6fef6a/lib/limiter.js) | `3fd35784ea9ea59cff8c112b6556a89cde7f7b6f` |
| 同上 | [lib/permessage-deflate.js](https://github.com/websockets/ws/blob/b83b6fd762fb4069b1bc24f8aadf77224c6fef6a/lib/permessage-deflate.js) | `6bcd7beebf71c2fd140e6cf89a32804c4df7aa82` |

## fs-extra 中的 mz

[2017-04-08 引入文件的提交](https://github.com/jprichardson/node-fs-extra/commit/dba0cbb59553bfa7688cc0599e3a2f768696f2cb)标出 normalize/mz、Jonathan Ong 及贡献者。初版 `api` 数组的 30 个方法名及顺序与 [mz 2.6.0 的 fs.js](https://github.com/normalize/mz/blob/10bc91f7f0bb861cc940a078037be64cc166c144/fs.js)完全一致，数组外均有 `mkdtemp` 的存在性检查。fs-extra 用 universalify 包装回调，`exists` 保留原生行为。两个现用版本仍有相同的来源与版权行，`read` 和 `write` 已单独处理，其余 28 个名字都在各自的列表中。

原作者未指定检出的提交。[2.6.0](https://github.com/normalize/mz/blob/10bc91f7f0bb861cc940a078037be64cc166c144/LICENSE) 和后发的 [2.7.0](https://github.com/normalize/mz/blob/f3d4c7933ab03ad60353bacd70663614ab4482e9/LICENSE) 的 MIT 原文均与[仓内副本](../../../vendor/desktop-notices/mz-LICENSE)逐字节一致，Git blob 为 `1835f3d9f5acb61a4dbbcb5f655f74503471d956`。保留两个包的改编头、署名及同一份参考许可。

## ws 中的 async-limiter

[2019-11-29 的移植提交](https://github.com/websockets/ws/commit/950e41a8149255a69a64e9f5dbc1176925a523c2)移除 `async-limiter@^1.0.0` 依赖，加入标明 STRML/async-limiter 来源的本地 `Limiter`。现用代码保留并发上限、队列、待完成计数及完成回调，使用 `add` 和两个 Symbol 方法，省去原队列的 `onDone` 等接口。`permessage-deflate.js` 在压缩与解压入口调用这一队列。

该范围内的两个 npm 版本 [1.0.0](https://github.com/STRML/async-limiter/blob/02c8b498279dc7cc1ecc1c4f6fc9ca320c0ce39b/index.js) 和 [1.0.1](https://github.com/STRML/async-limiter/blob/f3bb66f26e69a5747a6483e32c775a02632020ee/index.js) 的 `index.js` 均为 `c9bd2f9778213d8adbab4c8a17d13e32aa3fc25b`。无法区分当时使用哪个补丁版本。两版 [MIT 原文](https://github.com/STRML/async-limiter/blob/f3bb66f26e69a5747a6483e32c775a02632020ee/LICENSE)及[参考修订](https://github.com/STRML/async-limiter/blob/818bd7e9414734875afe503231550461d987cb6e/LICENSE)的 Git blob 同为 `9c91fb26803ab91013ece7c825691b3c29d3abb6`。[ws 补充声明](../../../vendor/desktop-notices/embedded/ws@8.23.2.txt)逐字节包含这份原文及 Samuel Reed 的署名。

## 复核方法

从 npm 注册表读取上述七个版本的 `gitHead`、`dist.tarball` 和 `dist.integrity`，在内存中复算各归档摘要。对 fs-extra 和 ws 另与锁定摘要、安装目录中的表列文件及 LICENSE 比对。对 mz 和 async-limiter 比对各版本的源码、许可和仓内补充声明。用 `git hash-object --no-filters <文件>` 可复算上表各项，与对应 GitHub 修订的 blob 核对。本轮只确认源码和构建输入，正式安装版仍按[桌面验收](../desktop-notices.md)复验。
