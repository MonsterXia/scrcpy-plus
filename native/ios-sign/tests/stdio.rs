// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Scrcpy Plus contributors

use serde_json::json;
use std::io::Write;
use std::process::{Command, Stdio};

#[test]
fn public_failure_frames_do_not_echo_inputs_or_read_an_account() {
    let exe = env!("CARGO_BIN_EXE_scrcpy-plus-ios-sign");
    let install = json!({"op":"install", "udid":"01234567", "scope":"a".repeat(64),
                         "teamId":"TEAM123456", "password":"synthetic-sensitive-value"});
    let mut cases = Vec::new();
    for (key, value) in [
        ("op", json!("unknown")),
        ("scope", json!("invalid")),
        ("scope", json!("g".repeat(64))),
        ("teamId", json!("bad")),
        ("teamId", json!("team123456")),
        ("udid", json!("USB")),
        ("udid", json!("f".repeat(65))),
        ("udid", json!("0123456Z")),
        ("ipa", json!(null)),
    ] {
        let mut request = install.clone();
        request["ipa"] = json!("dummy.ipa");
        request[key] = value;
        cases.push((format!("{request}\n").into_bytes(), "protocol"));
    }
    cases.push((format!("{install}\n").into_bytes(), "protocol"));
    let login = json!({
        "op":"login", "scope":"A".repeat(64), "email":"fixture@example.invalid",
        "password":"synthetic-sensitive-value"
    });
    for (key, value) in [
        ("email", json!("invalid")),
        ("email", json!(format!("{}@x", "a".repeat(253)))),
        ("password", json!(null)),
        ("password", json!({"value":"synthetic-sensitive-value"})),
    ] {
        let mut request = login.clone();
        request[key] = value;
        cases.push((format!("{request}\n").into_bytes(), "protocol"));
    }
    cases.extend([
        (b"null\n".to_vec(), "protocol"),
        (b"[]\n".to_vec(), "protocol"),
        (b"{}\r\n{\"action\":\"install\"}\n".to_vec(), "protocol"),
        (b"{}".to_vec(), "protocol"),
        ([vec![b' '; 65536], vec![b'\n']].concat(), "protocol"),
        ([vec![b' '; 65535], vec![b'\n']].concat(), "signing-failed"),
        (b"{\xff}\n".to_vec(), "signing-failed"),
        (
            b"not-json: synthetic-sensitive-value\n".to_vec(),
            "signing-failed",
        ),
    ]);
    for (input, code) in cases {
        let mut child = Command::new(exe)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .unwrap();
        let mut pipe = child.stdin.take().unwrap();
        // A bounded reader may close stdin before the oversized frame is fully sent.
        if let Err(error) = pipe.write_all(&input) {
            assert_eq!(error.kind(), std::io::ErrorKind::BrokenPipe);
        }
        drop(pipe);
        let output = child.wait_with_output().unwrap();
        assert_eq!(output.status.code(), Some(1));
        assert_eq!(
            output.stdout,
            format!("{{\"error\":\"{code}\"}}\n").as_bytes()
        );
        assert!(output.stderr.is_empty());
    }
}
