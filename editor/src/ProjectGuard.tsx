import { Component, type ReactNode } from 'react'

// A project that can't be drawn says so in its own place, and the project list beside it keeps
// working. Without this, one broken project left the whole page empty.
export class ProjectGuard extends Component<{ name: string; children: ReactNode }, { failed: string | null }> {
  state = { failed: null as string | null }
  static getDerivedStateFromError(e: unknown) {
    return { failed: e instanceof Error ? e.message : String(e) }
  }
  render() {
    if (this.state.failed === null) return this.props.children
    return (
      <div className="project-broken" role="alert">
        <p>“{this.props.name}” ran into a problem and had to close.</p>
        <p className="project-broken-why">{this.state.failed}</p>
        <button className="reset-btn primary" onClick={() => window.location.reload()}>
          Open it again
        </button>
      </div>
    )
  }
}
