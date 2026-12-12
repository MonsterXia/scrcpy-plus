//! Single-threaded, in-memory TCP client for one validated USB tunnel.
mod ffi;
mod frames;
#[cfg(test)]
mod tests;

use frames::{Frames, Incoming, QUEUE};
use smoltcp::iface::{Config, Interface, PollResult, SocketHandle, SocketSet};
use smoltcp::socket::tcp::{Socket, SocketBuffer, State};
use smoltcp::time::{Duration, Instant};
use smoltcp::wire::{HardwareAddress, IpCidr, IpProtocol, Ipv6Address, Ipv6Packet, TcpPacket};
use std::collections::{VecDeque, hash_map::RandomState};
use std::hash::BuildHasher;

const MAX_FLOWS: usize = 16;
const BUFFER: usize = 16_384;
const MAX_MTU: usize = 16_000;

struct Flow {
    id: i32,
    local: u16,
    remote: u16,
    handle: SocketHandle,
    // Once both FINs are acknowledged the stack may discard RX on TIME-WAIT expiry.
    // Preserve unread bytes independently, and distinguish a clean close from RST.
    tail: Option<VecDeque<u8>>,
}

struct Link {
    host: Ipv6Address,
    peer: Ipv6Address,
    mtu: usize,
    start: u64,
    last: u64,
    frames: Frames,
    iface: Interface,
    sockets: SocketSet<'static>,
    flows: Vec<Flow>,
    next_id: i32,
    next_port: u16,
}

fn socket() -> Socket<'static> {
    let buffer = || SocketBuffer::new(vec![0; BUFFER]);
    Socket::new(buffer(), buffer())
}

impl Link {
    fn new(host: Ipv6Address, peer: Ipv6Address, mtu: usize, now: u64) -> Option<Self> {
        if !(1280..=MAX_MTU).contains(&mtu)
            || host == peer
            || host.octets()[..8] != peer.octets()[..8]
            || [host, peer].iter().any(|ip| {
                ip.is_unspecified()
                    || ip.is_multicast()
                    || ip.is_loopback()
                    || ip.to_ipv4_mapped().is_some()
            })
        {
            return None;
        }
        // Keep full negotiated ingress, cap egress to a 1400-byte TCP payload.
        let mut frames = Frames::new(mtu.min(1460));
        let mut config = Config::new(HardwareAddress::Ip);
        let seed = RandomState::new().hash_one((host, peer, now));
        config.random_seed = seed;
        let mut iface = Interface::new(config, &mut frames, Instant::ZERO);
        iface.update_ip_addrs(|addrs| addrs.push(IpCidr::new(host.into(), 64)).unwrap());
        Some(Self {
            host,
            peer,
            mtu,
            start: now,
            last: now,
            frames,
            iface,
            sockets: SocketSet::new(Vec::with_capacity(MAX_FLOWS)),
            flows: Vec::with_capacity(MAX_FLOWS),
            next_id: 1,
            next_port: seed as u16 | 0xc000,
        })
    }

    fn open(&mut self, remote: u16) -> Option<i32> {
        if remote == 0 || self.flows.len() == MAX_FLOWS {
            return None;
        }
        let id = self.next_id;
        self.next_id = id.checked_add(1)?;
        // Ephemeral TCP source port inside the USB frames only.
        let local = loop {
            let candidate = self.next_port;
            self.next_port = candidate.wrapping_add(1) | 0xc000;
            if !self.flows.iter().any(|f| f.local == candidate) {
                break candidate;
            }
        };
        let mut tcp = socket();
        tcp.set_ack_delay(None);
        tcp.set_timeout(Some(Duration::from_secs(10)));
        tcp.connect(
            self.iface.context(),
            (self.peer, remote),
            (self.host, local),
        )
        .ok()?;
        let handle = self.sockets.add(tcp);
        self.flows.push(Flow {
            id,
            local,
            remote,
            handle,
            tail: None,
        });
        Some(id)
    }

    fn stream(&mut self, id: i32) -> Option<(&mut Flow, &mut Socket<'static>)> {
        let flow = self.flows.iter_mut().find(|f| f.id == id)?;
        let socket = self.sockets.get_mut(flow.handle);
        Some((flow, socket))
    }

    fn feed(&mut self, bytes: &[u8]) -> Option<i32> {
        let ip = Ipv6Packet::new_checked(bytes).ok()?;
        if ip.version() != 6
            || ip.total_len() != bytes.len()
            || bytes.len() > self.mtu
            || ip.src_addr() != self.peer
            || ip.dst_addr() != self.host
        {
            return None;
        }
        let len = bytes.len() as i32;
        // Ignore unrelated traffic and late segments from released streams. Never
        // give them to the stack, which could otherwise generate an unsolicited RST.
        if ip.next_header() != IpProtocol::Tcp {
            return Some(len);
        }
        let tcp = TcpPacket::new_checked(ip.payload()).ok()?;
        let Some(flow) = self
            .flows
            .iter()
            .find(|f| f.local == tcp.dst_port() && f.remote == tcp.src_port())
        else {
            return Some(len);
        };
        if self.frames.input.len() == QUEUE {
            return Some(0);
        }
        self.frames.input.push_back(Incoming {
            id: flow.id,
            reset: tcp.rst(),
            bytes: bytes.to_vec(),
        });
        Some(len)
    }

