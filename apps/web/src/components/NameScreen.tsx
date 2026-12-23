import { useState, type SubmitEvent } from 'react'
import { FIRST_LEVEL } from '@tango/shared/catalog'
import type { Difficulty } from '@tango/shared/generator'
import { api } from '../lib/api.ts'
import { useAction } from '../lib/useAction.ts'

const SKILLS: { start: Difficulty; label: string }[] = [
  { start: 'easy', label: "I'm new to it" },
  { start: 'medium', label: "I've played it a few times" },
  { start: 'hard', label: 'I play it most days' },
]

type Props = { current?: string; onSaved: () => void; /** On the first visit only. */ askSkill?: boolean }

export function NameScreen({ current = '', onSaved, askSkill = false }: Props) {
  const [name, setName] = useState(current)
  const [start, setStart] = useState<Difficulty>('easy')
  const { run, busy, error } = useAction()

  const submit = (event: SubmitEvent) => {
    event.preventDefault()
    void run(async () => {
      await api.rename(name, askSkill ? start : undefined)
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
        {askSkill && (
          <fieldset className="skill">
            <legend>How well do you know Tango?</legend>
            {SKILLS.map((skill) => (
              <label key={skill.start}>
                <input type="radio" name="skill" checked={start === skill.start} onChange={() => setStart(skill.start)} />
                <span>
                  <b>{skill.label}</b>
                  <small>
                    Start at level {FIRST_LEVEL[skill.start]}, {skill.start}
                  </small>
                </span>
              </label>
            ))}
            <p>Earlier levels stay open, so you can still play them.</p>
          </fieldset>
        )}
        {error && <p role="alert">{error}</p>}
        <button className="pill light" disabled={busy || !name.trim()}>
          Save
        </button>
      </form>
    </main>
  )
}
