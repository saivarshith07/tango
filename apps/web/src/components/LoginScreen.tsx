import { useState, type SubmitEvent } from 'react'
import { api } from '../lib/api.ts'
import { useAction } from '../lib/useAction.ts'

export function LoginScreen({ onSignedIn }: { onSignedIn: () => void }) {
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const { run, busy, error } = useAction()

  const submit = (event: SubmitEvent) => {
    event.preventDefault()
    void run(async () => {
      await api.login(email, phone)
      onSignedIn()
    })
  }

  return (
    <main className="slate start">
      <img src="/icon.svg" alt="" width="128" height="128" />
      <h1>Tango</h1>
      <form className="actions" onSubmit={submit}>
        <label htmlFor="email">Email</label>
        <input
          id="email"
          type="email"
          autoComplete="email"
          autoFocus
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
        <label htmlFor="phone">Phone number</label>
        <input
          id="phone"
          type="tel"
          autoComplete="tel"
          value={phone}
          onChange={(event) => setPhone(event.target.value)}
        />
        <p>First time here? This sets up your account. Use the same two next time.</p>
        {error && <p role="alert">{error}</p>}
        <button className="pill light" disabled={busy || !email.trim() || !phone.trim()}>
          Sign in
        </button>
      </form>
    </main>
  )
}
