# SPDX-License-Identifier: MIT
"""Read existing Safari and WKWebView documents over the paired USB Web Inspector relay."""

import asyncio
import json
import plistlib
import uuid
from contextlib import AsyncExitStack

from usb_services import LENGTH, dictionary, paired_service

MAX_PAGES = 128
MAX_DOM_CHARS = 32_768
CHUNK_CHARS = 1024
MAX_FRAME_BYTES = 4 * 1024 * 1024
MAX_REQUEST_BYTES = 16 * 1024 * 1024
REQUEST_SECONDS = 32
HANDSHAKE_SECONDS = 20
LISTING_SECONDS = 1
DISABLED = 'com.apple.webinspectord.disabled'


def _text(value):
    return value if isinstance(value, str) else ''


def _pages(args):
    pages = {}
    for entry in args['WIRListingKey'].values():
        if entry.get('WIRTypeKey') not in ('WIRTypeWeb', 'WIRTypeWebPage', 'WIRTypePage'):
            continue
        number = entry.get('WIRPageIdentifierKey')
        if type(number) is int and number > 0:
            pages[number] = entry
    return pages


def _available(page, connection=None):
    if page is None:
        raise ValueError('web-stale')
    owner = page.get('WIRConnectionIdentifierKey')
    if page.get('WIRHasLocalDebuggerKey') or (owner and owner != connection):
        raise ValueError('web-busy')


def _targets(apps, listings):
    for app, info in apps.items():
        name = _text(info.get('WIRApplicationNameKey')) or _text(info.get('WIRApplicationBundleIdentifierKey'))
        for number, page in listings.get(app, {}).items():
            yield app, name, number, page


