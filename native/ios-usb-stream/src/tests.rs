//! Rust drives the exported C ABI. Only the synthetic peer can listen.
use super::ffi::*;
use super::*;
use std::ptr::{null, null_mut};

const CLIENT: Ipv6Address = Ipv6Address::new(0x2001, 0xdb8, 0, 0, 0, 0, 0, 1);
const PEER: Ipv6Address = Ipv6Address::new(0x2001, 0xdb8, 0, 0, 0, 0, 0, 2);
const SERVICE: u16 = 50002;

struct Client(*mut Context);

impl Client {
    fn new(mtu: u16) -> Self {
        let ctx = unsafe { ios_usb_new(CLIENT.octets().as_ptr(), PEER.octets().as_ptr(), mtu, 0) };
        assert!(!ctx.is_null());
        Self(ctx)
    }

    fn open(&self, port: u16) -> i32 {
        let id = unsafe { ios_usb_open(self.0, port) };
        assert!(id > 0);
        assert_eq!(self.state(id), 1);
        id
    }

    fn state(&self, id: i32) -> i32 {
        unsafe { ios_usb_state(self.0, id) }
    }

    fn pending(&self, id: i32) -> i32 {
        unsafe { ios_usb_pending(self.0, id) }
    }

    fn poll(&self, ms: u64) -> i32 {
        let delay = unsafe { ios_usb_poll(self.0, ms) };
        assert!((0..=1000).contains(&delay));
        delay
    }

    fn drain(&self) -> Option<Vec<u8>> {
        let mut frame = vec![0; MAX_MTU];
        let n = unsafe { ios_usb_drain(self.0, frame.as_mut_ptr(), frame.len()) };
        assert!(n >= 0);
        if n == 0 {
            return None;
        }
        frame.truncate(n as usize);
        let ip = Ipv6Packet::new_checked(&frame[..]).unwrap();
        assert_eq!(ip.version(), 6);
        assert_eq!(ip.total_len(), frame.len());
        assert_eq!(ip.next_header(), IpProtocol::Tcp);
        assert_eq!((ip.src_addr(), ip.dst_addr()), (CLIENT, PEER));
        let tcp = TcpPacket::new_checked(ip.payload()).unwrap();
        assert!(tcp.verify_checksum(&CLIENT.into(), &PEER.into()));
        Some(frame)
    }

    fn feed(&self, data: &[u8]) -> i32 {
        unsafe { ios_usb_feed(self.0, data.as_ptr(), data.len()) }
    }

    fn write(&self, id: i32, data: &[u8]) -> i32 {
        unsafe { ios_usb_write(self.0, id, data.as_ptr(), data.len()) }
    }

    fn read(&self, id: i32, out: &mut [u8]) -> i32 {
        unsafe { ios_usb_read(self.0, id, out.as_mut_ptr(), out.len()) }
    }
}

impl Drop for Client {
    fn drop(&mut self) {
        unsafe { ios_usb_free(self.0) };
    }
}

struct Peer {
    frames: Frames,
    iface: Interface,
    sockets: SocketSet<'static>,
    handles: Vec<SocketHandle>,
    largest: usize,
}

impl Peer {
    fn new(n: u16) -> Self {
        let mut frames = Frames::new(MAX_MTU);
        let mut iface =
            Interface::new(Config::new(HardwareAddress::Ip), &mut frames, Instant::ZERO);
        iface.update_ip_addrs(|addrs| addrs.push(IpCidr::new(PEER.into(), 64)).unwrap());
        let mut sockets = SocketSet::new(vec![]);
        let handles = (0..n)
            .map(|index| {
                let mut tcp = socket();
                tcp.listen((PEER, SERVICE + index)).unwrap();
                sockets.add(tcp)
            })
            .collect();
        Self {
            frames,
            iface,
            sockets,
            handles,
            largest: 0,
        }
    }

    fn tcp(&mut self, index: usize) -> &mut Socket<'static> {
        self.sockets.get_mut(self.handles[index])
    }

    fn receive(&mut self, c: &Client, ms: u64) {
        c.poll(ms);
        while let Some(bytes) = c.drain() {
            self.largest = self.largest.max(bytes.len());
            assert!(
                bytes.len() <= 8192,
                "would be dropped ({} bytes)",
                bytes.len()
            );
            self.frames.input.push_back(Incoming {
                id: 0,
                reset: false,
                bytes,
            });
        }
        self.iface.poll(
            Instant::from_millis(ms as i64),
            &mut self.frames,
            &mut self.sockets,
        );
    }

    fn step(&mut self, c: &Client, ms: u64) {
        self.receive(c, ms);
        while let Some(bytes) = self.frames.output.pop_front() {
            assert_eq!(c.feed(&bytes), bytes.len() as i32);
        }
    }
}

