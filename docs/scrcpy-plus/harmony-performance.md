# 鸿蒙应用进程常驻内存

在「概览」选中已连接的鸿蒙设备，打开「进程」，选中能与已安装应用包名匹配的进程，点「开始采样」。进程名可以是包名本身，也可以带 `:worker` 一类子进程后缀。未选中、名称截断无法匹配、设备身份有冲突时不能开始。

每次读取结束约 2 秒后发起下一次。图表与[桌面性能趋势](performance.md#读趋势图)共用时间轴、选点滑块和峰值显示。最近 120 条记录只保留在当前面板，按本地时间显示。暂停会中断本次读取并断开曲线，继续时仍核对原进程。停止后可查看记录，重新开始会清空历史。切换进程、设备、连接代次或离开进程页会取消采样并清空这组数据。

## 读数和可用条件

- 仅尝试读取当前 PID 的常驻内存。HDC 通过固定的只读 shell 命令读取 `/proc/<pid>/status` 的 `VmRSS`。表格和选点说明保留原始 kB，曲线以 MiB 显示一位小数。按 [Linux procfs 说明](https://docs.kernel.org/filesystems/proc.html) 和 [内核的单位换算](https://raw.githubusercontent.com/torvalds/linux/v6.6/fs/proc/task_mmu.c)，此处每 kB 为 1,024 字节。模拟例子中 `VmRSS 4608 kB` 对应 4.5 MiB。RSS 包括共享页，可能有统计延迟，不能用来推断应用独占内存或所有进程的总量。
- 要求设备提供兼容的 procfs、`cat`、`head`、`tr` 和相应权限。采样前后核对 [stat 第 22 字段 starttime](https://man7.org/linux/man-pages/man5/proc_pid_stat.5.html)，检查进程状态、PID、可用的 Tgid、四列 UID 和 cmdline 首参数。只有数字 PID 进入命令，命令行后续参数不传回桌面。面板跨次核对启动计数和 UID，列表提供数字 UID 时也与之比对。
- 进程退出、身份变化、权限被拒绝、缺字段、缺单位或 HDC 读取失败时停止，缺测显示「—」，不会用 0 或进程列表的 RES 填补。若前后都能读到同一进程的 stat，仅 status 或 cmdline 缺失，界面提示读数不可用。采样面板暂不支持 CPU 和帧率。不同鸿蒙版本上的 procfs 实现和权限需要实机确认。

## 验证与待办

Windows x64、Node 22.22.2、Electron 45.0.0 下，188 项定向测试通过。补充主窗口注册顺序与销毁断言后，相关 6 项复验通过。类型、lint、双语词条、主进程、preload、渲染构建和桌面 Doctor 通过。下列数据均为模拟输入。

| 双语桌面场景 | 核对结果 |
| --- | --- |
| 鸿蒙进程 | 首个进程依次显示 64、32 MiB，暂停断线，继续后为 16 MiB。切换后峰值重置为 8 MiB。拒绝权限或复用 PID 均停止并保留原峰值。暂停、停止、切换、离页各取消一次在途读取。 |
| Android 既有趋势与网络 | 同一脚本不带参数和带 `--network` 各复验两种语言，峰值、缺测、PID 复用及网络增量、重置、切换通过。 |

三组场景的六个临时实例均退出并清理完成，未出现预期外的 HDC 命令。

- `node --test test/harmony-performance.test.cjs test/debug-workspaces.test.cjs test/harmony-tool-document.test.cjs` 用模拟 HDC 和进程列表覆盖取消、迟到回复、换代、UID 变化、拒绝访问和文档失效。shell 用例只读临时目录中的合成文件。
- 完成主进程、preload 和渲染构建后运行 `npm run verify:desktop -- doctor` 和 `node script/check-android-trends.cjs --harmony`。后者使用临时配置、隔离的空 HDC 跟踪器和模拟进程 IPC，分别检查英文浅色、中文深色。证据写入 `.device-regression/evidence/harmony-trends-*/`。
- [#540](https://github.com/MonsterXia/scrcpy-plus/issues/540) 仍待授权鸿蒙设备。记录系统版本和 HDC 连接方式，选两个测试进程，按同一 PID、UID、启动计数和接近的时间核对原始 `VmRSS`、界面 kB 和换算后的 MiB。再验证权限限制、暂停期间重启应用、切换进程、断开重连和离页取消。仅保留脱敏字段及时间，避免公开整段进程信息。