    fn poll(&mut self, now: u64) -> Option<i32> {
        if now < self.last || now - self.start > i64::MAX as u64 / 2000 {
            return None;
        }
        self.last = now;
        let time = Instant::from_millis((now - self.start) as i64);
        self.iface.poll_maintenance(time);
        // Leave space for one egress pass, including final ACKs on all streams.
        while self.frames.output.len() < QUEUE - MAX_FLOWS {
            let Some(packet) = self.frames.input.front() else {
                break;
            };
            let (id, reset) = (packet.id, packet.reset);
            let prior = self.stream(id)?.1.state();
            if prior == State::Closed {
                self.frames.input.pop_front();
                continue;
            }
            self.iface
                .poll_ingress_single(time, &mut self.frames, &mut self.sockets);
            let (flow, tcp) = self.stream(id)?;
            if tcp.state() == State::Established {
                // The deadline is for connecting, not for idle service streams.
                tcp.set_timeout(None);
            }
            let complete = tcp.state() == State::TimeWait
                || (prior == State::LastAck && tcp.state() == State::Closed);
            if !reset && flow.tail.is_none() && complete {
                let mut tail = vec![0; tcp.recv_queue()];
                if !tail.is_empty() {
                    tcp.recv_slice(&mut tail).ok()?;
                }
                flow.tail = Some(tail.into());
            }
        }
        while self
            .iface
            .poll_egress(time, &mut self.frames, &mut self.sockets)
            == PollResult::SocketStateChanged
        {}
        if !self.frames.input.is_empty() || self.frames.output.len() == QUEUE {
            return Some(0);
        }
        let delay = self.iface.poll_delay(time, &self.sockets);
        Some(delay.map_or(1000, |d| d.total_millis().min(1000) as i32))
    }

    fn state(&mut self, id: i32) -> Option<i32> {
        let (flow, tcp) = self.stream(id)?;
        if let Some(tail) = &flow.tail {
            return Some(if tail.is_empty() { 4 } else { 3 });
        }
        match tcp.state() {
            State::SynSent | State::SynReceived => Some(1),
            State::Established | State::FinWait1 | State::FinWait2 => Some(2),
            State::CloseWait | State::Closing | State::LastAck => Some(3),
            _ => None,
        }
    }

    fn pending(&mut self, id: i32) -> Option<i32> {
        let (flow, tcp) = self.stream(id)?;
        if flow.tail.is_some() {
            return Some(0);
        }
        // An empty queue after a reset or timeout is not an acknowledgement.
        tcp.is_active().then(|| tcp.send_queue() as i32)
    }

    fn write(&mut self, id: i32, data: &[u8]) -> Option<i32> {
        if self.state(id)? == 1 {
            return Some(0);
        }
        let (_, tcp) = self.stream(id)?;
        tcp.send_slice(data).ok().map(|n| n as i32)
    }

    fn read(&mut self, id: i32, cap: usize, copy: impl FnOnce(&[u8])) -> Option<i32> {
        self.state(id)?;
        let (flow, tcp) = self.stream(id)?;
        let deliver = |bytes: &[u8]| {
            let n = bytes.len().min(cap);
            copy(&bytes[..n]);
            n
        };
        if let Some(tail) = &mut flow.tail {
            let n = deliver(tail.as_slices().0);
            tail.drain(..n);
            return Some(n as i32);
        }
        if !tcp.can_recv() {
            return Some(0);
        }
        tcp.recv(|bytes| {
            let n = deliver(bytes);
            (n, n as i32)
        })
        .ok()
    }

    fn finish(&mut self, id: i32) -> Option<i32> {
        if self.state(id)? == 1 {
            return None;
        }
        self.stream(id)?.1.close();
        Some(0)
    }

    fn release(&mut self, id: i32) -> Option<i32> {
        let index = self.flows.iter().position(|f| f.id == id)?;
        let flow = self.flows.swap_remove(index);
        let smoltcp::socket::Socket::Tcp(mut tcp) = self.sockets.remove(flow.handle);
        self.frames.input.retain(|p| p.id != id);
        // Preserve the final ACK on clean close.
        if flow.tail.is_some() {
            return Some(0);
        }
        let mut unsent = None;
        self.frames.output.retain(|bytes| {
            let ip = Ipv6Packet::new_unchecked(&bytes[..]);
            let segment = TcpPacket::new_unchecked(ip.payload());
            if segment.src_port() != flow.local {
                return true;
            }
            unsent.get_or_insert(segment.seq_number());
            false
        });
        if !tcp.is_active() || tcp.state() == State::SynSent || self.frames.output.len() == QUEUE {
            return Some(0);
        }
        // Dispatch only the cancelled socket. Do not poll or displace siblings.
        tcp.abort();
        let mut cancelled = SocketSet::new(vec![]);
        cancelled.add(tcp);
        let now = Instant::from_millis((self.last - self.start) as i64);
        let index = self.frames.output.len();
        self.iface
            .poll_egress(now, &mut self.frames, &mut cancelled);
        // smoltcp counts queued bytes as sent. The USB peer only saw the
        // drained prefix, so the cancellation must not skip the discarded bytes.
        if let (Some(seq), Some(frame)) = (unsent, self.frames.output.get_mut(index)) {
            let mut ip = Ipv6Packet::new_unchecked(&mut frame[..]);
            let mut reset = TcpPacket::new_unchecked(ip.payload_mut());
            reset.set_seq_number(seq);
            reset.fill_checksum(&self.host.into(), &self.peer.into());
        }
        Some(0)
    }
}
