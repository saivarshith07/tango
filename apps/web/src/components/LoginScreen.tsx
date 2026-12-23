import { useState, type SubmitEvent } from 'react'
import { api } from '../lib/api.ts'
import { useAction } from '../lib/useAction.ts'

export function LoginScreen({ onSignedIn }: { onSignedIn: () => void }) {
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [codeSent, setCodeSent] = useState(false)
  const { run, busy, error } = useAction()

  const submit = (event: SubmitEvent) => {
    event.preventDefault()
    void run(async () => {
      if (codeSent) {
        await api.login(email, code)
        onSignedIn()
      } else {
        await api.sendCode(email)
        setCodeSent(true)
      }
    })
  }

  const startOver = () => {
    setCode('')
    setCodeSent(false)
  }

  return (
    <main className="slate start">
      <img src="/icon.svg" alt="" width="128" height="128" />
      <h1>Tango</h1>
      <form className="actions" onSubmit={submit}>
        {codeSent ? (
          <>
            <p>If {email.trim()} is invited, a 6-digit code is on its way. Check spam if you don't see it.</p>
            <label htmlFor="code">Code</label>
            <input
              id="code"
              key="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
              value={code}
              onChange={(event) => setCode(event.target.value)}
            />
          </>
        ) : (
          <>
            <label htmlFor="email">Email</label>
            <input
              id="email"
              key="email"
              type="email"
              autoComplete="email"
              autoFocus
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </>
        )}
        {error && <p role="alert">{error}</p>}
        <button className="pill light" disabled={busy || !(codeSent ? code : email).trim()}>
          {codeSent ? 'Sign in' : 'Email me a code'}
        </button>
        {codeSent && (
          <button type="button" className="pill outline-light" onClick={startOver}>
            Change email or get a new code
          </button>
        )}
      </form>
    </main>
  )
}
