import { Component, type ReactNode } from 'react'
import { Notice } from './Notice.tsx'

/** Without this, one error while drawing a screen would leave the whole page blank. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    if (!this.state.failed) return this.props.children
    // Starts again from the first page, in case it is this page that keeps failing.
    const restart = () => {
      window.location.hash = ''
      window.location.reload()
    }
    return <Notice message="Something went wrong on this screen. Your saved games are safe." onRetry={restart} />
  }
}
