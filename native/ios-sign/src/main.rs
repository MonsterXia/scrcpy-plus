// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Scrcpy Plus contributors

use std::process::ExitCode;

use rootcause::prelude::*;
use serde_json::Value;

mod account;
mod challenge;
mod error;
mod install;
mod protocol;
mod request;
mod session;

use account::Profile;
use request::{Operation, Request};

async fn dispatch(request: Request) -> Result<Value, Report> {
    let profile = Profile::new(&request.scope);
    match request.operation {
        Operation::Account => session::status(&profile.keyring()),
        Operation::Logout => session::logout(&profile.keyring()),
        Operation::Login { email, password } => profile.login(email, password).await,
        Operation::Install(install) => install::run(&profile, install).await,
    }
}

#[tokio::main]
async fn main() -> ExitCode {
    let _ = rustls::crypto::ring::default_provider().install_default();
    let answer = match protocol::request() {
        Ok(request) => dispatch(request).await,
        Err(error) => Err(error),
    };
    protocol::finish(answer)
}
