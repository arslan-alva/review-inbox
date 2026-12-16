import { atom, read, update } from 'claude-code'
import type { EngineInterface as Engine, Register } from 'claude-code'

import type { Filters, Inbox, InboxPr, NotifySettings } from '../types'
import { DEFAULT_FILTERS, FILTER_LABELS, SHOW_FILTERS, buildQuery, isVisible } from './filters'
import { parseSearch, searchArgv } from './github'
import { DEFAULT_NOTIFY, DIGEST_MINUTES, HOUR_OPTIONS, isActiveHour } from './notifySettings'

const PANE = 'review-inbox'
const STORE_FILTERS = 'filters'
const STORE_NOTIFY = 'notifySettings'
const SOURCE_URL = 'https://github.com/arslan-alva/review-inbox'
const MAC_GH_PATHS = ['/opt/homebrew/bin/gh', '/usr/local/bin/gh']

const EMPTY_INBOX: Inbox = { prs: [], error: null, updatedAt: null, isLoading: true }

const inbox = atom({ plugin: 'review-inbox', key: 'inbox' } as const, EMPTY_INBOX, { shape: 'inbox-1' })
const filters = atom({ plugin: 'review-inbox', key: 'filters' } as const, DEFAULT_FILTERS, {
  shape: 'filters-1',
})
const notify = atom({ plugin: 'review-inbox', key: 'notify' } as const, DEFAULT_NOTIFY, { shape: 'notify-1' })
const isSettingsOpen = atom({ plugin: 'review-inbox', key: 'isSettingsOpen' } as const, false)
const isAboutOpen = atom({ plugin: 'review-inbox', key: 'isAboutOpen' } as const, false)

const DECISION_BADGES: Readonly<Record<string, { text: string; color: string }>> = {
  APPROVED: { text: 'Approved', color: 'success' },
  CHANGES_REQUESTED: { text: 'Changes requested', color: 'warning' },
  REVIEW_REQUIRED: { text: 'Needs review', color: 'suggestion' },
}

const CARD_TINT = '#8080801a'
const CARD_TINT_HOVER = '#8080802e'

const GITHUB_MARK = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="16" height="16"><path fill="#8b949e" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"/></svg>`

const config = { pollMs: 60_000, ghPath: 'gh', reviewCommand: '/bench:review', workspaceFolder: '' }
let isFetching = false
let lastPlacement: string | null = null

const formatAge = (createdAt: string, now: number): string => {
  const minutes = Math.max(0, Math.round((now - Date.parse(createdAt)) / 60_000))

  if (minutes < 60) {
    return `${minutes}m`
  }

  const hours = Math.round(minutes / 60)

  return hours < 48 ? `${hours}h` : `${Math.round(hours / 24)}d`
}

const formatTime = (time: number): string => {
  const date = new Date(time)
  const pad = (value: number): string => String(value).padStart(2, '0')

  return `${pad(date.getHours())}:${pad(date.getMinutes())}`
}

const describePr = (pr: InboxPr, now: number): string =>
  `${pr.repo.split('/')[1]} #${pr.number} · ${pr.author} · ${formatAge(pr.createdAt, now)}`

const describeUpdate = (inbox: Inbox, hidden: number): string =>
  [
    hidden > 0 ? `${hidden} hidden by filters` : null,
    inbox.updatedAt === null ? null : `updated ${formatTime(inbox.updatedAt)}`,
    inbox.isLoading ? 'checking…' : null,
  ]
    .filter(Boolean)
    .join(' · ')

async function runSearch($: Engine): Promise<string> {
  const candidates = config.ghPath === 'gh' ? ['gh', ...MAC_GH_PATHS] : [config.ghPath]
  let lastError: unknown = null

  for (const gh of candidates) {
    try {
      const result = await $.process.run(searchArgv(gh), { timeoutMs: 30_000 })

      if (result.exitCode !== 0) {
        throw new Error(result.stderr.trim() || `gh exited with ${result.exitCode}`)
      }

      return result.stdout
    } catch (error) {
      lastError = error
    }
  }

  throw lastError
}

const STORE_NOTIFIED = 'notifiedPrs'
const STORE_DIGEST = 'lastDigestAt'
const NOTIFY_LIST = 3

