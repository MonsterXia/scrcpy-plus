"""Personalized DDI cancellation and receipts on a real native stream, without a device."""
import asyncio
from pathlib import Path
import plistlib
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from hyperframe.frame import DataFrame, SettingsFrame

from ddi_mount import ensure_developer_image
from image_service import ImageServiceError, open_image_stream
from rsd_session import RemoteServiceDiscoveryService
from test_image_service import COMPLETE, DATA, EMPTY, IDS, IMAGE_HASH, SERVICE, TRUST, build, ticket
from test_usb_stream import LINK, PEER, MemoryPeer, until, use_native_library
from usb_services import DeviceServiceError, LENGTH
from usb_stream import Network
from xpc_values import XpcUInt64Type, encode_frame


DISCOVERY = LINK['port']
IMAGE = DISCOVERY + 1
RX_RING = 16 << 10  # native/ios-usb-stream/src/lib.rs socket buffer
UPLOAD_ACK = {'Status': 'ReceiveBytesAck'}


def frame(message):
    body = plistlib.dumps(message)
    return LENGTH.pack(len(body)) + body


class ImageUsbAbortTests(unittest.IsolatedAsyncioTestCase):
    @classmethod
    def setUpClass(cls):
        use_native_library(cls)

    async def asyncSetUp(self):
        self.peer = MemoryPeer()
        self.net = await self.enterAsyncContext(Network(self.peer, SimpleNamespace(**LINK)))
        # iOS 27 without CryptexInstall routes the verified image through the raw RSD shim.
        catalog = {
            'Properties': {'UniqueDeviceID': 'offline-phone', 'OSVersion': '27.2.1',
                           'UniqueChipID': XpcUInt64Type(IDS['UniqueChipID']), 'ChipID': XpcUInt64Type(IDS['ChipID'])},
            'Services': {SERVICE + '.shim.remote': {'Port': str(IMAGE), 'Properties': {'UsesRemoteXPC': False}}},
        }

        async def dial(host, port):
            self.assertEqual(host, PEER)
            self.assertIn(port, (DISCOVERY, IMAGE))
            self.assertNotIn(port, self.peer.streams, 'unexpected service retry')
            reader, writer = await self.net.dial(host, port)
            if port == DISCOVERY:
                services = DataFrame(1, data=encode_frame(catalog)).serialize()
                self.peer.reply(port, SettingsFrame().serialize() + services)
            else:
                self.writer = writer
            return reader, writer

        self.rsd = await self.enterAsyncContext(RemoteServiceDiscoveryService((PEER, DISCOVERY), open_connection=dial))
        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        files = root / 'Image.dmg', root / 'BuildManifest.plist', root / 'Image.dmg.trustcache'
        for path, content in zip(files, (DATA, plistlib.dumps(build()), TRUST)):
            path.write_bytes(content)
        self.enterContext(patch('ddi_images.fetch_personalized_ddi', return_value=files))
        self.enterContext(patch('ddi_images.fetch_cryptex_ddi', side_effect=AssertionError('unexpected Cryptex')))
        self.enterContext(patch('ddi_ticket.fetch_ticket', side_effect=AssertionError('unexpected TSS')))

    async def stop_mount(self):
        self.mount.cancel()
        await asyncio.gather(self.mount, return_exceptions=True)

    async def expect_request(self, request):
        expected = request if isinstance(request, bytes) else frame(request)
        end = self.offset + len(expected)
        await until(lambda: len(self.received) >= end or self.mount.done())
        if self.mount.done():
            await self.mount
            self.fail('mount returned before the final command')
        self.assertEqual(len(self.received), end)
        self.assertEqual(self.received[self.offset:end], expected)
        self.offset = end

    async def exchange(self, request, *replies, pause=False):
        await self.expect_request(request)
        if pause:
            # Close the TCP window in the same segment that authorizes the next write.
            self.peer.paused.add(IMAGE)
        payload = b''.join(frame(reply) for reply in replies)
        self.peer.reply(IMAGE, payload)
        self.reply_bytes += len(payload)

    async def lookup(self, *, pause=False, receipt_offset=None):
        await self.exchange({'Command': 'LookupImage', 'ImageType': 'Personalized'}, EMPTY)
        devices = {'EntryList': []}
        if receipt_offset is not None:
            # Align the next frame by padding a valid preceding reply. The
            # Complete frame itself will still arrive in one TCP segment.
            devices['Padding'] = ''
            padding = receipt_offset - self.reply_bytes - len(frame(devices))
            self.assertGreaterEqual(padding, 0)
            devices['Padding'] = 'x' * padding
        await self.exchange({'Command': 'CopyDevices'}, devices, pause=pause)
        if receipt_offset is not None:
            self.assertEqual(self.reply_bytes, receipt_offset)

    async def start_image(self, operation):
        self.mount = asyncio.create_task(operation)
        self.addAsyncCleanup(self.stop_mount)
        await until(lambda: IMAGE in self.peer.streams or self.mount.done())
        if self.mount.done():
            await self.mount
            self.fail('image service was not opened')
        self.received = self.peer.streams[IMAGE].received
        self.offset = 0
        self.reply_bytes = 0
        await self.exchange({'Request': 'RSDCheckin', 'Label': 'scrcpy-plus', 'ProtocolVersion': '2'},
                            {'Request': 'RSDCheckin'}, {'Request': 'StartService'})

    async def wait_for_blocked_command(self):
        # The entire command left Python's buffer, but none of it reached iOS.
        await until(lambda: self.mount.done() or self.writer.get_extra_info('usb_pending_bytes') == len(self.command))
        self.assertEqual(self.writer.transport.get_write_buffer_size(), 0)
        self.assertFalse(self.mount.done())
        self.assertEqual(len(self.received), self.offset)

    async def block_raw_mount(self, receipt_offset):
        # A short raw request fits in one segment, so its full ACK can arrive
        # before the reader consumes the second part of a wrapped receipt.
        command = {'Command': 'MountImage', 'ImageType': 'Personalized',
                   'ImageSignature': b'ticket', 'ImageTrustCache': b'trust'}
        self.command = frame(command)

        async def raw_mount():
            stream = await open_image_stream(self.rsd)
            try:
                await stream.send_recv_plist({'Command': 'LookupImage', 'ImageType': 'Personalized'})
                await stream.send_recv_plist({'Command': 'CopyDevices'})
                return await stream.send_recv_plist(command)
            finally:
                await stream.close()

        await self.start_image(raw_mount())
        await self.lookup(pause=True, receipt_offset=receipt_offset)
        await self.wait_for_blocked_command()

    async def prepare_upload(self):
        await self.start_image(ensure_developer_image(self.rsd))
        for _ in range(2):  # Route preflight, then the mounter rechecks after fetching.
            await self.lookup()
            await self.exchange({'Command': 'QueryDeveloperModeStatus'}, {'DeveloperModeStatus': True})
        fields = {'ImageType': 'Personalized', 'ImageSignature': ticket()}
        self.command = frame({'Command': 'MountImage', 'ImageTrustCache': TRUST, **fields})
        await self.exchange({'Command': 'QueryPersonalizationManifest', 'ImageType': 'DeveloperDiskImage',
                             'PersonalizedImageType': 'DeveloperDiskImage', 'ImageSignature': IMAGE_HASH},
                            {'ImageSignature': fields['ImageSignature']})
        await self.lookup()
        return {'Command': 'ReceiveBytes', 'ImageSize': len(DATA), **fields}

    async def block_write(self, *, upload=False, receipt_offset=None):
        request = await self.prepare_upload()
        await self.exchange(request, UPLOAD_ACK, pause=upload)
        if not upload:
            await self.exchange(DATA, COMPLETE)
            await self.lookup(pause=True, receipt_offset=receipt_offset)
            return await self.wait_for_blocked_command()

        # A nonzero native count alone could still belong to the previous
        # request until the peer's ACK has been processed.
        await until(lambda: self.mount.done() or (
            self.writer.transport.get_write_buffer_size() > 0
            and self.writer.get_extra_info('usb_pending_bytes') > 0))
        self.assertFalse(self.mount.done())
        self.assertEqual(len(self.received), self.offset)

    async def cancel_and_reopen(self):
        self.mount.cancel()
        # Open the window as soon as shutdown begins. Waiting for task completion
        # first would hide bytes flushed by a graceful close during cancellation.
        await until(self.writer.is_closing)
        self.peer.paused.remove(IMAGE)
        self.peer.reply(IMAGE)
        with self.assertRaises(asyncio.CancelledError):
            await self.mount
        await self.assert_no_delivery('cancellation')

    async def assert_no_delivery(self, reason):
        # Advance the same native link through a sibling TCP exchange.
        _, sibling = await self.net.dial(PEER, IMAGE + 1)
        sibling.close()
        await sibling.wait_closed()
        self.assertEqual(len(self.received) - self.offset, 0, f'image bytes delivered after {reason}')

    async def test_cancel_during_dmg_upload_discards_pending_bytes(self):
        async with asyncio.timeout(5):
            await self.block_write(upload=True)
            await self.cancel_and_reopen()

    async def test_cancel_before_mount_image_delivery_discards_command(self):
        async with asyncio.timeout(5):
            await self.block_write()
            await self.cancel_and_reopen()

    async def check_premature_receipt(self, *, reopen, receipt_offset=None, raw=False):
        async with asyncio.timeout(5):
            if raw:
                await self.block_raw_mount(receipt_offset)
            else:
                await self.block_write(receipt_offset=receipt_offset)
            if reopen:
                self.peer.paused.remove(IMAGE)
            self.peer.reply(IMAGE, frame(COMPLETE))
            try:
                await self.mount
            except (ConnectionError, ImageServiceError):
                pass
            else:
                self.fail(f'premature Complete accepted, {len(self.received) - self.offset} command bytes sent')
            await self.assert_no_delivery('premature MountImage receipt')

    async def test_complete_before_mount_image_delivery_cannot_confirm_mount(self):
        await self.check_premature_receipt(reopen=False)

    async def test_premature_complete_reopening_the_window_discards_command(self):
        await self.check_premature_receipt(reopen=True)

    async def test_raw_complete_starting_at_receive_ring_boundary(self):
        await self.check_premature_receipt(reopen=True, raw=True, receipt_offset=RX_RING)

    async def test_raw_complete_ending_at_receive_ring_boundary(self):
        await self.check_premature_receipt(reopen=True, raw=True, receipt_offset=RX_RING - len(frame(COMPLETE)))

    async def test_raw_complete_one_byte_past_receive_ring_boundary(self):
        await self.check_premature_receipt(reopen=True, raw=True, receipt_offset=RX_RING - len(frame(COMPLETE)) + 1)

    async def test_raw_complete_split_after_first_fifteen_bytes(self):
        await self.check_premature_receipt(reopen=True, raw=True, receipt_offset=RX_RING - 15)

    async def test_raw_complete_split_after_first_fifteen_bytes_after_delivery_succeeds(self):
        async with asyncio.timeout(5):
            await self.block_raw_mount(RX_RING - 15)
            self.peer.paused.remove(IMAGE)
            self.peer.reply(IMAGE)
            await self.exchange(self.command, COMPLETE)
            self.assertEqual(await self.mount, COMPLETE)
            self.assertEqual(len(self.received), self.offset)

    async def test_personalized_mount_rejects_complete_split_at_receive_ring_boundary(self):
        await self.check_premature_receipt(reopen=True, receipt_offset=RX_RING - 15)

    async def assert_upload_rejected(self):
        errors = (ConnectionError, ImageServiceError, DeviceServiceError, asyncio.IncompleteReadError)
        with self.assertRaises(errors):
            await self.mount
        await self.assert_no_delivery('early DMG reply')

    async def check_early_reply_with_ack(self, reply, *, separate=False):
        async with asyncio.timeout(5):
            request = await self.prepare_upload()
            await self.expect_request(request)
            self.assertNotIn(IMAGE, self.peer.paused)
            ack = frame(UPLOAD_ACK)
            payload, flags = (b'', 0x11) if reply is None else (frame(reply), 0x10)
            # No scheduler turn between packets. Both arrive before the sender
            # can act on ReceiveBytesAck, even with an open TCP window.
            if separate:
                self.peer.reply(IMAGE, ack)
                self.peer.reply(IMAGE, payload, flags=flags)
            else:
                self.peer.reply(IMAGE, ack + payload, flags=flags)
            await self.assert_upload_rejected()

    async def test_upload_ack_with_complete_discards_body(self):
        await self.check_early_reply_with_ack(COMPLETE)

    async def test_upload_ack_with_error_discards_body(self):
        await self.check_early_reply_with_ack({'Error': 'Rejected'})

    async def test_upload_ack_with_fin_discards_body(self):
        await self.check_early_reply_with_ack(None)

    async def test_upload_ack_immediately_followed_by_complete_discards_body(self):
        await self.check_early_reply_with_ack(COMPLETE, separate=True)

    async def test_upload_ack_immediately_followed_by_error_discards_body(self):
        await self.check_early_reply_with_ack({'Error': 'Rejected'}, separate=True)

    async def test_upload_ack_immediately_followed_by_fin_discards_body(self):
        await self.check_early_reply_with_ack(None, separate=True)

    async def early_upload_reply(self, payload, *, delayed=False, eof=False):
        async with asyncio.timeout(5):
            await self.block_write(upload=True)
            if delayed:
                self.peer.reply(IMAGE, payload)
                await asyncio.sleep(0.05)
                self.assertEqual(len(self.received), self.offset)
                self.peer.paused.remove(IMAGE)
                self.peer.reply(IMAGE)
            else:
                self.peer.paused.remove(IMAGE)
                self.peer.reply(IMAGE, payload, flags=0x11 if eof else 0x10)
            await self.assert_upload_rejected()

    async def test_upload_complete_reopening_window_discards_body(self):
        await self.early_upload_reply(frame(COMPLETE))

    async def test_upload_error_reopening_window_discards_body(self):
        await self.early_upload_reply(frame({'Error': 'Rejected'}))

    async def test_upload_complete_before_delayed_reopen_discards_body(self):
        await self.early_upload_reply(frame(COMPLETE), delayed=True)

    async def test_upload_error_before_delayed_reopen_discards_body(self):
        await self.early_upload_reply(frame({'Error': 'Rejected'}), delayed=True)

    async def test_eof_reopening_window_discards_unconfirmed_body(self):
        await self.early_upload_reply(b'', eof=True)

    async def test_truncated_reply_and_eof_during_upload_discard_body(self):
        await self.early_upload_reply(frame(COMPLETE)[:-1], eof=True)

    async def complete_upload(self):
        await self.exchange(DATA, COMPLETE)
        await self.lookup()
        await self.exchange(self.command, COMPLETE)
        await self.mount
        self.assertEqual(len(self.received), self.offset)
        self.assertTrue(self.peer.streams[IMAGE].fin)

    async def test_upload_ack_alone_on_open_window_delivers_full_image(self):
        async with asyncio.timeout(5):
            request = await self.prepare_upload()
            await self.exchange(request, UPLOAD_ACK)
            await self.complete_upload()

    async def test_blocked_upload_resumes_when_window_reopens_without_reply(self):
        async with asyncio.timeout(5):
            await self.block_write(upload=True)
            self.peer.paused.remove(IMAGE)
            self.peer.reply(IMAGE)
            await self.complete_upload()

    async def test_window_reopens_before_delivery_and_correct_receipt(self):
        async with asyncio.timeout(5):
            await self.block_write()
            self.peer.paused.remove(IMAGE)
            self.peer.reply(IMAGE)
            await self.exchange(self.command, COMPLETE)
            await self.mount
            self.assertEqual(len(self.received), self.offset)
            self.assertTrue(self.peer.streams[IMAGE].fin)
