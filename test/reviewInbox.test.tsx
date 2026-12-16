import { expect, mock, test } from 'claude-code/testing'

const ME = 'octocat'

const pr = (number: number, fields: Record<string, unknown> = {}) => ({
  number,
  title: `PR ${number}`,
  url: `https://github.com/example-org/api/pull/${number}`,
  isDraft: false,
  createdAt: `2026-12-1${number}T10:00:00Z`,
  reviewDecision: 'REVIEW_REQUIRED',
  author: { login: 'someone' },
  repository: { nameWithOwner: 'example-org/api' },
  viewerLatestReview: null,
  commits: { nodes: [{ commit: { committedDate: '2026-12-10T09:00:00Z' } }] },
  reviewRequests: { nodes: [{ requestedReviewer: { __typename: 'Team' } }] },
  ...fields,
})

const SEARCH = JSON.stringify({
  data: {
    viewer: { login: ME },
    inbox: {
      nodes: [
        pr(1),
        pr(2, { author: { login: ME } }),
        pr(3, { reviewDecision: 'APPROVED' }),
        pr(4, { isDraft: true }),
        pr(5, { viewerLatestReview: { submittedAt: '2026-12-10T10:00:00Z' } }),
        pr(6, {
          reviewRequests: { nodes: [{ requestedReviewer: { __typename: 'User', login: ME } }] },
        }),
      ],
    },
  },
})

const PANE = {
  plugin: 'review-inbox',
  component: 'Pane',
  requestId: 'review-inbox',
  props: {
    title: 'PRs to review',
    isFocused: false,
    bodyColumns: 80,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 40 },
    view: {},
  },
} as const

let records: Record<string, string> = {}

const startSession = async ($: any, on: any, stdout: string | (() => string) = SEARCH, exitCode = 0, opened: unknown[] = [], runs: string[][] = [], folders: string[] = [], withStore = true, notes: unknown[] = []) => {
  if (withStore) {
    mock.store(on)
  }
  const clock = mock.clock(on, { now: Date.parse('2026-12-16T10:00:00Z') })
  mock.env(on, {
    HOME: '/home/me',
    CLAUDE_CODE_HOST_SESSION_ID: 'local_me',
    CLAUDE_CODE_EXECPATH: '/data/claude-code/2.1.0/abc/claude',
    CLAUDE_CODE_ACCOUNT_UUID: 'acc',
    CLAUDE_CODE_ORGANIZATION_UUID: 'org',
  })
  on('fs.read', (_: unknown, e: { path: string }) => {
    if (!(e.path in records)) {
      throw new Error(`read ${e.path} failed: ENOENT`)
    }

    return { value: records[e.path] }
  })
  on('fs.stat', (_: unknown, e: { path: string }) => {
    if (!folders.includes(e.path)) {
      throw new Error(`stat ${e.path} failed: ENOENT`)
    }

    return { value: { kind: 'dir', size: 0, mtimeMs: 0, isLink: false } }
  })
  on('command.register', () => ({ value: { command: 'review-inbox' } }))
  on('ui.open', (_: unknown, e: unknown) => {
    opened.push(e)

    return { value: { isPlaced: true } }
  })
  on('ui.close', (_: unknown, e: unknown) => {
    opened.push({ closed: e })

    return { value: undefined }
  })
  on('ui.status', () => ({ value: undefined }))
  on('ui.panes', () => ({ value: [{ id: 'review-inbox', title: 'PRs to review', isShown: true, isFocused: false, isPlaced: true }] }))
  on('ui.toast', () => ({ value: undefined }))
  on('ui.notify', (_: unknown, e: unknown) => {
    notes.push(e)

    return { value: { isSent: true, channel: 'client' } }
  })
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('session.machine', () => ({ value: { sysname: 'Linux', release: '6', machine: 'x86_64', packageManagers: [], runtimes: [] } }))
  on('session.cwd', () => ({ value: '/work/code' }))
  on('process.run', (_: unknown, e: { argv: string[] }) => {
    runs.push(e.argv)

    if (e.argv[0] === 'grep') {
      const hits = Object.keys(records).filter(path => String(records[path]).includes(e.argv[3] ?? ''))

      return { value: { exitCode: hits.length > 0 ? 0 : 1, stdout: hits.join('\n'), stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    }

    return {
      value: { exitCode, stdout: typeof stdout === 'function' ? stdout() : stdout, stderr: exitCode === 0 ? '' : 'gh: not logged in', isStdoutTruncated: false, isStderrTruncated: false },
    }
  })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run({ command: 'review-inbox', args: '' })

  return clock
}

test('the default filters hide my own, approved, draft and already reviewed PRs', async ($, on) => {
  await startSession($, on)

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })

    expect((await ui.find({ type: 'Text', text: /PRs?$/ }))?.text).toBe('👀 2 PRs')
    expect(await ui.find({ key: 'review.https://github.com/example-org/api/pull/1' })).toBeDefined()
    expect(await ui.find({ key: 'review.https://github.com/example-org/api/pull/6' })).toBeDefined()
    expect(await ui.find({ key: 'review.https://github.com/example-org/api/pull/2' })).toBeUndefined()
    expect(await ui.find({ key: 'review.https://github.com/example-org/api/pull/3' })).toBeUndefined()
    await ui.unmount()
  }
})