type Versioned = { value: unknown; version: number }

const listTitles = (prs: InboxPr[]): string =>
  prs
    .slice(0, NOTIFY_LIST)
    .map(pr => `• ${pr.title}`)
    .concat(prs.length > NOTIFY_LIST ? [`and ${prs.length - NOTIFY_LIST} more`] : [])
    .join('\n')

async function sendNotification($: Engine, title: string, text: string): Promise<void> {
  await $.ui.notify(text, { title }).catch(() => undefined)
}

async function notifyNewPrs($: Engine, visible: InboxPr[], isAllowed: boolean): Promise<void> {
  const held = (await $.store.get(STORE_NOTIFIED, { isVersioned: true })) as Versioned
  const known = Array.isArray(held.value) ? (held.value as string[]) : null
  const urls = visible.map(pr => pr.url)
  const fresh = known === null ? [] : visible.filter(pr => !known.includes(pr.url))
  const isUnchanged = known !== null && known.length === urls.length && fresh.length === 0

  if (isUnchanged) {
    return
  }

  const { isSet } = await $.store.set(STORE_NOTIFIED, urls, { ifVersion: held.version })
  const [first] = fresh

  if (!isSet || !first || !isAllowed) {
    return
  }

  if (fresh.length === 1) {
    await sendNotification($, '👀 New PR to review', `${first.title}\n${first.repo.split('/')[1]} #${first.number} · ${first.author}`)
  } else {
    await sendNotification($, `👀 ${fresh.length} new PRs to review`, listTitles(fresh))
  }
}

async function notifyDigest($: Engine, visible: InboxPr[], now: number): Promise<void> {
  if (visible.length === 0) {
    return
  }

  const held = (await $.store.get(STORE_DIGEST, { isVersioned: true })) as Versioned
  const last = typeof held.value === 'number' ? held.value : null

  if (last !== null && now - last < DIGEST_MINUTES * 60_000) {
    return
  }

  const { isSet } = await $.store.set(STORE_DIGEST, now, { ifVersion: held.version })

  if (isSet && last !== null) {
    await sendNotification($, `${formatCount(visible.length)} waiting for review`, listTitles(visible))
  }
}

async function notifyAll($: Engine, prs: InboxPr[]): Promise<void> {
  const active = await read($, filters)
  const settings = await read($, notify)
  const visible = prs.filter(pr => isVisible(pr, active))
  const now = await $.clock.now()
  const isActive = isActiveHour(new Date(now).getHours(), settings)
  await notifyNewPrs($, visible, settings.isNewEnabled && isActive)

  if (settings.isDigestEnabled && isActive) {
    await notifyDigest($, visible, now)
  }
}

async function changeNotify($: Engine, change: Partial<NotifySettings>): Promise<void> {
  const next = await update($, notify, current => ({ ...current, ...change }))
  await $.store.set(STORE_NOTIFY, next)
}

async function toggleSettings($: Engine): Promise<void> {
  await update($, isSettingsOpen, current => !current)
}

async function toggleAbout($: Engine): Promise<void> {
  await update($, isAboutOpen, current => !current)
}

const BUSY_COUNT = 5

const formatCount = (count: number): string => {
  if (count === 0) {
    return '✅ 0 PRs'
  }

  return `${count >= BUSY_COUNT ? '🔥' : '👀'} ${count} PR${count === 1 ? '' : 's'}`
}

async function readTitle($: Engine): Promise<string> {
  const current = await read($, inbox)
  const active = await read($, filters)

  if (current.error !== null) {
    return '⚠️ GitHub error'
  }

  if (current.updatedAt === null) {
    return '⏳ PRs'
  }

  return formatCount(current.prs.filter(pr => isVisible(pr, active)).length)
}

async function showCount($: Engine): Promise<void> {
  const title = await readTitle($)
  const pane = (await $.ui.panes()).find(one => one.id === PANE)

  if (pane?.isPlaced && pane.title !== title) {
    await $.ui.open({ id: PANE, title })
  }
}

