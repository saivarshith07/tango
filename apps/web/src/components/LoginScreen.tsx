import { useState, type ReactNode, type SubmitEvent } from 'react'
import type { Difficulty } from '@tango/shared/generator'
import { api, type FoundEmail } from '../lib/api.ts'
import { nameFromEmail } from '../lib/format.ts'
import { useAction } from '../lib/useAction.ts'
import { SkillChoice } from './SkillChoice.tsx'
import { ICON_URL } from './Icons.tsx'

type Found = FoundEmail & { email: string }
type StepProps = { found: Found; onBack: () => void; onSignedIn: () => void }

/** Email first. A new player then sets up their account; a returning one only types their phone number. */
export function LoginScreen({ onSignedIn }: { onSignedIn: () => void }) {
  const [found, setFound] = useState<Found | null>(null)
  if (!found) return <EmailStep onFound={setFound} />
  const Step = found.known ? ReturnStep : SetupStep
  return <Step found={found} onBack={() => setFound(null)} onSignedIn={onSignedIn} />
}

function EmailStep({ onFound }: { onFound: (found: Found) => void }) {
  const [email, setEmail] = useState('')
  const { run, busy, error } = useAction()
  const submit = (event: SubmitEvent) => {
    event.preventDefault()
    void run(async () => onFound({ email: email.trim(), ...(await api.checkEmail(email)) }))
  }
  return (
    <Gate title="Tango" note="Sign in or join with your email.">
      <form className="actions" onSubmit={submit}>
        <label htmlFor="email">Email</label>
        <input id="email" type="email" autoComplete="email" autoFocus value={email} onChange={(event) => setEmail(event.target.value)} />
        {error && <p role="alert">{error}</p>}
        <button className="pill light" disabled={busy || !email.trim()}>
          Continue
        </button>
      </form>
    </Gate>
  )
}

function ReturnStep({ found, onBack, onSignedIn }: StepProps) {
  const [phone, setPhone] = useState('')
  const { run, busy, error } = useAction()
  const submit = (event: SubmitEvent) => {
    event.preventDefault()
    void run(() => api.login(found.email, phone).then(onSignedIn))
  }
  return (
    <Gate title={found.name ? `Welcome back, ${found.name}` : 'Welcome back'} note={found.email}>
      <form className="actions" onSubmit={submit}>
        <SecretField admin={found.admin} returning value={phone} onChange={setPhone} />
        {error && <p role="alert">{error}</p>}
        <button className="pill light" disabled={busy || !phone.trim()}>
          Sign in
        </button>
        <BackLink onBack={onBack} />
      </form>
    </Gate>
  )
}

function SetupStep({ found, onBack, onSignedIn }: StepProps) {
  const [name, setName] = useState(found.name ?? nameFromEmail(found.email))
  const [phone, setPhone] = useState('')
  const [start, setStart] = useState<Difficulty>('easy')
  const { run, busy, error } = useAction()
  const submit = (event: SubmitEvent) => {
    event.preventDefault()
    void run(() => api.login(found.email, phone, { name, start }).then(onSignedIn))
  }
  return (
    <Gate title="Welcome to Tango" note={`Set up your ${found.admin ? 'admin ' : ''}account for ${found.email}.`}>
      <form className="actions" onSubmit={submit}>
        <label htmlFor="name">Name</label>
        <input id="name" autoComplete="nickname" maxLength={24} value={name} onChange={(event) => setName(event.target.value)} />
        <p>Other players see it next to your times.</p>
        <SecretField admin={found.admin} value={phone} onChange={setPhone} />
        <p>{found.admin ? "At least 8 characters. You'll sign in with it next time." : "You'll sign in with this number next time."}</p>
        <SkillChoice value={start} onChange={setStart} />
        {error && <p role="alert">{error}</p>}
        <button className="pill light" disabled={busy || !name.trim() || !phone.trim()}>
          Start playing
        </button>
        <BackLink onBack={onBack} />
      </form>
    </Gate>
  )
}

type SecretProps = { admin: boolean; returning?: boolean; value: string; onChange: (value: string) => void }

/** A friend's phone number, or the admin's password. */
function SecretField({ admin, returning = false, value, onChange }: SecretProps) {
  const label = admin ? 'Password' : returning ? 'Your phone number' : 'Phone number'
  const kind = admin
    ? ({ type: 'password', autoComplete: returning ? 'current-password' : 'new-password' } as const)
    : ({ type: 'tel', autoComplete: 'tel' } as const)
  return (
    <>
      <label htmlFor="phone">{label}</label>
      <input id="phone" {...kind} autoFocus={returning} value={value} onChange={(event) => onChange(event.target.value)} />
    </>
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

const BackLink = ({ onBack }: { onBack: () => void }) => (
  <button type="button" className="link" onClick={onBack}>
    Use another email
  </button>
)
