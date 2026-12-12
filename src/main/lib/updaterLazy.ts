// SPDX-License-Identifier: MIT

// electron-updater expects a named Lazy export for its config and rollout ID.
export class Lazy<T> {
  #promise?: Promise<T>

  constructor(private readonly start: () => Promise<T>) {}

  get hasValue() {
    return this.#promise !== undefined
  }

  get value() {
    // Cache the promise itself, even if it later rejects. A synchronous throw
    // leaves the cache empty so the next read can retry.
    return (this.#promise ??= this.start())
  }

  set value(next: Promise<T>) {
    this.#promise = next
  }
}