fn connected(n: u16, mtu: u16) -> (Client, Peer, Vec<i32>) {
    let c = Client::new(mtu);
    let mut peer = Peer::new(n);
    let ids: Vec<_> = (0..n).map(|i| c.open(SERVICE + i)).collect();
    peer.step(&c, 0);
    for i in 0..ids.len() {
        assert_eq!(peer.tcp(i).state(), State::SynReceived);
    }
    peer.step(&c, 1);
    for (i, id) in ids.iter().enumerate() {
        assert_eq!(c.state(*id), 2);
        assert_eq!(peer.tcp(i).state(), State::Established);
    }
    (c, peer, ids)
}

#[test]
fn abi_rejects_invalid_inputs() {
    assert_eq!(ios_usb_abi_version(), 1);
    let host = CLIENT.octets();
    let peer = PEER.octets();
    unsafe {
        ios_usb_free(null_mut());
        assert!(ios_usb_new(null(), peer.as_ptr(), 1280, 0).is_null());
        for ip in [
            CLIENT,
            Ipv6Address::LOCALHOST,
            Ipv6Address::UNSPECIFIED,
            "ff02::1".parse().unwrap(),
            "2001:db8:1::1".parse().unwrap(),
        ] {
            assert!(ios_usb_new(host.as_ptr(), ip.octets().as_ptr(), 1280, 0).is_null());
        }
        for mtu in [1279, 16001] {
            assert!(ios_usb_new(host.as_ptr(), peer.as_ptr(), mtu, 0).is_null());
        }
        assert_eq!(ios_usb_poll(null_mut(), 0), -1);
        assert_eq!(ios_usb_pending(null_mut(), 1), -1);
        let c = Client::new(1280);
        assert_eq!(ios_usb_open(c.0, 0), -1);
        assert_eq!(ios_usb_feed(c.0, null(), 60), -1);
        assert_eq!(ios_usb_feed(c.0, host.as_ptr(), usize::MAX), -1);
        assert_eq!(ios_usb_drain(c.0, null_mut(), 1280), -1);
        c.poll(10);
        assert_eq!(ios_usb_poll(c.0, 9), -1);
        assert_eq!(ios_usb_poll(c.0, u64::MAX), -1);
        let id = c.open(SERVICE);
        assert_eq!(ios_usb_read(c.0, id, null_mut(), 2), -1);
        assert_eq!(ios_usb_write(c.0, id, null(), 5), -1);
        assert_eq!(ios_usb_write(c.0, id, host.as_ptr(), usize::MAX), -1);
        assert_eq!(ios_usb_finish(c.0, id), -1);
        assert_eq!(c.write(id, b"a"), 0);
        assert_eq!(c.write(id, &[]), -1);
        assert_eq!(c.read(id, &mut []), -1);
    }
}

#[test]
fn only_complete_frames_for_the_expected_pair() {
    let c = Client::new(1280);
    let id = c.open(SERVICE);
    c.poll(0);
    let mut short = [0; 59];
    assert_eq!(
        unsafe { ios_usb_drain(c.0, short.as_mut_ptr(), short.len()) },
        -1
    );
    let mut peer = Peer::new(1);
    peer.receive(&c, 1);
    let mut reply = peer.frames.output.pop_front().unwrap();
    assert_eq!(c.feed(&reply[..reply.len() - 1]), -1);
    reply.push(0);
    assert_eq!(c.feed(&reply), -1);
    reply.pop();
    assert_eq!(c.feed(&vec![0; 1281]), -1);
    let mut foreign = reply.clone();
    Ipv6Packet::new_checked(&mut foreign[..])
        .unwrap()
        .set_dst_addr(Ipv6Address::LOCALHOST);
    assert_eq!(c.feed(&foreign), -1);
    let mut foreign = reply.clone();
    Ipv6Packet::new_checked(&mut foreign[..])
        .unwrap()
        .set_src_addr(CLIENT);
    assert_eq!(c.feed(&foreign), -1);
    let mut other_port = reply.clone();
    let mut ip = Ipv6Packet::new_checked(&mut other_port[..]).unwrap();
    let mut tcp = TcpPacket::new_checked(ip.payload_mut()).unwrap();
    tcp.set_src_port(SERVICE + 1);
    tcp.fill_checksum(&PEER.into(), &CLIENT.into());
    assert_eq!(c.feed(&other_port), other_port.len() as i32);
    c.poll(2);
    assert_eq!(c.state(id), 1);
    assert!(c.drain().is_none());
    for _ in 0..QUEUE {
        assert_eq!(c.feed(&reply), reply.len() as i32);
    }
    assert_eq!(c.feed(&reply), 0);
    c.poll(3);
    assert_eq!(c.state(id), 2);
    assert_eq!(c.feed(&reply), reply.len() as i32);
}