test('a Show chip shows the PRs it hid, and Team requests hides PRs that ask only the team', async ($, on) => {
  await startSession($, on)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })

  expect(await ui.find({ key: 'filter.hideMine' })).toBeUndefined()
  await ui.press({ key: 'filter.hideApproved' })
  expect(await ui.find({ key: 'review.https://github.com/example-org/api/pull/3' })).toBeDefined()

  await ui.press({ key: 'filter.hideApproved' })
  await ui.press({ key: 'filter.directOnly' })
  expect((await ui.find({ type: 'Text', text: /PRs?$/ }))?.text).toBe('👀 1 PR')
  await ui.unmount()
})

test('the pane shows the GitHub query that matches the chips', async ($, on) => {
  await startSession($, on)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })

  expect((await ui.find({ type: 'Text', text: /^is:pr/ }))?.text).toBe(
    'is:pr is:open archived:false review-requested:@me -author:@me -review:approved draft:false',
  )
  await ui.press({ key: 'filter.directOnly' })
  await ui.press({ key: 'filter.hideDrafts' })
  expect((await ui.find({ type: 'Text', text: /^is:pr/ }))?.text).toBe(
    'is:pr is:open archived:false user-review-requested:@me -author:@me -review:approved',
  )
  await ui.unmount()
})

test('own PRs stay hidden even when an older version stored them as shown', async ($, on) => {
  mock.store(on, { filters: { hideMine: false } })
  await startSession($, on, SEARCH, 0, [], [], [], false)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })

  expect(await ui.find({ key: 'review.https://github.com/example-org/api/pull/2' })).toBeUndefined()
  await ui.unmount()
})

test('a gh failure shows the error in the pane', async ($, on) => {
  await startSession($, on, '', 1)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })

  expect((await ui.find({ type: 'Text', text: /not logged in/ }))?.text).toContain('not logged in')
  await ui.unmount()
})

test('the minimized widget shows only the count, as a button that opens the side panel', async ($, on) => {
  const opened: unknown[] = []
  await startSession($, on, SEARCH, 0, opened)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop', props: { ...PANE.props, placement: 'widget' } })

  expect(await ui.find({ type: 'Button', text: /^👀 2 PRs$/ })).toBeDefined()
  expect(await ui.find({ key: 'filter.hideMine' })).toBeUndefined()

  opened.length = 0
  await ui.press({ key: 'expand' })
  expect(opened).toEqual([{ closed: expect.objectContaining({ id: 'review-inbox' }) }, { id: 'review-inbox', title: '👀 2 PRs' }])
  await ui.unmount()
})


