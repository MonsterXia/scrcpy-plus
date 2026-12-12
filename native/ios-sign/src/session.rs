// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Scrcpy Plus contributors

use std::time::{SystemTime, UNIX_EPOCH};

use isideload::auth::apple_account::AppToken;
use isideload::util::storage::SideloadingStorage;
use rootcause::prelude::*;
use serde::Serialize;
use serde_json::{Value, json};
use zeroize::Zeroizing;

const SESSION: &str = "session";

fn unix_seconds() -> Result<u64, Report> {
    Ok(SystemTime::now().duration_since(UNIX_EPOCH)?.as_secs())
}

#[derive(Serialize)]
pub(super) struct Team {
    pub id: String,
    pub name: Option<String>,
    pub kind: Option<String>,
}

fn load_record(storage: &impl SideloadingStorage) -> Result<Option<Value>, Report> {
    let raw = storage
        .retrieve(SESSION)
        .map_err(|_| report!("keychain-unavailable"))?;
    raw.map(|raw| {
        let bytes = Zeroizing::new(raw);
        serde_json::from_str(&bytes).map_err(|_| report!("signing-failed"))
    })
    .transpose()
}

pub(super) fn status(storage: &impl SideloadingStorage) -> Result<Value, Report> {
    account_status(load_record(storage)?.as_ref(), unix_seconds()?)
}

// Older versions could read account status without restoring a developer client.
fn account_status(record: Option<&Value>, now: u64) -> Result<Value, Report> {
    let Some(record) = record else {
        return Ok(json!({"authenticated":false}));
    };
    let mut teams = record["teams"].clone();
    if let Some(rows) = teams.as_array_mut() {
        for row in rows {
            let team = row
                .as_object_mut()
                .ok_or_else(|| report!("signing-failed"))?;
            team.retain(|key, v| {
                matches!(key.as_str(), "id" | "name" | "kind") && (v.is_string() || v.is_null())
            });
        }
    } else if !teams.is_null() {
        bail!("signing-failed");
    }
    Ok(json!({"authenticated":ticket_expiry(record) > now,"teams":teams}))
}

fn ticket_expiry(record: &Value) -> u64 {
    record["expiry"].as_u64().unwrap_or_default()
}

pub(super) fn logout(storage: &impl SideloadingStorage) -> Result<Value, Report> {
    storage
        .delete(SESSION)
        .map_err(|_| report!("keychain-unavailable"))?;
    Ok(json!({"authenticated":false}))
}

pub(super) struct Authorization {
    pub email: String,
    pub adsid: String,
    pub credential: AppToken,
}

impl Authorization {
    pub fn load(storage: &impl SideloadingStorage) -> Result<Self, Report> {
        Self::restore(load_record(storage)?.as_ref(), unix_seconds()?)
    }

    fn restore(record: Option<&Value>, now: u64) -> Result<Self, Report> {
        let record = record
            .filter(|r| ticket_expiry(r) > now)
            .ok_or_else(|| report!("auth-required"))?;
        let text = |key: &str| {
            record[key]
                .as_str()
                .map(str::to_owned)
                .ok_or_else(|| report!("protocol"))
        };
        Ok(Self {
            email: text("email")?,
            adsid: text("adsid")?,
            credential: AppToken {
                token: text("token")?,
                duration: record["duration"].as_u64().unwrap_or_default(),
                expiry: ticket_expiry(record),
            },
        })
    }

    pub fn save(&self, storage: &impl SideloadingStorage, teams: &[Team]) -> Result<Value, Report> {
        if teams.is_empty() {
            bail!("no-team");
        }
        #[derive(Serialize)]
        struct Record<'a> {
            email: &'a str,
            token: &'a str,
            adsid: &'a str,
            expiry: u64,
            duration: u64,
            teams: &'a [Team],
        }
        let encoded = Zeroizing::new(serde_json::to_string(&Record {
            email: &self.email,
            token: &self.credential.token,
            adsid: &self.adsid,
            duration: self.credential.duration,
            expiry: self.credential.expiry,
            teams,
        })?);
        storage
            .store(SESSION, &encoded)
            .map_err(|_| report!("keychain-unavailable"))?;
        Ok(json!({"authenticated":true, "teams":teams}))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::error::public_error;
    use isideload::util::storage::InMemoryStorage;

