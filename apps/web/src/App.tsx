import { useState } from 'react'
import { dailyKey, levelKey } from '@tango/shared/catalog'
import { GameScreen } from './components/GameScreen.tsx'
import { Header } from './components/Header.tsx'
import { HowToPlay } from './components/HowToPlay.tsx'
import { LevelsScreen } from './components/LevelsScreen.tsx'
import { LoginScreen } from './components/LoginScreen.tsx'
import { NameScreen } from './components/NameScreen.tsx'
import { Notice } from './components/Notice.tsx'
import { StartScreen } from './components/StartScreen.tsx'
import { api, localToday } from './lib/api.ts'
import { nameFromEmail } from './lib/format.ts'
import { backFrom, goTo, useRoute } from './lib/route.ts'
import { useLoad } from './lib/useLoad.ts'

export function App() {
  const session = useLoad(api.session)
  const route = useRoute()
  const [helpOpen, setHelpOpen] = useState(false)
  const back = backFrom(route)

  if (session.status === 'loading') return <div className="slate" />
  if (session.status === 'failed') return <Notice message={session.message} onRetry={session.reload} />
  const { player } = session.data
  if (!player) {
    return (
      <LoginScreen
        onSignedIn={() => {
          // Someone who opened a puzzle's own link still gets that puzzle.
          if (route === '/') goTo('/levels')
          session.reload()
        }}
      />
    )
  }
  if (!player.name) return <NameScreen current={nameFromEmail(player.email)} onSaved={session.reload} />

  return (
    <>
      <Header onBack={back === null ? null : () => goTo(back)} onHelp={() => setHelpOpen(true)} />
      <Screen route={route} name={player.name} onSessionChange={session.reload} />
      {helpOpen && <HowToPlay onClose={() => setHelpOpen(false)} />}
    </>
  )
}

function Screen({ route, name, onSessionChange }: { route: string; name: string; onSessionChange: () => void }) {
  if (route === '/levels') return <LevelsScreen onSignedOut={onSessionChange} />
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
  return <StartScreen name={name} onSignedOut={onSessionChange} />
}

/** Holds on to the day it was opened, so midnight can't swap the puzzle mid-game. */
function DailyScreen({ onSignedOut }: { onSignedOut: () => void }) {
  const [key] = useState(() => dailyKey(localToday()))
  return <GameScreen gameKey={key} onSignedOut={onSignedOut} />
}
