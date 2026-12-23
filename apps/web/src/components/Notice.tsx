import { useEffect } from 'react'

type Failure = { message: string; code: number }

export function Notice({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <main className="slate notice" role="alert">
      <p>{message}</p>
      <button className="pill light" onClick={onRetry}>
        Try again
      </button>
    </main>
  )
}

/** A failed load: goes back to the passcode screen when the session has ended. */
export function LoadFailure({ failure, onRetry, onSignedOut }: { failure: Failure; onRetry: () => void; onSignedOut: () => void }) {
  const signedOut = failure.code === 401
  useEffect(() => {
    if (signedOut) onSignedOut()
  }, [signedOut, onSignedOut])
  return signedOut ? <main className="slate" /> : <Notice message={failure.message} onRetry={onRetry} />
}
