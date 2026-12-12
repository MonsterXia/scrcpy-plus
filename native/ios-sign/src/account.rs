// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Scrcpy Plus contributors

use isideload::anisette::{AnisetteClientInfo, remote_v3::RemoteV3AnisetteProvider};
use isideload::auth::apple_account::AppleAccount;
use isideload::dev::developer_session::{DeveloperSession, TeamsApi};
use isideload::util::keyring_storage::KeyringStorage;
use rootcause::prelude::*;
use serde_json::Value;
use zeroize::Zeroizing;

use crate::challenge;
use crate::session::{Authorization, Team};

pub(super) struct Profile(String);

impl Profile {
    pub fn new(scope: &str) -> Self {
        Self(format!("io.scrcpyplus.signing.{scope}"))
    }

    pub fn keyring(&self) -> KeyringStorage {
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

    pub async fn login(&self, email: String, password: Zeroizing<String>) -> Result<Value, Report> {
        let mut client = self.apple_client(&email).await?;
        client.login(&password, challenge::respond).await?;
        drop(password);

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
        auth.save(&self.keyring(), &teams)
    }

    pub async fn resume(&self) -> Result<(DeveloperSession, String), Report> {
        let auth = Authorization::load(&self.keyring())?;
        let client = self.apple_client(&auth.email).await?;
        Ok((auth.developer(client), auth.email))
    }
}

impl Authorization {
    fn developer(&self, account: AppleAccount) -> DeveloperSession {
        DeveloperSession::new(
            self.credential.clone(),
            self.adsid.clone(),
            account.grandslam_client,
            account.anisette_generator,
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn service_name_preserves_existing_keyring_namespace() {
        let scope = "aB".repeat(32);
        assert_eq!(
            Profile::new(&scope).keyring().service_name,
            format!("io.scrcpyplus.signing.{scope}")
        );
    }
}
