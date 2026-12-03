# Licia 编解码深路径

## 截图字节转换

从主线 `4a4b2297` 的深路径声明、上游用例、调用参数和生成包的可观察行为独立实现 `base64` 与 `convertBin`。两份 TS 经现有生成器产生 CommonJS 和类型声明。原始导入哈希和 Licia MIT 署名保留在 manifest 和包内 LICENSE。本批新增的项目 MIT notices 只列这两个深路径。

截图面板用解码后的长度显示图片大小，将数据转换为 Blob 下载。主窗口剪贴板工具将同一数据转为 ArrayBuffer，共享剪贴板工具也使用 ArrayBuffer。两个深路径在主窗口 renderer 的 Vite 生产包中均有实际输出，主进程与 preload 未包含这两个模块。现有 dataUrl 仍用于拼装预览与解析剪贴板图片。

- 基线和候选对比 16,632 项输出，包括填充、非字母表符号和按一个、两个、三个数值元素编码。公开声明接受 ArrayBufferView，实际 convertBin 接受 Uint8Array 与 Buffer 切片，保留独立副本；其他视图如 DataView 返回 undefined。Chrome 中基线和候选各将 PNG 头部经 Blob、FileReader、ArrayBuffer 转回同一 Base64。
- 在 macOS arm64、Node 22.22.3 下执行 `npm run build:vendor`，`node --test --test-concurrency=2 test/*.test.cjs` 通过 1,645 项。包括截图下载和剪贴板数据、跨上下文字节视图、填充及错误输入。最初复用的依赖缺少锁文件指定的本地 Luna 链接，并行测试中有期限测试超时；补齐链接后降低并发，全部重跑通过。
- `node script/test-licia.mjs` 与追加 `--fallback` 各 606 passing、4 pending。定向的 7 个上游用例通过。lint（含 i18n）、三个 Vite 生产构建及 vendorNotices 输出核对通过。使用合成字节与浏览器实际 Blob API，未做真机截图验收。

独立审查复现了宽数值与稀疏数组尾组、浏览器兼容 Buffer 的索引副本及跨窗口构造器三处差异。修订后新增两项回归，另与基线对照 392 组宽元素样本。数值查表也消除了初版 Base64 解码在大图上的退化：同进程 4 MiB 随机数据，预热后基线两次均为 22 ms，修订版为 21、15 ms。此为 Node 单次样本，未测设备截图延迟。严格 TypeScript 消费样例通过深路径和 Node/browser 类型入口核对。

回退本批并重新构建 vendor 即可恢复两份旧 JS。下一批核对截图 data URL 的格式、字符集和转义，再继续 UTF-8、hex、UCS-2 和字节转换助手。安装包和 CLI 的同源验收见 [MIT Runbook](mit-runbook.md)。

## 截图 data URL 与 URI 转义

前一批 [PR #237](https://github.com/MonsterXia/scrcpy-plus/pull/237) 的最终 head 为 `9dd795f4`，CI 与独立复审通过，合入提交为 `849193ce`。

本批从 `74c33679` 的公开声明、调用方、组件用例和生成包行为独立实现 `dataUrl`、`isDataUrl` 和 `decodeUriComponent`。主窗口布局和截图面板用 dataUrl 生成图片预览，截图复制流程会解析 Canvas 导出的 PNG。URI 助手也供 Licia cookie 使用。保留旧输入的 manifest 哈希与原 MIT 授权，新的 notices 只追加这三个深路径。

- 用位置化字符样本、空 MIME、参数顺序、大小写、逗号、二进制输入和 options 写回，共比较 33,242 项基线与候选结果。独立复核另比较 2,505 个字符语法样本。百分号错误恢复按原有替换顺序处理；新增回归覆盖修剪后的 header 和具有 getter 的 options。
- 无头 Chrome 将 2×3 Canvas 导出 PNG，解析后重组 data URL，重新加载的图片保持尺寸和完整地址。macOS arm64 的三项 Vite 生产配置均通过，仅 renderer 产出这三个模块的代码。未做设备端截图或系统剪贴板写入。
- vendor 构建、5 项 data URL 专项和 4 项定向上游用例通过。补齐复用依赖中缺少的锁定 Prettier 后，串行运行全部应用测试通过 1,684 项；Licia 常规、fallback 各 606 passing、4 pending。lint（含 i18n）通过。

回退本批再构建 vendor 可恢复三个旧深路径。接续 URI 及 checksum 调用的 UTF-8、UCS-2、hex 和字节转换。

## 字符、十六进制与字节转换

截图 data URL 的 [PR #256](https://github.com/MonsterXia/scrcpy-plus/pull/256) 已合入 `01e2431e`。恢复中断的字节转换批次时，[PR #271](https://github.com/MonsterXia/scrcpy-plus/pull/271) 已将 `utf8` 和 `ucs2` 合入主干。以 `bae9e45d` 为基线，只保留此前按公开契约独立实现的六个深路径。

| 深路径 | 验证的行为 |
| --- | --- |
| `char`、`hex` | Unicode 码点、越界异常、十六进制宽元素、奇数尾字符以及无法解析的数位。 |
| `strToBytes`、`bytesToStr` | 经主干 UTF-8 模块转换文本，按编码名选择 hex、Base64 或二进制字符串。覆盖代理项、长输入和 typed array。 |
| `bytesToWords`、`wordsToBytes` | 大端有符号 32 位字与字节数组互转。末尾不足四字节时以零补位；独立审查发现的越界索引读取已修复并加入回归。 |

- macOS arm64、Node 22.22.3 下，六个入口与旧构建的 296,608 项返回值及异常对照一致。严格 TypeScript 消费用例通过深路径和 Node/browser 索引；生成的 notices 只新增这六项，并保留上游原始记录。
- 主进程、preload 和 renderer 的三个 Vite 生产配置均构建成功，生成 chunk 中未发现这六项的实际代码。浏览器运行验收单独加载 Licia 的 MD5、SHA-1 和文本转换入口，无头 Chrome 的摘要与 Node 参考结果一致，多字节文本往返通过。
- vendor 构建、lint（含 i18n）通过。应用全量 1,856 项首轮通过 1,854 项，两个 HDC 测试超时。单独串行复跑所在文件 `finite-shell` 和 `memory-deadline`，65/65 通过。Licia 常规 606 passing、4 pending；fallback 首轮 Benchmark 超时，单独重跑完整 fallback 为 606 passing、4 pending。

回退本批并重建 vendor 可恢复六份旧 JS。其他组件的迁移进度及发行验收由 [MIT Runbook](mit-runbook.md) 跟踪。