test('the footer shows the count as a button that opens the side panel', async ($, on) => {
  const opened: unknown[] = []
  await startSession($, on, SEARCH, 0, opened)
  const ui = await $.ui.mount({ plugin: 'review-inbox', surface: 'desktop', component: 'SessionMode', props: { modes: [] } })

  expect(await ui.find({ type: 'Button', text: /^👀 2 PRs$/ })).toBeDefined()
  opened.length = 0
  await ui.press({ key: 'count' })
  expect(opened).toEqual([{ id: 'review-inbox', title: '👀 2 PRs' }])
  await ui.unmount()
})

test('the footer says when nothing waits, and keeps the other mode labels', async ($, on) => {
  const empty = JSON.stringify({ data: { viewer: { login: ME }, inbox: { nodes: [pr(2, { author: { login: ME } })] } } })
  await startSession($, on, empty)
  const ui = await $.ui.mount({ plugin: 'review-inbox', surface: 'desktop', component: 'SessionMode', props: { modes: ['focus'] } })

  expect(await ui.find({ type: 'Button', text: /^✅ 0 PRs$/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^focus$/ })).toBeDefined()
  await ui.unmount()
})

test('Review opens a new Code session with the review prompt in the session folder', async ($, on) => {
  const runs: string[][] = []
  await startSession($, on, SEARCH, 0, [], runs)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })

  runs.length = 0
  await ui.press({ key: 'review.https://github.com/example-org/api/pull/1' })
  const [argv] = runs
  expect(argv?.[0]).toBe('xdg-open')
  const link = new URL(argv?.[1] ?? '')
  expect(`${link.protocol}//${link.host}${link.pathname}`).toBe('claude://code/new')
  expect(link.searchParams.get('q')).toBe('/bench:review https://github.com/example-org/api/pull/1')
  expect(link.searchParams.get('folder')).toBe('/work/code')
  await ui.unmount()
})

