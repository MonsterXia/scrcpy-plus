# Security policy · 安全政策

## Report a vulnerability · 报告疑似漏洞

Open the repository's **Security** page. If **Report a vulnerability** is available, use it to send the report privately. If the button is absent, open an issue asking the maintainer for a private reporting channel. A message such as “I would like a private contact for a security report” is sufficient. Wait for that channel before sending technical details or attachments. [Security page](https://github.com/MonsterXia/scrcpy-plus/security) · [Request a private contact](https://github.com/MonsterXia/scrcpy-plus/issues/new?title=Private%20security%20contact%20request&body=Please%20provide%20a%20private%20channel%20for%20a%20security%20report.)

请从仓库 **Security** 页进入。如果有 **Report a vulnerability** 按钮，可直接私密提交。如果没有，只需通过上方入口公开询问「请提供安全问题的私密联系方式」。收到私密渠道后再发送技术细节或附件。公开 Issue、PR 和截图中都请省略漏洞细节。

## What to include privately · 私下提供的信息

- The release tag or commit, host OS and affected component, such as the desktop app, device connection or local CLI/MCP service. / 版本标签或提交、电脑系统及受影响组件，例如桌面端、设备连接或本地 CLI/MCP 服务。
- The permissions or setup involved, what you observed and the possible impact. Use sanitized logs or test data. Omit passwords, signing material, Apple IDs, device serial numbers and pairing records. / 描述所需权限、环境、现象及影响。使用脱敏日志或测试数据，移除密码、签名材料、Apple ID、设备序列号和配对记录。

Reports about stable releases, prereleases and source builds are welcome. Include the affected version even if it has been archived. The two-prerelease download limit describes artifact retention. Security fixes and affected versions should be identified in the relevant advisory or release notes.

正式版、预发布和源码构建均可报告。即使版本已经归档，也请提供原版本号。「最多两个预发布」指可下载的发行数量。维护者核实后，通过私密渠道协调修复和披露，并在相应公告或发行说明中标明受影响版本。