#[test]
fn unanswered_connect_times_out_and_ids_are_not_reused() {
    let c = Client::new(1280);
    let id = c.open(SERVICE);
    assert_eq!(c.pending(id), 0);
    assert_eq!(c.pending(0), -1);
    assert_eq!(c.pending(id + 1), -1);
    c.poll(0);
    assert!(c.drain().is_some());
    c.poll(10_001);
    assert_eq!(c.state(id), -1);
    assert_eq!(c.pending(id), -1);
    assert_eq!(unsafe { ios_usb_release(c.0, id) }, 0);
    assert_eq!(unsafe { ios_usb_release(c.0, id) }, -1);
    assert_ne!(id, c.open(SERVICE));
    assert_eq!(c.pending(id), -1);
    assert_eq!(c.read(id, &mut [0]), -1);
    assert_eq!(c.write(id, b"stale"), -1);
}

#[test]
fn pending_counts_unsent_and_unacknowledged_bytes_per_stream() {
    let (c, mut peer, ids) = connected(2, 1280);
    let id = ids[0];
    peer.tcp(0).set_ack_delay(None);
    assert_eq!(c.write(id, &[1; BUFFER]), BUFFER as i32);
    assert_eq!(c.pending(id), BUFFER as i32);
    peer.receive(&c, 2);
    // Full segments have left drain(), with one short write still unsent.
    let received = peer.tcp(0).recv_queue();
    assert!(received > 0 && received < BUFFER);
    assert_eq!(c.pending(id), BUFFER as i32);
    peer.step(&c, 2);
    peer.receive(&c, 3);
    assert_eq!(peer.tcp(0).recv_queue(), BUFFER);
    assert_eq!(c.pending(id), (BUFFER - received) as i32);
    let ack = peer.frames.output.pop_front().unwrap();
    let ip = Ipv6Packet::new_checked(&ack[..]).unwrap();
    let tcp = TcpPacket::new_checked(ip.payload()).unwrap();
    assert!(tcp.ack() && tcp.window_len() == 0);
    assert_eq!(c.feed(&ack), ack.len() as i32);
    c.poll(3);
    assert_eq!(c.pending(id), 0);

    // The zero window holds this stream's last write while another drains.
    assert_eq!(c.write(id, b"image"), 5);
    assert_eq!(c.write(ids[1], b"ok"), 2);
    assert_eq!(c.pending(ids[1]), 2);
    for ms in 4..=30 {
        peer.step(&c, ms);
        assert_eq!(c.pending(id), 5);
    }
    assert_eq!(c.pending(ids[1]), 0);
    assert_eq!(peer.tcp(0).recv_slice(&mut [0; BUFFER]), Ok(BUFFER));
    peer.step(&c, 31);
    peer.receive(&c, 32);
    assert_eq!(peer.tcp(0).recv_queue(), 5);
    assert_eq!(c.pending(id), 5);
    peer.step(&c, 33);
    c.poll(34);
    assert_eq!(c.pending(id), 0);
}

