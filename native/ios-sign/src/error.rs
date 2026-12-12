// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Scrcpy Plus contributors

use rootcause::prelude::*;

pub(super) fn public_error(error: &Report) -> &'static str {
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

#[cfg(test)]
mod tests {
    use super::*;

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
