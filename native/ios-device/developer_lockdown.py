"""Paired USB services for Instruments, CoreDeviceProxy and process app lookup."""
import asyncio
import plistlib
import re
from contextlib import AsyncExitStack, asynccontextmanager, contextmanager
from xml.parsers.expat import ExpatError

from usb_services import DeveloperServiceUnavailable, DeviceServiceError, lockdown_reply, paired_device


@contextmanager
def _connection_errors():
    # Scope translation to connection setup. The caller owns errors from its protocol.
    try:
        yield
    except (EOFError, FileNotFoundError) as error:
        raise ConnectionError('USB connection ended') from error
    except DeveloperServiceUnavailable:
        raise
    except (plistlib.InvalidFileException, ExpatError, ValueError, KeyError) as error:
        raise DeviceServiceError('device-error') from error


class _Service:
    def __init__(self, stream, cleanup):
        self.reader = stream.reader
        self.writer = stream.writer
        self._cleanup = cleanup

    async def sendall(self, payload):
        if self.writer.is_closing():
            raise ConnectionError('USB service closed')
        self.writer.write(payload)
        await self.writer.drain()

    async def close(self):
        await self._cleanup.aclose()

    async def __aenter__(self):
        return self

    async def __aexit__(self, *unused):
        await self.close()


class _DeveloperDevice:
    def __init__(self, udid, version, session, resources):
        self.udid = udid
        self.product_version = version
        self._session = session
        self._resources = resources
        self._opening = asyncio.Lock()
        self._closed = False

    async def start_lockdown_service(self, name):
        # StartService shares the lockdown request stream. The returned data
        # streams are independent and must outlive this critical section.
        async with self._opening:
            if self._closed:
                raise ConnectionError('USB session closed')
            cleanup = AsyncExitStack()
            try:
                with _connection_errors():
                    stream = await cleanup.enter_async_context(self._session.service(name, developer=True))
            except BaseException:
                # A cancelled request can leave an unread reply on the session.
                self._closed = True
                raise
            if self._closed:
                await cleanup.aclose()
                raise ConnectionError('USB session closed')
            self._resources.push_async_callback(cleanup.aclose)
            return _Service(stream, cleanup)

    start_lockdown_developer_service = start_lockdown_service


@asynccontextmanager
async def developer_device(udid):
    """Reuse an exact USB selection and its verified pairing for this operation."""
    async with AsyncExitStack() as resources:
        with _connection_errors():
            session = await resources.enter_async_context(paired_device(udid))
            reply = lockdown_reply(await session.lockdown.request({
                'Label': 'scrcpy-plus', 'Request': 'GetValue', 'Key': 'ProductVersion'}))
        version = reply.get('Value')
        if (reply.get('Request') != 'GetValue' or reply.get('Result', 'Success') != 'Success'
                or 'Error' in reply or not isinstance(version, str)
                or not re.fullmatch(r'[1-9][0-9]?(?:\.(?:0|[1-9][0-9]{0,2})){0,2}', version)):
            raise DeviceServiceError('device-error')
        if int(version.split('.')[0]) >= 14:
            device = _DeveloperDevice(udid, version, session, resources)
            try:
                yield device
            finally:
                device._closed = True
            return

    # Only the pre-14 Instruments handshake needs the old TLS stripping
    # backend. Release the probe session before reopening the exact USB target.
    from pymobiledevice3.lockdown import create_using_usbmux
    async with await create_using_usbmux(serial=udid, connection_type='USB', autopair=False) as legacy:
        if legacy.udid != udid or legacy.product_version != version:
            raise ConnectionError('USB device changed')
        yield legacy
