import { ApiError, type Snapshot } from './api.ts'

export type SaveStatus = 'saved' | 'saving' | 'retrying' | 'refused'

/**
 * Sends one save at a time and always the newest, so a slow old save can't
 * land on top of a newer one. Keeps retrying when the server can't be reached.
 */
export class Saver {
  readonly #send: (snapshot: Snapshot) => Promise<unknown>
  readonly #onStatus: (status: SaveStatus) => void
  readonly #retryMs: number
  #pending: Snapshot | null = null
  #busy = false

  constructor(
    send: (snapshot: Snapshot) => Promise<unknown>,
    onStatus: (status: SaveStatus) => void,
    retryMs = 3000,
  ) {
    this.#send = send
    this.#onStatus = onStatus
    this.#retryMs = retryMs
  }

  queue(snapshot: Snapshot) {
    this.#pending = snapshot
    if (!this.#busy) void this.#drain()
  }

  async #drain() {
    this.#busy = true
    while (this.#pending) {
      const snapshot = this.#pending
      this.#pending = null
      try {
        await this.#send(snapshot)
        if (!this.#pending) this.#onStatus('saved')
      } catch (error) {
        if (error instanceof ApiError && error.status >= 400 && error.status < 500) {
          this.#onStatus('refused')
          continue
        }
        this.#pending ??= snapshot
        this.#onStatus('retrying')
        await new Promise((resolve) => setTimeout(resolve, this.#retryMs))
      }
    }
    this.#busy = false
  }
}
