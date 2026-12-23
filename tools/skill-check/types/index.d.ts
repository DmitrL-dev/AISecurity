export type GateView = {
  tone: 'success' | 'warning' | 'error'
  line: string
  red: string[]
  rows: string[]
  recentTitle: string
  recent: string[]
  labels: { more: string; again: string; title: string }
}

declare module 'claude-code' {
  interface PluginState {
    'spectorn-skill-gate': { view: Shaped<GateView | null> }
  }
}