test('a new session does not open the pane, and the footer button still shows the count', async ($, on) => {
  const opened: unknown[] = []
  mock.store(on)
  const clock = mock.clock(on, { now: Date.parse('2026-12-16T10:00:00Z') })
  on('command.register', () => ({ value: { command: 'review-inbox' } }))
  on('ui.open', (_: unknown, e: unknown) => {
    opened.push(e)

    return { value: { isPlaced: true } }
  })
  on('ui.panes', () => ({ value: [] }))
  on('ui.status', () => ({ value: undefined }))
  on('ui.toast', () => ({ value: undefined }))
  on('ui.notify', (_: unknown, e: unknown) => {
    notes.push(e)

    return { value: { isSent: true, channel: 'client' } }
  })
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('process.run', () => ({ value: { exitCode: 0, stdout: SEARCH, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await clock.advance(1)
  const ui = await $.ui.mount({ plugin: 'review-inbox', surface: 'desktop', component: 'SessionMode', props: { modes: [] } })

  expect(opened).toEqual([])
  expect(await ui.find({ type: 'Button', text: /^👀 2 PRs$/ })).toBeDefined()
  await ui.unmount()
})

const prsFrom = (count: number) =>
  JSON.stringify({ data: { viewer: { login: ME }, inbox: { nodes: Array.from({ length: count }, (_, i) => pr(i + 1)) } } })

test('five or more PRs show the fire label', async ($, on) => {
  await startSession($, on, prsFrom(6))
  const busy = await $.ui.mount({ plugin: 'review-inbox', surface: 'desktop', component: 'SessionMode', props: { modes: [] } })

  expect(await busy.find({ type: 'Button', text: /^🔥 6 PRs$/ })).toBeDefined()
  await busy.unmount()
})

test('a GitHub failure shows the warning label', async ($, on) => {
  await startSession($, on, '', 1)
  const ui = await $.ui.mount({ plugin: 'review-inbox', surface: 'desktop', component: 'SessionMode', props: { modes: [] } })

  expect(await ui.find({ type: 'Button', text: /^⚠️ GitHub error$/ })).toBeDefined()
  await ui.unmount()
})

const reviewFolder = async ($: any, on: any, folders: string[]): Promise<string | null> => {
  const runs: string[][] = []
  await startSession($, on, SEARCH, 0, [], runs, folders)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  runs.length = 0
  await ui.press({ key: 'review.https://github.com/example-org/api/pull/1' })
  await ui.unmount()

  return new URL(runs[0]?.[1] ?? '').searchParams.get('folder')
}

test('Review opens the repository folder inside the workspace', { options: { workspaceFolder: '~/work/' } }, async ($, on) => {
  expect(await reviewFolder($, on, ['/home/me/work', '/home/me/work/api'])).toBe('/home/me/work/api')
})

test('Review falls back to the workspace when the repository has no folder there', { options: { workspaceFolder: '/ws' } }, async ($, on) => {
  expect(await reviewFolder($, on, ['/ws'])).toBe('/ws')
})

test('Review uses the session folder when the workspace is missing', { options: { workspaceFolder: '/gone' } }, async ($, on) => {
  expect(await reviewFolder($, on, [])).toBe('/work/code')
})

test('the Review button names the command it runs', async ($, on) => {
  await startSession($, on)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })

  expect(await ui.find({ type: 'Button', text: /^🔍 \/bench:review$/ })).toBeDefined()
  await ui.unmount()
})

const NEW_PR = JSON.stringify({ data: { viewer: { login: ME }, inbox: { nodes: [...JSON.parse(SEARCH).data.inbox.nodes, pr(7, { title: 'Fresh PR' })] } } })
const ALL_DAY = { notifySettings: { fromHour: 0, toHour: 0 } }

const pressRefresh = async ($: any) => {
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'refresh' })
  await ui.unmount()
}

test('a new matching PR raises one notification, and the first check raises none', async ($, on) => {
  let stdout = SEARCH
  const notes: unknown[] = []
  mock.store(on, ALL_DAY)
  await startSession($, on, () => stdout, 0, [], [], [], false, notes)

  expect(notes).toEqual([])
  stdout = NEW_PR
  await pressRefresh($)
  expect(notes).toEqual([expect.objectContaining({ title: '👀 New PR to review', text: expect.stringContaining('Fresh PR') })])

  await pressRefresh($)
  expect(notes).toHaveLength(1)
})

test('the hourly summary counts the waiting PRs after an hour', async ($, on) => {
  const notes: unknown[] = []
  mock.store(on, ALL_DAY)
  const clock = await startSession($, on, SEARCH, 0, [], [], [], false, notes)

  await clock.advance(61 * 60_000)
  await pressRefresh($)
  expect(notes).toContainEqual(expect.objectContaining({ title: '👀 2 PRs waiting for review', text: expect.stringContaining('PR 1') }))
})

test('outside the active hours the mod raises no notification', async ($, on) => {
  let stdout = SEARCH
  const notes: unknown[] = []
  const hour = new Date(Date.parse('2026-12-16T10:00:00Z')).getHours()
  mock.store(on, { notifySettings: { fromHour: (hour + 1) % 24, toHour: (hour + 2) % 24 } })
  await startSession($, on, () => stdout, 0, [], [], [], false, notes)

  stdout = NEW_PR
  await pressRefresh($)
  expect(notes).toEqual([])
})

test('the Notifications section turns new-PR notifications off', async ($, on) => {
  let stdout = SEARCH
  const notes: unknown[] = []
  mock.store(on, ALL_DAY)
  await startSession($, on, () => stdout, 0, [], [], [], false, notes)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })

  expect(await ui.find({ key: 'notify.new' })).toBeUndefined()
  await ui.press({ key: 'settings' })
  expect(await ui.find({ key: 'notify.from' })).toBeDefined()
  await ui.press({ key: 'notify.new' })
  stdout = NEW_PR
  await ui.press({ key: 'refresh' })
  expect(notes).toEqual([])
  await ui.unmount()
})

