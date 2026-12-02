// SPDX-License-Identifier: MIT

export function loadImage(
  url: string,
  signal?: AbortSignal,
  decodeErrorMessage?: string
): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()

    function detach() {
      signal?.removeEventListener('abort', cancel)
      image.onload = null
      image.onerror = null
    }

    function fail(reason: unknown) {
      detach()
      reject(reason)
    }

    function cancel() {
      fail(new Error('Image loading cancelled'))
      image.src = ''
    }

    if (signal?.aborted) {
      cancel()
      return
    }

    image.onload = () => {
      detach()
      resolve(image)
    }
    image.onerror = event => fail(decodeErrorMessage === undefined ? event : new Error(decodeErrorMessage))
    signal?.addEventListener('abort', cancel)
    try {
      image.src = url
    } catch (error) {
      fail(error)
    }
  })
}
