use smoltcp::phy::{Device, DeviceCapabilities, Medium, RxToken, TxToken};
use smoltcp::time::Instant;
use std::collections::VecDeque;

pub const QUEUE: usize = 32;

pub struct Incoming {
    pub id: i32,
    pub reset: bool,
    pub bytes: Vec<u8>,
}

pub struct Frames {
    mtu: usize,
    pub input: VecDeque<Incoming>,
    pub output: VecDeque<Vec<u8>>,
}

impl Frames {
    pub fn new(mtu: usize) -> Self {
        Self {
            mtu,
            input: VecDeque::new(),
            output: VecDeque::new(),
        }
    }
}

pub struct Tx<'a>(&'a mut VecDeque<Vec<u8>>);

impl RxToken for Incoming {
    fn consume<R, F: FnOnce(&[u8]) -> R>(self, f: F) -> R {
        f(&self.bytes)
    }
}

impl TxToken for Tx<'_> {
    fn consume<R, F: FnOnce(&mut [u8]) -> R>(self, len: usize, f: F) -> R {
        let mut frame = vec![0; len];
        let result = f(&mut frame);
        self.0.push_back(frame);
        result
    }
}

impl Device for Frames {
    type RxToken<'a> = Incoming;
    type TxToken<'a> = Tx<'a>;

    fn capabilities(&self) -> DeviceCapabilities {
        let mut caps = DeviceCapabilities::default();
        caps.medium = Medium::Ip;
        caps.max_transmission_unit = self.mtu;
        caps
    }

    fn receive(&mut self, _: Instant) -> Option<(Incoming, Tx<'_>)> {
        if self.output.len() == QUEUE {
            return None;
        }
        Some((self.input.pop_front()?, Tx(&mut self.output)))
    }

    fn transmit(&mut self, _: Instant) -> Option<Tx<'_>> {
        (self.output.len() < QUEUE).then_some(Tx(&mut self.output))
    }
}
