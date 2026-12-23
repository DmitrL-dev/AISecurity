// The state of the gate inside Claude's own window: one row above the prompt and a panel with details.
// It only shows. Refusing is done by gate.mjs, which works without this module.
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { GateView } from '../types'

const PANE = 'spectorn-skill-gate'
const view = atom({ plugin: 'spectorn-skill-gate', key: 'view' } as const, null, { shape: 'view-1' })

const silent: GateView = {
  tone: 'error',
  line: 'Spectorn: the skill check does not answer',
  red: [],
  rows: [],
  recentTitle: '',
  recent: [],
  labels: { more: 'Details', again: 'Check now', title: 'Spectorn' },
}

async function refresh($: EngineInterface) {
  let next: GateView
  try {
    const ran = await $.process.run(['node', `${$.plugin.root}/skill-check.mjs`, 'status', '--json'], { timeoutMs: 60000 })
    next = ran.exitCode === 0 ? JSON.parse(ran.stdout) : silent
  } catch {
    next = silent
  }
  await update($, view, () => next)
}

export const register: Register = on => {
  on('session.start', ($, e, next) => {
    void refresh($)

    return next(e)
  })

  on('turn.complete', ($, e, next) => {
    void refresh($)

    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const now = await read($, view)
    if (now === null || e.props.hasSurvey) return next(e)
    const { Box, Button, Text } = $.ui.resolve(e)

    return (
      <Box gap="sm">
        <Text color={now.tone}>●</Text>
        <Text dimColor={now.tone === 'success'}>{now.line}</Text>
        <Button key="more" plain onPress={() => $.ui.open({ id: PANE, title: now.labels.title })}>
          {now.labels.more}
        </Button>
      </Box>
    )
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Button, Text } = $.ui.resolve(e)
    const now = (await read($, view)) ?? silent

    return (
      <Box flexDirection="column" gap="sm">
        <Text bold color={now.tone}>
          {now.line}
        </Text>
        {now.red.map(name => (
          <Text color="error">{name}</Text>
        ))}
        {now.rows.map(row => (
          <Text>{row}</Text>
        ))}
        <Text bold>{now.recentTitle}</Text>
        {now.recent.map(row => (
          <Text dimColor>{row}</Text>
        ))}
        <Button key="again" onPress={() => refresh($)}>
          {now.labels.again}
        </Button>
      </Box>
    )
  })
}
