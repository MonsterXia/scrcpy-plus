// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Scrcpy Plus contributors

use std::io::{self, Write};
use std::path::Path;
use std::process::ExitCode;
use std::time::{SystemTime, UNIX_EPOCH};

use idevice::usbmuxd::{Connection, UsbmuxdAddr};
use idevice::{IdeviceService, afc::AfcClient, installation_proxy::InstallationProxyClient};
use isideload::anisette::{AnisetteClientInfo, remote_v3::RemoteV3AnisetteProvider};
use isideload::auth::apple_account::{
    AppToken, AppleAccount, TwoFactorCallbackParams, TwoFactorCallbackResponse,
};
use isideload::dev::developer_session::{DeveloperSession, DevicesApi, TeamsApi};
use isideload::sideload::{
    SideloaderBuilder,
    builder::{ExtensionsBehavior, ExtensionsBehaviorSelection, MaxCertsBehavior},
    install::install_staged,
};
use isideload::util::{
    callbacks::{ExtensionsBehaviorCallbackBox, MaxCertsCallbackBox},
    device::IdeviceInfo,
    keyring_storage::KeyringStorage,
    storage::SideloadingStorage,
};
use rootcause::prelude::*;
use serde::Serialize;
use serde_json::{Value, json};
use zeroize::Zeroizing;

mod input {
    use rootcause::prelude::*;
    use serde_json::Value;
    use std::io::BufRead;
    use zeroize::Zeroizing;

    const LIMIT: usize = 65_536;

    pub(super) fn text<'a>(object: &'a Value, key: &str) -> Result<&'a str, Report> {
        object[key].as_str().ok_or_else(|| report!("protocol"))
    }

    pub(super) fn validate(object: &Value) -> Result<(), Report> {
        let scope = text(object, "scope")?;
        if scope.len() != 64 || !scope.bytes().all(|c| c.is_ascii_hexdigit()) {
            bail!("protocol");
        }
        match text(object, "op")? {
            "account" | "login" | "logout" => Ok(()),
            "install" => {
                let device = text(object, "udid")?;
                let team = text(object, "teamId")?;
                if !(8..=64).contains(&device.len())
                    || !device.bytes().all(|c| c == b'-' || c.is_ascii_hexdigit())
                    || team.len() != 10
                    || !team
                        .bytes()
                        .all(|c| c.is_ascii_uppercase() || c.is_ascii_digit())
                {
                    bail!("protocol");
                }
                text(object, "ipa")?;
                Ok(())
            }
            _ => Err(report!("protocol")),
        }
    }

    pub(super) fn frame(reader: impl BufRead) -> Result<Value, Report> {
        let mut bytes = Zeroizing::new(Vec::new());
        reader.take(LIMIT as u64).read_until(b'\n', &mut bytes)?;
        if bytes.last() != Some(&b'\n') {
            bail!("protocol");
        }
        // A complete, undecodable legacy frame has its own public error code.
        serde_json::from_slice(&bytes).map_err(|_| report!("signing-failed"))
    }

    #[cfg(test)]
    mod tests {
        use super::*;
        use std::io::Cursor;

        #[test]
        fn consumes_one_frame_per_request_or_reply() {
            let mut stream = Cursor::new(b"{}\r\n{\"action\":\"install\"}\n");
            assert_eq!(frame(&mut stream).unwrap(), serde_json::json!({}));
            assert_eq!(frame(&mut stream).unwrap()["action"], "install");
            assert!(frame(&mut stream).is_err());
        }

        #[test]
        fn newline_counts_towards_byte_limit() {
            let mut bytes = vec![b' '; LIMIT - 3];
            bytes.extend_from_slice(b"{}\n");
            assert!(frame(&bytes[..]).is_ok());
            bytes.insert(0, b' ');
            assert!(frame(&bytes[..]).is_err());
            assert!(frame(&b"{}"[..]).is_err());
        }
    }
}

use input::text;

const SESSION: &str = "session";
const RUNNER: &str = "io.scrcpyplus.unsigned.WebDriverAgentRunner.xctrunner";

fn emit(message: Value) -> Result<(), Report> {
    let mut stdout = io::stdout().lock();
    serde_json::to_writer(&mut stdout, &message)?;
    stdout.write_all(b"\n")?;
    stdout.flush()?;
    Ok(())
}

fn read() -> Result<Value, Report> {
    input::frame(io::stdin().lock())
}

fn unix_seconds() -> Result<u64, Report> {
    Ok(SystemTime::now().duration_since(UNIX_EPOCH)?.as_secs())
}

