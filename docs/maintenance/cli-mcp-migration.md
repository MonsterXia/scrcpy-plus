# 独立 CLI / MCP 输入与随包声明

下文保留各次审核时的源码路径。当前两个入口从 [src/automation](../../src/automation/) 引用本地连接、手机控制与脚本执行，和桌面共用 [hostFilePublish.ts](../../src/common/hostFilePublish.ts) 发布文件。用 `npm run build:cli -- --metafile-dir dist/cli-audit` 导出当前输入图，[包测试](../../test/automation-cli-package.test.cjs) 会核对两个入口各自实际包含的模块与随包声明。

## 2026-12-12 独立包的 MIT 授权与复验

基线 `c1078a43`。按本次对 Scrcpy Plus 自有实现和文档的授权，`scrcpy-plus-cli` 的两个入口、自有协议实现、随包自动化文档和生成的包元数据采用 MIT。[构建脚本](../../script/build-cli.mjs)将 [LICENSES/MIT.txt](../../LICENSES/MIT.txt) 原文写入包内 `LICENSE`，固定 `license` 为 `MIT`。根清单只提供发行版本号，esbuild 加载该清单时也只暴露 `version`。桌面组合发行许可、历史包及第三方材料的授权范围不变。

### 自有输入的来源

两张输出图与[此前清点](#两条入口的实际输入)的路径一致。剔除零字节重导出后，CLI 有 11 个自有源文件，MCP 有 11 个自有源文件和一项版本值。15 个不同源文件和两份随包文档的引入记录如下。

| 初次引入 | 核对的路径 |
| --- | --- |
| `268fe693` | `src/cli/{client,index,output,start}.ts`、`src/common/automation/{descriptions.json,protocol.ts}`、`src/main/automation/discovery.ts` |
| `34363ca7`、`587d366b`、`a961d971` | `src/cli/{files,profile}.ts`、`src/mcp/index.ts`、`.agents/skills/scrcpy-plus-automation/{SKILL.md,references/commands.md}` |
| `5b9e91ca`、`b43d74ca`、`ddd368dd`、`c74d7e4b`、`783c91f0` | 带 MIT 文件头的 `src/mcp/{base64-format,tools-only-shim,iso-formats}.mjs`、`src/common/automation/wireReader.ts`、`src/main/lib/devices/deviceFileSave.ts` |

上述 17 份文件与已做跨文件 blame 的 `9c11adf8` 逐路径 Git blob 一致。相关 20 次提交的作者字段均为 MonsterXia。该字段仅用于追踪来源。本机缺少部分中间 Git 对象，未完整重跑旧版 blame。另将这 17 份文件去掉行内空白和空行，与 Echo `2b1439ff` 的 `src/`、`script/` 文本，`3d0720b6` 的共享库和图标文本，以及 [#87 与 #109 的七次提交](external-contributions.md)中新增或修改的项目文本逐行比对。历史依赖目录与截图证据目录另计。

单行至少 30 字符的匹配仅见 Node 导入、Windows 条件、计时器类型和 Promise 写法。`src/cli/files.ts` 中的 `Promise.race` 在 `fc00e0c8^` 已存在。连续三个非空行合计至少 50 字符的窗口未命中。未发现需从本次自有授权中排除的历史片段。该检查只能定位相同文本，不能判定改写来源。

### 发行检查与结果

本地声明按两图实际写入的自有源文件去重，列出全部 15 项。十个无文件头的自有路径在构建脚本中逐项登记。原五个模块仍须带 MIT 标记且实际写入 MCP。新增未登记且无 MIT 标记的输入或冲突的 SPDX 声明会中断构建。根清单的版本值单独出现在检查报告的 `local` 中，不将整份桌面清单列为 MIT 源文件。

按[离线复验命令](#离线复验与剩余工作)重建。[安装检查](../../script/check-automation-package.mjs)先调用[归档校验器](../../script/check-cli-notices.mjs)核对全部七个成员、MIT 元数据和正文、输入图、依赖与嵌套声明，再离线安装并复核两个入口。Windows x64，Node 24.24.0、npm 10.9.4，使用隔离目录和与根锁版本一致的依赖，MIT 正文为 LF，技能文档为 CRLF。

- 定向测试 68/68 通过，包含桌面 AGPL 夹具、未核准来源、冲突标记、等长替换许可及包元数据、真实回环服务和两代 stdio 协议。离线安装核对 44 个工具及两端的无服务错误。`missing`、`stale` 均为空。
- 两次打包的 `scrcpy-plus-cli-1.0.5-dev.7.tgz` 均为 147,990 字节，SHA-256 为 `c2f9401ef4f1fe236b33095551d6a4edbe94a8cc3776561555d0b6177959cec5`。包内 `LICENSE` 为 `b013fd50de3feefcfd287b2d195d32db6ddaef47ef3f042d848c3f99efde4841`。
- 对照同机同依赖基线，两个 bin 和两份技能文档逐字节一致。SDK server/core 2.4.0、Zod 4.6.7、esbuild 0.25.12 以及嵌套许可与历史说明全文一致。

[发行流程](../../.github/workflows/build.yml)会再次核对实际上传的 tgz。在以 LF 导出的隔离副本上，重新运行 `npm pack ./dist/cli` 和 `node script/check-cli-notices.mjs <tgz>`，7 个成员均符合构建结果。该副本的技能文档为 LF，压缩包 SHA-256 为 `7f62697b48d72fcc5ce9199c7d7ec116cd8e2afc80032b6862a60bccae94e585`，MIT 原文摘要同上。

本次未发布。旧 Windows profile 与安装版双向互通、macOS 以及同提交正式制品仍需复验。以下各节保留对应批次当时的许可及验证结果。

## 2026-12-12 从两条入口生成本地 MIT 清单

`fc0bd117` 的五条路径覆盖当时的成品，但在 MCP 分支手动维护。新增只写入 CLI 的 MIT 模块时，直接加到该名单会触发 MCP 缺失检查。现在[构建脚本](../../script/build-cli.mjs)合并 `index.cjs` 和 `mcp.cjs` 输出图中 `bytesInOutput > 0` 的本地路径，去重并排序。源文件中有完整一行 `// SPDX-License-Identifier: MIT` 才列入本地段，随后仍是项目 MIT 正文、npm 依赖及嵌套声明、esbuild 声明。

[现有五个 MIT 模块](#两条入口的实际输入)仍须实际写入 MCP，并保留各自的 MIT 标记。缺少任何一个时构建失败。[独立校验器](../../script/check-cli-notices.mjs)继续自行从两张图核对源码与 tgz。

[包测试](../../test/automation-cli-package.test.cjs)在临时目录运行真实构建，直接核对两图的字节数和清单原文。旧脚本漏列夹具的 CLI 独有与新增共享模块。新脚本覆盖两端各自独有的模块，共享路径只列一次，零字节重导出和 `MIT-0` 不列入。夹具还验证必需模块丢失标记或仅写入 CLI 时构建失败。

macOS 27.2.1 arm64、Node 22.22.3、npm 10.9.8，按[离线复验步骤](#离线复验与剩余工作)对基线和候选分别使用空输出目录。定向回归 67/67 通过，独立校验的 `missing`、`stale` 均为空。两个 tgz 逐字节相同，SHA-256 为 `f19b360a3aa87a32e08c4add77a727058d72c2cd378a1b00cc162601f124c5bc`。空缓存离线安装后，CLI schema 与 MCP stdio 的 44 个工具名一致，两端在空 profile 下均返回 `UNAVAILABLE`。包仍为 AGPL-3.0，授权核准及 Windows 互通待验。

## 2026-12-12 本地发行输入复核

**独立包现已列出实际写入两条入口的全部五个 MIT 模块。** 在 `9c11adf8` 发现漏列，同步主干 `3e87e037` 后复现并修复。验证平台为 macOS 27.2.1 arm64、Node 22.22.3、npm 10.9.8。

`783c91f0` 引入的 [deviceFileSave.ts](../../src/common/hostFilePublish.ts) 首行标有 MIT。`6cc0f6dd` 将它接入 CLI 的 `files.ts`、`client.ts` 和共享的 `discovery.ts`。两条 bin 都实际包含该文件，分别写入 5,212 与 5,220 字节。旧版 [构建脚本](../../script/build-cli.mjs) 在 MCP 分支手列四个本地模块。tgz 内的 `THIRD_PARTY_LICENSES.txt` 有完整的项目 MIT 正文，路径列表缺少上述第五个模块。原安装检查只比对构建目录和安装目录的 notices，两处会一起漏列。现在构建清单补入该路径，[包测试](../../test/automation-cli-package.test.cjs) 从两张构建图交叉核对路径清单。

### 两条入口的实际输入

| bin 与源入口 | esbuild 解析 | 实际写入的仓库输入 | 实际写入的 npm 输入 |
| --- | ---: | ---: | --- |
| `scrcpy-plus` · `src/cli/index.ts` → `index.cjs` | 12 | 11 | 0 |
| `scrcpy-plus-mcp` · `src/mcp/index.ts` → `mcp.cjs` | 120 | 12 | 30（server 7、core 2、Zod 21） |

只计 `bytesInOutput > 0`。两图中 `wire.ts` 均为 0 字节，外部导入都是 Node 内置模块。仓库输入取并集共 16 项，未见 Echo、electron-share、Licia、Luna 或 hdckit 包路径。

| 写入范围 | 带 MIT 文件标记 | 其余输入 |
| --- | --- | --- |
| 共有 | `src/common/automation/wireReader.ts`、`src/main/lib/devices/deviceFileSave.ts` | `src/cli/{client,profile}.ts`、`src/common/automation/{descriptions.json,protocol.ts}`、`src/main/automation/discovery.ts` |
| 仅 CLI | 无 | `src/cli/{index,files,output,start}.ts` |
| 仅 MCP | `src/mcp/{base64-format,iso-formats,tools-only-shim}.mjs` | `src/mcp/index.ts`、根 `package.json` 的版本值 |

对 15 个业务源文件和两份随包文档执行 `git blame -w -M -C -C --line-porcelain 2b1439ff..9c11adf8 -- <路径>`，未命中起点边界。两份文档最后改动分别为 `2905e7c1` 和 `a961d971`，版本值来自 `63326453`。历史追踪不能确认改授范围。仍需逐路径核准未标记的 10 个业务文件、两份文档和生成元数据。包声明沿用根包 AGPL-3.0。

对照[读侧批次](#协议-v1-响应读侧)的 `c74d7e4b`，SDK server/core 2.4.0 和 Zod 4.6.7 的锁文件 integrity 不变。两份 SDK 许可及 Zod 原文、[SDK 嵌套材料](../../vendor/cli-notices/mcp-server-2.4.0.txt)和 [Zod 片段说明](../../vendor/cli-notices/zod-4.6.7.txt)均与包内对应段落一致。SDK 输入 `src-DdvbAHrR.mjs` 的 source map 指向 content-type 1.0.5，成品可见 `require_content_type`。`chunk-vYduTEsO.mjs` 含 Rolldown runtime。未打入 Ajv 或 cfWorker provider。Zod `regexes.js?upstream` 贡献 2,644 字节，保留 emoji 和 e164。`641a7d93` 将 esbuild 从 0.21.5 升至锁定的 0.25.12，两条入口均有生成辅助代码，随包版本及 `LICENSE.md` 已跟进。

### 离线复验与剩余工作

在已按根锁离线安装依赖的检出中，从仓库根目录执行。最后一条命令读取指定 tgz，在临时目录重新构建两条入口，校验成员集合、文件字节、依赖许可及本地 MIT 清单。它按仓库当前的单行 `// SPDX-License-Identifier: MIT` 标记识别文件。修复前包测试的新增断言仅报告 `deviceFileSave.ts` 漏列，[独立校验](../../script/check-cli-notices.mjs)对旧包退出 1。修复后 `missing` 和 `stale` 均为空，退出 0。复验须使用生成该包的源码与依赖。

```sh
export npm_config_offline=true GOMAXPROCS=1
npm run build:cli -- --metafile-dir dist/cli-audit
npm run check:automation-package
npm pack ./dist/cli --ignore-scripts --pack-destination dist/cli-audit
tgz="dist/cli-audit/scrcpy-plus-cli-$(node -p 'require("./package.json").version').tgz"
node script/check-cli-notices.mjs "$tgz"
```

`scrcpy-plus-cli-1.0.5-dev.7.tgz` 修复前为 158,934 字节，SHA-256 为 `3d42ac0268c39a9568c95883215ddc4138e7fc56d4a4325cc4d32da8b153ba23`，旧 notices 为 `f7c82cb3a8c17e685f7ae49ad04cafb4724559a0807410d083cc198f84bfb08c`。修复后为 158,948 字节，SHA-256 为 `f19b360a3aa87a32e08c4add77a727058d72c2cd378a1b00cc162601f124c5bc`。解包后仅 notices 多出一行文件路径，其余六项逐字节相同。下表为修复后的文件，省略归档前缀 `package/`。空缓存下离线安装该 tgz 后，七项均与构建目录一致。

| 文件 | SHA-256 |
| --- | --- |
| `index.cjs` | `946ad81555a5e397e6d6b96afd0be613d156d2f0498d25d566df287f14363ff2` |
| `mcp.cjs` | `cb2be171b3bb003c01807069be5cc682ec1d5871828a0461ce39a24e5d506a5d` |
| `package.json` | `8949fe304c33265bd721826c67ae195a27785a795bd35fe383cc2975dda9ed75` |
| `LICENSE` | `20b067f86de375aae6db0f283ab2e65de24d537733b89bd58432c101259d84cf` |
| `THIRD_PARTY_LICENSES.txt` | `d2a7c47e7798b8751d8778b199b54af12f32720cfca3bfd6111c3021eee4b3a3` |
| `skills/scrcpy-plus-automation/SKILL.md` | `c04222fbb63222c8d2a66684788152c9e66caeb0211614c803f9089eefd53aff` |
| `skills/scrcpy-plus-automation/references/commands.md` | `14d74aa7ccfa2da107d7f65828a24bdcbf75e456b92b5596c23571937745bfda` |

安装后从两个 `.bin` 入口运行，CLI schema 与 MCP stdio 的 44 个工具名一致，均可离线读取 schema。空 profile 下两端 doctor 都返回 `UNAVAILABLE`，CLI 退出 4。以下单作业定向回归 66/66 通过，覆盖本机模拟服务、漏列、多列、重复路径、嵌套材料缺失及多余归档成员。

```sh
node --test --test-concurrency=1 test/automation-{cli,cli-package,client-outcomes,cli-files,protocol,mcp,binary,iso-formats,artifacts}.test.cjs test/cli-skill-stage.test.cjs
```

本批保留所有许可原文、版本和发行流程，未发布附件。下一步核准其余自有输入，复验 Windows 旧 profile 互通、桌面与设备，并在同提交正式成品上重新核对 tgz 和哈希。

## 历史基线

本批基线为 `11c9e42`，构建入口为 `script/build-cli.mjs`。范围是独立 npm 包的来源清单、第三方声明和安装验收。本批沿用 AGPL-3.0。两个可执行文件均与同机、同依赖的基线逐字节相同。回退本批提交即可恢复原构建脚本和声明生成方式。

### 两个实际入口

| bin | 入口与成品 | esbuild 解析输入 | 写入成品的输入（bytesInOutput > 0） |
| --- | --- | ---: | ---: |
| scrcpy-plus | src/cli/index.ts → index.cjs | 10 | 10 个仓库文件 |
| scrcpy-plus-mcp | src/mcp/index.ts → mcp.cjs | 116 | 8 个仓库文件和 32 个 npm 模块 |

`metafile.outputs` 中 MCP 另有 3 个 Zod 模块贡献 0 字节。两个成品的外部引用都是 Node 内置模块。下表按主干路径列出写入成品的仓库输入及打包时另行复制的文档。提交号为相应路径的引入点。

| 范围 | 仓库路径 | 引入提交 |
| --- | --- | --- |
| CLI | src/cli/{index,output,start}.ts | 268fe69 |
| CLI | src/cli/files.ts | 34363ca |
| CLI、MCP | src/cli/client.ts、src/main/automation/discovery.ts | 268fe69 |
| CLI、MCP | src/cli/profile.ts | 587d366，从 CLI 入口提取 |
| CLI、MCP | src/common/automation/{protocol.ts,descriptions.json} | 268fe69 |
| CLI、MCP | src/common/automation/wire.ts | 34363ca |
| MCP | src/mcp/index.ts | 587d366 |
| MCP | package.json | 只输出当前 version 字符串 |
| tgz 内的使用说明 | .agents/skills/scrcpy-plus-automation/SKILL.md、其 references/commands.md | 587d366、a961d97 |

可用 `git log --follow -- <路径>` 追踪各轮修改。`git blame -w -M -C -C --line-porcelain 2b1439f..11c9e42 -- <路径>` 在上表 TS/JSON 业务源码中未命中 Echo 边界；跨文件匹配包括 Node 导入、定时器类型和错误转抛。两个入口均未编入 electron-share、设备后端或原生 AirPlay 接收器。设备能力仍由所连接桌面返回。初次实现来自 [PR #88](https://github.com/MonsterXia/scrcpy-plus/pull/88)，原 PR 的 CLI、MCP 引入提交分别为 `f1605ce`、`1925a3e`，相应入口的内容与主干引入点一致。提交账号和 blame 提供来源线索，仓库仍待上述贡献的明确 MIT 授权范围，再决定需按公开协议重写哪些实现。AirPlay 批次后的发行单元复核见下文。

### 第三方材料

- 构建从实际输出图定位 npm 包，复制 server/core 2.4.0 和 Zod 4.6.7 的完整 LICENSE。SDK 保留按贡献适用的 Apache-2.0、MIT 与文档说明。两个可执行文件还带有 esbuild 0.21.5 生成的模块辅助代码，声明取自该版本 LICENSE.md。
- server 的 `src-*.mjs.map` 列出 content-type 1.0.5。`ajvProvider-*.mjs.map` 列出 ajv 8.18.0、ajv-formats 3.0.1、fast-deep-equal 3.1.3、fast-uri 3.1.8、json-schema-traverse 1.0.0。依据上游锁文件的 SHA-512 校验六份 npm tarball，在 `vendor/cli-notices/mcp-server-2.4.0.txt` 保留各自的 package/LICENSE。fast-uri 保留 Gary Court 与 Fastify 的 BSD 三条款声明，其余五包为 MIT。[SDK v2.4.0 锁文件](https://github.com/modelcontextprotocol/typescript-sdk/blob/v2.4.0/pnpm-lock.yaml)
- ajvProvider 含 draft-07、2019-09、2020-12 的 JSON Schema 元模式。随包保留规范作者的 BSD 选项。SDK 的 `chunk-*.mjs` 含 rolldown:runtime。SDK 使用 tsdown 0.18.4 构建，锁定 Rolldown 1.0.0-beta.57；附上该 tag 的 LICENSE 和 THIRD-PARTY-LICENSE。[元模式版本索引](https://json-schema.org/specification-links) · [规范许可](https://github.com/json-schema-org/json-schema-spec/blob/51326f80900357fe3069beb4f5f575db24c1b9a7/LICENSE) · [Rolldown 原声明](https://github.com/rolldown/rolldown/tree/v1.0.0-beta.57)
- 更换 SDK 时，从新版本实际写入输出的 chunk、source map、内嵌资源和上游锁文件重做核对。ajv-formats 的 URL、byte、快速 URI 和 Ajv 的 ucs2length 所引片段补入 Diego Perini、Miguel Mota、Mathias Buus 和 Mathias Bynens 的原始 MIT 声明。完整 URI 对应 Jeff Roberson 的正则，IPv4 对应《Regular Expressions Cookbook》，快速 email 引用了 HTML 及 Stack Overflow。
- Zod 的 base64、datetime、emoji、e164 确实保留在 mcp.cjs，随包条目列明作者、原始回答或文章及变动。两个 Stack Overflow 回答的原始版本分别适用 CC BY-SA 3.0 和 2.5。最终发行仍须核对实际改编片段的相同方式共享义务，以及书籍、URI、HTML 与博客引用的适用范围，或替换相关实现。[回答版本的许可规则](https://stackoverflow.com/help/licensing)

### 复验

在已按锁安装的检出中执行：

```sh
npm run build:cli -- --metafile-dir dist/cli-audit
node --test test/automation-{cli,cli-package,client-outcomes,cli-files,protocol,mcp,binary}.test.cjs
npm run check:automation-package
npm pack ./dist/cli --pack-destination dist/cli-audit
tar -tzf dist/cli-audit/scrcpy-plus-cli-*.tgz
```

macOS 27.2.1 arm64、Node 22.22.3。定向 43/43。tgz 解开后有 7 个文件，包含两个 bin、两份 skill 文档、包元数据、根许可及 notices。离线安装后的 CLI schema、缺少服务的 UNAVAILABLE（退出 4）、MCP stdio 44 项工具、schema 与服务缺失错误通过。SDK 的 legacy 与 2026 协议、二进制结果、取消、身份错误和期限由定向测试覆盖。

从已按发行记录校验 SHA-256 的 macOS dev.4、dev.5 DMG 分别启动桌面，每次使用独立 profile 和自动分配的回环端口。候选 tgz 中两个 bin 的 service.status 均返回相应桌面版本。反向用 dev.4 发行 tgz 中的 CLI 和 MCP 调用 dev.5 桌面，亦取得 dev.5 服务版本。dev.4 缺少 mirrors.capture，客户端对其预解析错误响应的请求标识校验得到 INTERNAL（CLI 退出 7，MCP isError）；此为基线兼容限制。此次桌面互通仅验证协议，设备操作及 Windows 实机互通待单独验收。未发布附件。

### AirPlay 批次后的发行单元

[PR #126](https://github.com/MonsterXia/scrcpy-plus/pull/126) 合入 `0ed39c7` 后，在该主干上重建本批候选。与 AirPlay 下线前的 tgz 相比，7 个解包文件中仅随包 SKILL.md 的内容变化，已移除无线接收引导并保留 USB iOS 说明。两个 bin、notices、LICENSE、包元数据和命令参考逐字节相同。两个 esbuild 图的输入路径、导入关系与各输入输出字节数一致。离线安装后的 stdio 仍有 44 项工具，CLI/MCP 服务缺失、schema 及更新后的协议测试通过，定向 43/43。此候选 tgz 的 SHA-256 为 `688caaf5a756a8d1b1ff5e84868bcdb7ebfded60d4636c0d86df0d1c4cdbc7b6`。旧版升级和新桌面的无线接收清理证据由 #126 维护。

## #152 后的内嵌片段复核

2026-12-01，基线 `87e36e54`，候选 `77ddb9f`，Windows x64、Node 22.21.1、npm 10.9.4。本批补齐两处书籍示例在程序中使用的许可依据，为两处 Stack Overflow 引用补入首版链接，并让安装验收直接比对根许可、包元数据及指定桌面实例的状态。包声明仍为 AGPL-3.0。

### 从构建输入到随包声明

`index.cjs` 解析并写入 10 个仓库输入。`mcp.cjs` 解析 116 个输入，8 个仓库输入和 32 个 npm 模块实际写入（server 9、core 2、Zod 21），输出表另有 3 个零字节 Zod 模块。两个 bin 的外部导入均为 Node 内置模块。Zod 4.6.7 的 `v4/core/regexes.js` 贡献 3,893 字节。下表的四个 Zod 符号均可在解开的 `mcp.cjs` 定位。同源文件中注释掉的旧 `hostname` 示例未随包。

| 成品内的片段 | 来源、适用范围和本批处置 |
| --- | --- |
| Zod `base64` | Anders Tornblad 于 2011-10-24 发表的[首版回答](https://stackoverflow.com/revisions/7874175/1)已含该模式。2017 年修订保留该模式，两版均标 **CC BY-SA 3.0**。Zod 改用非捕获组并增加空串分支。 |
| Zod `datetime` | Brock Adams 于 2010-06-29 发表的[首版回答](https://stackoverflow.com/revisions/3143231/1)已含时间和偏移模式，当日 7 次修订（含首版）均标 **CC BY-SA 2.5**。Zod 直接标注改编，产物组合了日历、精度、时区和本地时间规则。[回答时间线](https://stackoverflow.com/posts/3143231/timeline) |
| Zod `e164` | 追到 2009 年第一版 *Regular Expressions Cookbook* 第 4.3 节。Zod 去除空格并要求首位非零，保留加号及 7–15 位数字。作者 Steven Levithan 的[节选](https://blog.stevenlevithan.com/archives/validate-phone-number#r4-3)对应这条规则。 |
| ajv-formats `ipv4` | SDK server 2.4.0 的 `dist/ajvProvider-DyjnscPj.mjs` 贡献 289,291 字节。其同名 source map 的 `sourcesContent` 中，ajv-formats 3.0.1 的 `dist/formats.js` 在 `ipv4:` 定义前明确引用[第一版第 7.16 节](https://www.oreilly.com/library/view/regular-expressions-cookbook/9780596802837/ch07s16.html)。成品中保留该优化表达式。 |
| Zod `_emoji` / `emoji()` | 源码署名 Kevin Scott。产物使用 Unicode 属性和要求基字符的前瞻。已保留来源，文章、所引材料与 Zod 改动各自适用的授权仍待核实。[原文](https://thekevinscott.com/emojis-in-javascript/) |

**两处书籍示例已有适用依据。** 第一版前言允许在程序和文档中使用示例，包括在程序中使用若干片段。复制相当部分代码或分发示例合集另需许可。本包取用上表的两条程序规则。两份版本固定的 notices 分别保留作者 Jan Goyvaerts 和 Steven Levithan、2009 年版权、O’Reilly Media、印刷 ISBN、章节和使用条款链接。该结论限于这两条规则和此次用量。[第一版的示例代码条款](https://www.oreilly.com/library/view/regular-expressions-cookbook/9780596802837/pr02s06.html)

**两处回答已核定原始授权，相同方式共享的分发范围仍待处理。** 官方修订 API 的首版 GUID 分别为 `B30A2C0D-D431-443B-B356-6780CF1B8CBE` 和 `763A8DD2-7371-4092-BFFB-D1A0C91CF26A`。随包声明保留回答标题、作者、回答与首版链接、对应许可 URI 和 Zod 的修改说明。两个版本的第 4 条分别规定了署名、许可通知及分发改编作品时适用的相同方式共享条款。下一批需界定两处改编的具体范围与可用授权，或逐项独立替换并验证行为。SDK 内 Jeff Roberson 的完整 URI 表达式及快速 email 的 HTML / 回答来源也仍开放。[修订数据](https://api.stackexchange.com/2.3/posts/7874175;3143231/revisions?site=stackoverflow) · [Stack Overflow 的版本规则](https://stackoverflow.com/help/licensing) · [3.0 第 4 条](https://creativecommons.org/licenses/by-sa/3.0/legalcode.en) · [2.5 第 4 条](https://creativecommons.org/licenses/by-sa/2.5/legalcode.en)

### 自有代码的授权依据

上文逐路径的引入提交仍适用。从 `11c9e42` 到本批基线，实际写入 bin 的 TS 文件仅 `src/main/automation/discovery.ts` 有改动，`3c4b4fb` 更换了 Windows 私有目录 ACL 的写入方式。随包 SKILL.md 的变化来自 `2905e7c`。`src/common/automation/capabilities.ts` 此间也有改动，两个 bin 的输出输入表均未收录它。MCP 从 package.json 只写入版本字段，其 `1.0.5-dev.5` 行来自 `1dbedf54`。

对 Echo 边界 `2b1439f..87e36e54` 内上表所列业务源码及两份 skill 文档查得 12 个提交，Git 作者名均为 MonsterXia。`6953930` 引入的 MIT 文本明确针对单独标记的替换模块。本批实际业务输入及随包 skill 未见相应文件标记或覆盖这些路径的另行授权。现有 AGPL 依据是根 LICENSE 和包声明。自有部分仍需权利人逐路径确认可改授的代码及文档范围，或按公开协议替换余项。可用以下命令复核。

```sh
git diff --name-only 11c9e42..87e36e54 -- src/cli src/mcp src/main/automation/discovery.ts src/common/automation .agents/skills/scrcpy-plus-automation
git shortlog -sn 2b1439f..87e36e54 -- src/cli src/mcp src/main/automation/discovery.ts src/common/automation/protocol.ts src/common/automation/wire.ts src/common/automation/descriptions.json .agents/skills/scrcpy-plus-automation
git show -s --format=%s 6953930
git blame -L 5,5 87e36e54 -- package.json
```

### 解包与 Windows 互通

从仓库根目录执行，PowerShell 使用以下命令。已按锁安装的副本可从构建步骤开始。

```powershell
npm.cmd ci --ignore-scripts --no-audit --no-fund
npm.cmd run build:cli -- --metafile-dir dist/cli-audit
npm.cmd pack ./dist/cli --pack-destination dist/cli-audit
$tgz = 'dist/cli-audit/scrcpy-plus-cli-1.0.5-dev.5.tgz'
New-Item -ItemType Directory -Force dist/cli-audit/unpacked | Out-Null
tar -tvzf $tgz
tar -xzf $tgz -C dist/cli-audit/unpacked
Get-FileHash $tgz,dist/cli-audit/unpacked/package/*.cjs,dist/cli-audit/unpacked/package/LICENSE,dist/cli-audit/unpacked/package/THIRD_PARTY_LICENSES.txt
rg -n '^var (base64|e164|_emoji) =|^function datetime\(|^    ipv4: /' dist/cli-audit/unpacked/package/mcp.cjs
rg -n 'stackoverflow|thekevinscott|stevenlevithan' node_modules/zod/v4/core/regexes.js
node -e "const fs=require('node:fs'),m=JSON.parse(fs.readFileSync('node_modules/@modelcontextprotocol/server/dist/ajvProvider-DyjnscPj.mjs.map'));const i=m.sources.findIndex(s=>s.includes('ajv-formats@3.0.1')&&s.endsWith('/dist/formats.js'));console.log(m.sources[i],m.sourcesContent[i].split('\n').filter(l=>l.includes('ch07s16')||l.includes('ipv4:')).join('\n'))"
$env:npm_config_offline = 'true'
npm.cmd run check:automation-package
node --test --test-concurrency=1 test/automation-cli.test.cjs test/automation-cli-package.test.cjs test/automation-client-outcomes.test.cjs test/automation-cli-files.test.cjs test/automation-protocol.test.cjs test/automation-mcp.test.cjs test/automation-binary.test.cjs
```

在 Windows 检出（`core.autocrlf=true`）上按解包字节计算 SHA-256。

| 文件 | SHA-256 |
| --- | --- |
| `scrcpy-plus-cli-1.0.5-dev.5.tgz`（215,001 字节） | `fcdc4644654510f7a2a07381dba12a1293971cc2c5969c9d98c536e7b087d740` |
| `package/index.cjs` | `9c8425ff1f56b9f7f0ea7e5659651853514e62bfd5be66ad248720468fd5c618` |
| `package/mcp.cjs` | `fec967ca0f3480ddca8a5875ed3543ee70c878ed2e3bca5d4dead38dc0d0ed64` |
| `package/LICENSE` | `13fb48a6c31a72e0e2b69650b1cebe8954f7b73449848492dcfd22b25bd91afa` |
| `package/THIRD_PARTY_LICENSES.txt` | `e9fdbbc666dc23d512cc34dd927b3e7f4c5a32959114612b56dec814b223dd9a` |

候选在第二个空输出目录重建并重新打包，tgz 的 SHA-256 与上表相同。解出 7 个文件，逐字节比对全部匹配构建目录。两个 bin 模式为 0755，内容与本机 `87e36e54` 基线一致。根 LICENSE 与包内文本一致，元数据为 `scrcpy-plus-cli@1.0.5-dev.5`、`AGPL-3.0`、Node `>=22.12.0`，两个 bin 映射正确。两份 skill 文档均在包内；notices 含锁定的 server、core、Zod、esbuild 原许可及两份嵌套声明全文。

| 场景 | 本机结果 |
| --- | --- |
| 定向协议与错误 | 原生 Windows 用户权限下 43/43 通过。涵盖无服务、无效参数、身份及版本不符、取消、期限、二进制和 legacy / 2026 stdio。受限沙箱中的文件与私有目录权限检查曾失败，以上数字来自本机复跑。 |
| 离线安装候选 tgz | CLI schema 与 MCP 的 44 项工具一致，两个 Windows shim 存在。无服务时 CLI 返回 `UNAVAILABLE` 并退出 4，MCP 返回同码且 `isError=true`。 |
| 候选 CLI、MCP → Windows dev.3 安装版 | 以独立 `SCRCPY_PLUS_PROFILE` 启动本机 dev.3，再执行 `npm.cmd run check:automation-package -- --desktop-profile <配置绝对路径>`。两端返回同一实例、PID、API v1 及版本 `1.0.5-dev.3`。首次启动未发布 discovery，给旧桌面进程设置 `$env:PSModulePath = Join-Path $env:SystemRoot 'System32/WindowsPowerShell/v1.0/Modules'` 后成功。此处只调用 `service.status`。 |
| dev.3 发行 tgz → 当前源码回环服务 | 取[发行记录](../releases/1.0.5-dev.3-evidence.json)中 SHA-256 为 `d817205344f2149fd327d61f19bd5b798626fc66363e7c1275ac8023d4196bec` 的 tgz。两次以新 profile 启动生产 `startAutomationServer` / `createAutomationService`，交换旧 CLI、MCP 调用顺序。两者各自首次都读到当前 `1.0.5-dev.5` 状态；两种顺序中第二个调用都返回 `UNAUTHORIZED / not-started`。单独复现旧 `Set-Acl` 返回缺少 `SeSecurityPrivilege`。反向使用服务测试进程，未启动当前版完整 Electron 桌面。 |

复验反向限制时，将校验后的旧 tgz 解到独立目录，设置 `SCRCPY_PLUS_TEST_CLIENT_PACKAGE` 为其中 `package` 目录的绝对路径，在上述 Windows PowerShell 模块路径下运行 `node --test test/automation-cli-package.test.cjs`。附加检查要求旧 CLI 和 MCP 能连续成功，在此 Windows 环境会如实报出第二次权限错误。移除该环境变量即回到候选客户端的默认验收。此副本的 `dist/cli-audit/` 留有两张输入图、tgz、解包目录、原生测试 TAP、安装版状态日志及交换顺序的复验脚本和 JSON。

**下一步**优先按 Base64 的格式与边界样例独立替换或取得覆盖改编的授权，再处理 datetime、emoji、完整 URI 和快速 email。后续旧版兼容验收需保留已初始化的 Windows profile 场景，并用目标桌面成品复测反向调用。项目整体许可及三份同源制品联验留给集成批次。

## 快速 email 的规范版本与 tgz 验收

2026-12-02，基线 `0a0c8667`。本批核实 ajv-formats 的 `fastFormats.email`。独立包仍为 `scrcpy-plus-cli@1.0.5-dev.5`、AGPL-3.0。解包后与本机同依赖的基线相比，7 个文件中只有 `package/THIRD_PARTY_LICENSES.txt` 有变化。

**规范与改动。** 2013-06-14，Ian Hickson 在 WHATWG HTML r7978 将域名标签上限从 255 改为 63。该版本发布页同时含正则、2004–2011 版权署名和允许使用、复制及创作衍生作品的授权。HTML 实体解码后，将各处 `a-zA-Z` 换为 `a-z`，并加上 `i` 标志，即逐字符得到成品的快速 email 表达式。2014-10-28 W3C HTML5 推荐标准也载有同一表达式。[WHATWG r7978 差异](https://github.com/whatwg/html/commit/5e38ba326dafb475e54766f3132c5dd540a72ede) · [该版发布页及授权原文](https://github.com/whatwg/html/blob/5e38ba326dafb475e54766f3132c5dd540a72ede/complete.html) · [W3C 定稿](https://www.w3.org/TR/2014/REC-html5-20141028/forms.html#valid-e-mail-address)

**引用路径。** ajv-formats 注释注明这两条引用来自 jsen。以 jsen 0.6.6 的 `lib/formats.js` 对照，可见相同的引用及规范正则（JS 字面量中转义了斜杠）。0.6.6 是可核对的对照版本，SDK 构建图未锁入 jsen。Josh Stodola 的回答首版使用较早的规则。2013-09-24 Marcelo De Polli 编辑的第 6 版明确引自规范，已含 63 字符限制。该版用户投稿适用 CC BY-SA 3.0。随包声明分别保留规范授权、回答修订署名与链接、jsen 的 MIT 声明和 ajv-formats 的变动。此条的规范表达式已有独立授权来源。[jsen 对照源码](https://github.com/bugventure/jsen/blob/9fb8d6f4bd45617aa2f0c243c160e2887af4fcd5/lib/formats.js) · [回答首版](https://stackoverflow.com/revisions/8829363/1) · [第 6 版](https://stackoverflow.com/revisions/8829363/6) · [回答许可版本规则](https://stackoverflow.com/help/licensing)

**锁文件与实际输入。** 根 `package-lock.json` 锁定 server 2.4.0，SDK v2.4.0 的 pnpm 锁定 ajv-formats 3.0.1。两份 npm tarball 均按各自锁中的 SHA-512 验过。server tarball 内的 `dist/ajvProvider-DyjnscPj.mjs` 及其 map 与本次构建输入逐字节相同。map 指向 `ajv-formats@3.0.1_ajv@8.18.0` 的 `dist/formats.js`，其 sourcesContent 与 ajv-formats tarball 内该文件一致（SHA-256 `b61693a26869970a92cc1fe832c931ccd3afe8b6d66802b19c48306349e84880`）。esbuild 的 MCP 输出图中该 server chunk 贡献 289,291 字节。解包后，快速规则完整出现在 `mcp.cjs`，`index.cjs` 中无匹配。[SDK 锁文件](https://github.com/modelcontextprotocol/typescript-sdk/blob/v2.4.0/pnpm-lock.yaml) · [ajv-formats 3.0.1 源码](https://github.com/ajv-validator/ajv-formats/blob/v3.0.1/src/formats.ts)

在按锁安装的检出根目录，用以下命令重建并复核。两次 openssl 输出应分别等于根锁的 server integrity 和 SDK 锁的 ajv-formats integrity 去掉 `sha512-` 后的值。

```sh
audit=$(mktemp -d)
sdk=node_modules/@modelcontextprotocol/server/dist/ajvProvider-DyjnscPj.mjs
curl -fsSL https://registry.npmjs.org/@modelcontextprotocol/server/-/server-2.4.0.tgz -o "$audit/server.tgz"
curl -fsSL https://registry.npmjs.org/ajv-formats/-/ajv-formats-3.0.1.tgz -o "$audit/formats.tgz"
for pkg in server formats; do openssl dgst -sha512 -binary "$audit/$pkg.tgz" | openssl base64 -A; echo; done
for ext in '' .map; do tar -xOzf "$audit/server.tgz" "package/dist/${sdk##*/}$ext" | cmp - "$sdk$ext"; done
tar -xOzf "$audit/formats.tgz" package/dist/formats.js > "$audit/formats.js"
npm run build:cli -- --out "$audit/cli" --metafile-dir "$audit/graph"
npm pack "$audit/cli" --pack-destination "$audit"
tar -xzf "$audit/scrcpy-plus-cli-1.0.5-dev.5.tgz" -C "$audit"
diff -r "$audit/cli" "$audit/package"
node - "$audit" "$sdk" <<'JS'
const [dir, chunk] = process.argv.slice(2)
const fs = require('node:fs')
const assert = require('node:assert/strict')
const read = file => fs.readFileSync(file, 'utf8')
const map = JSON.parse(read(chunk + '.map'))
const i = map.sources.findIndex(s => s.includes('ajv-formats@3.0.1_') && s.endsWith('/dist/formats.js'))
const source = read(dir + '/formats.js')
assert.equal(map.sourcesContent[i], source)
const regex = source.split('\n').find(s => s.includes('email: /') && s.includes('{0,61}')).trim().slice(7, -1)
assert.ok(read(chunk).includes(regex))
assert.ok(read(dir + '/package/mcp.cjs').includes(regex))
assert.ok(!read(dir + '/package/index.cjs').includes(regex))
const [output] = Object.values(JSON.parse(read(dir + '/graph/mcp.cjs.json')).outputs)
assert.equal(output.inputs[chunk].bytesInOutput, 289291)
assert.ok(read(dir + '/package/THIRD_PARTY_LICENSES.txt').includes(read('vendor/cli-notices/mcp-server-2.4.0.txt')))
JS
shasum -a 256 "$audit"/*.tgz "$audit/package/THIRD_PARTY_LICENSES.txt"
```

macOS 27.2.1 arm64，Node 22.22.3，npm 10.9.8。在第二个空目录逐条执行上述命令，两次打包哈希一致。候选 tgz 为 215,382 字节，SHA-256 为 `82b24e4c830c245d6444deab76f4d0dc6ad968ce6c97b5dcafce7b27d52409f0`，解包 notices 为 `e06c5b93d615024c2c0f864ca52fe08da7ea10bb657f555585fa7b339aa54a9f`。定向用例 43/43；以本次解包目录复跑离线安装验收通过，CLI schema、MCP stdio 的 44 项工具及双方无服务错误均符合预期。本批未复测 Windows、桌面互通或真机。后续仍需处理完整 URI、emoji、base64 / datetime 两处改编、自有代码授权和同提交多平台发行联验。

## Zod emoji 的替换沿革与随包许可

基线 `21dbe0fe`。Joseph Lozano 在 Zod #2045 引入 Kevin Scott 文章中署名 lodash 的字符范围表达式。中间修订缩短了范围表达式；#2090 删除当时的字面量，改用 Unicode 的 `Extended_Pictographic` 与 `Emoji_Component` 属性。#6347 将交替项合为一个字符类，#6532 增加基字符前瞻。现行校验由 Zod 的 JavaScript 代码和 Node 的 Unicode 属性匹配执行。文章链接仍在源文件注释中。随包声明据此保留历史来源、替换作者及 Zod 4.6.7 的 MIT 原文。[引入](https://github.com/colinhacks/zod/pull/2045/files) · [中间修订](https://github.com/colinhacks/zod/commit/39cbb6971c3dca09cbc0acdca2d3995dfd26aab2) · [属性替换](https://github.com/colinhacks/zod/pull/2090/files) · [字符类](https://github.com/colinhacks/zod/pull/6347/files) · [基字符检查](https://github.com/colinhacks/zod/pull/6532/files)

按根锁的 SHA-512 核验 Zod 4.6.7 npm tarball 后，`package/v4/core/regexes.js` 与 `package/LICENSE` 均与构建输入逐字节相同。`mcp.cjs` 输入图中该模块贡献 3,893 字节。在解包的 MCP 中定位到新版模式并核对两条历史字面量均已移除。CLI 与 MCP 的 SHA-256 和 #194 基线相同，7 个随包文件中仅 notices 改变。可按上文的 `build:cli`、`npm pack`、解包步骤复验，并对照锁定文件及上述 PR 的正则差异。[锁定版本的源码](https://github.com/colinhacks/zod/blob/b500a2ee95134f81d74da7911d7378dd2853d042/packages/zod/src/v4/core/regexes.ts)

macOS 27.2.1 arm64，Node 22.22.3，npm 10.9.8。tgz SHA-256 为 `c5e3bf765a5c85c2b0516dbb400e4fb8e97e2eb005a0daeaafe1c5f7e9023458`，解包 notices 为 `5ce264ac60c3ec0b44168790348e2dadfc8181e41700582baeb180d442dadafe`。定向 43/43，离线安装后 44 项 MCP 工具、CLI schema 和无服务错误通过。其余完整 URI、base64、datetime 及自有代码授权继续分批处理。

## 独立包 Base64 格式

基线 `4a4b2297`（emoji 批次 [#212](https://github.com/MonsterXia/scrcpy-plus/pull/212) 合入点）。独立包现在用本仓库 MIT 模块 `src/mcp/base64-format.mjs` 表达标准字母表、四字符分组总长度和末尾最多两个填充字符。空串和非零尾部填充位仍按原规则接收。Zod 4.6.7 的运行时 base64 校验另走自身的字符与长度检查，此替换涉及它向 JSON Schema 输出的正则。[RFC 4648 第 3.2、4 节](https://www.rfc-editor.org/rfc/rfc4648#section-4)

构建时 `script/lib/cli-zod-formats.mjs` 在 ESM 格式模块显式重导出新绑定，其余导出来自原始模块。npm 锁与本机安装复用上游文件。构建检查新模块确实写入 MCP；包测试对成品检查新字面量存在、旧字面量已移除及 MIT 文本。随包声明继续保留原回答、署名和 CC BY-SA 3.0 链接作为上游沿革。回退本批提交并重建即可恢复原模式。

macOS 27.2.1 arm64、Node 22.22.3。按上文构建、打包、解出 7 个文件并与构建目录比对。tgz SHA-256 为 `c397009124e743ba1b01dc3c970718387d49609dd7c9e391ee50dbedfe779f3a`，MCP 为 `9455dbfde0c68de9f6ad18941c0abc7077ca04807ee0f0b31cbf35b7db002c65`，CLI 与基线相同。定向 44/44，包含 9,841 个长度 0–8 的字母/填充/非法字符组合和真实服务协议测试。离线安装后 CLI schema、MCP 44 项工具与服务缺失错误通过。后续处理 datetime、完整 URI 与自有代码授权。

## 独立工具服务器的完整 URI 输入

基线 `ad7f525c`（Base64 批次 [#221](https://github.com/MonsterXia/scrcpy-plus/pull/221) 合入点）。SDK 2.4.0 Node shim 导入的 Ajv provider 是完整 URI 与 URI-reference 表达式的分发路径。独立服务注册 `tools/list`、`tools/call`，保留 SDK 握手、stdio、协议消息校验和应用参数检查。低层 Server 使用该 provider 校验由服务端主动发起的表单询问答复；另一入口为 SDK 的 `fromJsonSchema()`。这两条能力均未被 Scrcpy Plus 的工具调用。直接注入 Server 选项仍会打入 289,291 字节的 provider。[SDK v2.4.0](https://github.com/modelcontextprotocol/typescript-sdk/tree/v2.4.0/packages/server)

独立 MCP 的构建将 SDK 内部 `_shims` 映射到 `src/mcp/tools-only-shim.mjs`，提供 Node 的真实 process。显式使用 JSON Schema 表单校验会报错；该边界也适用于通过 bin 的 `createMcpServer()` 取得 Server 实例再主动发起表单请求的调用者。变更限于本项目提供的工具服务。构建核对 SDK 版本、Node shim SHA-256 和输入图。若将来添加主动询问、从 JSON Schema 生成验证器或升级 SDK，须重新选择 provider 并核对随包许可。

按上文构建、打包后复验。MCP 输入图无 Ajv 或 cfWorker provider。从基线 source map 的 ajv-formats 3.0.1 `dist/formats.js` 提取完整 URI 和 URI-reference 字面量，二者均在基线的 `mcp.cjs` 命中，在候选解包文件中均无匹配。新的 SDK 嵌套 notices 保留实入包的 content-type 与 Rolldown 的完整声明；此前版本的 Ajv 及其嵌套来源仍可在[基线声明](https://github.com/MonsterXia/scrcpy-plus/blob/ad7f525c/vendor/cli-notices/mcp-server-2.4.0.txt)查阅。回退本批并重建可恢复 SDK 原 provider 与全套声明。

macOS 27.2.1 arm64，Node 22.22.3，定向 44/44。MCP 协议测试改从正式 `build-cli.mjs` 启动产物，覆盖 legacy/2026 stdio、错误、取消和二进制。离线安装 44 项工具和两端无服务错误通过。tgz 154,506 字节，SHA-256 为 `7af2247a4a62c94a5c28f0814dc2a965a44dea3c2e9efb5433af3fcf03b0f8b9`；MCP 为 `4ba1453eca28152f28abe3761131913712800ce50c14666e07cfd394062fc836`。包许可仍为 AGPL；下一项为 datetime 的同源时间规则。

## 独立包的日期、时间与 datetime

基线 `74c33679`（完整 URI 批次 [#236](https://github.com/MonsterXia/scrcpy-plus/pull/236) 合入点）。Zod #1494 引入注明改编自 Brock Adams 回答的日期时间模式，#2522 提取共享的日期与时间规则，后续修订加入了月长、闰年与精度等检查。锁定版本的三个 ISO schema 分别使用 `date`、`time(def)`、`datetime(def)`。独立包在同一个 ESM 格式入口替换这三个绑定，原回答、首版与许可链接作为沿革保留。[最初改编](https://github.com/colinhacks/zod/pull/1494/files) · [共享提取](https://github.com/colinhacks/zod/pull/2522/files) · [构建版本](https://github.com/colinhacks/zod/blob/b500a2ee95134f81d74da7911d7378dd2853d042/packages/zod/src/v4/core/schemas.ts)

MIT 模块 `src/mcp/iso-formats.mjs` 按公历月长和四百年闰年周期构造日期，分别组合分钟、秒、小数部分与时区。延续基线的四位年份（含 0000）、00–59 秒、分钟精度、本地时间以及可选数值偏移。带时区的默认精度要求秒；显式精度 -1 接收分钟。Zod JSON Schema 中三项正则文本会变化，既有工具名和参数契约保持原样。[RFC 3339 日期范围与闰年](https://www.rfc-editor.org/rfc/rfc3339#section-5.7)

在 macOS 27.2.1 arm64、Node 22.22.3 上执行上文的构建、打包、解包和离线安装。定向命令追加 `test/automation-iso-formats.test.cjs`，共 47/47 通过。日期覆盖全部 10,000 个年份的 2 月 29 日、8 个边界年份的月日组合及非法表示；时间/日期时间覆盖 8 个精度值、local/offset 组合、时区与小数边界。测试通过构建插件验证三个 Zod schema 实际发出的 pattern；成品图包含独立模块。tgz 的 SHA-256 为 `eb4c7adb72e1047aae8a357e56102cfcbf309b5f0f1b0bf9b332801a3c817829`，解包 MCP 为 `71c6efbadc04d6bb34d3767bb7d7c4b157a9ebc4817a5e2cd60bfb454ee15102`。回退本批可恢复上游三个绑定。

双向互通均使用独立 profile、真实回环服务及 service.status。按发行 SHA-256 核对 dev.4 tgz 后，按上文 `SCRCPY_PLUS_TEST_CLIENT_PACKAGE` 用其两个入口访问候选服务。反向由 `git archive v1.0.5-dev.4` 取生产 server/service 模块，用候选解包出来的两个 bin 调用；均返回相同的旧版本、实例、API 版本与 PID。本次无需启动完整 Electron 或访问设备。Windows 的旧 profile ACL 限制沿用前述记录。

#194 之后的四项依赖片段均已取得适用于成品的依据或从 tgz 移除。整体 AGPL 声明仍在；自有输入的逐路径授权、旧版 Windows 互通及同提交桌面和 CLI 发行联验继续按各自条件推进。

## 协议 v1 响应读侧

在 `f4438afd` 恢复 `79219adf` 上的读侧批次，接续 [#255](https://github.com/MonsterXia/scrcpy-plus/pull/255)（合入 `899d2560`）。读侧实现者只收到[公开传输契约](../scrcpy-plus/automation/protocol.md)中的媒体类型、信封和限额，以及黑盒测得的函数签名、错误优先级、校验结果和 Buffer 视图语义。实现者未读取旧实现、快照草稿或差异；基线比对与集成另行执行。在 `src/common/automation/wireReader.ts` 独立实现响应媒体类型、JSON 与二进制解码以及 artifact 长度检查。两条 bin 的构建图均实际写入这个 MIT 模块；原 `wire.ts` 保留桌面编码器及原有导出，其对两个 bin 的贡献均为 0 字节。桌面生成响应、客户端读到响应后的身份与版本检查继续使用原入口。包内附新模块路径和完整 MIT 许可。回退本批即可还原读侧。

协议版本、原始字节布局和错误分类维持 v1。按上文构建、打包后核对两张输出图及 7 个解包文件。macOS arm64、Node 22.22.3，定向命令追加 `test/automation-artifacts.test.cjs`，51/51 通过。379 个基线差分覆盖 JSON 上限、头长、UTF-8、帧/文件的元数据与长度、空文件、截断和共享 Buffer 视图。以 dev.4 的生产 wire 模块和候选模块互换编码、解码，帧、空文本和图片 artifact 共 6/6；两个版本的 CLI/MCP 与对方生产回环服务的 service.status 均通过。离线安装后可列出 44 项工具。tgz SHA-256 为 `451b039f2712a917415ce42e5250509bbee3d6dce617296e04e3bcb674603468`，CLI 为 `eecde74a6c1b9889863711efaa75a2eb6e0ef215eb9e034db490203b745c7cd5`，MCP 为 `dbb273bb4db3605bc2c93c31ced0f41a4b4536268d840dab2d599fe57011130f`。其余 CLI、MCP、自有协议定义和随包文档的许可继续逐路径处理。