async function loadSettings($: Engine): Promise<void> {
  const stored = (await $.store.get(STORE_FILTERS)) as Partial<Filters> | undefined
  const nextFilters = { ...DEFAULT_FILTERS, ...stored, hideMine: true }
  const storedNotify = (await $.store.get(STORE_NOTIFY)) as Partial<NotifySettings> | undefined
  const nextNotify = { ...DEFAULT_NOTIFY, ...storedNotify }

  if (JSON.stringify(await read($, filters)) !== JSON.stringify(nextFilters)) {
    await update($, filters, () => nextFilters)
  }

  if (JSON.stringify(await read($, notify)) !== JSON.stringify(nextNotify)) {
    await update($, notify, () => nextNotify)
  }
}

async function showPane($: Engine): Promise<void> {
  await loadSettings($)
  const isOpen = (await $.ui.panes()).some(pane => pane.id === PANE)

  if (isOpen && (lastPlacement === 'widget' || lastPlacement === 'full')) {
    await $.ui.close({ id: PANE })
  }

  await $.ui.open({ id: PANE, title: await readTitle($) })
}

async function refresh($: Engine): Promise<void> {
  if (isFetching) {
    return
  }

  isFetching = true
  await loadSettings($)
  await update($, inbox, current => ({ ...current, isLoading: true }))

  try {
    const prs = parseSearch(await runSearch($))
    await update($, inbox, () => ({ prs, error: null, updatedAt: Date.now(), isLoading: false }))
    await notifyAll($, prs).catch(() => undefined)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    await update($, inbox, current => ({ ...current, error: message, isLoading: false }))
  } finally {
    isFetching = false
  }

  await showCount($)
}

async function toggleFilter($: Engine, name: keyof Filters): Promise<void> {
  const next = await update($, filters, current => ({ ...current, [name]: !current[name] }))
  await $.store.set(STORE_FILTERS, next)
  await showCount($)
}

const OPENERS: Readonly<Record<string, string[]>> = {
  Darwin: ['open'],
  Linux: ['xdg-open'],
  Windows_NT: ['cmd', '/c', 'start', '""'],
}

async function isFolder($: Engine, path: string): Promise<boolean> {
  const found = await $.fs.stat(path).catch(() => undefined)

  return found?.kind === 'dir'
}

async function pickReviewFolder($: Engine, pr: InboxPr): Promise<string> {
  const home = (await $.env.get('HOME')) ?? ''
  const workspace = config.workspaceFolder.replace(/^~(?=\/|$)/, home)

  if (!workspace || !(await isFolder($, workspace))) {
    return $.session.cwd()
  }

  const repoFolder = `${workspace}/${pr.repo.split('/')[1]}`

  return (await isFolder($, repoFolder)) ? repoFolder : workspace
}

async function openLink($: Engine, link: string): Promise<void> {
  const opener = OPENERS[(await $.session.machine()).sysname]

  if (!opener) {
    $.ui.toast('Cannot open links on this system')

    return
  }

  const result = await $.process.run([...opener, link], { timeoutMs: 15_000 })

  if (result.exitCode !== 0) {
    $.ui.toast(`Could not open the link: ${result.stderr.trim() || `exit code ${result.exitCode}`}`)
  }
}

async function reviewInNewSession($: Engine, pr: InboxPr): Promise<void> {
  const params = new URLSearchParams({ q: `${config.reviewCommand} ${pr.url}`, folder: await pickReviewFolder($, pr) })
  await openLink($, `claude://code/new?${params.toString()}`)
}

async function openSearch($: Engine, query: string): Promise<void> {
  await openLink($, `https://github.com/pulls?q=${encodeURIComponent(query)}`)
}

