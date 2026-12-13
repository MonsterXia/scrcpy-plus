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

六个块内的叶证书均为 `C=CN, O=Huawei, OU=Huawei CBG, CN=DevEcoTesting Release`，签发者 CN 为 `Huawei CBG Software Signing Service CA`，叶证书 DER 的 SHA-256 均为 `f4e10fb803d703e6a5aec6868406aa5100ced7c37a5717c777563ac870e6195b`。签名者标识、载荷、证书链及当日吊销列表的独立复验见下节。设备加载策略和再分发权限仍须另行确认。

## 授权及替代路径

[固定标签的源码树](https://gitcode.com/OpenHarmonyToolkitsPlaza/HOScrcpy/tree/cf6603b38586d457801ee93203e1a09a846b943e)提供 Java 客户端与 Web 示例。标签根 LICENSE 与[本项目保存的原文](../../vendor/native-video/LICENSE)逐字节一致，署名为 `Copyright (c) [year] [fullname]`。JAR 内 `META-INF/LICENSE.txt` 的对象为“Checker Framework qualifiers”。上述标签和本次核查的 SDK JAR 均缺少这六项对应的原生源文件、构建配方以及将发布者、签名方与各 ELF 复制、拆分和再分发权利关联的声明。开发者集成说明和证书身份可以追到具体供应链环节，当时未核准原生二进制再分发。当前六库的[项目方确认](harmony-native-audit.md#项目方确认)限于与华为云 wheel 逐字节匹配的成员。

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

## 载荷签名与证书链复验

从 `09bc5924` 复核六个原件。macOS 上 DevEco Studio 随附 hap-sign-tool.jar（SHA-256 `2b35f5ae7c64ec24ef7a3deb129c22fe7c3acc265a3a9e0003bfecf9429776d7`）的 ELF 验签六次返回 0。分别将每个临时副本偏移 4096 处的一个比特翻转，六次均返回 1 并报告 `verify merkle tree bytes failed`。原件的 `can not found profile sign block` 提示与载荷签名结果分别记录。

六个 SignedData 的 signerInfos 均指向该叶证书的签发者及序列号 `20231225104150696C20E5146B4553C28612`。根证书单独取自[华为 PKI](https://pki.consumer.huawei.com/ca/cer/RootCaG2Ecdsa.cer)，DER SHA-256 为 `df21a3c09f7954579305f85c64f80cad86f79853ee3a887c1dec95d218df3a37`。2026-12-02 09:09 UTC，OpenSSL 3.6.3 使用证书声明的两级 CRL 验证该 DevEcoTesting Release → Huawei CBG Software Signing Service CA → Huawei CBG Root CA G2 路径成功。叶与中间证书对应的 CRL 原件 SHA-256 分别为 `4604b9d1ddb521d7da25f809f89c57088509761b5d2ffec4c55185f73426ec10` 和 `0dec7b83a6c9c3d09b49023521bc79e3ccc5fcbc56170882dfb01312a790fcf6`，nextUpdate 分别为 2026-12-03 09:00 和 2027-07-18 10:00:34 UTC。[当日两份签名 CRL](evidence/huawei-cbg-20261202-crls.txt)按上述顺序以 PEM 保存。核查当前状态时使用当时有效的 CRL。

在空的临时目录运行下列命令。ELF 取上表任一已核对完整哈希的文件绝对路径，OFFSET 取同一行的 DER 偏移，STUDIO 为 DevEco Studio 的 Contents 目录。每个 ELF 各运行一次。

```sh
set -eu
verifier="$STUDIO/sdk/default/openharmony/toolchains/lib/hap-sign-tool.jar"
verify_elf() {
  "$STUDIO/jbr/Contents/Home/bin/java" -jar "$verifier" verify-app -inForm elf \
    -inFile "$1" -outCertChain out.cer -outProfile out.p7b
}
verify_elf "$ELF"
python3 - "$ELF" "$OFFSET" <<'PYTHON'
import pathlib, sys
data = bytearray(pathlib.Path(sys.argv[1]).read_bytes())
pathlib.Path("signed.der").write_bytes(data[int(sys.argv[2]):-32])
data[4096] ^= 1
pathlib.Path("changed.elf").write_bytes(data)
PYTHON
if verify_elf changed.elf > changed.log 2>&1; then exit 1; fi
grep 'verify merkle tree bytes failed' changed.log
openssl cms -cmsout -inform DER -in signed.der -print | sed -n '/signerInfos:/,$p' | head -5
openssl pkcs7 -inform DER -in signed.der -print_certs -out certs.pem
openssl x509 -in certs.pem -noout -serial -issuer
curl -fsSL https://pki.consumer.huawei.com/ca/cer/RootCaG2Ecdsa.cer -o root.pem
openssl x509 -in root.pem -outform DER -out root.der
printf '%s  root.der\n' df21a3c09f7954579305f85c64f80cad86f79853ee3a887c1dec95d218df3a37 | shasum -a 256 -c -
curl -fsSL http://pki.consumer.huawei.com/ca/crl/soft_sign_srv_crl.crl -o leaf.crl
curl -fsSL 'http://cpki-caweb.huawei.com/cpki/servlet/crlFileDown.crl?certype=10&/root_g2_crl.crl' -o ca.crl
openssl crl -inform DER -in leaf.crl > crls.pem
openssl crl -inform DER -in ca.crl >> crls.pem
openssl verify -crl_check_all -CRLfile crls.pem -trusted root.pem -untrusted certs.pem certs.pem
```

历史复验保留上述 root.pem、certs.pem，令 CRL_SNAPSHOT 指向归档的两份 CRL，在相同核查时点验证。

```sh
openssl verify -attime 1796202540 -crl_check_all -CRLfile "$CRL_SNAPSHOT" \
  -trusted root.pem -untrusted certs.pem certs.pem
```
