import { useState, type ReactNode, type SubmitEvent } from 'react'
import { api } from '../lib/api.ts'
import { useAction } from '../lib/useAction.ts'
import { ICON_URL } from './Icons.tsx'

/** Two steps: the person's email, then the code sent to it. */
export function LoginScreen({ onSignedIn }: { onSignedIn: () => void }) {
  const [sentTo, setSentTo] = useState<string | null>(null)
  if (sentTo) return <CodeStep email={sentTo} onBack={() => setSentTo(null)} onSignedIn={onSignedIn} />
  return <EmailStep onSent={setSentTo} />
}

function EmailStep({ onSent }: { onSent: (email: string) => void }) {
  const [email, setEmail] = useState('')
  const { run, busy, error } = useAction()
  const address = email.trim()
  const submit = (event: SubmitEvent) => {
    event.preventDefault()
    void run(() => api.sendCode(address).then(() => onSent(address)))
  }
  return (
    <Gate title="Tango" note="Sign in or join with your email. We'll send you a code.">
      <form className="actions" onSubmit={submit}>
        <label htmlFor="email">Email</label>
        <input id="email" type="email" autoComplete="email" autoFocus value={email} onChange={(event) => setEmail(event.target.value)} />
        {error && <p role="alert">{error}</p>}
        <button className="pill light" disabled={busy || !address}>
          {busy ? 'Sending…' : 'Email me a code'}
        </button>
        {/* For phones that reload the page while the person is in their mail. */}
        <button type="button" className="link" disabled={!address} onClick={() => onSent(address)}>
          I already have a code
        </button>
      </form>
    </Gate>
  )
}

function CodeStep({ email, onBack, onSignedIn }: { email: string; onBack: () => void; onSignedIn: () => void }) {
  const [code, setCode] = useState('')
  const [resent, setResent] = useState(false)
  const { run, busy, error } = useAction()
  const submit = (event: SubmitEvent) => {
    event.preventDefault()
    setResent(false)
    void run(() => api.logIn(email, code).then(onSignedIn))
  }
  const resend = () => {
    setResent(false)
    void run(async () => {
      await api.sendCode(email)
      setCode('')
      setResent(true)
    })
  }
  return (
    <Gate title="Check your email" note={`Enter the code we sent to ${email}. If you can't find it, look in your spam folder.`}>
      <form className="actions" onSubmit={submit}>
        <label htmlFor="code">Code</label>
        <input
          id="code"
          className="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          autoFocus
          value={code}
          onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 10))}
        />
        {error && <p role="alert">{error}</p>}
        <p role="status">{resent && 'New code sent.'}</p>
        <button className="pill light" disabled={busy || code.length < 6}>
          Sign in
        </button>
        <div className="links">
          <button type="button" className="link" disabled={busy} onClick={resend}>
            Send a new code
          </button>
          <button type="button" className="link" disabled={busy} onClick={onBack}>
            Use another email
          </button>
        </div>
      </form>
    </Gate>
  )
}

/** For someone who signed in with an email that isn't on the list. */
export function NotInvitedScreen({ email, onSignedOut }: { email: string | null; onSignedOut: () => void }) {
  const { run, busy, error } = useAction()
  return (
    <Gate title="Not on the list" note={`${email ?? 'This email'} isn't invited. Ask the person who runs Tango to add it.`}>
      <div className="actions">
        <button className="pill light" disabled={busy} onClick={() => run(() => api.logout().then(onSignedOut))}>
          Use another email
        </button>
        {error && <p role="alert">{error}</p>}
      </div>
    </Gate>
  )
}

const Gate = ({ title, note, children }: { title: string; note: string; children: ReactNode }) => (
  <main className="slate start">
    <img src={ICON_URL} alt="" width="96" height="96" />
    <h1>{title}</h1>
    <p className="tagline">{note}</p>
    {children}
  </main>
)
