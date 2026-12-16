# review-inbox

A Claude Code mod that shows the open GitHub pull requests that wait for your review, in a live pane beside the chat. The pane lists each PR that asks for a review from you or from one of your teams, and it checks GitHub again every 60 seconds.

## What it shows

- The pane title is the count, for example "👀 4 PRs" or "✅ 0 PRs". When the pane is minimized on the desktop app, the small widget shows only that count, and a click on it opens the pane in the side panel.
- One row for each PR: a link to the PR, the repository and number, the author, the age, the review decision, and whether the request is for you or for your team.
- A "🔍 /bench:review" button on each row, named after the `reviewCommand` setting, which opens a new Code session with `/bench:review <PR URL>` in its prompt. The session opens in `<workspace>/<repository name>` when that folder exists, else in the workspace, else in the current session's folder (see `workspaceFolder`). The mod opens a `claude://code/new` link with the system opener (`open` on macOS, `xdg-open` on Linux).
- The count as a button in the footer under the message box. A click on it opens the pane in the side panel. The labels are "⏳ PRs" while the first check runs, "✅ 0 PRs", "👀 3 PRs", "🔥 6 PRs" from 5 PRs on, and "⚠️ GitHub error". The pane stays closed until you click the button or run `/review-inbox`.

## Filters

The pane has one "Show" row of chips. A filled chip shows that kind of PR, and an outlined chip hides it. All sessions share your choice: an open session picks up a change at its next check, within a minute, or at once when you open its pane.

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
- `workspaceFolder`: the folder that holds your repository checkouts, for example `~/code`. Empty by default, which opens reviews in the current session's folder.
- `ghPath`: the full path of `gh` when the app cannot find it on its PATH (default `gh`).

## Development

```
claude plugin validate .
claude plugin test .
```
