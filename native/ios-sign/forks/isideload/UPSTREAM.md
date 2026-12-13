# isideload 0.5.2

Source and license come from the isideload crate at [nab138/isideload commit a733f536](https://github.com/nab138/isideload/tree/a733f536f4f24611a9971a62285bfbff869f92c9/isideload). The repository README and MIT license are copied alongside the crate.

The two Apple public CA certificates in `src/assets/` have a [separate source and attribution record](../APPLE-CERTIFICATES.txt). The crate's MIT declaration does not relicense them.

Scrcpy Plus uses RustCrypto RSA 0.10, rand 0.10 and x509-cert 0.3 to share signing keys and certificates with its apple-codesign-quick fork. Developer keys use the upstream 2048-bit size and PKCS#8 DER storage format. The zip 9.9 requirement comes from the upstream revision.

The local srp dependency keeps client and server proof comparisons compatible with the CMS builder's Cargo features. [SRP fork provenance](../srp/UPSTREAM.md)

The local AFC installer uploads each signed bundle inside a new UUID-named directory under `PublicStaging`. It removes only that attempt's acknowledged directory after a pre-dispatch failure or a terminal installation response. The desktop signer supplies a per-device journal directory so that interrupted uploads and unconfirmed installation requests remain identifiable.
