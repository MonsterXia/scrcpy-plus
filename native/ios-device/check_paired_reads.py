"""Opt-in hardware check for the frozen helper. Only emit aggregate results."""
import argparse
import asyncio
import json
import subprocess
from pathlib import Path

from usb_services import mux_exchange, mux_socket


async def attached():
    async with mux_socket() as stream:
        reply = await mux_exchange(stream, {'MessageType': 'ListDevices'})
    return [entry['Properties']['SerialNumber'] for entry in reply['DeviceList']
            if entry['Properties']['ConnectionType'] == 'USB']


def check(helper, serial):
    def request(op, **fields):
        args = [helper] if op == 'inspect' else [helper, '--workspace']
        response = subprocess.run(args, input=json.dumps({'op': op, 'udid': serial, **fields}),
                                  text=True, encoding='utf-8', capture_output=True, timeout=135)
        # Responses can include real app and document names. Never print raw stdio.
        if response.returncode:
            raise RuntimeError(f'{op} failed (helper exit {response.returncode})')
        events = [json.loads(line) for line in response.stdout.splitlines()]
        if op == 'inspect':
            return events[-1]['result']
        if events[-1] != {'done': True}:
            raise RuntimeError(f'{op} did not complete')
        return [event['row'] for event in events[:-1]]

    apps = request('apps')
    if not apps:
        raise RuntimeError('Empty app inventory')
    media = request('files', path='/')
    shared = next((app for app in apps if app['fileSharing']), None)
    if not shared:
        raise RuntimeError('Shared Documents check needs a file-sharing app')
    documents = request('files', path='/', bundleId=shared['bundleId'])
    runners = [app['bundleId'] for app in apps
               if app['bundleId'].startswith('io.scrcpyplus.unsigned.WebDriverAgentRunner.xctrunner.')]
    if len(runners) != 1:
        raise RuntimeError('Runner identity check needs one installed Scrcpy Plus Runner')
    status = request('inspect', bundleId=runners[0])
    for key in ('installed', 'developerMode', 'ready', 'expiresAt'):
        if not status.get(key):
            raise RuntimeError(f'Runner check failed ({key})')
    if status.get('runnerBundleId') != runners[0]:
        raise RuntimeError('Unexpected Runner identity')
    print(f'Apps {len(apps)}, media {len(media)}, shared documents {len(documents)}, '
          f'Runner ready, busy={status["busy"]}, expiry present', flush=True)


async def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('helper', type=Path)
    parser.add_argument('--replug', action='store_true', help='wait for a physical USB replug and repeat')
    args = parser.parse_args()
    helper = args.helper.resolve(strict=True)
    devices = await attached()
    if len(devices) != 1:
        raise RuntimeError('Connect exactly one trusted USB iPhone')
    serial = devices[0]
    check(helper, serial)
    if args.replug:
        print('Unplug the phone. Reconnect when prompted.', flush=True)
        async with asyncio.timeout(180):
            while serial in await attached():
                await asyncio.sleep(0.4)
            print('USB disconnected. Reconnect the same phone.', flush=True)
            while serial not in await attached():
                await asyncio.sleep(0.4)
        check(helper, serial)


if __name__ == '__main__':
    asyncio.run(main())
