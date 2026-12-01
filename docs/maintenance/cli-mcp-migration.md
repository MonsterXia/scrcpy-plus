# 独立 CLI / MCP 输入与随包声明

本批基线为 `11c9e42`，构建入口为 `script/build-cli.mjs`。范围是独立 npm 包的来源清单、第三方声明和安装验收。本批沿用 AGPL-3.0。两个可执行文件均与同机、同依赖的基线逐字节相同。回退本批提交即可恢复原构建脚本和声明生成方式。

## 两个实际入口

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

## 第三方材料

- 构建从实际输出图定位 npm 包，复制 server/core 2.4.0 和 Zod 4.6.7 的完整 LICENSE。SDK 保留按贡献适用的 Apache-2.0、MIT 与文档说明。两个可执行文件还带有 esbuild 0.21.5 生成的模块辅助代码，声明取自该版本 LICENSE.md。
- server 的 `src-*.mjs.map` 列出 content-type 1.0.5。`ajvProvider-*.mjs.map` 列出 ajv 8.18.0、ajv-formats 3.0.1、fast-deep-equal 3.1.3、fast-uri 3.1.8、json-schema-traverse 1.0.0。依据上游锁文件的 SHA-512 校验六份 npm tarball，在 `vendor/cli-notices/mcp-server-2.4.0.txt` 保留各自的 package/LICENSE。fast-uri 保留 Gary Court 与 Fastify 的 BSD 三条款声明，其余五包为 MIT。[SDK v2.4.0 锁文件](https://github.com/modelcontextprotocol/typescript-sdk/blob/v2.4.0/pnpm-lock.yaml)
- ajvProvider 含 draft-07、2019-09、2020-12 的 JSON Schema 元模式。随包保留规范作者的 BSD 选项。SDK 的 `chunk-*.mjs` 含 rolldown:runtime。SDK 使用 tsdown 0.18.4 构建，锁定 Rolldown 1.0.0-beta.57；附上该 tag 的 LICENSE 和 THIRD-PARTY-LICENSE。[元模式版本索引](https://json-schema.org/specification-links) · [规范许可](https://github.com/json-schema-org/json-schema-spec/blob/51326f80900357fe3069beb4f5f575db24c1b9a7/LICENSE) · [Rolldown 原声明](https://github.com/rolldown/rolldown/tree/v1.0.0-beta.57)
- 更换 SDK 时，从新版本实际写入输出的 chunk、source map、内嵌资源和上游锁文件重做核对。ajv-formats 的 URL、byte、快速 URI 和 Ajv 的 ucs2length 所引片段补入 Diego Perini、Miguel Mota、Mathias Buus 和 Mathias Bynens 的原始 MIT 声明。完整 URI 对应 Jeff Roberson 的正则，IPv4 对应《Regular Expressions Cookbook》，快速 email 引用了 HTML 及 Stack Overflow。
- Zod 的 base64、datetime、emoji、e164 确实保留在 mcp.cjs，随包条目列明作者、原始回答或文章及变动。两个 Stack Overflow 回答的原始版本分别适用 CC BY-SA 3.0 和 2.5。最终发行仍须核对实际改编片段的相同方式共享义务，以及书籍、URI、HTML 与博客引用的适用范围，或替换相关实现。[回答版本的许可规则](https://stackoverflow.com/help/licensing)

## 复验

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
