import type { InboxPr } from '../types'

const SEARCH = 'is:pr is:open review-requested:@me archived:false'

const QUERY = `query($q: String!) {
  viewer { login }
  search(query: $q, type: ISSUE, first: 100) {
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
}`

type RawPr = {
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

type SearchResponse = {
  data?: { viewer: { login: string }; search: { nodes: (RawPr | Record<string, never>)[] } }
  errors?: { message: string }[]
}

export const searchArgv = (gh: string): string[] => [
  gh,
  'api',
  'graphql',
  '-f',
  `q=${SEARCH}`,
  '-f',
  `query=${QUERY}`,
]

const isReviewedSinceLastCommit = (pr: RawPr): boolean => {
  const reviewedAt = pr.viewerLatestReview?.submittedAt
  const lastCommitAt = pr.commits.nodes[0]?.commit.committedDate

  if (!reviewedAt) {
    return false
  }

  return !lastCommitAt || reviewedAt >= lastCommitAt
}

const toInboxPr = (pr: RawPr, viewer: string): InboxPr => ({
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

export function parseSearch(stdout: string): InboxPr[] {
  const response = JSON.parse(stdout) as SearchResponse

  if (!response.data) {
    throw new Error(response.errors?.[0]?.message ?? 'GitHub returned no data')
  }

  const viewer = response.data.viewer.login

  return response.data.search.nodes
    .filter((node): node is RawPr => 'url' in node)
    .map(pr => toInboxPr(pr, viewer))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}
