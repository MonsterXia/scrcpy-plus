// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Scrcpy Plus contributors

use std::path::{Path, PathBuf};

use idevice::provider::UsbmuxdProvider;
use idevice::usbmuxd::{Connection, UsbmuxdAddr};
use idevice::{IdeviceService, afc::AfcClient, installation_proxy::InstallationProxyClient};
use isideload::dev::developer_session::{DevicesApi, TeamsApi};
use isideload::sideload::{
    SideloaderBuilder,
    builder::{ExtensionsBehavior, ExtensionsBehaviorSelection, MaxCertsBehavior},
    install::install_staged,
};
use isideload::util::{
    callbacks::{ExtensionsBehaviorCallbackBox, MaxCertsCallbackBox},
    device::IdeviceInfo,
};
use rootcause::prelude::*;
use serde_json::{Value, json};

use crate::account::Profile;
use crate::protocol;
use crate::request::Install;

const RUNNER: &str = "io.scrcpyplus.unsigned.WebDriverAgentRunner.xctrunner";

async fn usb_device(udid: &str) -> Result<UsbmuxdProvider, Report> {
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
    match reply["action"].as_str() {
        Some("install") => Ok(()),
        Some(_) => Err(report!("signing-failed")),
        None => Err(report!("protocol")),
    }
}

// Only the local signed copy belongs to the signer. The AFC journal and
// device-side staging directory follow install_staged's separate lifecycle.
struct SignedBundle(PathBuf);

impl Drop for SignedBundle {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

async fn transfer(usb: &UsbmuxdProvider, signed: &Path) -> Result<(), Report> {
    // The desktop rechecks the device and reserves WDA after signing.
    let reply = protocol::prompt(json!({"event":"install-ready"}))?;
    permission_to_install(reply)?;

    let journal = std::env::var_os("SCRCPY_PLUS_WDA_STAGING");
    let mut afc = AfcClient::connect(usb).await?;
    install_staged(
        &mut afc,
        InstallationProxyClient::connect(usb),
        signed,
        |_| {},
        journal.as_deref().map(Path::new),
    )
    .await
}

pub(super) async fn run(profile: &Profile, request: Install) -> Result<Value, Report> {
    let Install { udid, team_id, ipa } = request;
    let (mut developer, email) = profile.resume().await?;
    let team = developer
        .list_teams()
        .await?
        .into_iter()
        .find(|t| t.team_id == team_id)
        .ok_or_else(|| report!("team-unavailable"))?;
    let usb = usb_device(&udid).await?;
    protocol::emit(json!({"event":"phase","phase":"installing"}))?;
    let phone = IdeviceInfo::from_device(&usb).await?;
    if phone.udid != udid {
        bail!("device-unavailable");
    }
    developer
        .ensure_device_registered(&team, &phone.name, &udid, None)
        .await?;
    let mut signer = SideloaderBuilder::<MaxCertsCallbackBox, ExtensionsBehaviorCallbackBox>::new(
        developer, email,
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
            ipa,
            Some(team),
            false,
            None::<fn(f32) -> std::future::Ready<()>>,
            None,
            Some(&udid),
        )
        .await?;
    let signed = SignedBundle(signed);
    transfer(&usb, &signed.0).await?;
    Ok(json!({"bundleId":format!("{RUNNER}.{team_id}")}))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::error::public_error;

    #[test]
    fn only_explicit_install_permission_allows_transfer() {
        for reply in [
            json!({"action":"cancel"}),
            json!({"action":"code","code":"123456"}),
            json!({"action":"resend"}),
        ] {
            assert_eq!(
                public_error(&permission_to_install(reply).unwrap_err()),
                "signing-failed"
            );
        }
        for reply in [Value::Null, json!({}), json!({"action":true})] {
            assert_eq!(
                public_error(&permission_to_install(reply).unwrap_err()),
                "protocol"
            );
        }
        assert!(permission_to_install(json!({"action":"install"})).is_ok());
    }
}
