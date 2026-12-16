import type { InboxPr, OutboxPr } from '../types'

const INBOX_SEARCH = 'is:pr is:open review-requested:@me archived:false'
const OUTBOX_SEARCH = 'is:pr is:open author:@me archived:false'

const QUERY = `query($q: String!, $o: String!) {
  viewer { login }
  inbox: search(query: $q, type: ISSUE, first: 100) {
    nodes {
      ... on PullRequest {
        number title url isDraft createdAt reviewDecision
        author { login }
        repository { nameWithOwner }
        viewerLatestReview { submittedAt }
        commits(last: 1) { nodes { commit { committedDate } } }
        reviewRequests(first: 50) {
          nodes { requestedReviewer { __typename ... on User { login } } }
        }
      }
    }
  }
  outbox: search(query: $o, type: ISSUE, first: 100) {
    nodes {
      ... on PullRequest {
        number title url isDraft createdAt reviewDecision headRefName
        repository { nameWithOwner }
        reviewRequests(first: 50) {
          nodes { requestedReviewer { __typename ... on User { login } ... on Team { name } } }
        }
        latestOpinionatedReviews(first: 50) {
          nodes { state author { login } }
        }
      }
    }
  }
}`

type RawInboxPr = {
  number: number
  title: string
  url: string
  isDraft: boolean
  createdAt: string
  reviewDecision: string | null
  author: { login: string } | null
  repository: { nameWithOwner: string }
  viewerLatestReview: { submittedAt: string | null } | null
  commits: { nodes: { commit: { committedDate: string } }[] }
  reviewRequests: {
    nodes: { requestedReviewer: { __typename: string; login?: string } | null }[]
  }
}

type RawOutboxPr = {
  number: number
  title: string
  url: string
  isDraft: boolean
  createdAt: string
  reviewDecision: string | null
  headRefName: string
  repository: { nameWithOwner: string }
  reviewRequests: {
    nodes: { requestedReviewer: { __typename: string; login?: string; name?: string } | null }[]
  }
  latestOpinionatedReviews: { nodes: { state: string; author: { login: string } | null }[] }
}

type Nodes<T> = { nodes: (T | Record<string, never>)[] }

type SearchResponse = {
  data?: { viewer: { login: string }; inbox: Nodes<RawInboxPr>; outbox?: Nodes<RawOutboxPr> }
  errors?: { message: string }[]
}

export type SearchResult = { inbox: InboxPr[]; outbox: OutboxPr[] }

export const searchArgv = (gh: string): string[] => [
  gh,
  'api',
  'graphql',
  '-f',
  `q=${INBOX_SEARCH}`,
  '-f',
  `o=${OUTBOX_SEARCH}`,
  '-f',
  `query=${QUERY}`,
]

const isReviewedSinceLastCommit = (pr: RawInboxPr): boolean => {
  const reviewedAt = pr.viewerLatestReview?.submittedAt
  const lastCommitAt = pr.commits.nodes[0]?.commit.committedDate

  if (!reviewedAt) {
    return false
  }

  return !lastCommitAt || reviewedAt >= lastCommitAt
}

const toInboxPr = (pr: RawInboxPr, viewer: string): InboxPr => ({
  url: pr.url,
  repo: pr.repository.nameWithOwner,
  number: pr.number,
  title: pr.title,
  author: pr.author?.login ?? 'ghost',
  createdAt: pr.createdAt,
  decision: pr.reviewDecision,
  isDraft: pr.isDraft,
  isMine: pr.author?.login === viewer,
  isApproved: pr.reviewDecision === 'APPROVED',
  isReviewedByMe: isReviewedSinceLastCommit(pr),
  isDirect: pr.reviewRequests.nodes.some(
    node => node.requestedReviewer?.__typename === 'User' && node.requestedReviewer.login === viewer,
  ),
})

const reviewersIn = (pr: RawOutboxPr, state: string): string[] =>
  pr.latestOpinionatedReviews.nodes.filter(node => node.state === state).map(node => node.author?.login ?? 'ghost')

const toOutboxPr = (pr: RawOutboxPr): OutboxPr => {
  const approvedBy = reviewersIn(pr, 'APPROVED')
  const changesBy = reviewersIn(pr, 'CHANGES_REQUESTED')
  const isChanges = pr.reviewDecision === 'CHANGES_REQUESTED' || (pr.reviewDecision === null && changesBy.length > 0)
  const isApproved = !isChanges && (pr.reviewDecision === 'APPROVED' || (pr.reviewDecision === null && approvedBy.length > 0))

  return {
    url: pr.url,
    repo: pr.repository.nameWithOwner,
    number: pr.number,
    title: pr.title,
    branch: pr.headRefName,
    createdAt: pr.createdAt,
    isDraft: pr.isDraft,
    state: isChanges ? 'changes' : isApproved ? 'approved' : 'waiting',
    waitingOn: pr.reviewRequests.nodes.flatMap(node => {
      const reviewer = node.requestedReviewer

      return reviewer ? [reviewer.login ?? reviewer.name ?? '?'] : []
    }),
    approvedBy,
    changesBy,
  }
}

const isPr = <T extends object>(node: T | Record<string, never>): node is T => 'url' in node

export function parseSearch(stdout: string): SearchResult {
  const response = JSON.parse(stdout) as SearchResponse

  if (!response.data) {
    throw new Error(response.errors?.[0]?.message ?? 'GitHub returned no data')
  }

  const viewer = response.data.viewer.login

  return {
    inbox: response.data.inbox.nodes
      .filter(isPr)
      .map(pr => toInboxPr(pr, viewer))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    outbox: (response.data.outbox?.nodes ?? [])
      .filter(isPr)
      .map(toOutboxPr)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
  }
}
