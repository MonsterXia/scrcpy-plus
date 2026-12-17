// SPDX-License-Identifier: MIT
// Read once at startup. The desktop and its doctor response must agree on
// whether this process may manage WDA installations for the loaded profile.
export const externalWda = process.env.SCRCPY_PLUS_WDA_MODE === 'external'
