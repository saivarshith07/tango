/** Allows `max` hits per key in any `windowMs`. Kept in memory, so a restart clears it. */
export class RateLimiter {
  readonly #max: number
  readonly #windowMs: number
  readonly #hits = new Map<string, number[]>()

  constructor(max: number, windowMs: number) {
    this.#max = max
    this.#windowMs = windowMs
  }

  allow(key: string, now: number): boolean {
    for (const [known, times] of this.#hits) {
      if (times.at(-1)! <= now - this.#windowMs) this.#hits.delete(known)
    }
    const recent = (this.#hits.get(key) ?? []).filter((time) => time > now - this.#windowMs)
    if (recent.length >= this.#max) return false
    this.#hits.set(key, [...recent, now])
    return true
  }
}
