// SPDX-License-Identifier: MIT

export function normalizePort(input: string): string {
  const endpoint = input.trim()
  // Commas are ignored when recognizing a numeric shorthand. Keep the spelling
  // the user supplied in the actual HDC argument, including any leading zeroes.
  const numeric = endpoint.replaceAll(',', '').trim()
  if (numeric.length > 0 && Number.isFinite(Number(numeric))) {
    return 'tcp:' + endpoint
  }
  return endpoint
}
