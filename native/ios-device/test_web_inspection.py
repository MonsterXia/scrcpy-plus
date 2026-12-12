# SPDX-License-Identifier: MIT
"""Synthetic USB service streams. No device, web server or third-party Python packages."""

import asyncio
import json
import plistlib
import unittest
from contextlib import asynccontextmanager
from unittest.mock import patch

import web_inspection as web
from usb_services import DeviceServiceError, PlistService


def frame(value):
    payload = plistlib.dumps(value, fmt=plistlib.FMT_BINARY, sort_keys=False)
    return len(payload).to_bytes(4, 'big') + payload


def rpc(name, **args):
    return frame({'__selector': '_rpc_' + name + ':', '__argument': args})


def apps(*identifiers):
    return rpc('reportConnectedApplicationList', WIRApplicationDictionaryKey={
        app: {'WIRApplicationIdentifierKey': app, 'WIRApplicationNameKey': 'App ' + app,
              'WIRApplicationBundleIdentifierKey': 'test.app'} for app in identifiers})


def page(number=1, kind='WIRTypeWebPage', **fields):
    return {'WIRPageIdentifierKey': number, 'WIRTypeKey': kind, 'WIRTitleKey': 'Page',
            'WIRURLKey': 'https://example.test/', **fields}


def listing(app, *pages):
    return rpc('applicationSentListing', WIRApplicationIdentifierKey=app,
               WIRListingKey={str(p['WIRPageIdentifierKey']): p for p in pages})


def created(target='page-9', kind='page', **options):
    return {'method': 'Target.targetCreated',
            'params': {'targetInfo': {'type': kind, 'targetId': target, **options}}}


def dispatch(reply, target='page-9'):
    return {'method': 'Target.dispatchMessageFromTarget',
            'params': {'targetId': target, 'message': json.dumps(reply)}}


class Wire:
    def __init__(self):
        self.reader = asyncio.StreamReader()
        self.sent = []
        self.on_write = lambda message: None
        self.written = asyncio.Event()

    def write(self, data):
        if int.from_bytes(data[:4], 'big') != len(data) - 4:
            raise AssertionError('wrong outgoing plist length')
        message = plistlib.loads(data[4:])
        self.sent.append(message)
        self.written.set()
        self.on_write(message)

    async def drain(self):
        pass


class InspectionTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.relay = Wire()
        self.notifications = Wire()
        self.relay.on_write = self.respond
        self.opened = []
        self.closed = []
        self.rows = []
        self.commands = []
        self.html = '<html>✓</html>'
        self.setup_reply = lambda: self.data(created())
        self.command_reply = self.success
        self.enterContext(patch.object(web, 'paired_service', self.paired))
        self.enterContext(patch.object(web, 'LISTING_SECONDS', 0.03))

    @asynccontextmanager
    async def paired(self, udid, name):
        self.assertEqual(udid, 'aabbccdd')
        wire = {'com.apple.mobile.notification_proxy': self.notifications, 'com.apple.webinspector': self.relay}[name]
        self.opened.append(name)
        try:
            yield PlistService((wire.reader, wire))
        finally:
            self.closed.append(name)

    async def read(self, target=None):
        request = {'op': 'webPages'} if target is None else {'op': 'webDom', 'targetId': target}
        try:
            await asyncio.wait_for(web.inspect_web('aabbccdd', request, self.rows.append), timeout=2)
        finally:
            self.assertCountEqual(self.opened, self.closed)

    def feed(self, *messages):
        self.relay.reader.feed_data(b''.join(messages))

    def data(self, event, **override):
        fields = {'WIRApplicationIdentifierKey': self.route['WIRApplicationIdentifierKey'],
                  'WIRDestinationKey': self.route['WIRSenderKey'],
                  'WIRMessageDataKey': json.dumps(event).encode()}
        self.feed(rpc('applicationSentData', **{**fields, **override}))

    def respond(self, frame):
        method, args = frame['__selector'], frame['__argument']
        if method == '_rpc_forwardSocketSetup:':
            self.route = args
            self.setup_reply()
        elif method == '_rpc_forwardSocketData:':
            for key in ('WIRApplicationIdentifierKey', 'WIRPageIdentifierKey', 'WIRSenderKey', 'WIRConnectionIdentifierKey'):
                self.assertEqual(args[key], self.route[key])
            outer = json.loads(args['WIRSocketDataKey'])
            self.assertEqual(outer['method'], 'Target.sendMessageToTarget')
            self.assertEqual(outer['params']['targetId'], 'page-9')
            command = json.loads(outer['params']['message'])
            self.commands.append(command)
            self.command_reply(command)

    def success(self, command):
        result = {'root': {'nodeId': 7}} if command['method'] == 'DOM.getDocument' else {'outerHTML': self.html}
        self.data(dispatch({'id': command['id'], 'result': result}))

    async def test_lists_web_pages_only_with_per_app_ids_and_no_attachment(self):
        self.feed(rpc('reportCurrentState', WIRAutomationAvailabilityKey='WIRAutomationAvailabilityNotAvailable'),
                  apps('PID:101', 'PID:102'), listing('PID:102', page(1, 'WIRTypeWeb')),
                  listing('PID:101', page(), page(2, 'WIRTypePage', WIRConnectionIdentifierKey='other'),
                          page(3, 'WIRTypeServiceWorker'), page(4, 'WIRTypeJavaScript'), page(5, 'WIRTypeAutomation')))
        await self.read()
        self.assertEqual(self.notifications.sent, [{'Command': 'ObserveNotification',
                                                    'Name': 'com.apple.webinspectord.disabled'}])
        self.assertEqual([r['targetId'] for r in self.rows], ['PID:101:1', 'PID:101:2', 'PID:102:1'])
        self.assertEqual(self.rows[0], {'targetId': 'PID:101:1', 'app': 'App PID:101', 'title': 'Page',
                                        'url': 'https://example.test/'})
        self.assertEqual([m['__selector'] for m in self.relay.sent], [
            '_rpc_reportIdentifier:', '_rpc_getConnectedApplications:',
            '_rpc_forwardGetListing:', '_rpc_forwardGetListing:'])
        self.assertEqual([m['__argument']['WIRApplicationIdentifierKey'] for m in self.relay.sent[2:]],
                         ['PID:101', 'PID:102'])
        self.assertEqual(len({m['__argument']['WIRConnectionIdentifierKey'] for m in self.relay.sent}), 1)

    async def test_latest_listing_removes_closed_pages_and_caps_output(self):
        self.feed(apps('PID:1'), listing('PID:1', page()),
                  rpc('applicationConnected', WIRApplicationIdentifierKey='PID:2',
                      WIRApplicationBundleIdentifierKey='X' * 360),
                  listing('PID:2', page(150)), rpc('applicationDisconnected', WIRApplicationIdentifierKey='PID:1'),
                  listing('PID:2', *(page(i, WIRTitleKey='Y' * 370, WIRURLKey='Z' * 1700) for i in range(1, 131))))
        await self.read()
        self.assertEqual(len(self.rows), 128)
        self.assertEqual(self.rows[-1], {'app': 'X' * 240, 'title': 'Y' * 240, 'url': 'Z' * 1600,
                                         'targetId': 'PID:2:128'})

    async def test_reads_only_selected_page_and_bounds_unicode_markup(self):
        self.feed(apps('PID:101', 'PID:102'), listing('PID:101', page()), listing('PID:102', page()))
        self.html = '<html>' + '🌏' * 33000 + '</html>'
        await self.read('PID:102:1')
        self.assertEqual(self.route['WIRApplicationIdentifierKey'], 'PID:102')
        self.assertEqual(self.route['WIRPageIdentifierKey'], 1)
        self.assertFalse(self.route['WIRAutomaticallyPause'])
        self.assertFalse(self.route['WIRMessageDataTypeChunkSupportedKey'])
        self.assertEqual(self.commands, [{'id': 1, 'method': 'DOM.getDocument', 'params': {}},
                                         {'id': 2, 'method': 'DOM.getOuterHTML', 'params': {'nodeId': 7}}])
        self.assertEqual(''.join(r['html'] for r in self.rows), self.html[:32768])
        self.assertTrue(all(r['truncated'] and len(r['html']) == 1024 for r in self.rows))

    async def test_ignores_other_senders_targets_acks_and_stale_command_replies(self):
        def setup():
            self.feed(listing('PID:1', page(WIRConnectionIdentifierKey=self.route['WIRConnectionIdentifierKey'])))
            self.data(created('wrong'), WIRDestinationKey='foreign')
            self.data(created('wrong'), WIRApplicationIdentifierKey='PID:2')
            self.data(created('wrong'), WIRPageIdentifierKey=2)
            self.data(created('worker', 'worker'))
            self.data(created('provisional', isProvisional=True))
            self.data(created())

        def reply(command):
            self.data({'id': command['id'], 'result': {}})
            self.data(dispatch({'id': command['id'], 'error': {}}, 'page-2'))
            self.data(dispatch({'id': command['id'] - 1, 'error': {}}))
            self.data(dispatch({'method': 'Page.loadEventFired'}))
            self.success(command)

        self.setup_reply = setup
        self.command_reply = reply
        self.feed(apps('PID:1'), listing('PID:1', page()))
        self.html = ''
        await self.read('PID:1:1')
        self.assertEqual(self.rows, [{'html': '', 'truncated': False}])

    async def test_stale_and_occupied_pages_never_attach(self):
        for target, error in [('1', 'web-stale'), ('PID:2:1', 'web-stale'), ('PID:1:1', 'web-busy'),
                              ('PID:1:2', 'web-busy'), ('PID:1:3', 'web-stale')]:
            self.feed(apps('PID:1'), listing('PID:1', page(WIRConnectionIdentifierKey='other'),
                                            page(2, WIRHasLocalDebuggerKey=True), page(3, 'WIRTypeServiceWorker')))
            with self.subTest(target=target), self.assertRaisesRegex(ValueError, error):
                await self.read(target)
        self.assertNotIn('_rpc_forwardSocketSetup:', [m['__selector'] for m in self.relay.sent])
        self.assertFalse(self.rows)

    async def test_page_change_during_setup_aborts_without_command(self):
        for update, error in [(listing('PID:1'), 'web-stale'),
                              (listing('PID:1', page(WIRConnectionIdentifierKey='other')), 'web-busy'),
                              (rpc('applicationDisconnected', WIRApplicationIdentifierKey='PID:1'), 'web-stale')]:
            self.feed(apps('PID:1'), listing('PID:1', page()))
            self.setup_reply = lambda: self.feed(update)
            with self.subTest(error=error), self.assertRaisesRegex(ValueError, error):
                await self.read('PID:1:1')
        self.assertFalse(self.commands)

    async def test_listing_deadline_preserves_partial_header_for_next_read(self):
        update = listing('PID:1', page(WIRConnectionIdentifierKey='other'))
        self.feed(apps('PID:1'), listing('PID:1', page()), update[:2])
        self.setup_reply = lambda: self.feed(update[2:])
        with self.assertRaisesRegex(ValueError, 'web-busy'):
            await self.read('PID:1:1')
        self.assertFalse(self.commands)

    async def test_listing_deadline_does_not_discard_incomplete_body(self):
        update = listing('PID:1', page(WIRConnectionIdentifierKey='other'))
        self.feed(apps('PID:1'), listing('PID:1', page()), update[:10])
        asyncio.get_running_loop().call_later(0.06, self.feed, update[10:])
        with self.assertRaisesRegex(ValueError, 'web-busy'):
            await self.read('PID:1:1')
        self.assertNotIn('_rpc_forwardSocketSetup:', [m['__selector'] for m in self.relay.sent])

    async def test_list_only_returns_completed_snapshot_when_next_body_stalls(self):
        update = listing('PID:1', page(number=2))
        self.feed(apps('PID:1'), listing('PID:1', page()), update[:12])
        with patch.object(web, 'REQUEST_SECONDS', 0.5):
            await self.read()
        self.assertEqual([row['targetId'] for row in self.rows], ['PID:1:1'])
        self.assertFalse(self.commands)

    async def test_invalid_root_command_failure_or_target_swap_is_stale(self):
        for event in [dispatch({'id': 1, 'result': {'root': {'nodeId': True}}}),
                      dispatch({'id': 1, 'error': {'code': -1}}), {'id': 1, 'error': {}},
                      {'method': 'Target.targetDestroyed', 'params': {'targetId': 'page-9'}},
                      {'method': 'Target.didCommitProvisionalTarget', 'params': {'oldTargetId': 'page-9'}}]:
            self.feed(apps('PID:1'), listing('PID:1', page()))
            self.command_reply = lambda command: self.data(event)
            with self.subTest(event=event), self.assertRaisesRegex(ValueError, 'web-stale'):
                await self.read('PID:1:1')
        self.assertTrue(all(c['method'] == 'DOM.getDocument' for c in self.commands))
        self.assertFalse(self.rows)

    async def test_missing_markup_or_invalidated_document_never_emits_html(self):
        for reply in [{'id': 2, 'result': {'outerHTML': []}}, {'method': 'DOM.documentUpdated'}]:
            def respond(command):
                if command['method'] == 'DOM.getDocument':
                    self.success(command)
                else:
                    self.data(dispatch(reply))

            self.feed(apps('PID:1'), listing('PID:1', page()))
            self.command_reply = respond
            with self.subTest(reply=reply), self.assertRaisesRegex(ValueError, 'web-stale'):
                await self.read('PID:1:1')
        self.assertFalse(self.rows)

    async def test_disabled_notification_wins_while_waiting_for_handshake(self):
        self.notifications.reader.feed_data(frame({'Command': 'RelayNotification', 'Name': 'unrelated'}) +
                                            frame({'Command': 'RelayNotification',
                                                   'Name': 'com.apple.webinspectord.disabled'}))
        with self.assertRaisesRegex(ValueError, 'web-unavailable'):
            await self.read()
        self.assertFalse(self.rows)

    async def test_repeated_pre_handshake_refusal_is_unavailable(self):
        self.relay.reader.feed_eof()
        with patch.object(web, 'HANDSHAKE_SECONDS', 0), self.assertRaisesRegex(ValueError, 'web-unavailable'):
            await self.read()

    async def test_fresh_service_after_transient_handshake_refusal(self):
        first = self.relay

        def refuse_once(message):
            first.reader.feed_eof()
            self.relay = Wire()
            self.feed(apps('PID:1'), listing('PID:1', page()))

        first.on_write = refuse_once
        await self.read()
        self.assertEqual(self.opened.count('com.apple.webinspector'), 2)
        self.assertEqual(self.rows[0]['targetId'], 'PID:1:1')

    async def test_fresh_service_after_initial_connection_reset(self):
        first = self.relay

        def reset_once(message):
            first.reader.set_exception(ConnectionResetError())
            self.relay = Wire()
            self.feed(apps('PID:1'), listing('PID:1', page()))

        first.on_write = reset_once
        await self.read()
        self.assertEqual(self.opened.count('com.apple.webinspector'), 2)
        self.assertEqual(self.rows[0]['targetId'], 'PID:1:1')

    async def test_locked_or_untrusted_usb_error_is_preserved(self):
        for reason in ('device-locked', 'trust-computer', 'disconnected'):
            with patch.object(web, 'paired_service', side_effect=DeviceServiceError(reason)), \
                    self.assertRaisesRegex(DeviceServiceError, reason):
                await self.read()

    async def test_tls_abort_reopens_only_the_initial_inspector_service_once(self):
        attempts = []

        @asynccontextmanager
        async def connect(udid, name):
            if name == 'com.apple.webinspector':
                attempts.append(udid)
                if len(attempts) != 2:
                    raise ConnectionAbortedError()
            async with self.paired(udid, name) as service:
                yield service

        with patch.object(web, 'paired_service', connect):
            self.feed(apps('PID:1'), listing('PID:1', page()))
            await self.read()
            self.assertEqual(self.rows[0]['targetId'], 'PID:1:1')
            with self.assertRaises(ConnectionAbortedError):
                await self.read()
        self.assertEqual(attempts, ['aabbccdd'] * 4)

    async def test_oversized_header_fails_before_payload_during_markup(self):
        def reply(command):
            if command['method'] == 'DOM.getDocument':
                self.success(command)
            else:
                self.feed((web.MAX_FRAME_BYTES + 1).to_bytes(4, 'big'))

        self.command_reply = reply
        self.feed(apps('PID:1'), listing('PID:1', page()))
        with self.assertRaisesRegex(ValueError, 'result-limit'):
            await self.read('PID:1:1')
        self.assertFalse(self.rows)

    async def test_budget_includes_headers_and_listing_before_attachment(self):
        first = apps('PID:1')
        second = listing('PID:1', page())
        self.feed(first, second[:4])
        with patch.object(web, 'MAX_REQUEST_BYTES', len(first) + len(second) - 1), \
                self.assertRaisesRegex(ValueError, 'result-limit'):
            await self.read()
        self.assertFalse(self.rows)

    async def test_partial_eof_during_discovery_is_not_an_empty_listing(self):
        self.feed(apps('PID:1'), listing('PID:1', page())[:-1])
        self.relay.reader.feed_eof()
        with self.assertRaises(ConnectionError):
            await self.read()
        self.assertFalse(self.rows)

    async def test_disconnect_during_dom_does_not_reconnect(self):
        self.feed(apps('PID:1'), listing('PID:1', page()))
        self.command_reply = lambda command: self.relay.reader.feed_eof()
        with self.assertRaises(ConnectionError):
            await self.read('PID:1:1')
        self.assertEqual(self.opened.count('com.apple.webinspector'), 1)
        self.assertFalse(self.rows)

    async def test_timeout_waiting_for_handshake_cleans_up_both_services(self):
        with patch.object(web, 'REQUEST_SECONDS', 0.03), self.assertRaisesRegex(ValueError, 'web-timeout'):
            await self.read()
        self.assertEqual(len(self.closed), 2)

    async def test_cancel_during_handshake_or_dom_read_closes_every_service(self):
        for stage in ('handshake', 'dom'):
            started = asyncio.Event()
            if stage == 'dom':
                self.feed(apps('PID:1'), listing('PID:1', page()))
                self.command_reply = lambda command: started.set()
            else:
                started = self.relay.written
            before = asyncio.all_tasks()
            task = asyncio.create_task(self.read('PID:1:1'))
            await asyncio.wait_for(started.wait(), timeout=1)
            task.cancel()
            with self.assertRaises(asyncio.CancelledError):
                await task
            self.assertFalse(asyncio.all_tasks() - before)
            self.assertFalse(self.rows)
