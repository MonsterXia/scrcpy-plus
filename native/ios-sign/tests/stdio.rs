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
        ("teamId", json!("bad")),
        ("udid", json!("USB")),
        ("ipa", json!(null)),
    ] {
        let mut request = install.clone();
        request["ipa"] = json!("dummy.ipa");
        request[key] = value;
        cases.push((format!("{request}\n").into_bytes(), "protocol"));
    }
    cases.push((format!("{install}\n").into_bytes(), "protocol"));
    cases.extend([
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