#[test]
fn independent_streams_with_bounded_output_and_reusable_slots() {
    let (c, mut peer, ids) = connected(16, 1280);
    assert_eq!(unsafe { ios_usb_open(c.0, SERVICE) }, -1);
    for (i, &id) in ids.iter().enumerate() {
        assert_eq!(c.write(id, &[i as u8; BUFFER]), BUFFER as i32);
        assert_eq!(c.write(id, b"full"), 0);
        assert_eq!(peer.tcp(i).send_slice(&[i as u8, 99]), Ok(2));
    }
    assert_eq!(c.poll(2), 0);
    peer.step(&c, 2);
    assert_eq!(peer.largest, 1280);
    for ms in 3..=30 {
        peer.step(&c, ms);
    }
    for (i, &id) in ids.iter().enumerate() {
        let mut buf = [0; BUFFER];
        assert_eq!(peer.tcp(i).recv_slice(&mut buf), Ok(BUFFER));
        assert_eq!(buf, [i as u8; BUFFER]);
        assert_eq!(c.read(id, &mut buf), 2);
        assert_eq!(buf[..2], [i as u8, 99]);
    }
    for id in ids {
        assert_eq!(unsafe { ios_usb_release(c.0, id) }, 0);
        assert_eq!(c.state(id), -1);
    }
    peer.step(&c, 31);
    for i in 0..16 {
        assert_eq!(peer.tcp(i).state(), State::Closed);
    }
    let ids: Vec<_> = (0..16).map(|_| c.open(SERVICE)).collect();
    c.poll(31);
    let mut ports = std::collections::HashSet::new();
    while let Some(frame) = c.drain() {
        let ip = Ipv6Packet::new_checked(&frame[..]).unwrap();
        let tcp = TcpPacket::new_checked(ip.payload()).unwrap();
        assert!(tcp.syn() && tcp.dst_port() == SERVICE);
        assert!(ports.insert(tcp.src_port()));
    }
    assert_eq!(ports.len(), ids.len());
}

#[test]
fn large_upload_respects_the_smaller_path_and_handles_short_writes() {
    let (c, mut peer, ids) = connected(1, 16_000);
    let id = ids[0];
    let data: Vec<u8> = (0..16_393).map(|i| (i % 251) as u8).collect();
    let mut sent = c.write(id, &data) as usize;
    assert!(sent > 0 && sent < data.len());
    let mut received = vec![0; data.len()];
    let mut read = 0;
    for ms in 2..2000 {
        if sent < data.len() {
            sent += usize::try_from(c.write(id, &data[sent..])).unwrap();
        }
        peer.step(&c, ms);
        if peer.tcp(0).can_recv() {
            read += peer.tcp(0).recv_slice(&mut received[read..]).unwrap();
        }
        if read == data.len() {
            break;
        }
    }
    assert_eq!(peer.largest, 1460);
    assert_eq!(sent, data.len());
    assert_eq!(read, data.len());
    assert_eq!(received, data);
}

#[test]
fn corrupt_reply_is_discarded_then_retransmitted() {
    let (c, mut peer, ids) = connected(1, 1280);
    assert_eq!(peer.tcp(0).send_slice(b"abc"), Ok(3));
    peer.receive(&c, 2);
    let mut corrupt = peer.frames.output.pop_front().unwrap();
    *corrupt.last_mut().unwrap() ^= 1;
    assert_eq!(c.feed(&corrupt), corrupt.len() as i32);
    let mut reply = [0; 3];
    c.poll(3);
    assert_eq!(c.read(ids[0], &mut reply), 0);
    for ms in (10..=5000).step_by(10) {
        peer.step(&c, ms);
        if c.read(ids[0], &mut reply) == 3 {
            break;
        }
    }
    assert_eq!(&reply, b"abc");
}

#[test]
fn reply_after_client_half_close_survives_time_wait() {
    let (c, mut peer, ids) = connected(1, 1280);
    let id = ids[0];
    assert_eq!(c.write(id, b"request"), 7);
    assert_eq!(unsafe { ios_usb_finish(c.0, id) }, 0);
    assert_eq!(c.write(id, b"too late"), -1);
    peer.step(&c, 2);
    let mut buf = [0; 7];
    assert_eq!(peer.tcp(0).recv_slice(&mut buf), Ok(7));
    assert_eq!(&buf, b"request");
    assert_eq!(peer.tcp(0).state(), State::CloseWait);
    assert!(!peer.tcp(0).may_recv());
    assert_eq!(peer.tcp(0).send_slice(b"reply"), Ok(5));
    peer.tcp(0).close();
    peer.step(&c, 3);
    peer.step(&c, 4);
    assert_eq!(peer.tcp(0).state(), State::Closed);
    assert_eq!(c.state(id), 3);
    c.poll(20_000);
    assert_eq!(c.state(id), 3);
    assert_eq!(c.pending(id), 0);
    assert_eq!(c.read(id, &mut buf[..2]), 2);
    assert_eq!(c.state(id), 3);
    assert_eq!(c.read(id, &mut buf[2..]), 3);
    assert_eq!(&buf[..5], b"reply");
    assert_eq!(c.read(id, &mut buf), 0);
    assert_eq!(c.state(id), 4);
    assert_eq!(c.pending(id), 0);
    assert_eq!(unsafe { ios_usb_release(c.0, id) }, 0);
}

