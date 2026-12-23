import { useState, type SubmitEvent } from 'react'
import { api } from '../lib/api.ts'
import { useAction } from '../lib/useAction.ts'

export function NameScreen({ current = '', onSaved }: { current?: string; onSaved: () => void }) {
  const [name, setName] = useState(current)
  const { run, busy, error } = useAction()

  const submit = (event: SubmitEvent) => {
    event.preventDefault()
    void run(async () => {
      await api.rename(name)
      onSaved()
    })
  }

  return (
    <main className="slate start">
      <img src="/icon.svg" alt="" width="128" height="128" />
      <h1>What's your name?</h1>
      <p className="tagline">Other players see it next to your times.</p>
      <form className="actions" onSubmit={submit}>
        <label htmlFor="name">Name</label>
        <input
          id="name"
          autoComplete="nickname"
          maxLength={24}
          autoFocus
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        {error && <p role="alert">{error}</p>}
        <button className="pill light" disabled={busy || !name.trim()}>
          Save
        </button>
      </form>
    </main>
  )
}
