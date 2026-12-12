# USB iOS 实时日志记录解码

2026-12-12，基线 `56eb1481`。本批独立实现 [trace_record.py](../../native/ios-device/trace_record.py) 和[合成帧测试](../../native/ios-device/test_trace_record.py)，两份 Python 文件采用[仓内 MIT 声明](../../LICENSES/MIT.txt)。已接入构建摘要，在 macOS 上通过[冻结助手和配对真机检查](ios-frozen-audit.md#集成候选)。根许可不变。

## 接入边界

[workspace.log_rows](../../native/ios-device/workspace.py) 沿用[配对 USB 传输](ios-frozen-device-services.md#工作区实时日志的配对-usb-传输)，负责确认订阅、通知 ready、检查外层标记和长度、读取及取消。发送时调用 `await service.send(start_activity_request())`。每次返回独立字典，`Request=StartActivity`、`Pid=-1`、`MessageFilter=65535`、`StreamFlags=292`，包含载荷、调试和信息，关闭历史回放。

读完标记和小端长度后调用 `yield decode_log_record(await read(size))`。只传单条记录体。输出与 [IosLogRow](../../src/common/iosWorkspace.ts) 一致，时间为主机本地 ISO 时间，截到毫秒，无时区后缀。进程取可执行文件路径末段，最多 512 个字符。消息最多 4096 个字符。两者以 UTF-8 解码，用替换字符处理坏字节。保留无符号 PID。等级 0、1、2、3、16、17 分别显示为 `NOTICE`、`INFO`、`DEBUG`、`USER_ACTION`、`ERROR`、`FAULT`，其余按十进制显示。

## 协议与边界

字段位置参考[公开的 relay 包头声明](https://cgit.sukimashita.com/libimobiledevice.git/tree/include/libimobiledevice/ostrace.h?id=60bf03b4cac8ed5f52f803cdb031a404c0da3beb)，用自构造字节串核对基线公开接口的输出。订阅参数与等级名称取自基线工作区的可观测行为。新模块只使用 Python 标准库和仓内 `usb_services.MAX_SERVICE`。

- 固定头 129 字节，小端读取 PID、秒、微秒、等级和各段字节数。头长和进程路径长度为零时按固定头和路径结束符定位，非零时校验。进程路径后依次是日志来源映像路径、消息、子系统和类别。未声明的尾部数据不进入输出。
- 记录体上限 16 MiB。查找进程路径结束符前先为后面四段预留空间，逐段检查非零长度的末尾 NUL。头或字段截断、长度越界、缺失结束符、微秒越界及主机无法表示的时间均抛出 `ValueError`，不在错误中携带原始内容。每个输出文本最多解码字符上限四倍的字节数。
- 采用协议的 64 位秒和 32 位消息长度。基线合成对照中，旧接口只使用秒的低 32 位和消息长度的低 16 位。超出该范围的值按完整字段校验和读取。未在设备上观察这些极值。

## 定向验证与下一步

在仓库根目录执行，禁用 site 包和字节码写入。macOS arm64、Python 3.13.9 下三个时区各通过 13 项，覆盖全部 256 个等级值、逐字节截断、字段边界、空字段、无效 UTF-8、多字节字符截断、时间溢出和 16 MiB 临界值。

```sh
for zone in UTC Asia/Shanghai America/Los_Angeles; do
  TZ=$zone python3 -IBS -m unittest discover -s native/ios-device -p 'test_trace_record.py' || exit 1
done
```

另用锁定版 `pymobiledevice3==11.57.1` 的公开接口作一次性黑盒对照。每个时区比对 256 个等级样例及 300 个时间与文本组合，覆盖纪元、夏令时切换、2038 年边界、长文本和无效编码。共 1,668 组五字段相同，订阅参数相同。上述回归命令和运行模块均不导入旧库。

首轮 USB 真机订阅在第 197 条之后报错。按上面的公开包头复核：子系统和类别长度为 16 位，中间的保留字节可能非零；子系统缺席时即使类别字段非零，记录也可能在消息结尾结束。修正这两处判定后，在 iOS 27.2.1 实时流上逐条比对相同输入，5,000 条记录均成功，五个输出字段与原解码器一致。只记录计数。Windows、其他系统版本及物理重连待验。回退时一并恢复原订阅参数与解码调用、冻结规则、测试及构建摘要，再重建助手。
