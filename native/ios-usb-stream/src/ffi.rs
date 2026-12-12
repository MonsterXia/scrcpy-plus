//! Private v1 ABI. Safety contract for all entry points in ios_usb_stream.h:
//! one live, exclusively owned context; valid, non-overlapping buffers for
//! the supplied sizes. Never expose a Rust reference or transfer packet ownership.
use super::{Ipv6Address, Link};
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::{ptr, slice};

pub(super) struct Context {
    link: Link,
    failed: bool,
}

fn call(ctx: Option<&mut Context>, op: impl FnOnce(&mut Link) -> Option<i32>) -> i32 {
    let Some(ctx) = ctx.filter(|c| !c.failed) else {
        return -1;
    };
    match catch_unwind(AssertUnwindSafe(|| op(&mut ctx.link))) {
        Ok(code) => code.unwrap_or(-1),
        Err(_) => {
            // Never unwind across the ABI or reuse a partially updated stack.
            ctx.failed = true;
            -1
        }
    }
}

fn valid(ptr: *const u8, n: usize) -> bool {
    !ptr.is_null() && (1..=i32::MAX as usize).contains(&n)
}

#[unsafe(no_mangle)]
pub(super) extern "C" fn ios_usb_abi_version() -> u32 {
    1
}

#[unsafe(no_mangle)]
pub(super) unsafe extern "C" fn ios_usb_new(
    host: *const u8,
    peer: *const u8,
    mtu: u16,
    now: u64,
) -> *mut Context {
    if host.is_null() || peer.is_null() {
        return ptr::null_mut();
    }
    catch_unwind(|| {
        let address = |p: *const u8| Ipv6Address::from(unsafe { p.cast::<[u8; 16]>().read() });
        let link = Link::new(address(host), address(peer), mtu.into(), now)?;
        Some(Box::into_raw(Box::new(Context {
            link,
            failed: false,
        })))
    })
    .ok()
    .flatten()
    .unwrap_or(ptr::null_mut())
}

#[unsafe(no_mangle)]
pub(super) unsafe extern "C" fn ios_usb_free(ctx: *mut Context) {
    if !ctx.is_null() {
        drop(unsafe { Box::from_raw(ctx) });
    }
}

#[unsafe(no_mangle)]
pub(super) unsafe extern "C" fn ios_usb_open(ctx: *mut Context, port: u16) -> i32 {
    call(unsafe { ctx.as_mut() }, |link| link.open(port))
}

#[unsafe(no_mangle)]
pub(super) unsafe extern "C" fn ios_usb_poll(ctx: *mut Context, now: u64) -> i32 {
    call(unsafe { ctx.as_mut() }, |link| link.poll(now))
}

#[unsafe(no_mangle)]
pub(super) unsafe extern "C" fn ios_usb_feed(
    ctx: *mut Context,
    bytes: *const u8,
    len: usize,
) -> i32 {
    call(unsafe { ctx.as_mut() }, |link| {
        if !valid(bytes, len) || !(40..=link.mtu).contains(&len) {
            return None;
        }
        link.feed(unsafe { slice::from_raw_parts(bytes, len) })
    })
}

#[unsafe(no_mangle)]
pub(super) unsafe extern "C" fn ios_usb_drain(ctx: *mut Context, out: *mut u8, cap: usize) -> i32 {
    call(unsafe { ctx.as_mut() }, |link| {
        if !valid(out, cap) {
            return None;
        }
        let Some(frame) = link.frames.output.front() else {
            return Some(0);
        };
        let len = frame.len();
        if len > cap {
            return None;
        }
        unsafe { out.copy_from_nonoverlapping(frame.as_ptr(), len) };
        link.frames.output.pop_front();
        Some(len as i32)
    })
}

#[unsafe(no_mangle)]
pub(super) unsafe extern "C" fn ios_usb_state(ctx: *mut Context, id: i32) -> i32 {
    call(unsafe { ctx.as_mut() }, |link| link.state(id))
}

#[unsafe(no_mangle)]
pub(super) unsafe extern "C" fn ios_usb_pending(ctx: *mut Context, id: i32) -> i32 {
    call(unsafe { ctx.as_mut() }, |link| link.pending(id))
}

#[unsafe(no_mangle)]
pub(super) unsafe extern "C" fn ios_usb_write(
    ctx: *mut Context,
    id: i32,
    bytes: *const u8,
    len: usize,
) -> i32 {
    call(unsafe { ctx.as_mut() }, |link| {
        if !valid(bytes, len) {
            return None;
        }
        link.write(id, unsafe { slice::from_raw_parts(bytes, len) })
    })
}

#[unsafe(no_mangle)]
pub(super) unsafe extern "C" fn ios_usb_read(
    ctx: *mut Context,
    id: i32,
    out: *mut u8,
    cap: usize,
) -> i32 {
    call(unsafe { ctx.as_mut() }, |link| {
        if !valid(out, cap) {
            return None;
        }
        link.read(id, cap, |data| unsafe {
            out.copy_from_nonoverlapping(data.as_ptr(), data.len())
        })
    })
}

#[unsafe(no_mangle)]
pub(super) unsafe extern "C" fn ios_usb_finish(ctx: *mut Context, id: i32) -> i32 {
    call(unsafe { ctx.as_mut() }, |link| link.finish(id))
}

#[unsafe(no_mangle)]
pub(super) unsafe extern "C" fn ios_usb_release(ctx: *mut Context, id: i32) -> i32 {
    call(unsafe { ctx.as_mut() }, |link| link.release(id))
}
