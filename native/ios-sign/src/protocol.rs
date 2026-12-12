// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Scrcpy Plus contributors

use std::io::{self, BufRead, Write};
use std::process::ExitCode;

use rootcause::prelude::*;
use serde_json::{Value, json};
use zeroize::Zeroizing;

use crate::error::public_error;
use crate::request::Request;

const LIMIT: usize = 65_536;

fn frame(reader: impl BufRead) -> Result<Value, Report> {
    let mut bytes = Zeroizing::new(Vec::new());
    reader.take(LIMIT as u64).read_until(b'\n', &mut bytes)?;
    if bytes.last() != Some(&b'\n') {
        bail!("protocol");
    }
    // A complete, undecodable legacy frame has its own public error code.
    serde_json::from_slice(&bytes).map_err(|_| report!("signing-failed"))
}

pub(super) fn request() -> Result<Request, Report> {
    frame(io::stdin().lock())?.try_into()
}

pub(super) fn emit(message: Value) -> Result<(), Report> {
    let mut stdout = io::stdout().lock();
    serde_json::to_writer(&mut stdout, &message)?;
    stdout.write_all(b"\n")?;
    stdout.flush()?;
    Ok(())
}

// Flush each prompt before waiting for exactly one reply on the shared stdin.
pub(super) fn prompt(message: Value) -> Result<Value, Report> {
    emit(message)?;
    frame(io::stdin().lock())
}

pub(super) fn finish(answer: Result<Value, Report>) -> ExitCode {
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
