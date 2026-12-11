// Jackson Coxson
// Inspired by pymobiledevice3

use std::str::FromStr;

use rsa::{
    PrivateKey, PublicKey,
    pkcs1::DecodeRsaPublicKey,
    pkcs1v15::SigningKey,
    pkcs8::{EncodePrivateKey, LineEnding},
    sha2::Sha256,
};
use x509_cert::{
    Certificate, SubjectPublicKeyInfo, TbsCertificate,
    builder::{self, Builder, CertificateBuilder, profile::BuilderProfile},
    der::{EncodePem, asn1::GeneralizedTime},
    ext::{
        Extension, ToExtension,
        pkix::{BasicConstraints, KeyUsage, KeyUsages, SubjectKeyIdentifier},
    },
    name::Name,
    serial_number::SerialNumber,
    spki::SubjectPublicKeyInfoRef,
    time::{Time, Validity},
};

#[derive(Clone, Debug)]
pub struct CaReturn {
    pub host_cert: Vec<u8>,
    pub dev_cert: Vec<u8>,
    pub private_key: Vec<u8>,
}

// Preserve the x509-cert 0.2 root profile used by lockdown. The CABF root
// profile requires fields that the empty host name and CN=Device omit.
struct PairingCertificateProfile(Name);

impl BuilderProfile for PairingCertificateProfile {
    fn get_issuer(&self, subject: &Name) -> Name {
        subject.clone()
    }

    fn get_subject(&self) -> Name {
        self.0.clone()
    }

    fn build_extensions(
        &self,
        subject_key: SubjectPublicKeyInfoRef<'_>,
        _issuer_key: SubjectPublicKeyInfoRef<'_>,
        tbs: &TbsCertificate,
    ) -> builder::Result<Vec<Extension>> {
        let mut extensions = Vec::new();
        extensions.push(
            SubjectKeyIdentifier::try_from(subject_key)?
                .to_extension(tbs.subject(), &extensions)?,
        );
        extensions.push(
            BasicConstraints {
                ca: true,
                path_len_constraint: None,
            }
            .to_extension(tbs.subject(), &extensions)?,
        );
        extensions.push(
            KeyUsage(KeyUsages::KeyCertSign | KeyUsages::CRLSign)
                .to_extension(tbs.subject(), &extensions)?,
        );
        Ok(extensions)
    }
}

pub fn make_cert(
    signing_key: &PrivateKey,
    public_key: &PublicKey,
    common_name: Option<&str>,
) -> Result<Certificate, Box<dyn std::error::Error>> {
    // Create subject/issuer name
    let name = match common_name {
        Some(name) => Name::from_str(&format!("CN={name}"))?,
        None => Name::default(),
    };

    // Keep the upstream validity interval. We avoid `Validity::from_now` because it
    // calls `std::time::SystemTime::now()`, which panics at runtime on
    // wasm32-unknown-unknown. `web-time` is a zero-cost alias on native
    // and uses `Date.now()` on wasm.
    let lifetime = std::time::Duration::from_secs(365 * 9 * 12 * 31 * 24 * 60 * 60);
    let now_unix = web_time::SystemTime::now()
        .duration_since(web_time::UNIX_EPOCH)
        .map_err(|e| format!("system time before unix epoch: {e}"))?;
    let then_unix = now_unix + lifetime;
    let validity = Validity::new(
        Time::GeneralTime(GeneralizedTime::from_unix_duration(now_unix)?),
        Time::GeneralTime(GeneralizedTime::from_unix_duration(then_unix)?),
    );

    let signing_key = SigningKey::<Sha256>::new(signing_key.clone());
    let public_key = SubjectPublicKeyInfo::from_key(public_key)?;

    // Build certificate
    let cert = CertificateBuilder::new(
        PairingCertificateProfile(name),
        SerialNumber::new(&[1])?,
        validity,
        public_key,
    )?;

    // Sign the certificate
    let tbs_cert = cert.build(&signing_key)?;

    Ok(tbs_cert)
}

// Equivalent to dump_cert
fn dump_cert(cert: &Certificate) -> Result<String, Box<dyn std::error::Error>> {
    let b = cert.to_pem(LineEnding::LF)?;
    Ok(b)
}

