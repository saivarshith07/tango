/** A request that can't go ahead. The message is safe to show to the player. */
export class RequestError extends Error {
  readonly status: 400 | 401 | 403 | 404 | 429 | 502
  constructor(status: RequestError['status'], message: string) {
    super(message)
    this.status = status
  }
}
