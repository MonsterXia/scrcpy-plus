# 从问题报告复制工单模板

## 使用方法

在投屏窗口选择「记录问题」，填写复现步骤，核对报告字段和已选操作，必要时编辑截图和日志。检查导出预览后，展开「复制工单模板」。选择 GitHub、Jira 或禅道，填写标题、预期结果和实际结果，再检查下方文本并点「复制模板」。如有缺失项，预览会标出「待补充」。切换格式或收起模板会保留输入，关闭报告后清除。

GitHub 版以 Markdown 标题分节，用可容纳输入中反引号的围栏保留字面内容。Jira 版使用 `h2.` 分节，禅道版使用方括号标题。复制结果供用户粘贴到适用的字段，按目标系统编辑器调整格式。应用不连接工单系统，不自动创建问题。

## 内容边界

- [模板组件](../../src/renderer/components/IssueTemplates.tsx)仅接收已选文字和附件标记。切换模板不改写 HTML 报告。标题、预期和实际结果只用于模板。
- 复现步骤包括已填写的说明和保留的操作。设备字段跟随勾选。录制期间输入的内容保持隐藏。
- 附件清单仅列出已选的日志片段和编辑过的截图，不含日志正文、路径、图像数据或原图。请自行检查遮挡范围、另行准备附件。
- [格式化函数](../../src/renderer/components/issueTemplate.ts)发现常见个人路径、图像数据或变量赋值时，会隐藏从匹配位置到该行结尾的文字。此处理无法识别所有敏感内容。请检查预览，尤其留意手动输入的姓名、账号和其他私人信息。
- 复制失败时可以手动选中文字。修改已选内容或关闭预览后，迟到的剪贴板错误不会触发旧内容的回退复制。

## 复核步骤

在已安装依赖和 Electron 运行时的工作树中执行以下命令。

```sh
node --test test/issue-templates.test.cjs test/problem-report.test.cjs test/plus-native-renderer.test.cjs
npm run build:preload
npm run build:renderer
node script/check-harmony-mirror.mjs
```

[隔离脚本](../../script/check-harmony-mirror.mjs)在临时配置里模拟投屏和日志，拦截测试页的复制操作并拒绝模板操作期间的 HTTP 请求。核对中英文下三种模板的预览和复制内容、字段取舍、换行、窄窗口、键盘操作及原报告保存。

Windows x64、Node 22.22.2 上，定向用例通过 41 项。应用和 Vite 类型、lint、词条检查以及 preload 和 renderer 构建通过。首轮 Electron 验收在第二次截取隐藏窗口时超时，改为按窗口编号读取 Electron 的画面，保留 30 秒截止。未接入真机或外部工单系统。