    fn previous_ticket() -> Value {
        json!({
            "email":"fixture@example.invalid","adsid":"test-identity","token":"only-a-fixture",
            "duration":120, "expiry":1120,
            "teams":[{"id":"TEAM123456","name":null,"kind":"Individual"}]
        })
    }

    #[test]
    fn reads_and_writes_previous_build_ticket_shape() {
        let vault = InMemoryStorage::new();
        let legacy = previous_ticket();
        vault.store(SESSION, &legacy.to_string()).unwrap();
        let record = load_record(&vault).unwrap().unwrap();
        let auth = Authorization::restore(Some(&record), 1000).unwrap();
        let visible = json!({"authenticated":true,"teams":legacy["teams"]});
        assert_eq!(account_status(Some(&record), 1000).unwrap(), visible);
        let teams = [Team {
            id: "TEAM123456".into(),
            name: None,
            kind: Some("Individual".into()),
        }];
        assert_eq!(auth.save(&vault, &teams).unwrap(), visible);
        assert_eq!(load_record(&vault).unwrap(), Some(legacy));
        assert_eq!(
            public_error(&auth.save(&vault, &[]).unwrap_err()),
            "no-team"
        );
        assert_eq!(load_record(&vault).unwrap(), Some(record));
    }

    #[test]
    fn missing_expired_and_older_tickets() {
        assert_eq!(
            account_status(None, 10).unwrap(),
            json!({"authenticated":false})
        );
        for record in [None, Some(&json!({})), Some(&json!({"expiry":10}))] {
            assert_eq!(
                public_error(&Authorization::restore(record, 10).err().unwrap()),
                "auth-required"
            );
        }
        let mut record = previous_ticket();
        record.as_object_mut().unwrap().remove("duration");
        assert_eq!(
            Authorization::restore(Some(&record), 1000)
                .unwrap()
                .credential
                .duration,
            0
        );
        assert_eq!(
            account_status(Some(&record), 1120).unwrap(),
            json!({"authenticated":false,"teams":record["teams"]})
        );
        record["teams"][0]["token"] = json!("private");
        assert_eq!(
            account_status(Some(&record), 1119).unwrap()["teams"],
            previous_ticket()["teams"]
        );
    }

    #[test]
    fn logout_only_deletes_session_even_with_corrupt_legacy_index() {
        let vault = InMemoryStorage::new();
        vault.store("keys", "malformed").unwrap();
        let key = format!("{}/key", "0".repeat(64));
        for name in [&key[..], "anisette_state"] {
            vault.store_data(name, &[255, 0, 42]).unwrap();
        }
        vault.store(SESSION, "broken json").unwrap();
        assert_eq!(
            public_error(&load_record(&vault).unwrap_err()),
            "signing-failed"
        );
        for _ in 0..2 {
            assert_eq!(logout(&vault).unwrap(), json!({"authenticated":false}));
        }
        assert_eq!(vault.retrieve(SESSION).unwrap(), None);
        for name in [&key[..], "anisette_state"] {
            assert_eq!(vault.retrieve_data(name).unwrap(), Some(vec![255, 0, 42]));
        }
        assert_eq!(
            vault.retrieve("keys").unwrap().as_deref(),
            Some("malformed")
        );
    }

    #[test]
    fn status_does_not_require_developer_credentials_or_expose_nested_data() {
        let record = json!({
            "expiry": 11,
            "teams": [{"id":"TEAM123456", "name":{"token":"private"}, "kind":null, "adsid":"hidden"}]
        });
        assert_eq!(
            account_status(Some(&record), 10).unwrap(),
            json!({"authenticated":true,"teams":[{"id":"TEAM123456","kind":null}]})
        );
        assert_eq!(
            public_error(&Authorization::restore(Some(&record), 10).err().unwrap()),
            "protocol"
        );
        for teams in [json!("private"), json!([null])] {
            let result = account_status(Some(&json!({"teams": teams})), 10);
            assert_eq!(public_error(&result.unwrap_err()), "signing-failed");
        }
    }
}
