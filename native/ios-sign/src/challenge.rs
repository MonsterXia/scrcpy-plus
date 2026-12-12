// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Scrcpy Plus contributors

use isideload::auth::apple_account::{TwoFactorCallbackParams, TwoFactorCallbackResponse};
use rootcause::prelude::*;
use serde_json::{Value, json};

use crate::protocol;

pub(super) async fn respond(
    params: TwoFactorCallbackParams,
) -> Result<TwoFactorCallbackResponse, Report> {
    let reply = protocol::prompt(challenge(params)?)?;
    challenge_response(reply)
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
    let action = reply["action"]
        .as_str()
        .ok_or_else(|| report!("protocol"))?;
    Ok(match action {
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::error::public_error;
    use isideload::auth::apple_account::TrustedNumber;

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
    fn challenge_replies_never_treat_install_as_a_code() {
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
        assert!(matches!(
            challenge_response(json!({"action":"install"})).unwrap(),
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
    }
}
