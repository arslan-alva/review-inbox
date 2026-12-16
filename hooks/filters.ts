import type { Filters, InboxPr } from '../types'

export const DEFAULT_FILTERS: Filters = {
  hideMine: true,
  hideApproved: true,
  hideDrafts: true,
  hideReviewed: true,
  directOnly: false,
}

export const FILTER_LABELS: Readonly<Record<keyof Filters, string>> = {
  hideMine: 'My own PRs',
  hideApproved: 'Approved',
  hideDrafts: 'Drafts',
  hideReviewed: 'Reviewed by me',
  directOnly: 'Team requests',
}

export const SHOW_FILTERS: readonly (keyof Filters)[] = ['directOnly', 'hideApproved', 'hideDrafts', 'hideReviewed']

export const buildQuery = (filters: Filters): string =>
  [
    'is:pr is:open archived:false',
    filters.directOnly ? 'user-review-requested:@me' : 'review-requested:@me',
    filters.hideMine ? '-author:@me' : null,
    filters.hideApproved ? '-review:approved' : null,
    filters.hideDrafts ? 'draft:false' : null,
  ]
    .filter(Boolean)
    .join(' ')

export const isVisible = (pr: InboxPr, filters: Filters): boolean =>
  !(filters.hideMine && pr.isMine) &&
  !(filters.hideApproved && pr.isApproved) &&
  !(filters.hideDrafts && pr.isDraft) &&
  !(filters.hideReviewed && pr.isReviewedByMe) &&
  !(filters.directOnly && !pr.isDirect)