class _Relay:
    def __init__(self):
        self.connection = str(uuid.uuid4()).upper()
        self.remaining = MAX_REQUEST_BYTES

    async def _read(self, reader, deadline=None, *, finish_frame=False):
        if deadline is not None and asyncio.get_running_loop().time() >= deadline:
            return None
        timer = asyncio.timeout_at(deadline)
        try:
            async with timer:
                header = await reader.readexactly(LENGTH.size)
                if finish_frame:
                    timer.reschedule(None)
                size, = LENGTH.unpack(header)
                self.remaining -= LENGTH.size + size
                if size > MAX_FRAME_BYTES or self.remaining < 0:
                    raise ValueError('result-limit')
                if not size:
                    raise ValueError('protocol')
                try:
                    body = await reader.readexactly(size)
                except (asyncio.IncompleteReadError, ConnectionResetError, ConnectionAbortedError) as error:
                    raise ConnectionError('device-disconnected') from error
        except TimeoutError:
            if timer.expired():
                return None
            raise
        return dictionary(body)

    async def send(self, selector, **args):
        args['WIRConnectionIdentifierKey'] = self.connection
        body = plistlib.dumps({'__selector': selector, '__argument': args}, fmt=plistlib.FMT_BINARY)
        self.service.writer.write(LENGTH.pack(len(body)) + body)
        await self.service.writer.drain()

    async def _observe_disabled(self, proxy):
        while True:
            event = await self._read(proxy.reader)
            if event.get('Command') == 'RelayNotification' and event.get('Name') == DISABLED:
                raise ValueError('web-unavailable')

    async def _handshake(self, udid, socket):
        loop = asyncio.get_running_loop()
        deadline = loop.time() + HANDSHAKE_SECONDS
        retried_connection = False
        while True:
            try:
                self.service = await socket.enter_async_context(paired_service(udid, 'com.apple.webinspector'))
                await self.send('_rpc_reportIdentifier:')
                return await self._read(self.service.reader)
            except (ConnectionAbortedError, ConnectionResetError):
                if retried_connection or loop.time() >= deadline:
                    raise
                retried_connection = True
                await socket.aclose()
            except asyncio.IncompleteReadError as error:
                # A closed relay before even the first header may be a transient
                # refusal. Reopening also checks that the same USB device is present.
                if error.partial:
                    raise
                await socket.aclose()
                if loop.time() >= deadline:
                    raise ValueError('web-unavailable') from error
                await asyncio.sleep(1)

    async def connect(self, udid, socket):
        # Remote automation and permission to inspect are separate settings.
        async with paired_service(udid, 'com.apple.mobile.notification_proxy') as proxy:
            await proxy.send({'Command': 'ObserveNotification', 'Name': DISABLED})
            disabled = asyncio.create_task(self._observe_disabled(proxy))
            first = asyncio.create_task(self._handshake(udid, socket))
            try:
                done, _ = await asyncio.wait((disabled, first), return_when=asyncio.FIRST_COMPLETED)
                if disabled in done:
                    disabled.result()
                return first.result()
            finally:
                disabled.cancel()
                first.cancel()
                await asyncio.gather(disabled, first, return_exceptions=True)

    async def discover(self, first, *, for_dom):
        apps = {}
        listings = {}
        await self.send('_rpc_getConnectedApplications:')
        deadline = asyncio.get_running_loop().time() + LISTING_SECONDS
        message = first
        while message is not None:
            selector, args = message['__selector'], message['__argument']
            app = args.get('WIRApplicationIdentifierKey')
            if selector == '_rpc_reportConnectedApplicationList:':
                current = args['WIRApplicationDictionaryKey']
                for removed in apps.keys() - current.keys():
                    listings.pop(removed, None)
                apps = current
                for identifier in apps:
                    await self.send('_rpc_forwardGetListing:', WIRApplicationIdentifierKey=identifier)
            elif selector in ('_rpc_applicationConnected:', '_rpc_applicationUpdated:') and app:
                apps[app] = args
                await self.send('_rpc_forwardGetListing:', WIRApplicationIdentifierKey=app)
            elif selector == '_rpc_applicationDisconnected:':
                apps.pop(app, None)
                listings.pop(app, None)
            elif selector == '_rpc_applicationSentListing:' and app in apps:
                listings[app] = _pages(args)
            message = await self._read(self.service.reader, deadline, finish_frame=for_dom)
        return _targets(apps, listings)

    async def _message(self, route):
        app = route['WIRApplicationIdentifierKey']
        number = route['WIRPageIdentifierKey']
        while True:
            message = await self._read(self.service.reader)
            selector, args = message['__selector'], message['__argument']
            if selector == '_rpc_reportConnectedApplicationList:' and app not in args['WIRApplicationDictionaryKey']:
                raise ValueError('web-stale')
            if args.get('WIRApplicationIdentifierKey') != app:
                continue
            if selector == '_rpc_applicationDisconnected:':
                raise ValueError('web-stale')
            if selector == '_rpc_applicationSentListing:':
                _available(_pages(args).get(number), self.connection)
            if (selector == '_rpc_applicationSentData:' and args.get('WIRDestinationKey') == route['WIRSenderKey']
                    and args.get('WIRPageIdentifierKey', number) == number
                    and args.get('WIRConnectionIdentifierKey', self.connection) == self.connection):
                return json.loads(args['WIRMessageDataKey'])

    async def _command(self, route, target, seq, method, **params):
        command = json.dumps({'id': seq, 'method': method, 'params': params})
        packet = {'id': seq, 'method': 'Target.sendMessageToTarget',
                  'params': {'targetId': target, 'message': command}}
        await self.send('_rpc_forwardSocketData:', **route, WIRSocketDataKey=json.dumps(packet).encode())
        while True:
            event = await self._message(route)
            if event.get('id') == seq and 'error' in event:
                raise ValueError('web-stale')
            kind, data = event.get('method'), event.get('params', {})
            if kind == 'Target.didCommitProvisionalTarget' and data.get('oldTargetId') == target:
                raise ValueError('web-stale')
            if data.get('targetId') != target:
                continue
            if kind == 'Target.targetDestroyed':
                raise ValueError('web-stale')
            if kind != 'Target.dispatchMessageFromTarget':
                continue
            reply = json.loads(data['message'])
            if reply.get('method') == 'DOM.documentUpdated':
                raise ValueError('web-stale')
            if type(reply.get('id')) is int and reply['id'] == seq:
                if 'error' in reply or not isinstance(reply.get('result'), dict):
                    raise ValueError('web-stale')
                return reply['result']

    async def markup(self, app, number):
        route = {'WIRApplicationIdentifierKey': app, 'WIRPageIdentifierKey': number,
                 'WIRSenderKey': str(uuid.uuid4()).upper()}
        await self.send('_rpc_forwardSocketSetup:', **route, WIRAutomaticallyPause=False,
                        WIRMessageDataTypeChunkSupportedKey=False)
        while True:
            event = await self._message(route)
            if event.get('method') == 'Target.targetCreated':
                info = event['params']['targetInfo']
                target = _text(info.get('targetId'))
                if target and info.get('type') == 'page' and not info.get('isProvisional'):
                    break
        document = await self._command(route, target, 1, 'DOM.getDocument')
        root = document.get('root')
        node = root.get('nodeId') if isinstance(root, dict) else None
        if type(node) is not int or node <= 0:
            raise ValueError('web-stale')
        result = await self._command(route, target, 2, 'DOM.getOuterHTML', nodeId=node)
        if not isinstance(result.get('outerHTML'), str):
            raise ValueError('web-stale')
        return result['outerHTML']


async def inspect_web(udid: str, request, emit_row):
    relay = _Relay()
    try:
        async with asyncio.timeout(REQUEST_SECONDS), AsyncExitStack() as socket:
            first = await relay.connect(udid, socket)
            targets = await relay.discover(first, for_dom=request['op'] == 'webDom')
            for listed, (app, name, number, page) in enumerate(targets, 1):
                target = f'{app}:{number}'
                if request['op'] == 'webPages':
                    emit_row({'targetId': target, 'app': name[:240], 'title': _text(page.get('WIRTitleKey'))[:240],
                              'url': _text(page.get('WIRURLKey'))[:1600]})
                    if listed == MAX_PAGES:
                        return
                elif request['op'] == 'webDom' and target == request['targetId']:
                    _available(page)
                    markup = await relay.markup(app, number)
                    snippet = markup[:MAX_DOM_CHARS]
                    for offset in range(0, max(1, len(snippet)), CHUNK_CHARS):
                        emit_row({'html': snippet[offset:offset + CHUNK_CHARS], 'truncated': len(markup) > len(snippet)})
                    return
            if request['op'] == 'webDom':
                raise ValueError('web-stale')
    except asyncio.IncompleteReadError as error:
        raise ConnectionError('device-disconnected') from error
    except TimeoutError as error:
        raise ValueError('web-timeout') from error
