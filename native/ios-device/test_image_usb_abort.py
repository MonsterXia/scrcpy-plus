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
from image_service import ImageServiceError
from rsd_session import RemoteServiceDiscoveryService
from test_image_service import COMPLETE, DATA, EMPTY, IDS, IMAGE_HASH, SERVICE, TRUST, build, ticket
from test_usb_stream import LINK, PEER, MemoryPeer, until, use_native_library
from usb_services import LENGTH
from usb_stream import Network
from xpc_values import XpcUInt64Type, encode_frame


DISCOVERY = LINK['port']
IMAGE = DISCOVERY + 1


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

    async def exchange(self, request, *replies, pause=False):
        expected = request if isinstance(request, bytes) else frame(request)
        end = self.offset + len(expected)
        await until(lambda: len(self.received) >= end or self.mount.done())
        if self.mount.done():
            await self.mount
            self.fail('mount returned before the final command')
        self.assertEqual(len(self.received), end)
        self.assertEqual(self.received[self.offset:end], expected)
        self.offset = end
        if pause:
            # Close the TCP window in the same segment that authorizes the next write.
            self.peer.paused.add(IMAGE)
        self.peer.reply(IMAGE, b''.join(frame(reply) for reply in replies))

    async def lookup(self, *, pause=False):
        await self.exchange({'Command': 'LookupImage', 'ImageType': 'Personalized'}, EMPTY)
        await self.exchange({'Command': 'CopyDevices'}, {'EntryList': []}, pause=pause)

    async def block_write(self, *, upload=False):
        self.mount = asyncio.create_task(ensure_developer_image(self.rsd))
        self.addAsyncCleanup(self.stop_mount)
        await until(lambda: IMAGE in self.peer.streams or self.mount.done())
        if self.mount.done():
            await self.mount
            self.fail('image service was not opened')
        self.received = self.peer.streams[IMAGE].received
        self.offset = 0
        await self.exchange({'Request': 'RSDCheckin', 'Label': 'scrcpy-plus', 'ProtocolVersion': '2'},
                            {'Request': 'RSDCheckin'}, {'Request': 'StartService'})
        for _ in range(2):  # Route preflight, then the mounter rechecks after fetching.
            await self.lookup()
            await self.exchange({'Command': 'QueryDeveloperModeStatus'}, {'DeveloperModeStatus': True})
        fields = {'ImageType': 'Personalized', 'ImageSignature': ticket()}
        await self.exchange({'Command': 'QueryPersonalizationManifest', 'ImageType': 'DeveloperDiskImage',
                             'PersonalizedImageType': 'DeveloperDiskImage', 'ImageSignature': IMAGE_HASH},
                            {'ImageSignature': fields['ImageSignature']})
        await self.lookup()
        await self.exchange({'Command': 'ReceiveBytes', 'ImageSize': len(DATA), **fields},
                            {'Status': 'ReceiveBytesAck'}, pause=upload)
        if not upload:
            await self.exchange(DATA, COMPLETE)
            await self.lookup(pause=True)

        # A nonzero native count alone could still belong to the previous
        # request until the peer's ACK has been processed.
        if upload:
            await until(lambda: self.mount.done() or (
                self.writer.transport.get_write_buffer_size() > 0
                and self.writer.get_extra_info('usb_pending_bytes') > 0))
        else:
            # The entire command left Python's buffer, but none of it reached iOS.
            self.command = frame({'Command': 'MountImage', 'ImageTrustCache': TRUST, **fields})
            await until(lambda: self.mount.done() or self.writer.get_extra_info('usb_pending_bytes') == len(self.command))
            self.assertEqual(self.writer.transport.get_write_buffer_size(), 0)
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
        # Advance the same native link through a sibling TCP exchange.
        _, sibling = await self.net.dial(PEER, IMAGE + 1)
        sibling.close()
        await sibling.wait_closed()
        self.assertEqual(len(self.received) - self.offset, 0, 'image bytes delivered after cancellation')

    async def test_cancel_during_dmg_upload_discards_pending_bytes(self):
        async with asyncio.timeout(5):
            await self.block_write(upload=True)
            await self.cancel_and_reopen()

    async def test_cancel_before_mount_image_delivery_discards_command(self):
        async with asyncio.timeout(5):
            await self.block_write()
            await self.cancel_and_reopen()

    async def check_premature_receipt(self, *, reopen):
        async with asyncio.timeout(5):
            await self.block_write()
            if reopen:
                self.peer.paused.remove(IMAGE)
            self.peer.reply(IMAGE, frame(COMPLETE))
            with self.assertRaises((ConnectionError, ImageServiceError)):
                await self.mount
            self.assertEqual(len(self.received) - self.offset, 0)

    async def test_complete_before_mount_image_delivery_cannot_confirm_mount(self):
        await self.check_premature_receipt(reopen=False)

    async def test_premature_complete_reopening_the_window_discards_command(self):
        await self.check_premature_receipt(reopen=True)

    async def test_window_reopens_before_delivery_and_correct_receipt(self):
        async with asyncio.timeout(5):
            await self.block_write()
            self.peer.paused.remove(IMAGE)
            self.peer.reply(IMAGE)
            await self.exchange(self.command, COMPLETE)
            await self.mount
            self.assertEqual(len(self.received), self.offset)
            self.assertTrue(self.peer.streams[IMAGE].fin)
