import { useCallback, useEffect, useState } from 'react'
import { ApiError, messageOf } from './api.ts'

export type Loaded<T> =
  | { status: 'loading' }
  | { status: 'ready'; data: T }
  | { status: 'failed'; message: string; code: number }

/** Loads on mount. `load` must be stable, or it would load again on each render. */
export function useLoad<T>(load: () => Promise<T>): Loaded<T> & { reload: () => void } {
  const [state, setState] = useState<Loaded<T>>({ status: 'loading' })
  const [turn, setTurn] = useState(0)

  useEffect(() => {
    let active = true
    setState({ status: 'loading' })
    load().then(
      (data) => active && setState({ status: 'ready', data }),
      (error: unknown) =>
        active &&
        setState({ status: 'failed', message: messageOf(error), code: error instanceof ApiError ? error.status : 0 }),
    )
    return () => void (active = false)
  }, [load, turn])

  return { ...state, reload: useCallback(() => setTurn((n) => n + 1), []) }
}
