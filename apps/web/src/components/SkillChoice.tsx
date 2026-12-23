import { FIRST_LEVEL } from '@tango/shared/catalog'
import type { Difficulty } from '@tango/shared/generator'

const SKILLS: { start: Difficulty; label: string }[] = [
  { start: 'easy', label: "I'm new to it" },
  { start: 'medium', label: "I've played it a few times" },
  { start: 'hard', label: 'I play it most days' },
]

/** Asked once, when a player joins: it sets the level they start at. */
export function SkillChoice({ value, onChange }: { value: Difficulty; onChange: (start: Difficulty) => void }) {
  return (
    <fieldset className="skill">
      <legend>How well do you know Tango?</legend>
      {SKILLS.map((skill) => (
        <label key={skill.start}>
          <input type="radio" name="skill" checked={value === skill.start} onChange={() => onChange(skill.start)} />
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
  )
}
