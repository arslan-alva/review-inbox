import type { OutboxFilters, OutboxPr } from '../types'

export const DEFAULT_OUTBOX_FILTERS: OutboxFilters = { showApproved: true, showChanges: true, showDrafts: false }

export const OUTBOX_FILTER_LABELS: Readonly<Record<keyof OutboxFilters, string>> = {
  showChanges: 'Changes requested',
  showApproved: 'Approved',
  showDrafts: 'Drafts',
}

export const OUTBOX_FILTERS: (keyof OutboxFilters)[] = ['showChanges', 'showApproved', 'showDrafts']

export const isOutboxVisible = (pr: OutboxPr, filters: OutboxFilters): boolean =>
  (filters.showDrafts || !pr.isDraft) &&
  (filters.showApproved || pr.state !== 'approved') &&
  (filters.showChanges || pr.state !== 'changes')

export const buildOutboxQuery = (filters: OutboxFilters): string =>
  [
    'is:pr is:open archived:false author:@me',
    filters.showApproved ? null : '-review:approved',
    filters.showChanges ? null : '-review:changes_requested',
    filters.showDrafts ? null : 'draft:false',
  ]
    .filter(Boolean)
    .join(' ')
