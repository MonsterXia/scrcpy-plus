# srp 0.7.0-rc.3

The source, upstream tests and licenses come from the [crates.io release](https://crates.io/crates/srp/0.7.0-rc.3) at [RustCrypto/PAKEs commit d40665b4](https://github.com/RustCrypto/PAKEs/tree/d40665b4ead69ad5e7933413a5158672366b8b9f/srp). The published crate has SHA-256 `4b5f622c2d21b826b3501f4c620ccc4696e4a09a6b51727fcb21036dec87c101`. Cargo.toml uses the archive's original source manifest.

The CMS builder enables the subtle feature of hybrid-array through elliptic-curve and crypto-bigint. With that feature enabled, comparing a digest array directly to a byte slice fails to compile. The local client and server proof checks call `as_slice()` before `subtle::ConstantTimeEq::ct_eq` to select the byte-slice implementation for both feature configurations.
