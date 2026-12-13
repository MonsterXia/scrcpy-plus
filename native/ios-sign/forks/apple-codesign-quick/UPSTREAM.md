# apple-codesign-quick

Scrcpy Plus maintains this fork of apple-codesign-quick 0.1.0 under LGPL-2.1-or-later. The source and bundled Apple certificates came from the [crates.io release](https://crates.io/crates/apple-codesign-quick/0.1.0), with SHA-256 `519defc726db80b8a43836bbd6f69eb606a42783db799716a103436042593f0b`. Its recorded upstream revision is [91fad870 in Dadoum/apple-crates](https://github.com/Dadoum/apple-crates/tree/91fad87099663252dec23e4b5332a8ca979986f4/apple-codesign-quick).

The standalone manifest and CMS signer use RSA 0.10, CMS 0.3.0-rc.2 and the corresponding SHA-2, X.509, DER and SPKI APIs. CMS is pinned to the tested release candidate. The signer still creates detached PKCS#1 v1.5 / SHA-256 signatures with both Apple CodeDirectory attributes. The license text is included in [LICENSE](LICENSE).

The two Apple public CA certificates in `assets/` have a [separate source and attribution record](../APPLE-CERTIFICATES.txt). The crate's LGPL declaration does not relicense them.
