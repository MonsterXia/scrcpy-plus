# Contributing to Scrcpy Plus · 贡献指南

Issues and pull requests are welcome in English or 简体中文. Search existing issues first. For a bug, describe the smallest task that fails and the version you used. For a feature, describe the user need and a concrete example. For a suspected vulnerability, follow the security reporting instructions. [Issue chooser](https://github.com/MonsterXia/scrcpy-plus/issues/new/choose) · [Security policy](SECURITY.md) · [Code of conduct](CODE_OF_CONDUCT.md)

欢迎用中文或英文参与。提交前先搜索已有 Issue。报告故障时给出最短复现步骤及版本，建议功能时说明要完成的任务和使用场景。疑似安全漏洞请走安全报告渠道。

[Report a bug · 报告故障](https://github.com/MonsterXia/scrcpy-plus/issues/new?template=bug_report.yml) · [Request a feature · 提出功能建议](https://github.com/MonsterXia/scrcpy-plus/issues/new?template=feature_request.yml)

## Logs for bug reports · 故障报告所需日志

After the failure and before restarting Scrcpy Plus, open **Tools → Application Logs**. Note the approximate time. Include a few lines before and after the failure so reviewers can match the messages to your steps. Use **Copy results** to copy filtered output or **Save results** to export it as plain text. Review the text for credentials, Apple IDs, device serial numbers and personal paths before pasting or attaching it to a public issue.

故障发生后，先记下大致时间，在重启 Scrcpy Plus 前打开 **工具 → 应用日志**。窗口显示本次运行的近期日志。保留出错前后几行，方便维护者对应复现步骤。可按关键词筛选，点击 **复制结果** 可将筛选结果复制到剪贴板，点击 **保存结果** 可选择位置并导出纯文本文件。请先移除凭据、Apple ID、设备序列号和个人路径，再粘贴或上传到公开 Issue。

If the app cannot start, the log window is inaccessible or the failure produces no relevant entry, explain this in the form’s required log field. For device-specific failures, an excerpt from Android Logcat or HarmonyOS HiLog can also help. Choose **Save filtered results** to include full matching messages, including folded lines. **Save all** also includes hidden records. Review and redact the file before sharing.

如果应用无法启动、日志窗口无法操作，或故障没有产生相关记录，在必填日志栏说明原因即可。设备端故障可额外附 Android Logcat 或鸿蒙 HiLog 片段。选择 **保存筛选结果** 可导出完整命中消息（含折叠行）。**保存全部** 还包含未命中的记录。分享前请检查文件并脱敏。

## Local development · 本地开发

Fork or clone the repository and start a branch from `master`. Use a supported Node.js version and the checked-in npm lockfile. The build guide lists the Node.js versions, OS-specific tools, and Android and iOS prerequisites. [Build guide](docs/build-guide.md) · [Source layout](docs/repository-guide.md)

从 `master` 建立工作分支。按构建指南选择受支持的 Node.js 版本并准备对应平台工具链，使用仓库锁文件依次安装依赖、准备设备资源并构建应用。

```sh
npm ci
npm run init
npm run build
npm start
```

## Preparing a pull request · 提交 PR

1. Keep the change focused. Edit the original sources and preserve upstream notices. Add or update a regression test when it can capture the bug. / 每个 PR 聚焦一项变更，修改原始源码并保留上游声明。适合自动验证的故障应有对应回归用例。
2. For code changes, run the relevant tests, `npm test` and `npm run lint`. For documentation, check links, examples and `git diff --check`. Update English and Chinese strings together for visible UI changes. / 代码修改运行相关用例、全量单测和 lint。文档修改核对链接、示例和差异格式。界面词条同步中英文。
3. Target `master`. Explain the user-visible effect, link any related issue, and give the commands and results you observed. For device changes, identify the host OS, device OS and connection type. Distinguish simulator, real-device and installer results, and mention any untested platform. / PR 写明用户可见变化、关联 Issue、实测命令和结果。涉及设备时区分模拟、真机和安装包验证，列明未测平台。
4. Before merging, an independent reviewer who did not implement the change must review the PR diff and verification evidence. Record the reviewer, reviewed commit and review link in the PR. Resolve blocking findings before merging and request another review after changes that affect the findings or conclusions. / 每个 PR 合入前须由未参与实现的审查者独立核对差异和验证证据。在 PR 中记录审查者、被审查的提交及审查记录链接。阻塞问题解决后方可合入，影响审查结论的后续改动须复审。

For UI changes, a redacted screenshot or a brief keyboard walkthrough can help reviewers verify the result. Remove device identifiers, credentials and personal content before attaching evidence. [Accessibility statement](ACCESSIBILITY.md) · [Project license](LICENSE)