struct Profile(String);

impl Profile {
    fn keyring(&self) -> KeyringStorage {
        KeyringStorage::new(self.0.clone())
    }

    async fn apple_client(&self, email: &str) -> Result<AppleAccount, Report> {
        use isideload::anisette::remote_v3::DEFAULT_ANISETTE_V3_URL;
        let provider = RemoteV3AnisetteProvider::new(
            DEFAULT_ANISETTE_V3_URL,
            Box::new(self.keyring()),
            "0".into(),
        )?
        .set_client_info_override(Some(AnisetteClientInfo {
            client_info:
                "<Mac15,7> <macOS;27.0;26A5378j> <com.apple.AuthKit/1 (com.apple.akd/1.0)>".into(),
            user_agent: "akd/1.0 CFNetwork/811.5.4".into(),
        }));
        AppleAccount::builder(email)
            .anisette_provider(provider)
            .err_429_retries(Some(1))
            .build()
            .await
    }
}

#[derive(Serialize)]
struct Team {
    id: String,
    name: Option<String>,
    kind: Option<String>,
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

fn logout(storage: &impl SideloadingStorage) -> Result<Value, Report> {
    storage
        .delete(SESSION)
        .map_err(|_| report!("keychain-unavailable"))?;
    Ok(json!({"authenticated":false}))
}

struct Authorization {
    email: String,
    adsid: String,
    credential: AppToken,
}

impl Authorization {
    fn restore(record: Option<&Value>, now: u64) -> Result<Self, Report> {
        let record = record
            .filter(|r| ticket_expiry(r) > now)
            .ok_or_else(|| report!("auth-required"))?;
        Ok(Self {
            email: text(record, "email")?.to_owned(),
            adsid: text(record, "adsid")?.to_owned(),
            credential: AppToken {
                token: text(record, "token")?.to_owned(),
                duration: record["duration"].as_u64().unwrap_or_default(),
                expiry: ticket_expiry(record),
            },
        })
    }

    fn developer(&self, account: AppleAccount) -> DeveloperSession {
        DeveloperSession::new(
            self.credential.clone(),
            self.adsid.clone(),
            account.grandslam_client,
            account.anisette_generator,
        )
    }

