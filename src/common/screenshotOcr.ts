// SPDX-License-Identifier: MIT
export type Recognition =
  | { status: 'ok'; text: string }
  | { status: 'empty' | 'unavailable' | 'cancelled' | 'failed' }

export type RecognizeScreenshot = (png: string, requestId: string) => Promise<Recognition>
export type CancelScreenshotRecognition = (requestId: string) => Promise<void>
