# iOS RemoteXPC 值和消息帧

2026-12-12，基线 `e0779695`，分支 `codex/mit-xpc-values`。[编解码器](../../native/ios-device/xpc_values.py)和[直接回归](../../native/ios-device/test_xpc_values.py)仅依赖 Python 标准库。此提交没有切换生产调用、打包规则、依赖或许可声明。

## 来源与范围

依据 [RemoteXPC 握手与目录样例](https://doronz88.github.io/pymobiledevice3/master/internals/remotexpc/)、[RSD 服务说明](https://idevice.wiki/docs/service-reference/connection/rsd/)、仓内 `6073ac6f` 的目录夹具和 `f8d9f29b` 的 CoreDevice 启动契约独立实现。消息头、类型标签、填充和文件描述用自构造输入对照[锁定版本](../../native/ios-device/requirements.lock) `pymobiledevice3==11.57.1` 的公开接口。未移植旧实现。黄金帧只含合成数据。

本层只处理内存中的值和完整消息。HTTP/2、按流缓存与拆包、握手顺序、消息编号分配、服务调用、错误映射、文件内容传输均由调用方负责。

## 对接

```python
from xpc_values import FileTransferType, XpcInt64Type, XpcUInt64Type, decode_frame, encode_frame, frame_size

request = {'count': XpcInt64Type(2), 'versions': [XpcUInt64Type(629), XpcUInt64Type(3)]}
wire = encode_frame(request, message_id=7, wanting_reply=True)
assert frame_size(wire[:24]) == len(wire)
assert decode_frame(wire).payload == request

image = FileTransferType(transfer_size=2**33, transfer_id=3)
assert decode_frame(encode_frame({'img': image})).payload['img'].transfer_id == 3
```

- `encode_value` 和 `decode_value` 处理一个带类型标签的值。支持空值、布尔、两种 64 位整数、双精度浮点、`XpcDate`（有符号 Unix 纳秒）、二进制、UTF-8 文本、UUID、列表、字典及文件描述。普通 `int` 作为消息值会报错，调用方需指定符号。解码后的整数保留相应的 `int` 子类。
- `encode_frame` 接受字典或 `None`。空字典带有效载荷，`None` 只生成控制头。默认置 `ALWAYS_SET`，字典非空时加 `DATA_PRESENT`。显式 `flags` 替换默认位，`wanting_reply=True` 再加 `WANTING_REPLY`。`decode_frame` 返回 `XpcFrame(flags, message_id, payload)`，保留未知标志位。控制消息的语义由上层判断。
- 按流收集 `bytes` 或 `bytearray`。不足 `HEADER_SIZE`（24 字节）时 `frame_size` 返回 `None`，齐头后立即校验并给出第一帧的总字节数。等待足量后只把这一段交给 `decode_frame`，保留后续字节。无效输入抛出 `ValueError`，不可当成缺少分片继续累积。
- `f8d9f29b` 中的 `core_launch.py` 可从本模块导入同名的 `XpcInt64Type`、`XpcUInt64Type`。同步切换传输编码入口，避免两套整数类混用。原测试的封装与解码可用 `decode_frame(encode_frame(request, wanting_reply=True)).payload`。拒绝信息按普通 `CoreDevice.error` 字典保留 `code`、`userInfo` 和递归的 `NSUnderlyingError`。未实现独立的 XPC ERROR 类型或系统句柄。
- 目录中的字符串端口、整数端口、布尔能力、服务属性、特性列表和设备身份保留原类型。文件描述的 `transfer_id` 与外层 `message_id` 独立，`transfer_size` 取自描述字典的非负整数 `s`。新建时使用无符号大小，读回的 `metadata` 保留大小标签、字段顺序与扩展信息。不会按声明的文件大小分配内存。

## 校验与证据

帧头按小端读取魔数、32 位标志、64 位载荷长度和 64 位消息号。非空载荷校验第二个魔数、版本 5 和字典根。单帧含头最多 16 MiB，独立值同限。根深度为 0，最大深度 32，每次最多 65,536 个带标签的值，文件描述和子字典都计入。每层容器同时校验字节数、元素数和父级边界。拒绝重复键、无效布尔、无效 UTF-8、缺失或内嵌 NUL、非零对齐填充、未知类型、截断和尾随字节。

macOS 27.2.1 arm64、Python 3.13.9，仓库根目录执行以下命令，禁用 site 包、字节码和用户路径后 19 项通过。

```sh
python3 -IBS -X dev -W error -m unittest discover -s native/ios-device -p test_xpc_values.py -v
```

另做了以下一次性离线检查。

- 用 `random.Random(96)` 生成 1,000 组混合字典，覆盖嵌套列表、整数、浮点、UUID、多字节字符、二进制和空值。用旧库公开的 `create_xpc_wrapper` 比对编码字节，用 `XpcWrapper.parse`、`decode_xpc_object` 交叉解码，再按对应整数类型重编码。全部一致。另核对 8 种单标志控制头。
- 用 `git show` 只读加载 `f8d9f29b` 的启动请求构造，在内存中固定两个 UUID 并替换整数导入。普通启动、Runner 首启和替换启动三组字节一致。`6073ac6f` 的目录夹具、合成进程回复和嵌套拒绝回复也通过双向对照。
- 大小取 0、1、2³²、2⁶³、2⁶⁴−1，传输号取 0、1、2³²+7、2⁶⁴−1。20 组编码逐字节一致。旧库公开解析结果中的 `msg_id` 保留线上值，但高层解码的 `transfer_id` 均为 0。本模块保留原传输号。
- 对测试中的 `REQUEST` 和 `IMAGE` 逐位置替换成其余 255 种字节。61,200 个变体中，42,294 个抛出 `ValueError`，18,906 个用读出的载荷、消息号和标志重编码后与输入完全相同。

未操作设备或账号。后续集成需将新模块纳入构建摘要及冻结检查，保留仍被其他调用方使用的旧依赖。待验证真实目录的类型和填充、iOS 26 启动及拒绝、镜像描述与传输流对应关系、Windows 和 macOS 冻结成品。集成前可直接回退本提交。
