// SPDX-License-Identifier: MIT
use idevice::{
    Idevice,
    afc::{AfcClient, MAGIC},
    installation_proxy::InstallationProxyClient,
};
use isideload::sideload::install::install_staged;
use std::{fs, path::Path};
use tokio::io::{AsyncReadExt, AsyncWriteExt, duplex};

const APP: &str = "WebDriverAgentRunner-Runner.app";
const MKDIR: u64 = 9;
const REMOVE_ALL: u64 = 34;

// Feed real AFC and installation proxy clients scripted replies. A missing
// reply is EOF after the outgoing request, not an explicit error status.
async fn attempt(
    journal: &Path,
    statuses: &[u64],
    terminal: Option<&str>,
) -> (bool, Vec<(u64, String)>, String) {
    let (afc, mut peer) = duplex(8192);
    let (installer, mut proxy) = duplex(8192);
    for (seq, code) in statuses.iter().enumerate() {
        for field in [MAGIC, 48, 48, seq as u64, 1, *code] {
            peer.write_u64_le(field).await.unwrap();
        }
    }
    peer.shutdown().await.unwrap();
    if let Some(status) = terminal {
        let xml = format!("<plist version=\"1.0\"><dict>{status}</dict></plist>");
        proxy.write_u32(xml.len() as u32).await.unwrap();
        proxy.write_all(xml.as_bytes()).await.unwrap();
    }
    proxy.shutdown().await.unwrap();

    let mut afc = AfcClient::new(Idevice::new(Box::new(afc), "test"));
    let installer = InstallationProxyClient::new(Idevice::new(Box::new(installer), "test"));
    let outcome = install_staged(
        &mut afc,
        std::future::ready(Ok(installer)),
        &journal.join(APP),
        |_| {},
        Some(journal),
    )
    .await;
    drop(afc);
    let mut requests = vec![];
    while let Ok(magic) = peer.read_u64_le().await {
        assert_eq!(magic, MAGIC);
        let size = peer.read_u64_le().await.unwrap();
        assert_eq!(peer.read_u64_le().await.unwrap(), size);
        let _seq = peer.read_u64_le().await.unwrap();
        let op = peer.read_u64_le().await.unwrap();
        let mut bytes = vec![0; (size - 40) as usize];
        peer.read_exact(&mut bytes).await.unwrap();
        requests.push((op, String::from_utf8(bytes).unwrap()));
    }
    let mut install = String::new();
    if proxy.read_u32().await.is_ok() {
        proxy.read_to_string(&mut install).await.unwrap();
    }
    (outcome.is_ok(), requests, install)
}

#[tokio::test]
async fn unique_owned_afc_staging_survives_interruption_and_ambiguous_install() {
    let root = std::env::temp_dir().join(format!(
        "scrcpy-wda-test-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    fs::create_dir(&root).unwrap();
    fs::create_dir(root.join(APP)).unwrap();
    let records = |ext: &str| {
        fs::read_dir(&root)
            .unwrap()
            .map(|entry| entry.unwrap().path())
            .filter(|path| path.extension().is_some_and(|v| v == ext))
            .map(|path| fs::read_to_string(path).unwrap())
            .collect::<Vec<_>>()
    };
    // A directory owned by someone else can never be reused or deleted.
    let (ok, collision, install) = attempt(&root, &[16], None).await;
    assert!(!ok && install.is_empty());
    assert_eq!(collision.len(), 1);
    assert_eq!(collision[0].0, MKDIR);
    assert!(records("uploading").is_empty());

    let (ok, interrupted, install) = attempt(&root, &[0], None).await;
    assert!(!ok && install.is_empty());
    let first = &interrupted[0].1;
    assert!(first.starts_with("PublicStaging/scrcpy-plus-"));
    assert_eq!(interrupted[1], (MKDIR, format!("{first}/{APP}")));
    assert_eq!(interrupted[2], (REMOVE_ALL, first.clone()));
    assert_eq!(records("uploading"), [format!("{first}/{APP}")]);

    let (ok, retry, install) = attempt(
        &root,
        &[0, 0, 0],
        Some("<key>Status</key><string>Complete</string>"),
    )
    .await;
    assert!(ok);
    let second = &retry[0].1;
    assert_ne!(first, second);
    assert!(install.contains(&format!("{second}/{APP}")));
    assert_eq!(retry[2], (REMOVE_ALL, second.clone()));
    assert_eq!(records("uploading"), [format!("{first}/{APP}")]);
    assert!(records("pending").is_empty());

    let (ok, failed, _) = attempt(
        &root,
        &[0, 0, 0],
        Some("<key>ErrorDescription</key><string>Rejected</string>"),
    )
    .await;
    assert!(!ok);
    assert_eq!(failed[2], (REMOVE_ALL, failed[0].1.clone()));
    assert!(records("pending").is_empty());

    let (ok, rejected, _) = attempt(
        &root,
        &[0, 0, 0],
        Some("<key>Error</key><string>ApplicationVerificationFailed</string>"),
    )
    .await;
    assert!(!ok);
    assert_eq!(rejected[2], (REMOVE_ALL, rejected[0].1.clone()));
    assert!(records("pending").is_empty());

    let (ok, lost, install) = attempt(&root, &[0, 0], None).await;
    assert!(!ok && !install.is_empty());
    assert_eq!(lost.len(), 2);
    assert_eq!(records("pending"), [format!("{}/{APP}", lost[0].1)]);
    fs::remove_dir_all(root).unwrap();
}
