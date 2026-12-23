import { useState, type SubmitEvent } from 'react'
import type { Friend } from '@tango/shared/types'
import { api } from '../lib/api.ts'
import { daysAgo } from '../lib/format.ts'
import { useAction } from '../lib/useAction.ts'
import { useLoad } from '../lib/useLoad.ts'
import { LoadFailure } from './Notice.tsx'

/** The guest list. Only the person who runs Tango can open it. */
export function FriendsScreen({ onSignedOut }: { onSignedOut: () => void }) {
  const loaded = useLoad(api.friends)
  if (loaded.status === 'loading') return <main className="page" />
  if (loaded.status === 'failed') return <LoadFailure failure={loaded} onRetry={loaded.reload} onSignedOut={onSignedOut} />
  return <Friends first={loaded.data} />
}

function Friends({ first }: { first: Friend[] }) {
  const [friends, setFriends] = useState(first)
  const [email, setEmail] = useState('')
  const { run, busy, error } = useAction()

  const invite = (event: SubmitEvent) => {
    event.preventDefault()
    void run(async () => {
      setFriends(await api.invite(email))
      setEmail('')
    })
  }

  return (
    <main className="page">
      <div className="levels friends">
        <h1>Friends</h1>
        <p className="muted">Only people on this list can sign in, and only you can see how far each has got. No message is sent, so share
          Tango's link with them yourself.</p>
        <form onSubmit={invite}>
          <label htmlFor="friend">Their email</label>
          <input id="friend" type="email" autoComplete="off" value={email} onChange={(event) => setEmail(event.target.value)} />
          <button className="pill blue" disabled={busy || !email.trim()}>
            Invite
          </button>
        </form>
        {error && <p role="alert">{error}</p>}
        <ul>
          {friends.map((friend) => (
            <li key={friend.email}>
              <span>
                <b>{friend.name ?? friend.email}</b>
                <small>{[friend.name && friend.email, friend.admin && 'Runs Tango'].filter(Boolean).join(' · ')}</small>
                <small className="progress">{progressOf(friend)}</small>
              </span>
              {!friend.admin && (
                <button
                  className="pill small"
                  disabled={busy}
                  aria-label={`Remove ${friend.email}`}
                  onClick={() => run(async () => setFriends(await api.removeFriend(friend.email)))}
                >
                  Remove
                </button>
              )}
            </li>
          ))}
        </ul>
      </div>
    </main>
  )
}

/** How far they have got: only the admin sees this page. */
function progressOf({ joined, level, solved, lastPlayed }: Friend): string {
  if (!joined) return "Hasn't signed in yet"
  const played = lastPlayed ? `played ${daysAgo(lastPlayed)}` : 'not played yet'
  return `Level ${level?.toLocaleString()} · ${solved.toLocaleString()} solved · ${played}`
}
