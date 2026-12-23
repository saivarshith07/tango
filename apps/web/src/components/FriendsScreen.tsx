import { useState, type SubmitEvent } from 'react'
import type { Friend } from '@tango/shared/types'
import { api } from '../lib/api.ts'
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
        <p className="muted">Only people on this list can sign in. No message is sent, so share Tango's link with them yourself.</p>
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
                <small>{[friend.name && friend.email, statusOf(friend)].filter(Boolean).join(' · ')}</small>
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

const statusOf = ({ admin, joined }: Friend) => (admin ? 'Runs Tango' : joined ? 'Joined' : "Hasn't signed in yet")
