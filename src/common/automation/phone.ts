// SPDX-License-Identifier: MIT
export const phonePlatforms = ['android', 'harmony', 'ios'] as const
export type PhonePlatform = (typeof phonePlatforms)[number]