    fn save(&self, storage: &impl SideloadingStorage, teams: &[Team]) -> Result<Value, Report> {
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

fn challenge(params: TwoFactorCallbackParams) -> Result<Value, Report> {
    let mut numbers = Vec::new();
    if params.numbers.len() > 20 {
        bail!("protocol");
    }
    for number in params.numbers {
        if number.last_two_digits.len() != 2
            || !number.last_two_digits.bytes().all(|c| c.is_ascii_digit())
        {
            bail!("protocol");
        }
        numbers.push(json!({"id":number.id,"lastTwoDigits":number.last_two_digits}));
    }
    Ok(json!({"event":"challenge","challenge":{
        "numbers": numbers, "sms":params.sms, "unknown":params.unknown,
        "selectedNumberId":params.selected_number_id, "retry":params.last_error.is_some(),
    }}))
}

fn challenge_response(mut reply: Value) -> Result<TwoFactorCallbackResponse, Report> {
    use TwoFactorCallbackResponse::*;
    Ok(match text(&reply, "action")? {
        "code" => match reply["code"].take() {
            Value::String(code) if code.len() == 6 && code.bytes().all(|c| c.is_ascii_digit()) => {
                SubmitCode(code)
            }
            _ => bail!("protocol"),
        },
        "sms" => SendSms(
            reply["numberId"]
                .as_u64()
                .and_then(|v| u32::try_from(v).ok())
                .ok_or_else(|| report!("protocol"))?,
        ),
        "devices" => SendToDevices,
        "resend" => ResendCode,
        _ => Abort,
    })
}

async fn login(profile: &Profile, request: &mut Value) -> Result<Value, Report> {
    let email = text(request, "email")?.trim().to_lowercase();
    if !email.contains('@') || email.len() > 254 {
        bail!("protocol");
    }
    let Value::String(password) = request["password"].take() else {
        bail!("protocol");
    };
    let mut client;
    {
        let password = Zeroizing::new(password);
        client = profile.apple_client(&email).await?;
        client
            .login(&password, async |params| {
                emit(challenge(params)?)?;
                challenge_response(read()?)
            })
            .await?;
    }
    let token = client.get_app_token("xcode.auth").await?;
    let adsid = client
        .spd
        .as_ref()
        .and_then(|p| p.get("adsid"))
        .and_then(|v| v.as_string())
        .ok_or_else(|| report!("auth-required"))?;
    let auth = Authorization {
        email,
        credential: token,
        adsid: adsid.into(),
    };
    let teams = auth
        .developer(client)
        .list_teams()
        .await?
        .into_iter()
        .map(|team| Team {
            id: team.team_id,
            name: team.name,
            kind: team.r#type,
        })
        .collect::<Vec<_>>();
    auth.save(&profile.keyring(), &teams)
}

async fn usb_device(udid: &str) -> Result<idevice::provider::UsbmuxdProvider, Report> {
    let mut mux = UsbmuxdAddr::default().connect(0).await?;
    let devices = mux.get_devices().await?;
    let address = UsbmuxdAddr::from_env_var()?;
    devices
        .into_iter()
        .find(|d| d.connection_type == Connection::Usb && d.udid == udid)
        .map(|d| d.to_provider(address, "Scrcpy Plus"))
        .ok_or_else(|| report!("device-unavailable"))
}

fn permission_to_install(reply: Value) -> Result<(), Report> {
    if text(&reply, "action")? == "install" {
        Ok(())
    } else {
        Err(report!("signing-failed"))
    }
}

async fn install(
    profile: &Profile,
    udid: &str,
    team_id: &str,
    ipa: &Path,
) -> Result<Value, Report> {
    let auth = Authorization::restore(load_record(&profile.keyring())?.as_ref(), unix_seconds()?)?;
    let mut developer = auth.developer(profile.apple_client(&auth.email).await?);
    let team = developer
        .list_teams()
        .await?
        .into_iter()
        .find(|t| t.team_id == team_id)
        .ok_or_else(|| report!("team-unavailable"))?;
    let usb = usb_device(udid).await?;
    emit(json!({"event":"phase","phase":"installing"}))?;
    let phone = IdeviceInfo::from_device(&usb).await?;
    if phone.udid != udid {
        bail!("device-unavailable");
    }
    developer
        .ensure_device_registered(&team, &phone.name, udid, None)
        .await?;
    let mut signer = SideloaderBuilder::<MaxCertsCallbackBox, ExtensionsBehaviorCallbackBox>::new(
        developer, auth.email,
    )
    .machine_name("Scrcpy Plus".into())
    .storage(Box::new(profile.keyring()))
    .max_certs_behavior(MaxCertsBehavior::Error)
    .extensions_behavior(ExtensionsBehaviorSelection::Fixed(
        ExtensionsBehavior::ReuseMain,
    ))
    .build();

    let (signed, _) = signer
        .sign_app(
            ipa.to_owned(),
            Some(team),
            false,
            None::<fn(f32) -> std::future::Ready<()>>,
            None,
            Some(udid),
        )
        .await?;
    let transfer = async {
        emit(json!({"event":"install-ready"}))?;
        permission_to_install(read()?)?;
        let journal = std::env::var_os("SCRCPY_PLUS_WDA_STAGING");
        let mut afc = AfcClient::connect(&usb).await?;
        install_staged(
            &mut afc,
            InstallationProxyClient::connect(&usb),
            &signed,
            |_| {},
            journal.as_deref().map(Path::new),
        )
        .await
    }
    .await;
    let _ = std::fs::remove_dir_all(signed);
    transfer?;
    Ok(json!({"bundleId":format!("{RUNNER}.{team_id}")}))
}

async fn dispatch(mut request: Value) -> Result<Value, Report> {
    input::validate(&request)?;
    let profile = Profile(format!(
        "io.scrcpyplus.signing.{}",
        text(&request, "scope")?
    ));
    match text(&request, "op")? {
        "account" => account_status(load_record(&profile.keyring())?.as_ref(), unix_seconds()?),
        "logout" => logout(&profile.keyring()),
        "login" => login(&profile, &mut request).await,
        "install" => {
            install(
                &profile,
                text(&request, "udid")?,
                text(&request, "teamId")?,
                Path::new(text(&request, "ipa")?),
            )
            .await
        }
        _ => Err(report!("protocol")),
    }
}

fn public_error(error: &Report) -> &'static str {
    use isideload::SideloadError::*;
    for cause in error.iter_reports() {
        match cause.downcast_current_context::<isideload::SideloadError>() {
            Some(AuthWithMessage(-20101 | -22406, _)) => return "invalid-credentials",
            Some(DeveloperError(7460, _)) => return "certificate-limit",
            _ => {}
        }
        if cause.downcast_current_context::<keyring::Error>().is_some() {
            return "keychain-unavailable";
        }
    }
    // Keep untyped library diagnostics inside this process.
    let mut fallback = "signing-failed";
    for cause in error.iter_reports() {
        let message = cause
            .format_current_context_unhooked()
            .to_string()
            .to_ascii_lowercase();
        match message.as_str() {
            "auth-required" => return "auth-required",
            "protocol" => return "protocol",
            "no-team" => return "no-team",
            "device-unavailable" => return "device-unavailable",
            "team-unavailable" => return "team-unavailable",
            "keychain-unavailable" => return "keychain-unavailable",
            _ if message.contains("maximum") && message.contains("certificate") => {
                return "certificate-limit";
            }
            _ if ["token", "session", "authentication"]
                .iter()
                .any(|s| message.contains(s)) =>
            {
                fallback = "auth-required"
            }
            _ => {}
        }
    }
    fallback
}

#[tokio::main]
async fn main() -> ExitCode {
    let _ = rustls::crypto::ring::default_provider().install_default();
    let answer = match read() {
        Ok(request) => dispatch(request).await,
        Err(error) => Err(error),
    };
    match answer {
        Ok(result) if emit(json!({"result": result})).is_ok() => ExitCode::SUCCESS,
        Ok(_) => ExitCode::FAILURE,
        Err(error) => {
            let _ = emit(json!({"error":public_error(&error)}));
            ExitCode::FAILURE
        }
    }
}

#[cfg(test)]
mod business_tests {
    use super::*;
    use isideload::auth::apple_account::TrustedNumber;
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
    fn two_factor_events_only_publish_display_fields() {
        let mut params = TwoFactorCallbackParams {
            sms: true,
            unknown: false,
            selected_number_id: Some(42),
            last_error: Some("private provider detail".into()),
            numbers: vec![TrustedNumber {
                id: 42,
                last_two_digits: "07".into(),
                number_with_dial_code: "private phone".into(),
                push_mode: "private".into(),
            }],
        };
        assert_eq!(
            challenge(params.clone()).unwrap(),
            json!({"event":"challenge","challenge":{
                "sms":true,"unknown":false,"selectedNumberId":42,"retry":true,"numbers":[{"id":42,"lastTwoDigits":"07"}]
            }})
        );
        params.numbers[0].last_two_digits = "private phone".into();
        assert_eq!(public_error(&challenge(params).unwrap_err()), "protocol");
    }

