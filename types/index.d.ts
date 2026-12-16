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

export type Inbox = {
  prs: InboxPr[]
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
      isSettingsOpen: boolean
      isAboutOpen: boolean
    }
  }
}
