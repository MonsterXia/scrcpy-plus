// SPDX-License-Identifier: MIT
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { deviceArchives } from '../resources.mjs'
import { isReviewedHarmonyRelease } from './harmony-redistribution.mjs'

// The evidence refers to specific files. An upgrade must revisit the notices
// even when the new binaries have the same names and version strings.
export async function harmonyNativeNotices(root, platform = process.platform, arch = process.arch) {
  const host = path.join(root, 'vendor/harmony-host')
  const video = path.join(root, 'vendor/native-video')
  const pins = JSON.parse(await readFile(path.join(host, 'notice-inputs.json'), 'utf8'))
  async function checked(directory, name, pin) {
    const bytes = await readFile(path.join(directory, name))
    if (createHash('sha256').update(bytes).digest('hex') !== pin) {
      throw new Error(`Harmony notice input changed: ${name}`)
    }
    return bytes.toString('utf8')
  }

  const members = JSON.parse(await checked(host, 'members.json', pins.members))
  const sdk = JSON.parse(await checked(host, 'sdk.json', pins.sdk))
  const [hdc, agent] = deviceArchives(platform, arch)
  if (sdk.targets[hdc.target]?.sha256 !== hdc.sha256 || sdk.version !== hdc.version) {
    throw new Error('HDC SDK release differs from the resource pins')
  }
  const hdcFile = platform === 'win32' ? 'hdc.exe' : 'hdc'
  const usbFile = platform === 'win32' ? 'libusb_shared.dll' : 'libusb_shared.dylib'
  const agentFile = `uitest_agent_v${agent.version}.so`
  const wheelLicense = 'xdevice-devicetest-LICENSE'
  const manifest = JSON.parse(await checked(video, 'manifest.json', pins.videoManifest))
  if (agent.sha256 !== manifest.wheel.sha256 || !members[agent.sha256]?.[agentFile] ||
      members[agent.sha256][wheelLicense] !== pins.wheelLicense) {
    throw new Error('Hypium wheel or members differ from the notice inputs')
  }
  const reviewed = await isReviewedHarmonyRelease(root, hdc, agent)
  const sections = [
    [
      `OpenHarmony Device Connector (HDC) — ${hdc.target}`,
      `OpenHarmony SDK Toolchains ${sdk.version} (API ${sdk.apiVersion}, Release) — HDC ${sdk.hdcVersion}`,
      hdc.url,
      `Archive SHA-256 ${hdc.sha256}`,
      `toolchains/${hdcFile} input SHA-256 ${members[hdc.sha256][hdcFile]}`,
      `toolchains/${usbFile} SDK input SHA-256 ${members[hdc.sha256][usbFile]}`,
      `toolchains/NOTICE.txt SHA-256 ${hdc.noticeSha256}`,
      platform === 'win32' ? 'The Windows build replaces SDK libusb 1.0.28 with the documented rebuild of 1.0.26.'
        : 'macOS signed packages replace SDK libusb 1.0.28 with the documented rebuild of 1.0.26 and re-sign HDC.',
      reviewed
        ? 'The Scrcpy Plus maintainer separately confirmed permission to distribute the extracted HDC with its static components, replace libusb and re-sign HDC on macOS.'
        : 'Redistribution and re-signing rights remain unverified for the extracted SDK components.',
      'The SDK libusb input is listed for provenance. The rebuilt library has its own license and sources.',
      await checked(host, 'sdk-notices.txt', pins.sdkNotices),
      '',
      await checked(host, 'hdc-sdk-reference-notices.txt', pins.hdcSdkReferences),
      '',
      'Historical source references from OpenHarmony 5.0.2 and 5.0.3',
      'These additional attributions refer to earlier source releases. The SDK executable’s exact static link inputs remain unconfirmed.',
      await checked(host, 'hdc-reference-notices.txt', pins.hdcReferences),
      ...(platform === 'win32' ? [
        'Additional Windows threading library attribution',
        'The following reference release does not establish the exact linked revision.',
        await checked(host, 'hdc-winpthreads-reference.txt', pins.winpthreadsReference),
      ] : []),
    ].join('\n'),
    [
      `Hypium UITest device agent ${agent.version} (ARM64)`,
      agent.url,
      `Wheel SHA-256 ${agent.sha256}`,
      agent.sourcePaths[agentFile],
      `uitestkit_sdk/${agentFile} SHA-256 ${members[agent.sha256][agentFile]}`,
      `uitestkit_sdk/${wheelLicense} SHA-256 ${pins.wheelLicense}`,
      `The wheel license is reproduced below from ${agent.sourcePaths[wheelLicense]}.`,
      'The desktop may install this agent as /data/local/tmp/agent.so via HDC.',
      reviewed
        ? 'The Scrcpy Plus maintainer separately confirmed permission to extract and ship this agent with its embedded components, rename it, copy it to user devices and load it.'
        : 'Permission to redistribute this build and copy it to devices remains unverified.',
      'See the shared OpenHarmony musl startup code reference below.',
      '',
      'Embedded cJSON — version arguments 1.7.18, exact build and patches unknown',
      'https://github.com/DaveGamble/cJSON/blob/acc76239bee01d8e9c858ae2cab296704e52d916/LICENSE',
      'This notice covers cJSON only. It grants no rights to the rest of the agent.',
      await checked(host, 'hypium-cjson-LICENSE', pins.hypiumCjson),
    ].join('\n'),
    [
      await checked(video, 'README.md', pins.videoReadme),
      'Default archive — xdevice-devicetest 26.0.0.500',
      manifest.wheel.url,
      `Wheel SHA-256 ${manifest.wheel.sha256}`,
      'Offline alternative — HOScrcpy SDK',
      manifest.url,
      `SDK archive SHA-256 ${manifest.sha256}`,
      ...manifest.libraries.map(item => [
        `native-video/${item.file} SHA-256 ${item.sha256}`,
        `  Wheel: ${manifest.wheel.prefix}${item.file}  SDK: ${item.entry}`,
      ].join('\n')),
      'The desktop sends one candidate at a time to /data/local/tmp/scrcpy_harmony_<session>.so via HDC.',
      '',
      'HOScrcpy project LICENSE',
      await checked(video, 'LICENSE', pins.videoLicense),
      '',
      `The files listed above match the wheel members under ${manifest.wheel.prefix} byte for byte.`,
      reviewed
        ? 'The Scrcpy Plus maintainer separately confirmed permission to extract and ship these six libraries with their embedded components, rename them, copy them to user devices and load them.'
        : 'Permission for the video libraries, embedded components and deployment to devices remains unverified.',
      'The following license accompanies the wheel. Third-party terms remain in effect.',
      'No permission for other builds, the entire wheel or the entire SDK is implied.',
      agent.sourcePaths[wheelLicense],
      await checked(video, wheelLicense, pins.wheelLicense),
      '',
      await checked(video, 'embedded-reference-notices.txt', pins.videoReferences),
      '',
      'OpenHarmony musl 1.2.5 startup code reference (exact build unconfirmed)',
      'https://github.com/openharmony/third_party_musl/tree/709d8c142ad46657808ca6d0e745b459e7781d53',
      'Hypium and the six video libraries: crti.s, crtn.s and crtbrand.s.',
      'Video libraries only: crt/linux/crtplus.c — Copyright (c) 2022 Huawei Device Co., Ltd. (Apache-2.0, text above)',
      await checked(video, 'hoscrcpy-musl-COPYRIGHT', pins.videoMusl),
    ].join('\n'),
  ]
  return sections.join('\n\n' + '='.repeat(72) + '\n\n')
}
