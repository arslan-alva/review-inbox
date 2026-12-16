# review-inbox

A Claude Code mod that shows, in a live pane beside the chat, the open GitHub pull requests that wait for your review and your own open pull requests that wait for others. The pane has two tabs, Inbox and Outbox, and it checks GitHub again every 60 seconds.

## What it shows

- The pane title is the count, for example "👀 4 PRs" or "✅ 0 PRs". When the pane is minimized on the desktop app, the small widget shows only that count, and a click on it opens the pane in the side panel.
- One row for each PR: a link to the PR, the repository and number, the author, the age, the review decision, and whether the request is for you or for your team.
- A "🔍 /bench:review" button on each row, named after the `reviewCommand` setting, which opens a new Code session with `/bench:review <PR URL>` in its prompt. The session opens in `<workspace>/<repository name>` when that folder exists, else in the workspace, else in the current session's folder (see `workspaceFolder`). The mod opens a `claude://code/new` link with the system opener (`open` on macOS, `xdg-open` on Linux).
- The count as a button in the footer under the message box. A click on it opens the pane in the side panel. The labels are "⏳ PRs" while the first check runs, "✅ 0 PRs", "👀 3 PRs", "🔥 6 PRs" from 5 PRs on, and "⚠️ GitHub error". The pane stays closed until you click the button or run `/review-inbox`.

## Outbox

The Outbox tab lists your own open PRs, oldest first. Each card shows:

- the title, the repository and number, and how long the PR has been open, in amber after 1 day and in red after 3 days;
- the review state: "Waiting", "Changes requested" or "Approved";
- who it waits on: each requested reviewer and team, the reviewers who asked for changes, or the reviewers who approved.

A PR with requested changes has a "💬 /bench:address-pr-feedback" button, and an approved PR has a "🚀 /bench:land-pr" button. A waiting PR has no button. The commands come from the `feedbackCommand` and `landCommand` settings.

The button looks for the Code session that the desktop app has bound to the PR, because that session usually built the PR and has its full context:

- When this session is bound to the PR, the command goes straight into its message box.
- When another session is bound to it, the mod hands the command to that session and opens it with a `claude://code/continue` link. That session puts the command in its own message box within a few seconds.
- When no session is bound to it, the mod opens a new session with the command, like the Review button.

The desktop app records the bound PRs of each session on disk. The mod reads those records, so this lookup works only in the desktop app.

The Outbox has its own "Show" row: Changes requested and Approved are shown by default, and Drafts are hidden. The footer button adds the Outbox count after the Inbox count, for example "👀 3 PRs · 📤 2".

## Filters

The Inbox tab has one "Show" row of chips. A filled chip shows that kind of PR, and an outlined chip hides it. All sessions share your choice: an open session picks up a change at its next check, within a minute, or at once when you open its pane.

- Team requests (shown by default): a PR that requests a review only from one of your teams, not from you by name.
- Approved (hidden by default).
- Drafts (hidden by default).
- Reviewed by me (hidden by default): a PR that you reviewed after its last commit.

Your own PRs are always hidden. GitHub can request your team on your own PR, but you cannot review it.

Under the chips, the pane shows the GitHub search query that matches them, in a code font, with a link that opens the same search on GitHub. "Reviewed by me" has no GitHub qualifier, so the mod applies it after the search.

## Notifications

The mod raises system notifications through Claude Code:

- New PRs: one notification when a PR that matches the filters starts to wait for your review. The first check of a session raises none, so a restart does not repeat old PRs.
- Hourly summary: once an hour, a notification with the count of waiting PRs and their titles, for example "👀 3 PRs waiting for review". It is skipped when nothing waits.

Open the "🔔 Notifications" section in the pane to turn each kind on or off and to set the active hours. Outside the active hours the mod stays quiet; the same start and end hour means all day. The default is 09:00 to 18:00. All sessions share these settings in the same way.

Every open session runs the mod, but each notification goes out once: the sessions share a small record of what they already sent.

## Requirements

The mod runs the GitHub CLI, `gh`, with your own login. Run `gh auth login` once before you use it. On a Mac the mod also looks for `gh` in `/opt/homebrew/bin` and `/usr/local/bin`.

## Install

At the prompt of a Claude Code session in a terminal:

```
/plugin install review-inbox --marketplace arslan-alva/review-inbox
```

Then open the pane with `/review-inbox`.

## Settings

Set them with `/plugin configure review-inbox@review-inbox` in a terminal session, or pipe a JSON object to `claude plugin configure review-inbox@review-inbox --values-stdin`.

- `pollSeconds`: how often the mod asks GitHub, in seconds (default 60, at least 15).
- `reviewCommand`: the text that the Review button puts before the PR URL in the new session's prompt (default `/bench:review`).
- `landCommand`: the command that the Outbox button runs for an approved PR (default `/bench:land-pr`).
- `feedbackCommand`: the command that the Outbox button runs for a PR with requested changes (default `/bench:address-pr-feedback`).
- `workspaceFolder`: the folder that holds your repository checkouts, for example `~/code`. Empty by default, which opens reviews in the current session's folder.
- `ghPath`: the full path of `gh` when the app cannot find it on its PATH (default `gh`).

## Development

```
claude plugin validate .
claude plugin test .
```
