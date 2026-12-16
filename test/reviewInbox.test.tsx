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
    search: {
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

const startSession = async ($: any, on: any, stdout: string | (() => string) = SEARCH, exitCode = 0, opened: unknown[] = [], runs: string[][] = [], folders: string[] = [], withStore = true, notes: unknown[] = []) => {
  if (withStore) {
    mock.store(on)
  }
  const clock = mock.clock(on, { now: Date.parse('2026-12-16T10:00:00Z') })
  mock.env(on, { HOME: '/home/me' })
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
  const empty = JSON.stringify({ data: { viewer: { login: ME }, search: { nodes: [pr(2, { author: { login: ME } })] } } })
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
  JSON.stringify({ data: { viewer: { login: ME }, search: { nodes: Array.from({ length: count }, (_, i) => pr(i + 1)) } } })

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

const NEW_PR = JSON.stringify({ data: { viewer: { login: ME }, search: { nodes: [...JSON.parse(SEARCH).data.search.nodes, pr(7, { title: 'Fresh PR' })] } } })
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
