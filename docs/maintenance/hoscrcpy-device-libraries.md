# HOScrcpy 的六个设备端视频库

核查基线 `21dbe0fe`。Windows x64 与 macOS arm64 桌面包携带六个 ARM64 候选 ELF。运行时依次向设备部署，由 UITest 加载，取得 H.264 视频流后停止探测。2026-12-02 在 macOS 重新下载固定 JAR，逐一比对本机已安装应用、[dev.5 两平台清单](dev5-native.tsv)和[资源清单](../../vendor/native-video/manifest.json)。六个文件的大小与 SHA-256 均一致。本次仅检查归档和文件。

## 从发行附件到 ELF

[发行 API](https://api.gitcode.com/api/v5/repos/OpenHarmonyToolkitsPlaza/HOScrcpy/releases/tags/v1.0.16-beta) 记录发布账号 `qq_19388883`、附件 ID 144869、SDK 1.0.18-beta 和说明“获取Harmony NEXT设备屏幕数据SDK，支持开发者集成”。`v1.0.16-beta` 指向 `cf6603b38586d457801ee93203e1a09a846b943e`。JAR 为 18,442,278 字节，SHA-256 为 `2ce60b1893cc2be471a8cd7eab7e4127e41921f1f89a32a134c730ba15c8c0fd`。11 个 `libscrcpy/*.so` 中只选下面六个。表内偏移是各 ELF 从字节 0 起的 DER SignedData 位置。

| JAR 成员（均在 libscrcpy/） | GNU build ID | DER 偏移 |
| --- | --- | ---: |
| libscrcpy_server_unix_6.6-20260629.z.so | 469cdc49bcbcff9507c8806212ab4c5f | 258312 |
| libscrcpy_server_unix_6.6-20260418.z.so | b19a691029042c8deff868fe0b32c702 | 266504 |
| libscrcpy_server_unix_6.5-20260313.z.so | 413aad3c23b8b257a441a7a7e53844b3 | 266504 |
| libscrcpy_server_unix_6.4-20260113.z.so | 27a6010aa71ccbfe2a12708a49d017d2 | 262408 |
| libscrcpy_server_unix_6.3.1-20260113.z.so | a830508231ed05d06957e19f89135ad7 | 270600 |
| libscrcpy_server_5.10-20260114.z.so | 04bfeb22da91c365e7fcd211542392c5 | 270600 |

六个块内的叶证书均为 `C=CN, O=Huawei, OU=Huawei CBG, CN=DevEcoTesting Release`，签发者 CN 为 `Huawei CBG Software Signing Service CA`，叶证书 DER 的 SHA-256 均为 `f4e10fb803d703e6a5aec6868406aa5100ced7c37a5717c777563ac870e6195b`。本次解析了内嵌证书。载荷签名、证书链、撤销状态及设备信任策略尚未验证。

## 授权及替代路径

[固定标签的源码树](https://gitcode.com/OpenHarmonyToolkitsPlaza/HOScrcpy/tree/cf6603b38586d457801ee93203e1a09a846b943e)提供 Java 客户端与 Web 示例。标签根 LICENSE 与[本项目保存的原文](../../vendor/native-video/LICENSE)逐字节一致，署名为 `Copyright (c) [year] [fullname]`。JAR 内 `META-INF/LICENSE.txt` 的对象为“Checker Framework qualifiers”。上述标签和本次核查的 SDK JAR 均缺少这六项对应的原生源文件、构建配方以及将发布者、签名方与各 ELF 复制、拆分和再分发权利关联的声明。开发者集成说明和证书身份可以追到具体供应链环节，原生二进制再分发授权仍待确认。

要保留现有自动部署，请权利人按清单哈希确认 Windows/macOS 桌面捆绑和向手机复制的许可范围、署名及第三方材料。另一条路径是在 MIT 候选包中排除六库，接入系统提供或可从明确授权源码构建的 H.264 后端。现有 JPEG 回退可保持基本画面，仍依赖独立核查的 UITest agent。H.264 等效验收需在无预装扩展的设备上验证首帧、持续画面、缩放、重连和清理，并复查两平台包和升级残留。既有[真机结果](native-video-deployment.md)只在一台设备上验证过六库中的四月版；此次保持运行时与打包行为。

## 复验

从仓库根执行，设置 `JAR` 为上述附件，`NATIVE` 为解包或已安装应用的 native-video 目录。以下比对完整 JAR、六项载荷、两平台历史摘要和每个内嵌叶证书；可用 `llvm-readelf -n "$NATIVE/<文件名>"` 另查 GNU build ID。

```sh
python3 - "$JAR" "$NATIVE" <<'PY'
import csv, hashlib, json, pathlib, subprocess, sys, zipfile
jar, native = map(pathlib.Path, sys.argv[1:])
sha = lambda data: hashlib.sha256(data).hexdigest()
manifest = json.loads(pathlib.Path("vendor/native-video/manifest.json").read_text())
assert sha(jar.read_bytes()) == manifest["sha256"]
with open("docs/maintenance/dev5-native.tsv") as inventory:
    rows = list(csv.reader(inventory, delimiter="\t"))
with zipfile.ZipFile(jar) as archive:
    for item in manifest["libraries"]:
        name = item["file"]
        data = archive.read(item["entry"])
        assert data == (native / name).read_bytes()
        assert len(data) == item["size"] and sha(data) == item["sha256"]
        matches = [r for r in rows if r[1] == "HOScrcpy" and r[2].endswith("/" + name)]
        assert sorted(r[0] for r in matches) == ["macos-arm64", "windows-x64"]
        assert all(r[3:] == [str(len(data)), sha(data)] for r in matches)
        pos = data.rindex(bytes.fromhex("06092a864886f70d010702")) - 4
        der = data[pos:-32]
        assert der[:2] == b"\x30\x82" and len(der) == 4 + int.from_bytes(der[2:4], "big")
        certs = subprocess.check_output(["openssl", "pkcs7", "-inform", "DER", "-print_certs"], input=der)
        leaf = subprocess.check_output(["openssl", "x509", "-outform", "DER"], input=certs)
        assert sha(leaf) == "f4e10fb803d703e6a5aec6868406aa5100ced7c37a5717c777563ac870e6195b"
        print(name, pos, sha(leaf))
PY
```