#[test]
fn remote_fin_allows_reply_and_idle_sibling_survives_reset() {
    let (c, mut peer, ids) = connected(3, 1280);
    let id = ids[0];
    assert_eq!(peer.tcp(0).send_slice(b"end"), Ok(3));
    peer.tcp(0).close();
    peer.tcp(1).abort();
    peer.step(&c, 2);
    peer.step(&c, 3);
    assert_eq!(c.state(id), 3);
    assert_eq!(c.state(ids[1]), -1);
    assert_eq!(c.pending(ids[1]), -1);
    assert_eq!(c.state(ids[2]), 2);
    assert_eq!(c.write(id, b"ack"), 3);
    assert_eq!(unsafe { ios_usb_finish(c.0, id) }, 0);
    for ms in 4..=30 {
        peer.step(&c, ms);
    }
    let mut buf = [0; 3];
    assert_eq!(peer.tcp(0).recv_slice(&mut buf), Ok(3));
    assert_eq!(&buf, b"ack");
    assert_eq!(c.state(id), 3);
    assert_eq!(c.read(id, &mut buf), 3);
    assert_eq!(&buf, b"end");
    assert_eq!(c.state(id), 4);
    peer.step(&c, 60_000);
    assert_eq!(c.write(ids[2], b"ok"), 2);
    peer.step(&c, 60_001);
    assert_eq!(peer.tcp(2).recv_slice(&mut buf), Ok(2));
    assert_eq!(&buf[..2], b"ok");
}

#[test]
fn release_removes_pending_frames_and_ignores_late_reply() {
    let c = Client::new(1280);
    let first = c.open(SERVICE);
    c.poll(0);
    assert_eq!(unsafe { ios_usb_release(c.0, first) }, 0);
    assert!(c.drain().is_none());
    let mut peer = Peer::new(1);
    let second = c.open(SERVICE);
    peer.receive(&c, 1);
    let reply = peer.frames.output.pop_front().unwrap();
    assert_eq!(c.feed(&reply), reply.len() as i32);
    assert_eq!(unsafe { ios_usb_release(c.0, second) }, 0);
    let third = c.open(SERVICE);
    c.poll(2);
    assert!(c.drain().is_some());
    assert_eq!(c.feed(&reply), reply.len() as i32);
    c.poll(3);
    assert!(c.drain().is_none());
    assert_eq!(c.state(third), 1);
}

#[test]
fn bidirectional_bulk_transfer_resumes_after_both_windows_fill() {
    let (c, mut peer, ids) = connected(2, 16_000);
    let id = ids[0];
    const SIZE: usize = 4 * 1024 * 1024 + 37;
    let upload: Vec<_> = (0..SIZE as u32)
        .map(|i| (i.wrapping_mul(2654435761) >> 24) as u8)
        .collect();
    let download: Vec<_> = upload.iter().rev().copied().collect();
    let (mut up, mut down, mut at_peer, mut at_client) = (0, 0, 0, 0);
    let mut chunk = [0; 4093]; // Deliberately misaligned with the socket rings and MSS.

    for ms in 2..30_000 {
        if up < SIZE {
            let end = SIZE.min(up + BUFFER);
            up += usize::try_from(c.write(id, &upload[up..end])).unwrap();
            if up == SIZE {
                assert_eq!(unsafe { ios_usb_finish(c.0, id) }, 0);
            }
        }
        if down < SIZE {
            down += peer.tcp(0).send_slice(&download[down..]).unwrap();
            if down == SIZE {
                peer.tcp(0).close();
            }
        }
        peer.step(&c, ms);
        // Stall both readers. The second stream still has to make progress.
        if ms == 50 {
            assert_eq!((up, down), (2 * BUFFER, 2 * BUFFER));
            assert_eq!(c.write(id, b"full"), 0);
            assert_eq!(peer.tcp(0).send_slice(b"full"), Ok(0));
            assert_eq!(c.write(ids[1], b"ok"), 2);
        }
        if ms < 100 {
            continue;
        }
        if ms == 100 {
            assert_eq!(peer.tcp(1).recv_slice(&mut chunk), Ok(2));
            assert_eq!(&chunk[..2], b"ok");
        }
        if peer.tcp(0).can_recv() {
            let n = peer.tcp(0).recv_slice(&mut chunk).unwrap();
            assert_eq!(&chunk[..n], &upload[at_peer..at_peer + n]);
            at_peer += n;
        }
        let n = usize::try_from(c.read(id, &mut chunk[..3001])).unwrap();
        assert_eq!(&chunk[..n], &download[at_client..at_client + n]);
        at_client += n;
        if c.state(id) == 4 && !peer.tcp(0).may_recv() {
            break;
        }
    }
    assert_eq!((up, down, at_peer, at_client), (SIZE, SIZE, SIZE, SIZE));
    assert_eq!(c.state(id), 4);
    assert!(!peer.tcp(0).may_recv());
    assert_eq!(peer.tcp(0).send_queue(), 0);
    assert_eq!(unsafe { ios_usb_release(c.0, id) }, 0);
    assert_eq!(c.state(ids[1]), 2);
}

