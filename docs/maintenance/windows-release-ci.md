# Windows 安装包签名与验收

[#505](https://github.com/MonsterXia/scrcpy-plus/issues/505) 涉及 Windows x64。公开的 1.0.5 仍为未签名安装器。普通开发打包、PR 预检和未勾选 `sign_windows` 的 [Release Build](../../.github/workflows/build.yml) 都显式关闭签名，控制台显示 `UNSIGNED`。安装验收只接受 `NotSigned`，异常签名也会失败。

## 发行环境

正式签名由仓库维护者另行配置和授权。仅从受保护的 master 手动运行 Release Build 并勾选 `sign_windows` 才会调度签名作业。该工作流也会执行 macOS 正式签名和公证，不能用于普通验证。

1. 维护者先保护 `windows-release` 环境，限定 master 并设置审批。仅在此环境提供 `AZURE_TENANT_ID`、`AZURE_CLIENT_ID`、`AZURE_CLIENT_SECRET` 三项 secret，限定为目标证书配置的签名权限。不要使用仓库或组织级同名凭据。
2. 在环境中设置 `WINDOWS_PUBLISHER`（证书完整 Subject，与 Windows 返回的顺序和空格一致）、`WINDOWS_SIGNING_ENDPOINT`（Azure 区域 HTTPS 地址）、`WINDOWS_SIGNING_ACCOUNT` 和 `WINDOWS_SIGNING_PROFILE` 四项变量。
3. 确认环境保护生效后，维护者在仓库级设置 `WINDOWS_SIGNING_READY=true`。停用环境时先移除该开关。开关缺失时，显式签名请求在准备阶段失败。不要在普通 PR 或本地环境注入上述凭据。

签名步骤使用[锁定版 electron-builder 的托管签名接口](https://www.electron.build/v26/docs/features/code-signing/code-signing-win/)和 [Microsoft 时间戳服务](https://learn.microsoft.com/en-us/azure/artifact-signing/concept-certificate-management)。[封装配置](../../script/lib/windows-release.mjs)要求 SHA-256 文件摘要及 RFC 3161 时间戳，限定应用、NSIS 安装器和卸载器。HDC 等第三方资源保留原始摘要。服务凭据只传给封装步骤，不写进打包配置、命令参数或验收报告。签名失败不得以未签名构建替代。

## 核验成品

仅在一次性托管 Windows runner 上运行[安装验收](../../script/check-windows-install.ps1)。安装前核对 NSIS 和解包主程序，安装、覆盖和切换安装范围后核对实际主程序及卸载器。签名作业要求内嵌 Authenticode 有效、发布者完全一致、时间戳存在，并通过 Windows SDK SignTool 的全签名验证。任何警告或失败都中止。安装后主程序的 SHA-256 必须等于打包目录中的主程序，安装器产品版本和运行中的应用版本都须符合包清单。

两个安装范围均完成卸载后才生成 `verification-win-x64.json`，包含提交、运行链接、版本、签名模式、文件摘要及验签结果。[附件检查](../../script/check-release-attachments.mjs)复算最终 EXE 的 SHA-256、SHA-512、大小及 blockmap，核对报告和 `latest.yml` 后才输出上传清单。PR 预检运行相同的未签名检查，不上传安装包。

## 证据与后续

Windows x64、Node 22.22.2 使用 `test/windows-signature.test.cjs` 和虚构证书对象验证有效签名、无签名、缺少时间戳、错误发布者、签名异常、版本错误及 SignTool 警告分支。首次 [CI](https://github.com/MonsterXia/scrcpy-plus/actions/runs/52118277286) 发现安装模拟未提供新验签入口，并且直接加载打包器内部模块触发循环依赖。补齐模拟、改用公开入口后，本地四项定向检查通过，覆盖上述分支、三种安装路径、替换程序拒绝、签名范围与作业隔离。没有导入证书或调用签名服务。

正式验收仍需受保护环境、实际签名的同一批安装器与主程序、托管安装和最终附件核验记录。留存提交、运行链接和公开摘要，不能上传凭据或调试环境转储。替换证书、重新签名或重建后，重新执行安装与附件核验。