    #[test]
    fn challenge_replies_and_install_permission_are_distinct() {
        use TwoFactorCallbackResponse::*;
        assert!(
            matches!(challenge_response(json!({"action":"code","code":"012345"})).unwrap(), SubmitCode(s) if s=="012345")
        );
        assert!(matches!(
            challenge_response(json!({"action":"sms","numberId":4294967295_u64})).unwrap(),
            SendSms(u32::MAX)
        ));
        assert!(matches!(
            challenge_response(json!({"action":"resend"})).unwrap(),
            ResendCode
        ));
        assert!(matches!(
            challenge_response(json!({"action":"devices"})).unwrap(),
            SendToDevices
        ));
        assert!(matches!(
            challenge_response(json!({"action":"cancel"})).unwrap(),
            Abort
        ));
        for reply in [
            json!({"action":"code","code":"１２３４５６"}),
            json!({"action":"sms","numberId":4294967296_u64}),
            json!({}),
        ] {
            assert_eq!(
                public_error(&challenge_response(reply).unwrap_err()),
                "protocol"
            );
        }
        for reply in [
            json!({"action":"cancel"}),
            json!({"action":"code","code":"123456"}),
            Value::Null,
        ] {
            assert!(permission_to_install(reply).is_err());
        }
        assert!(permission_to_install(json!({"action":"install"})).is_ok());
    }

    #[test]
    fn provider_errors_are_mapped_without_disclosing_details() {
        for n in [-20101, -22406] {
            let error: Report = report!(isideload::SideloadError::AuthWithMessage(
                n,
                "private".into()
            ))
            .context("authentication failed")
            .into_dynamic();
            assert_eq!(public_error(&error), "invalid-credentials");
        }
        assert_eq!(
            public_error(
                &report!(isideload::SideloadError::DeveloperError(
                    7460,
                    "private".into()
                ))
                .into_dynamic()
            ),
            "certificate-limit"
        );
        assert_eq!(public_error(&report!("token expired")), "auth-required");
        assert_eq!(
            public_error(&report!("private unrelated diagnostic")),
            "signing-failed"
        );
    }
}
