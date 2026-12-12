// SPDX-License-Identifier: MIT
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { deviceArchives } from '../resources.mjs'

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
  const [hdc, agent] = deviceArchives(platform, arch)
  const hdcFile = platform === 'win32' ? 'hdc.exe' : 'hdc'
  const agentFile = 'uitest_agent_v1.1.0.so'
  const manifest = JSON.parse(await checked(video, 'manifest.json', pins.videoManifest))
  const sections = [
    [
      `OpenHarmony Device Connector (HDC) — ${hdc.target}`,
      hdc.url,
      `Archive SHA-256 ${hdc.sha256}`,
      `hdc/${hdcFile} input SHA-256 ${members[hdc.sha256][hdcFile]}`,
      platform === 'win32'
        ? 'Windows HDC reported 3.1.0e. Its exact static link inputs remain unconfirmed.'
        : `macOS HDC reported ${arch === 'arm64' ? '3.1.0b' : '3.1.0e'}. Application signing can replace its signature.\n` +
          'Its Mach-O object records identify libsec, libuv, LZ4 and OpenSSL libcrypto.',
      'The mirror ZIP contains no license or build manifest. Redistribution and re-signing rights remain unverified.',
      '',
      'OpenHarmony SDK 5.0.2 and 5.0.3 reference source notices',
      'The versions, copyright statements and licenses below describe the linked source repositories.',
      'The exact revisions used to build the mirror executable remain unverified.',
      await checked(host, 'hdc-reference-notices.txt', pins.hdcReferences),
    ].join('\n'),
    [
      'Hypium UITest device agent 1.1.0',
      agent.url,
      `Archive SHA-256 ${agent.sha256}`,
      `uitestkit_sdk/${agentFile} SHA-256 ${members[agent.sha256][agentFile]}`,
      'The mirror README identifies https://developer.huawei.com/consumer/cn/download/deveco-testing-hypium',
      'The mirror ZIP contains no license. Permission to redistribute this build and copy it to devices remains unverified.',
    ].join('\n'),
    [
      await readFile(path.join(video, 'README.md'), 'utf8'),
      manifest.url,
      `SDK archive SHA-256 ${manifest.sha256}`,
      ...manifest.libraries.map(item => `native-video/${item.file} SHA-256 ${item.sha256}`),
      '',
      'HOScrcpy project LICENSE',
      await checked(video, 'LICENSE', pins.videoLicense),
      '',
      'Additional source for the video libraries — xdevice-devicetest 26.0.0.500',
      'https://mirrors.huaweicloud.com/repository/pypi/xdevice-devicetest/26.0.0.500/xdevice_devicetest-26.0.0.500-py3-none-any.whl',
      'Wheel SHA-256 810b2d33bb86a6fe91c5f24fe9bc33cc3937e3af84ce1d760e3257bb648f9c06',
      'The files listed above match the wheel members under devicetest/res/recorder/ byte for byte.',
      'The following license accompanies the wheel. Its scope for the extracted video libraries,',
      'embedded components and deployment to devices remains unverified. It does not document the Hypium agent above.',
      'xdevice_devicetest-26.0.0.500.dist-info/licenses/LICENSE',
      await checked(video, 'xdevice-devicetest-LICENSE', pins.wheelLicense),
    ].join('\n'),
  ]
  return sections.join('\n\n' + '='.repeat(72) + '\n\n')
}
