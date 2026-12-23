import { useRef, useState } from 'react'
import { messageOf } from './api.ts'

/** Runs one request at a time and keeps its error for the screen to show. */
export function useAction() {
  const running = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const run = async (work: () => Promise<unknown>) => {
    if (running.current) return
    running.current = true
    setBusy(true)
    setError('')
    try {
      await work()
    } catch (reason) {
      setError(messageOf(reason))
    } finally {
      running.current = false
      setBusy(false)
    }
  }
  return { run, busy, error }
}
