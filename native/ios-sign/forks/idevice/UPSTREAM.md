# idevice 0.1.68

The crate sources and editable manifest come from the [crates.io release](https://crates.io/crates/idevice/0.1.68). Its archive SHA-256 is `f5d7799c8497cef60ddfd38f7d92e267b9fa5d0b18e7691d31041453007400ca`. The MIT license is copied from [the corresponding upstream commit](https://github.com/jkcoxson/idevice/blob/d32c8189c51c2789496b0768039419c3705498c3/LICENSE.txt).

Scrcpy Plus uses RustCrypto RSA 0.10.0 for lockdown pairing. The local X.509 profile retains the upstream subject, issuer, extensions and RSA PKCS#1 v1.5 SHA-256 signatures. Remote pairing uses ed25519-dalek 3.0 and x25519-dalek 3.0 with operating system randomness. The signer locks curve25519-dalek to a release patched for [RUSTSEC-2026-0620](https://rustsec.org/advisories/RUSTSEC-2026-0620.html). The compatibility fixture captures a synthetic pairing record and signature from ed25519-dalek 2.2.