#[test]
fn cancel_after_write_drops_queued_data_and_reopens_same_service() {
    let (c, mut peer, ids) = connected(2, 1280);
    let old = ids[0];
    assert_eq!(peer.tcp(0).send_slice(b"late"), Ok(4));
    peer.receive(&c, 2);
    let late = peer.frames.output.pop_front().unwrap();
    assert_eq!(c.write(old, &[0x55; BUFFER]), BUFFER as i32);
    assert_eq!(c.write(ids[1], b"keep"), 4);
    c.poll(3);
    assert_eq!(c.feed(&late), late.len() as i32);
    assert_eq!(unsafe { ios_usb_release(c.0, old) }, 0);
    let incoming = Ipv6Packet::new_checked(&late[..]).unwrap();
    let expected = TcpPacket::new_checked(incoming.payload())
        .unwrap()
        .ack_number();
    let mut resets = 0;
    while let Some(bytes) = c.drain() {
        let ip = Ipv6Packet::new_checked(&bytes[..]).unwrap();
        let tcp = TcpPacket::new_checked(ip.payload()).unwrap();
        if tcp.dst_port() == SERVICE {
            assert!(tcp.rst() && tcp.payload().is_empty());
            assert_eq!(tcp.seq_number(), expected);
            resets += 1;
        }
        peer.frames.input.push_back(Incoming {
            id: 0,
            reset: false,
            bytes,
        });
    }
    assert_eq!(resets, 1);
    peer.step(&c, 4);
    assert_eq!(peer.tcp(0).recv_queue(), 0);
    assert_eq!(peer.tcp(0).state(), State::Closed);
    let mut buf = [0; 4];
    assert_eq!(peer.tcp(1).recv_slice(&mut buf), Ok(4));
    assert_eq!(&buf, b"keep");
    peer.tcp(0).listen((PEER, SERVICE)).unwrap();
    let new_id = c.open(SERVICE);
    assert_ne!(old, new_id);
    peer.step(&c, 5);
    peer.step(&c, 6);
    assert_eq!(c.state(new_id), 2);
    assert_eq!(c.feed(&late), late.len() as i32);
    peer.step(&c, 7);
    assert_eq!(c.read(new_id, &mut buf), 0);
    assert_eq!(peer.tcp(0).send_slice(b"new!"), Ok(4));
    peer.step(&c, 8);
    c.poll(9);
    assert_eq!(c.read(new_id, &mut buf), 4);
    assert_eq!(&buf, b"new!");
}

#[test]
fn cancellation_cannot_displace_a_full_queue_of_sibling_frames() {
    let (c, mut peer, ids) = connected(4, 1280);
    for &id in &ids[..3] {
        assert_eq!(c.write(id, &[7; BUFFER]), BUFFER as i32);
    }
    assert_eq!(c.poll(2), 0);
    assert_eq!(unsafe { ios_usb_release(c.0, ids[3]) }, 0);
    for ms in 3..=30 {
        peer.step(&c, ms);
    }
    for i in 0..3 {
        assert_eq!(peer.tcp(i).recv_queue(), BUFFER);
    }
    assert_eq!(c.state(ids[3]), -1);
}

#[test]
fn clean_release_preserves_pending_final_ack() {
    let (c, mut peer, ids) = connected(1, 1280);
    let id = ids[0];
    assert_eq!(unsafe { ios_usb_finish(c.0, id) }, 0);
    peer.step(&c, 2);
    peer.tcp(0).close();
    peer.step(&c, 3);
    c.poll(4);
    assert_eq!(c.state(id), 4);
    assert_eq!(unsafe { ios_usb_release(c.0, id) }, 0);
    let ack = c.drain().unwrap();
    let ip = Ipv6Packet::new_checked(&ack[..]).unwrap();
    let tcp = TcpPacket::new_checked(ip.payload()).unwrap();
    assert!(tcp.ack() && !tcp.rst() && !tcp.fin() && tcp.payload().is_empty());
    assert!(c.drain().is_none());
}
