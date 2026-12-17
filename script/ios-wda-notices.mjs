// SPDX-License-Identifier: MIT
import { createHash } from 'node:crypto'
import { lstat, readFile } from 'node:fs/promises'
import path from 'node:path'

// Windows receives an IPA without the macOS source tree. Keep the reviewed
// headers and license texts available offline, bound to the exact source and
// patch manifest reviewed in docs/maintenance/wda-distribution-provenance.md.
export async function iosWdaNotices(root = process.cwd()) {
  async function verified(file, sha256) {
    const source = path.join(root, 'vendor', file)
    if (!(await lstat(source)).isFile()) throw Error(`Invalid WDA notice input: ${file}`)
    const bytes = await readFile(source)
    if (createHash('sha256').update(bytes).digest('hex') !== sha256) {
      throw Error(`Review WDA notices for changed input: ${file}`)
    }
    return bytes.toString('utf8')
  }

  const manifest = JSON.parse(await verified('ios-wda/manifest.json',
    'b0427eeadb47bcb5853eb99889b605a036c3510c4a59737f473e1dc2f593a439'))
  const { commit, repository, sha256, localPatch: socket, sessionOwnershipPatch: session, branding } = manifest
  await verified('ios-wda/' + session.file, session.sha256)
  await verified('ios-wda/' + branding.catalog.replace, branding.catalog.iconSha256)
  const bsd = await verified('ios-wda/' + manifest.license,
    'd9910c6ba5e4c29ae415ee3ce875c9e18a60d8bc4d7fe2c2d104db2a718b1bb4')
  const attributions = await verified('ios-wda/source-attributions.txt',
    '0e13dacbc3cc0125ba1d4f046705799cdf3ab297f947995783eefc24e34adb4d')
  // Reuse the unmodified Apache.org text with an independent digest.
  const apache = await verified('ios-sign/registry/Apache-2.0.txt',
    'cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30')

  const text = `
WDA
WebDriverAgent and ReplayKit broadcast extension
Source: ${repository}/tree/${commit}
Source archive SHA-256: ${sha256}

Scrcpy Plus changes
${socket.file} — restrict media listeners to loopback and release disconnected TCP clients
Original SHA-256: ${socket.sha256}
Modified SHA-256: ${socket.patchedSha256}
${session.target} — protect active sessions and check Runner identity
Original SHA-256: ${session.sourceSha256}
Patch SHA-256 (${session.file}): ${session.sha256}
Modified SHA-256: ${session.patchedSha256}

${branding.runner.file} — display name changed to ${branding.runner.replace}
${branding.broadcast.file} — display name changed to ${branding.broadcast.replace}
${branding.stopped.file} — identify Scrcpy Plus in the broadcast stop message
${branding.disconnected.file} — identify Scrcpy Plus in the disconnect message
${branding.catalog.file} — use the Scrcpy Plus project icon
${branding.broadcastIcon.file} — compile the same AppIcon for the broadcast extension
Icon source SHA-256: ${branding.catalog.iconSha256}

These notices cover WDA source components. Apple binaries from Xcode,
including XCTRunner, are outside the scope of these notices.

${bsd}
${attributions}
Apache-2.0 for LRUCache and FBHTTPStatusCodes.h
https://www.apache.org/licenses/LICENSE-2.0.txt
${apache}`
  return { commit, text }
}
