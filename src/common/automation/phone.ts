// SPDX-License-Identifier: MIT
export const phonePlatforms = ['android', 'harmony', 'ios'] as const
export type PhonePlatform = (typeof phonePlatforms)[number]

export function appliesTo(step: { platform?: PhonePlatform }, platform: PhonePlatform | undefined) {
  return !step.platform || step.platform === platform
}

// The general input.key capability does not mean every key is available.
// Keep mapped workflow preflight and IosMirror.perform on one list.
export const iosKeyCodes: Readonly<Record<string, number>> = {
  home: 3, enter: 66, backspace: 67, tab: 61, 'volume-up': 24, 'volume-down': 25,
}