export const register: Register = (on, options) => {
  config.pollMs = Math.max(15, Number(options.pollSeconds ?? 60)) * 1000
  config.ghPath = String(options.ghPath ?? 'gh')
  config.reviewCommand = String(options.reviewCommand ?? '/bench:review')
  config.workspaceFolder = String(options.workspaceFolder ?? '').replace(/\/+$/, '')

  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'review-inbox',
      description: 'Open the pane of PRs that wait for your review',
    })
    await loadSettings($)
    $.ui.status(undefined)
    $.clock.after(0, () => void refresh($))
    $.clock.every(config.pollMs, () => void refresh($))

    return next(e)
  })

  on('command.run', { command: 'review-inbox' }, async $ => {
    await loadSettings($)
    await refresh($)
    await $.ui.open({ id: PANE, title: await readTitle($) })
    const current = await read($, inbox)

    return { text: current.error ?? `${await readTitle($)}.` }
  })

  on('ui.render', { component: 'SessionMode' }, async ($, e) => {
    const { Box, Button, Text } = $.ui.resolve(e)

    return (
      <Box flexDirection="row" gap={1}>
        {e.props.modes.length > 0 && <Text dimColor>{e.props.modes.join(' & ')}</Text>}
        <Button key="count" plain label={await readTitle($)} onPress={() => showPane($)} />
      </Box>
    )
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const table = $.ui.resolve(e)
    const { Box, Button, Link, Text } = table
    const Svg = 'Svg' in table ? table.Svg : null
    const isDesktop = e.surface === 'desktop'
    lastPlacement = e.props.placement

    if (e.props.placement === 'widget') {
      return <Button key="expand" label={await readTitle($)} onPress={() => showPane($)} />
    }

    const { Select } = table
    const current = await read($, inbox)
    const active = await read($, filters)
    const settings = await read($, notify)
    const isOpen = await read($, isSettingsOpen)
    const isAboutShown = await read($, isAboutOpen)
    const visible = current.prs.filter(pr => isVisible(pr, active))
    const hidden = current.prs.length - visible.length
    const now = Date.now()
    const query = buildQuery(active)
    const chip = (name: keyof Filters) => (
      <Button
        key={`filter.${name}`}
        label={FILTER_LABELS[name]}
        variant={active[name] ? 'secondary' : 'primary'}
        onPress={() => toggleFilter($, name)}
      />
    )

    return (
      <Box flexDirection="column" gap={2} padding={1}>
        <Box flexDirection="row" justifyContent="space-between" alignItems="center" gap={1}>
          <Box flexDirection="column">
            <Text size="heading" weight="semibold">
              {await readTitle($)}
            </Text>
            <Text size="footnote" dimColor>
              {describeUpdate(current, hidden)}
            </Text>
          </Box>
          <Button key="refresh" label="↻ Refresh" variant="secondary" onPress={() => refresh($)} />
        </Box>
        <Box flexDirection="row" flexWrap="wrap" alignItems="center" gap={1}>
          <Text size="footnote" dimColor>
            Show
          </Text>
          {SHOW_FILTERS.map(chip)}
        </Box>
        <Box flexDirection="column" gap={1}>
          <Box flexDirection="row" alignItems="center" gap={1}>
            <Box
              flexGrow={1}
              flexShrink={1}
              paddingX={1}
              paddingY={isDesktop ? 1 : 0}
              borderStyle="round"
              borderDimColor
              backgroundColor={isDesktop ? CARD_TINT : undefined}
            >
              <Text size="footnote" mono>
                {query}
              </Text>
            </Box>
            <Button key="openSearch" variant="secondary" label="Open on GitHub" onPress={() => openSearch($, query)}>
              {Svg ? (
                <Box flexDirection="row" alignItems="center" gap={1}>
                  <Svg source={GITHUB_MARK} alt="GitHub" width={14} height={14} />
                  <Text>Open on GitHub</Text>
                </Box>
              ) : (
                'Open on GitHub'
              )}
            </Button>
          </Box>
          {active.hideReviewed && (
            <Text size="caption" dimColor>
              "Reviewed by me" is applied here, not in the query: it hides a PR you reviewed after its last commit.
            </Text>
          )}
        </Box>
        <Box flexDirection="column" gap={1}>
          <Button
            key="settings"
            plain
            label={`${isOpen ? '▾' : '▸'} 🔔 Notifications`}
            onPress={() => toggleSettings($)}
          />
          {isOpen && (
            <Box flexDirection="column" gap={1} padding={1} borderStyle="round" borderDimColor>
              <Box flexDirection="row" flexWrap="wrap" alignItems="center" gap={1}>
                <Text size="footnote" dimColor>
                  Notify me about
                </Text>
                <Button
                  key="notify.new"
                  label="New PRs"
                  variant={settings.isNewEnabled ? 'primary' : 'secondary'}
                  onPress={() => changeNotify($, { isNewEnabled: !settings.isNewEnabled })}
                />
                <Button
                  key="notify.digest"
                  label="Hourly summary"
                  variant={settings.isDigestEnabled ? 'primary' : 'secondary'}
                  onPress={() => changeNotify($, { isDigestEnabled: !settings.isDigestEnabled })}
                />
              </Box>
              <Box flexDirection="row" flexWrap="wrap" alignItems="center" gap={1}>
                <Text size="footnote" dimColor>
                  Active hours
                </Text>
                <Select
                  key="notify.from"
                  label="From"
                  options={HOUR_OPTIONS}
                  value={String(settings.fromHour)}
                  onSelect={value => changeNotify($, { fromHour: Number(value) })}
                />
                <Select
                  key="notify.to"
                  label="To"
                  options={HOUR_OPTIONS}
                  value={String(settings.toHour)}
                  onSelect={value => changeNotify($, { toHour: Number(value) })}
                />
              </Box>
              <Text size="caption" dimColor>
                Outside these hours the mod stays quiet. The same start and end hour means all day.
              </Text>
            </Box>
          )}
        </Box>
        <Box flexDirection="column" gap={1}>
          <Button key="about" plain label={`${isAboutShown ? '▾' : '▸'} ℹ️ About`} onPress={() => toggleAbout($)} />
          {isAboutShown && (
            <Box flexDirection="column" gap={1} padding={1} borderStyle="round" borderDimColor>
              <Text size="footnote">
                review-inbox lists the open GitHub PRs that wait for your review. It checks GitHub with your own gh login every minute.
              </Text>
              <Box flexDirection="row" alignItems="center" gap={1}>
                {Svg && <Svg source={GITHUB_MARK} alt="GitHub" width={14} height={14} />}
                <Link href={SOURCE_URL} label="Source on GitHub" />
              </Box>
            </Box>
          )}
        </Box>
        {current.error !== null && (
          <Box flexDirection="column" gap={1} padding={1} borderStyle="round" borderColor="error">
            <Text weight="semibold" color="error">
              ⚠️ GitHub error
            </Text>
            <Text size="footnote" mono>
              {current.error}
            </Text>
          </Box>
        )}
        {!current.isLoading && current.error === null && visible.length === 0 && (
          <Box flexDirection="column" alignItems="center" padding={2} gap={1}>
            <Text size="title">✅</Text>
            <Text dimColor>Nothing waits for your review.</Text>
          </Box>
        )}
        {visible.map(pr => {
          const badge = DECISION_BADGES[pr.decision ?? '']

          return (
            <Box
              key={pr.url}
              flexDirection="row"
              alignItems="center"
              gap={1}
              padding={1}
              borderStyle="round"
              borderDimColor
              backgroundColor={isDesktop ? CARD_TINT : undefined}
              hover={isDesktop ? { backgroundColor: CARD_TINT_HOVER, borderColor: 'suggestion' } : undefined}
            >
              <Box flexDirection="column" flexGrow={1} flexShrink={1} gap={1}>
                <Box flexDirection="row" alignItems="center" gap={1}>
                  {Svg && <Svg source={GITHUB_MARK} alt="GitHub" width={14} height={14} />}
                  <Link href={pr.url} label={pr.title} />
                </Box>
                <Box flexDirection="row" flexWrap="wrap" gap={1}>
                  <Text size="footnote" dimColor>
                    {describePr(pr, now)}
                  </Text>
                  {badge && (
                    <Text size="footnote" color={badge.color}>
                      {badge.text}
                    </Text>
                  )}
                  {pr.isDirect && (
                    <Text size="footnote" color="claude">
                      asked of you
                    </Text>
                  )}
                  {pr.isDraft && (
                    <Text size="footnote" dimColor>
                      draft
                    </Text>
                  )}
                </Box>
              </Box>
              <Button key={`review.${pr.url}`} label={`🔍 ${config.reviewCommand}`} variant="primary" onPress={() => reviewInNewSession($, pr)} />
            </Box>
          )
        })}
      </Box>
    )
  })
}
