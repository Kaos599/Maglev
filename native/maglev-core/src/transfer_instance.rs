//! The identity of one admitted transfer, independent of its reusable row ID.

use crate::{EngineError, ErrorCode};
use std::{fmt::Write, io::Read};

/// Android 7 supports /dev/urandom even where its system call is unavailable.
pub(crate) fn new() -> Option<String> {
    let mut bytes = [0u8; 16];
    std::fs::File::open("/dev/urandom").ok()?.read_exact(&mut bytes).ok()?;
    let mut token = String::with_capacity(32);
    for byte in bytes {
        write!(&mut token, "{byte:02x}").ok()?;
    }
    Some(token)
}

pub(crate) fn require(current: Option<&str>, expected: &str) -> Result<(), EngineError> {
    if expected.is_empty() || current != Some(expected) {
        return Err(stale());
    }
    Ok(())
}

pub(crate) fn stale() -> EngineError {
    EngineError::new(ErrorCode::StaleTransfer, "This transfer changed. Select it again.")
}

pub(crate) fn not_active() -> EngineError {
    EngineError::new(ErrorCode::NotActive, "This transfer is no longer in progress.")
}

pub(crate) fn not_saved() -> EngineError {
    EngineError::internal("Couldn’t save this transfer’s details. Try again.")
}
