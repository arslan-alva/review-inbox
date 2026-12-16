import type { EngineInterface as Engine } from 'claude-code'

export const STORE_HANDOFF = 'handoff'
export const HANDOFF_POLL_MS = 3_000
const HANDOFF_TTL_MS = 10 * 60_000

type Handoff = { to: string; text: string; at: number }
type Versioned = { value: unknown; version: number }
type SessionRecord = {
  sessionId?: string
  isArchived?: boolean
  lastActivityAt?: number
  prs?: { url?: string }[]
}

const isHandoff = (value: unknown): value is Handoff =>
  typeof value === 'object' && value !== null && 'to' in value && 'text' in value && 'at' in value

export async function ownSessionId($: Engine): Promise<string | undefined> {
  return $.env.get('CLAUDE_CODE_HOST_SESSION_ID')
}

async function recordsFolder($: Engine): Promise<string | undefined> {
  const execPath = await $.env.get('CLAUDE_CODE_EXECPATH')
  const account = await $.env.get('CLAUDE_CODE_ACCOUNT_UUID')
  const org = await $.env.get('CLAUDE_CODE_ORGANIZATION_UUID')
  const parts = execPath?.split('/') ?? []
  const engineAt = parts.lastIndexOf('claude-code')

  if (engineAt < 1 || !account || !org) {
    return undefined
  }

  return `${parts.slice(0, engineAt).join('/')}/claude-code-sessions/${account}/${org}`
}

export async function findPrSession($: Engine, url: string): Promise<string | undefined> {
  const folder = await recordsFolder($)

  if (!folder) {
    return undefined
  }

  const found = await $.process
    .run(['grep', '-rlF', '--include=local_*.json', url, folder], { timeoutMs: 15_000 })
    .catch(() => undefined)
  const paths = found?.stdout.split('\n').filter(Boolean) ?? []
  let best: { id: string; at: number } | undefined

  for (const path of paths) {
    const record = JSON.parse(await $.fs.read(path).catch(() => '{}')) as SessionRecord
    const isBound = record.prs?.some(pr => pr.url === url) ?? false
    const at = record.lastActivityAt ?? 0

    if (record.sessionId && isBound && !record.isArchived && (!best || at > best.at)) {
      best = { id: record.sessionId, at }
    }
  }

  return best?.id
}

export async function sendHandoff($: Engine, to: string, text: string): Promise<void> {
  await $.store.set(STORE_HANDOFF, { to, text, at: await $.clock.now() })
}

export async function receiveHandoff($: Engine): Promise<void> {
  const own = await ownSessionId($)
  const held = (await $.store.get(STORE_HANDOFF, { isVersioned: true })) as Versioned

  if (!own || !isHandoff(held.value) || held.value.to !== own) {
    return
  }

  const { isSet } = await $.store.set(STORE_HANDOFF, null, { ifVersion: held.version })

  if (!isSet || (await $.clock.now()) - held.value.at > HANDOFF_TTL_MS) {
    return
  }

  const filled = await $.prompt.fill({ text: held.value.text })

  if (filled.isFilled) {
    $.ui.toast('The PR prompt is in the message box')
  }
}