test('the About section links to the source repository', async ($, on) => {
  await startSession($, on)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })

  expect(await ui.find({ type: 'Link', text: /Source on GitHub/ })).toBeUndefined()
  await ui.press({ key: 'about' })
  expect(await ui.find({ type: 'Link', text: /Source on GitHub/ })).toBeDefined()
  await ui.unmount()
})

test('Open on GitHub opens the search that matches the chips', async ($, on) => {
  const runs: string[][] = []
  await startSession($, on, SEARCH, 0, [], runs)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })

  runs.length = 0
  await ui.press({ key: 'openSearch' })
  const link = new URL(runs[0]?.[1] ?? '')
  expect(`${link.host}${link.pathname}`).toBe('github.com/pulls')
  expect(link.searchParams.get('q')).toBe('is:pr is:open archived:false review-requested:@me -author:@me -review:approved draft:false')
  await ui.unmount()
})

test('a filter change saved by another session reaches this session at the next check', async ($, on) => {
  const shared: Record<string, unknown> = {}
  on('store.get', (_: unknown, e: { key: string }) => ({ value: shared[e.key] }))
  on('store.set', (_: unknown, e: { key: string; value: unknown }) => {
    shared[e.key] = e.value

    return { value: { isSet: true, version: 1 } }
  })
  const clock = await startSession($, on, SEARCH, 0, [], [], [], false)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ key: 'review.https://github.com/example-org/api/pull/3' })).toBeUndefined()

  shared.filters = { ...(shared.filters as object), hideApproved: false }
  await clock.advance(60_000)

  expect(await ui.find({ key: 'review.https://github.com/example-org/api/pull/3' })).toBeDefined()
  await ui.unmount()
})

const mine = (number: number, fields: Record<string, unknown> = {}) => ({
  number,
  title: `Mine ${number}`,
  url: `https://github.com/example-org/api/pull/${number}`,
  isDraft: false,
  createdAt: '2026-12-15T10:00:00Z',
  reviewDecision: 'REVIEW_REQUIRED',
  headRefName: `branch-${number}`,
  repository: { nameWithOwner: 'example-org/api' },
  reviewRequests: { nodes: [{ requestedReviewer: { __typename: 'User', login: 'teammate' } }, { requestedReviewer: { __typename: 'Team', name: 'Platform' } }] },
  latestOpinionatedReviews: { nodes: [] },
  ...fields,
})

const WITH_OUTBOX = JSON.stringify({
  data: {
    ...JSON.parse(SEARCH).data,
    outbox: {
      nodes: [
        mine(21),
        mine(22, { reviewDecision: 'CHANGES_REQUESTED', latestOpinionatedReviews: { nodes: [{ state: 'CHANGES_REQUESTED', author: { login: 'lead' } }] } }),
        mine(23, { reviewDecision: 'APPROVED', latestOpinionatedReviews: { nodes: [{ state: 'APPROVED', author: { login: 'lead' } }] } }),
        mine(24, { isDraft: true }),
      ],
    },
  },
})

const URL_22 = 'https://github.com/example-org/api/pull/22'

const openOutbox = async ($: any) => {
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'tab.outbox' })

  return ui
}

test('the Outbox tab lists my waiting PRs with their state, and hides drafts', async ($, on) => {
  records = {}
  await startSession($, on, WITH_OUTBOX)
  const ui = await openOutbox($)

  expect((await ui.find({ type: 'Text', text: /^📤/ }))?.text).toBe('📤 3 PRs')
  expect(await ui.find({ type: 'Text', text: 'Waiting on: teammate, Platform' })).toBeDefined()
  expect(await ui.find({ key: `act.${URL_22}` })).toBeDefined()
  expect(await ui.find({ key: 'act.https://github.com/example-org/api/pull/21' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: 'Mine 24' })).toBeUndefined()

  await ui.press({ key: 'outbox.showApproved' })
  expect(await ui.find({ key: 'act.https://github.com/example-org/api/pull/23' })).toBeUndefined()
  await ui.unmount()
})

