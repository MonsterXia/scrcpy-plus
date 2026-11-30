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
