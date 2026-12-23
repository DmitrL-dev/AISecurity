import { expect, test } from 'claude-code/testing'

const NAME = 'spectorn-skill-gate'
const view = (over = {}) => ({
  tone: 'success', line: 'skills checked: 3', red: [], rows: ['answered today'], recentTitle: 'Nothing refused', recent: [],
  labels: { more: 'Details', again: 'Check now', title: 'Skills' }, ...over,
})
const BAND = { plugin: NAME, component: 'AbovePrompt', props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, bodyColumns: 80, scroll: { offset: 0, bodyRows: 10 }, view: {} } } as const
const PANE = { plugin: NAME, component: 'Pane', requestId: NAME, props: { title: 'Skills', isFocused: false, bodyColumns: 40, placement: 'dock', scroll: { offset: 0, bodyRows: 20 }, view: {} } } as const
const SURFACES = ['terminal', 'desktop', 'vscode', 'mobile'] as const
const ran = (stdout: string, exitCode = 0) => ({ value: { exitCode, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } })
const settle = async () => { for (let i = 0; i < 50; i += 1) await Promise.resolve() }

test('the band shows the state and opens the panel, on every surface', async ($, on) => {
  let opened = 0
  let calls = 0
  on('process.run', () => { calls += 1; return ran(JSON.stringify(view({ tone: 'error', line: 'dangerous: 1', red: ['react-best'], recent: ['refused react-best'] }))) })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('ui.open', () => { opened += 1; return { value: { isPlaced: true } } })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await settle()
  for (const surface of SURFACES) {
    const band = await $.ui.mount({ ...BAND, surface })
    expect((await band.find({ type: 'Text', text: /dangerous: 1/ }))?.text).toBe('dangerous: 1')
    await band.press({ key: 'more' })
    await band.unmount()
    const pane = await $.ui.mount({ ...PANE, surface })
    expect((await pane.find({ type: 'Text', text: /^react-best$/ }))?.text).toBe('react-best')
    expect((await pane.find({ type: 'Text', text: /^refused/ }))?.text).toBe('refused react-best')
    await pane.press({ key: 'again' })
    await pane.unmount()
  }
  expect(opened).toBe(4)
  expect(calls).toBe(5)
})

test('a check that fails or answers nonsense is shown as an alarm, never as calm', async ($, on) => {
  const answers = [ran('', 2), ran('not json')]
  on('process.run', () => answers.shift() ?? ran(''))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  for (let i = 0; i < 3; i += 1) {
    await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
    await settle()
    const band = await $.ui.mount({ ...BAND, surface: 'desktop' })
    expect((await band.find({ type: 'Text', text: /does not answer/ }))?.text).toBe('Spectorn: the skill check does not answer')
    await band.unmount()
  }
})
