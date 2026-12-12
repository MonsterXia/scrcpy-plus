// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Scrcpy Plus contributors

use plist::{Dictionary, Value};
use scrcpy_plus_plist::{PlistExt, plist, plist_to_xml_bytes, plist_to_xml_string};

// Synthetic payload captured with the old locked helper dependency. No real
// accounts, devices, keys or certificates are needed to check wire types.
#[test]
fn request_keeps_xml_bytes_and_nested_types() {
    let options = plist!({"PackageType": "Original", "opt": true});
    let installer = plist!({"PackageType": "Developer", "opt2": false});
    let config = plist!(dict {
        "enabled": false,
        "nil":? None::<&str>,
        "Body":? Some(vec![1u8, 2, 3]),
        "strs":? Some(vec!["abc".to_string(), "def".to_string()]),
    });
    let body: Dictionary = plist!(dict {
        "Header": {"Version": "1.0.1"},
        "Request": {
            "u": "a&b<xyz>",
            "A2k": vec![0u8, 1, 254, 255],
            "ps": ["s2k", "s2k_fo"],
            "cpd": config,
        },
        "options": {:<? Some(options), :< installer},
        "nonce": 27u64,
        "emptyArr": Vec::<Value>::new(),
        "blob": Vec::<u8>::new(),
        "emptyObj": {},
    });
    let expected = include_str!("fixtures/request.plist").replace("\r\n", "\n");
    assert_eq!(plist_to_xml_string(&body), expected);
    assert_eq!(plist_to_xml_bytes(&body), expected.as_bytes());
}

#[test]
fn pairing_data_and_install_options_keep_binary_and_optional_fields() {
    let pair = plist!({"event": {"_0": {"data": &[0u8, 0xff][..]}}});
    let bytes = pair
        .get_by("event")
        .unwrap()
        .get_by("_0")
        .unwrap()
        .get_by("data")
        .unwrap();
    assert_eq!(bytes.as_data(), Some(&[0, 255][..]));
    assert!(bytes.get_by("none").is_none());
    assert!(pair.get_by("_0").is_none());

    let id = String::from("local.example.app");
    let req = plist!({
        "Command": "Lookup",
        "ClientOptions": {
            "BundleIDs":? Some(vec![id.as_str()]),
            "Domain":? None::<String>,
            :<? None::<Value>,
        }
    });
    assert_eq!(
        req,
        plist::plist!({
            "Command": "Lookup",
            "ClientOptions": { "BundleIDs": ["local.example.app"] }
        })
    );
}

#[tokio::test]
async fn installation_proxy_lookup_sends_an_array_only_when_requested() {
    use idevice::{Idevice, installation_proxy::InstallationProxyClient};
    use tokio::io::{AsyncReadExt, AsyncWriteExt, duplex};

    for selected in [false, true] {
        let (client, mut peer) = duplex(4096);
        let mut proxy = InstallationProxyClient::new(Idevice::new(Box::new(client), "test"));
        let response =
            b"<plist version=\"1.0\"><dict><key>LookupResult</key><dict/></dict></plist>";
        peer.write_u32(response.len() as u32).await.unwrap();
        peer.write_all(response).await.unwrap();
        peer.shutdown().await.unwrap();

        let ids = selected.then(|| vec![String::from("local.example.app")]);
        assert!(proxy.get_apps(None, ids).await.unwrap().is_empty());
        let length = peer.read_u32().await.unwrap();
        assert!(length < 4096);
        let mut bytes = vec![0; length as usize];
        peer.read_exact(&mut bytes).await.unwrap();
        let actual: Value = plist::from_bytes(&bytes).unwrap();
        let mut options = plist::plist_dict! { "ApplicationType": "Any" };
        if selected {
            options.insert("BundleIDs".into(), plist::plist!(["local.example.app"]));
        }
        let expected = plist::plist!({ "Command": "Lookup", "ClientOptions": options });
        assert_eq!(actual, expected);
    }
}

#[test]
fn diagnostics_omit_values_and_keys_from_pairing_records() {
    use scrcpy_plus_plist::{pretty_print_dictionary, pretty_print_plist};

    let record = plist!({"secret-key": "private-value"});
    for report in [
        pretty_print_plist(&record),
        pretty_print_dictionary(record.as_dictionary().unwrap()),
    ] {
        assert!(!report.contains("secret-key"));
        assert!(!report.contains("private-value"));
    }
}