pub(crate) fn generate_certificates(
    device_public_key_pem: &[u8],
    private_key: Option<PrivateKey>,
) -> Result<CaReturn, Box<dyn std::error::Error>> {
    // Load device public key
    let device_public_key = PublicKey::from_pkcs1_pem(std::str::from_utf8(device_public_key_pem)?)?;

    // Generate or use provided private key
    let private_key = match private_key {
        Some(p) => p,
        None => PrivateKey::new(&mut rand::rngs::SysRng, 2048)?,
    };

    // Create CA cert
    let ca_public_key = PublicKey::from(&private_key);
    let ca_cert = make_cert(&private_key, &ca_public_key, None)?;

    // Create device cert
    let dev_cert = make_cert(&private_key, &device_public_key, Some("Device"))?;

    Ok(CaReturn {
        host_cert: dump_cert(&ca_cert)?.into_bytes(),
        dev_cert: dump_cert(&dev_cert)?.into_bytes(),
        private_key: private_key
            .to_pkcs8_pem(LineEnding::LF)?
            .as_bytes()
            .to_vec(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use rsa::{
        pkcs1v15::{Signature, VerifyingKey},
        pkcs8::DecodePrivateKey,
        signature::Verifier,
        traits::PublicKeyParts,
    };
    use x509_cert::der::{DecodePem, Encode};

    // Public half of a disposable OpenSSL key, in the format returned by lockdown.
    const DEVICE_PUBLIC_KEY: &str = "-----BEGIN RSA PUBLIC KEY-----
MIIBCgKCAQEAwv5SmBwoR1MVdAH9mmdwdja33vli0FPM933f1GHH09TviaO2VJ2s
kXSP/7csCH4X4IYRvpD8J0vsN2mvPwwY1A50sXqu0E/vr9/ewTY3kM7tXLp8BJ2K
2zo5d6cLkEOuuG8IbS87Np0ZAMshjynROwEhiKrTPxoFUcsALfSWu5PgKousGKFb
Rp4lI6o/slK5a/oORrVzbzI5k28+tmp1iwZwwpNkGEGP8KToOKVv82QzRa1X8tJB
RPFafGkODDrz3+pve/WTtmDRWYkYN8h9vAhu3Pi47rQHXGSJbP1ILOqxY9QdfVLA
fz31WGJHl/brQxRlXxVyAbeCvD6U6rjUMQIDAQAB
-----END RSA PUBLIC KEY-----";

    #[test]
    fn lockdown_pair_certificates_keep_host_signature_and_device_key() {
        let pair = generate_certificates(DEVICE_PUBLIC_KEY.as_bytes(), None).unwrap();
        let host_key =
            PrivateKey::from_pkcs8_pem(std::str::from_utf8(&pair.private_key).unwrap()).unwrap();
        let host_public = PublicKey::from(&host_key);
        let device_public = PublicKey::from_pkcs1_pem(DEVICE_PUBLIC_KEY).unwrap();
        assert_eq!(host_public.size(), 256);

        let verifier = VerifyingKey::<Sha256>::new(host_public.clone());
        for (pem, key, subject) in [
            (pair.host_cert, host_public, ""),
            (pair.dev_cert, device_public, "CN=Device"),
        ] {
            let cert = Certificate::from_pem(&pem).unwrap();
            let tbs = cert.tbs_certificate();
            assert_eq!(tbs.subject().to_string(), subject);
            assert_eq!(tbs.issuer(), tbs.subject());
            assert_eq!(
                tbs.subject_public_key_info(),
                &SubjectPublicKeyInfo::from_key(&key).unwrap()
            );
            assert_eq!(tbs.serial_number().as_bytes(), &[1]);
            assert_eq!(cert.signature_algorithm(), tbs.signature());
            assert_eq!(
                cert.signature_algorithm().oid.to_string(),
                "1.2.840.113549.1.1.11"
            );

            let extensions = tbs.extensions().unwrap();
            assert_eq!(extensions.len(), 3);
            let (critical, ski) = tbs
                .get_extension::<SubjectKeyIdentifier>()
                .unwrap()
                .unwrap();
            assert!(!critical);
            assert_eq!(ski.0.as_bytes().len(), 20);
            let (critical, constraints) = tbs.get_extension::<BasicConstraints>().unwrap().unwrap();
            assert!(critical && constraints.ca && constraints.path_len_constraint.is_none());
            let (critical, usage) = tbs.get_extension::<KeyUsage>().unwrap().unwrap();
            assert!(critical);
            assert_eq!(usage.0, KeyUsages::KeyCertSign | KeyUsages::CRLSign);

            let signature = Signature::try_from(cert.signature().as_bytes().unwrap()).unwrap();
            verifier.verify(&tbs.to_der().unwrap(), &signature).unwrap();
        }
    }
}
