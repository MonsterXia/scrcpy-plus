# SPDX-License-Identifier: MIT
"""Opt-in install/reject/uninstall check for a dedicated signed USB test app."""
import argparse
import asyncio
import hashlib
import json
import os
import plistlib
import re
import shutil
import subprocess
import tempfile
import zipfile
from pathlib import Path

from check_paired_reads import attached
from usb_services import media_files, paired_service


class CheckFailed(Exception):
    pass


def fixture_identity(ipa):
    with zipfile.ZipFile(ipa) as archive:
        paths = archive.namelist()
        apps = [p for p in paths if re.fullmatch(r'Payload/[^/]+\.app/Info\.plist', p)]
        profiles = [p for p in paths if p.endswith('/embedded.mobileprovision')]
        if len(apps) != 1 or profiles != [apps[0].removesuffix('Info.plist') + 'embedded.mobileprovision']:
            raise CheckFailed('Use a single dedicated test app with one embedded profile.')
        bundle = plistlib.loads(archive.read(apps[0])).get('CFBundleIdentifier', '')
        if not re.fullmatch(r'io\.scrcpyplus\.migration\.usbtest\.[a-f0-9]{32}', bundle):
            raise CheckFailed('The IPA must use a fresh migration fixture ID.')
        return bundle, hashlib.sha256(archive.read(profiles[0])).digest()


async def snapshot(serial):
    async with paired_service(serial, 'com.apple.misagent') as service:
        reply = await service.request({'MessageType': 'CopyAll', 'ProfileType': 'Provisioning'})
    profiles = sorted(hashlib.sha256(item).digest() for item in reply['Payload'])
    async with media_files(serial) as afc:
        try:
            staging = set(await afc.listdir('/PublicStaging/pymobiledevice3'))
        except FileNotFoundError:
            staging = set()
    return profiles, staging


def run(helper, ipa, journal):
    devices = asyncio.run(attached())
    if len(devices) != 1:
        raise CheckFailed('Connect exactly one trusted USB iPhone.')
    serial, = devices
    env = dict(os.environ, SCRCPY_PLUS_IOS_STAGING_ROOT=str(journal))

    def request(op, **fields):
        proc = subprocess.run([helper, '--workspace'], capture_output=True, text=True,
                              encoding='utf-8', timeout=135, env=env,
                              input=json.dumps({'op': op, 'udid': serial, **fields}))
        events = [json.loads(line) for line in proc.stdout.splitlines()]
        if not events:
            raise CheckFailed(f'{op} returned no result. Check device state before retrying.')
        if proc.returncode and events[-1] != {'error': 'install-failed'}:
            raise CheckFailed(f'{op} failed. Check device state before retrying.')
        return events

    def inventory():
        events = request('apps')
        if events[-1] != {'done': True}:
            raise CheckFailed('Could not verify app inventory.')
        return {event['row']['bundleId']: event['row']['user'] for event in events[:-1]}

    def completed(op, **fields):
        if request(op, **fields)[-1] != {'done': True}:
            raise CheckFailed(f'{op} did not complete. Inspect state before retrying.')

    journal.mkdir(mode=0o700, parents=True, exist_ok=False)
    with tempfile.TemporaryDirectory(dir=journal.parent) as tmp:
        signed = Path(tmp) / 'fixture.ipa'
        shutil.copyfile(ipa, signed)
        bundle, profile = fixture_identity(signed)
        before = inventory()
        state = asyncio.run(snapshot(serial))
        if bundle in before or profile not in state[0]:
            raise CheckFailed('Use a new fixture ID and a profile already installed on this phone.')
        completed('install', path=str(signed))
        after = inventory()
        if after.get(bundle) is not True:
            raise CheckFailed('Could not confirm the new fixture as a user app.')
        completed('uninstall', bundleId=bundle)
        if after != {**before, bundle: True} or inventory() != before:
            raise CheckFailed('App inventory changed unexpectedly.')
        invalid = Path(tmp) / 'invalid.ipa'
        invalid.write_bytes(b'invalid migration fixture')
        if request('install', path=str(invalid))[-1] != {'error': 'install-failed'}:
            raise CheckFailed('Unexpected response to invalid IPA.')
        completed('cleanupStaging')
        if any(journal.rglob('*.ipa')) or asyncio.run(snapshot(serial)) != state or inventory() != before:
            raise CheckFailed('Check the journal, device staging, profiles and app inventory.')
        print('Install, user-app lookup, uninstall, rejection and cleanup passed. '
              'Original inventories match.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('helper', type=Path)
    parser.add_argument('ipa', type=Path)
    parser.add_argument('new_journal', type=Path, help='New private directory; retain for recovery')
    args = parser.parse_args()
    try:
        run(args.helper.resolve(strict=True), args.ipa.resolve(strict=True), args.new_journal.resolve())
    except CheckFailed as exc:
        raise SystemExit(str(exc)) from None
    except Exception as exc:
        raise SystemExit(f'{type(exc).__name__}. Inspect the fixture state and retain the journal.') from None