test('the footer shows the Outbox count next to the Inbox count', async ($, on) => {
  records = {}
  await startSession($, on, WITH_OUTBOX)
  const footer = await $.ui.mount({ plugin: 'review-inbox', surface: 'desktop', component: 'SessionMode', props: { modes: [] } })

  expect(await footer.find({ type: 'Button', text: /^👀 2 PRs · 📤 3$/ })).toBeDefined()
  await footer.unmount()
})

test('an Outbox action with no bound session starts a new session with the command', async ($, on) => {
  records = {}
  const runs: string[][] = []
  await startSession($, on, WITH_OUTBOX, 0, [], runs)
  const ui = await openOutbox($)
  await ui.press({ key: `act.${URL_22}` })

  const link = runs.find(argv => argv[0] === 'xdg-open')?.[1] ?? ''
  expect(link.startsWith('claude://code/new?')).toBe(true)
  expect(new URL(link).searchParams.get('q')).toBe(`/bench:address-pr-feedback ${URL_22}`)
  await ui.unmount()
})

test('an Outbox action hands the command to the session bound to the PR and brings it forward', async ($, on) => {
  const folder = '/data/claude-code-sessions/acc/org'
  records = {
    [`${folder}/local_old.json`]: JSON.stringify({ sessionId: 'local_old', lastActivityAt: 1, prs: [{ url: URL_22 }] }),
    [`${folder}/local_pr.json`]: JSON.stringify({ sessionId: 'local_pr', lastActivityAt: 5, prs: [{ url: URL_22 }] }),
    [`${folder}/local_gone.json`]: JSON.stringify({ sessionId: 'local_gone', lastActivityAt: 9, isArchived: true, prs: [{ url: URL_22 }] }),
    [`${folder}/local_other.json`]: JSON.stringify({ sessionId: 'local_other', lastActivityAt: 9, prs: [{ url: `${URL_22}1` }] }),
  }
  const runs: string[][] = []
  const shared: Record<string, unknown> = {}
  on('store.get', (_: unknown, e: { key: string; isVersioned?: boolean }) => (e.isVersioned ? { value: shared[e.key], version: 1 } : { value: shared[e.key] }))
  on('store.set', (_: unknown, e: { key: string; value: unknown }) => {
    shared[e.key] = e.value

    return { value: { isSet: true, version: 2 } }
  })
  await startSession($, on, WITH_OUTBOX, 0, [], runs, [], false)
  const ui = await openOutbox($)
  await ui.press({ key: `act.${URL_22}` })

  expect(shared.handoff).toEqual(expect.objectContaining({ to: 'local_pr', text: `/bench:address-pr-feedback ${URL_22}` }))
  expect(runs.find(argv => argv[0] === 'xdg-open')?.[1]).toBe('claude://code/continue?session=local_pr')
  await ui.unmount()
})

test('a session fills its message box with a prompt handed to it', async ($, on) => {
  records = {}
  const fills: string[] = []
  mock.store(on, { handoff: { to: 'local_me', text: '/bench:land-pr https://x/pull/1', at: Date.parse('2026-12-16T10:00:00Z') } })
  on('prompt.fill', (_: unknown, e: { text: string }) => {
    fills.push(e.text)

    return { isFilled: true, text: e.text, cursor: e.text.length }
  })
  const clock = await startSession($, on, WITH_OUTBOX, 0, [], [], [], false)
  await clock.advance(3_000)

  expect(fills).toEqual(['/bench:land-pr https://x/pull/1'])
  await clock.advance(3_000)
  expect(fills).toHaveLength(1)
})
