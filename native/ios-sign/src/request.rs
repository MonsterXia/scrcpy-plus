// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Scrcpy Plus contributors

use std::path::PathBuf;

use rootcause::prelude::*;
use serde_json::Value;
use zeroize::Zeroizing;

pub(super) struct Request {
    pub scope: String,
    pub operation: Operation,
}

pub(super) enum Operation {
    Account,
    Logout,
    Login {
        email: String,
        password: Zeroizing<String>,
    },
    Install(Install),
}

pub(super) struct Install {
    pub udid: String,
    pub team_id: String,
    pub ipa: PathBuf,
}

// Decode only fields belonging to this operation. In particular, move the
// password out of the frame without cloning it or formatting an input error.
fn take_string(frame: &mut Value, key: &str) -> Result<String, Report> {
    match frame.get_mut(key).map(Value::take) {
        Some(Value::String(value)) => Ok(value),
        _ => Err(report!("protocol")),
    }
}

impl TryFrom<Value> for Request {
    type Error = Report;

    fn try_from(mut frame: Value) -> Result<Self, Report> {
        let scope = take_string(&mut frame, "scope")?;
        if scope.len() != 64 || !scope.bytes().all(|c| c.is_ascii_hexdigit()) {
            bail!("protocol");
        }
        let operation = match frame["op"].as_str() {
            Some("account") => Operation::Account,
            Some("logout") => Operation::Logout,
            Some("login") => {
                let password = Zeroizing::new(take_string(&mut frame, "password")?);
                let email = take_string(&mut frame, "email")?.trim().to_lowercase();
                if !email.contains('@') || email.len() > 254 {
                    bail!("protocol");
                }
                Operation::Login { email, password }
            }
            Some("install") => {
                let udid = take_string(&mut frame, "udid")?;
                let team_id = take_string(&mut frame, "teamId")?;
                if !(8..=64).contains(&udid.len())
                    || !udid.bytes().all(|c| c == b'-' || c.is_ascii_hexdigit())
                    || team_id.len() != 10
                    || !team_id
                        .bytes()
                        .all(|c| c.is_ascii_uppercase() || c.is_ascii_digit())
                {
                    bail!("protocol");
                }
                let ipa = take_string(&mut frame, "ipa")?.into();
                Operation::Install(Install { udid, team_id, ipa })
            }
            _ => bail!("protocol"),
        };
        Ok(Self { scope, operation })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn account_operations_ignore_unrelated_fields_and_preserve_scope() {
        let scope = "Ab".repeat(32);
        let request = Request::try_from(json!({
            "op":"account", "scope":scope, "teamId":false
        }))
        .unwrap();
        assert_eq!(request.scope, scope);
        assert!(matches!(request.operation, Operation::Account));
        let logout = Request::try_from(json!({"op":"logout","scope":scope})).unwrap();
        assert!(matches!(logout.operation, Operation::Logout));
    }

    #[test]
    fn login_normalizes_only_email() {
        let request = Request::try_from(json!({
            "op":"login", "scope":"a".repeat(64),
            "email":"  Fixture@Example.INVALID ", "password":" Mixed Case "
        }))
        .unwrap();
        let Operation::Login { email, password } = request.operation else {
            panic!("expected login");
        };
        assert_eq!(email, "fixture@example.invalid");
        assert_eq!(password.as_str(), " Mixed Case ");
    }

    #[test]
    fn install_preserves_device_team_and_ipa() {
        for udid in ["aB-12345".to_owned(), "F".repeat(64)] {
            let request = Request::try_from(json!({
                "op":"install", "scope":"a".repeat(64),
                "udid":udid, "teamId":"TEAM123456", "ipa":"test path/WDA.ipa"
            }))
            .unwrap();
            let Operation::Install(install) = request.operation else {
                panic!("expected install");
            };
            assert_eq!(install.udid, udid);
            assert_eq!(install.team_id, "TEAM123456");
            assert_eq!(install.ipa, PathBuf::from("test path/WDA.ipa"));
        }
    }
}
