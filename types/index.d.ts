export type InboxPr = {
  url: string
  repo: string
  number: number
  title: string
  author: string
  createdAt: string
  decision: string | null
  isDraft: boolean
  isMine: boolean
  isApproved: boolean
  isReviewedByMe: boolean
  isDirect: boolean
}

export type OutboxState = 'waiting' | 'changes' | 'approved'

export type OutboxPr = {
  url: string
  repo: string
  number: number
  title: string
  branch: string
  createdAt: string
  isDraft: boolean
  state: OutboxState
  waitingOn: string[]
  approvedBy: string[]
  changesBy: string[]
}

export type Inbox = {
  prs: InboxPr[]
  outbox: OutboxPr[]
  error: string | null
  updatedAt: number | null
  isLoading: boolean
}

export type Filters = {
  hideMine: boolean
  hideApproved: boolean
  hideDrafts: boolean
  hideReviewed: boolean
  directOnly: boolean
}

export type OutboxFilters = {
  showApproved: boolean
  showChanges: boolean
  showDrafts: boolean
}

export type Tab = 'inbox' | 'outbox'

export type NotifySettings = {
  isNewEnabled: boolean
  isDigestEnabled: boolean
  fromHour: number
  toHour: number
}

declare module 'claude-code' {
  interface PluginState {
    'review-inbox': {
      inbox: Shaped<Inbox>
      filters: Shaped<Filters>
      notify: Shaped<NotifySettings>
      outboxFilters: Shaped<OutboxFilters>
      tab: Tab
      isSettingsOpen: boolean
      isAboutOpen: boolean
    }
  }
}
