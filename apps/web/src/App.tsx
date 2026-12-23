import { useState } from 'react'
import { dailyKey, levelKey } from '@tango/shared/catalog'
import { FriendsScreen } from './components/FriendsScreen.tsx'
import { GameScreen } from './components/GameScreen.tsx'
import { HomeScreen } from './components/HomeScreen.tsx'
import { Header } from './components/Header.tsx'
import { HowToPlay } from './components/HowToPlay.tsx'
import { LoginScreen, NotInvitedScreen } from './components/LoginScreen.tsx'
import { NameScreen } from './components/NameScreen.tsx'
import { Notice } from './components/Notice.tsx'
import { api, localToday } from './lib/api.ts'
import { nameFromEmail } from './lib/format.ts'
import { goTo, isHome, useRoute } from './lib/route.ts'
import { useLoad } from './lib/useLoad.ts'

export function App() {
  const session = useLoad(api.session)
  const route = useRoute()
  const [helpOpen, setHelpOpen] = useState(false)

  if (session.status === 'loading') return <div className="slate" />
  if (session.status === 'failed') return <Notice message={session.message} onRetry={session.reload} />
  const { signedIn, email, player } = session.data
  if (!signedIn) return <LoginScreen onSignedIn={session.reload} />
  if (!player) return <NotInvitedScreen email={email} onSignedOut={session.reload} />
  if (!player.name) return <NameScreen current={nameFromEmail(player.email)} onSaved={session.reload} askSkill />

  return (
    <>
      <Header onBack={isHome(route) ? null : () => goTo('/')} onHelp={() => setHelpOpen(true)} />
      <Screen route={route} name={player.name} admin={player.admin} onSessionChange={session.reload} />
      {helpOpen && <HowToPlay onClose={() => setHelpOpen(false)} />}
    </>
  )
}

type ScreenProps = { route: string; name: string; admin: boolean; onSessionChange: () => void }

function Screen({ route, name, admin, onSessionChange }: ScreenProps) {
  if (route === '/friends') return <FriendsScreen onSignedOut={onSessionChange} />
  if (route === '/daily') return <DailyScreen onSignedOut={onSessionChange} />
  if (route === '/name') {
    return (
      <NameScreen
        current={name}
        onSaved={() => {
          goTo('/')
          onSessionChange()
        }}
      />
    )
  }
  const level = /^\/levels\/(\d+)$/.exec(route)
  if (level) {
    const key = levelKey(Number(level[1]))
    return <GameScreen key={key} gameKey={key} onSignedOut={onSessionChange} />
  }
  return <HomeScreen name={name} admin={admin} onSignedOut={onSessionChange} />
}

/** Holds on to the day it was opened, so midnight can't swap the puzzle mid-game. */
function DailyScreen({ onSignedOut }: { onSignedOut: () => void }) {
  const [key] = useState(() => dailyKey(localToday()))
  return <GameScreen gameKey={key} onSignedOut={onSignedOut} />
}
