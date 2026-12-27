# Licia a–i 和符号开头模块行为核查

覆盖 235 个源模块，逐项登记可观察契约、边界、同名上游用例和对应仓库行为测试。Node 分支、浏览器分支及外部夹具分别按实际验证证据记录。 [逐文件清单](licia-a-i.tsv)

## LICIA-AI-01 Channel 销毁跳过同伴

- **P3 · 已修复。** 销毁遍历当前数组，而断开操作同步缩短该数组。有多个同伴时数组下标移动，留下仍可接收消息的连接。使用销毁开始时的同伴快照，按原顺序解除各条双向连接。 [实现](../../../../vendor/packages/utilities/src/Channel.ts#L55)
- 合成三个同伴，修复前有连接残留，修复后均解除并保留其他同伴之间的连接。已验证重复销毁及原有同步消息行为。 [回归](../../../../test/utilities-infrastructure-rewrite.test.cjs#L168)

## LICIA-AI-02 isPrime 遇到正无穷时无法结束

- **P3 · 已修复。** 正无穷作为试除上限永远无法到达。当前直接返回 false。原有分数与有限输入行为继续由历史用例校验。 [实现](../../../../vendor/packages/utilities/src/isPrime.ts#L7)
- 本机使用有独立超时的进程运行原构建并观察到超时。修复后在相同进程隔离下确认返回 false。 [回归](../../../../test/utilities-bounded-numbers.test.cjs#L7)

## LICIA-AI-03 chunk 可计算出无法装入返回数组的组数

- **P3 · 已修复。** 例如以 `Number.MIN_VALUE` 拆分一个元素，所需分组是正无穷。越过 JavaScript 数组最大长度的请求在分配循环前抛出 `RangeError`。 [实现](../../../../vendor/packages/utilities/src/chunk.ts#L3)
- 原构建在有独立超时的进程内未完成。修复后验证快速失败、零值默认分组，并保留既有分数宽度和稀疏数组用例。 [数值回归](../../../../test/utilities-bounded-numbers.test.cjs#L7)、[数组回归](../../../../test/utilities-array-access.test.cjs#L50)

## LICIA-AI-04 fill 可在不推进的数值索引上反复写入

- **P3 · 已修复。** 起点为负无穷或超过整数精度后加一不改变索引，终点为正无穷时循环也没有有限终点。按实际进入的写入范围拒绝这些边界，正常区间保持原地写入。 [实现](../../../../vendor/packages/utilities/src/fill.ts#L6)
- 原构建在独立进程中命中超时。修复后的进程覆盖正负无穷、精度上限、零写入及同一数组返回。 [回归](../../../../test/utilities-bounded-numbers.test.cjs#L7)

## 验证范围

- 上游 Node fallback 定向运行 195 个模块、317 项用例，全部通过。上游 `ajax` 和 `fetch` 的 Sinon 夹具未安装或执行。其余 38 个模块的 Browser、宿主或人工分支按清单标记。
- 通过临时生产构建运行仓库专题组，140 项通过，首次因未配置 Chrome 跳过一个浏览器用例。使用本机 Chrome 重新运行浏览器组及核心回归，48 项通过，含两组真实浏览器的上游用例，其中 13 个模块属于此清单。
- Licia 库变更落在 `src/`。测试产物在临时目录生成，未修改仓库内生成文件。

全仓收尾在隔离目录安装上游 Sinon 夹具，补跑 ajax、fetch 及两个延迟导入模块。结果见[总体验证](README.md)。
