# Know Your Contributor (KYC)

AI tools have made it very easy to open a pull request, and maintainers are
getting flooded. Reviewing takes far longer than generating. KYC gives a
maintainer a quick, honest look at who is behind a pull request: how this
person's earlier pull requests were received by other maintainers.

It reads only public GitHub data, stores nothing, and has no dependencies.

## What it shows

- Pull requests to other people's repositories: how many were merged, closed
  without merging, or are still open. Pull requests to the person's own
  repositories are left out, because they say nothing about how others
  received the work.
- Recent pace: how many pull requests in the last 7 and 30 days, and across
  how many repositories.
- How they work, in plain sentences: one project or many, steady or in
  bursts, how fast their work gets merged or rejected, how much is left open,
  whether the merge rate is getting better or worse, and what kind of work it
  is going by the titles.
- A picture of every recent pull request, laid out by the day, month or year
  it was opened, so bursts and long silences are visible at a glance.
- Where the recent work went, and how the first pull requests turned out.
- History in your own repository, if you name it.
- A short list of flags, each one a plain sentence with the numbers in it.

## Three ways to use it

**Web page.** Open `index.html` through any static server and type a username
or paste a pull request link.

```sh
npm run serve   # then open http://localhost:8474
```

**Command line.**

```sh
node bin/kyc.js octocat
node bin/kyc.js https://github.com/owner/repo/pull/123
node bin/kyc.js octocat --repo owner/repo --json
```

**GitHub Action.** Puts the report in the job summary of every pull request
from someone without a role in the repository.

```yaml
on:
  pull_request_target:
    types: [opened]
permissions:
  pull-requests: write   # only needed if comment is not "never"
jobs:
  kyc:
    runs-on: ubuntu-latest
    steps:
      - uses: saiudayagiri/kyc@main
        with:
          comment: never   # or "caution" or "always"
```

The Action never checks out or runs the pull request's code.

## Rate limits

Without a token GitHub allows roughly one lookup a minute per IP address. Set
`GITHUB_TOKEN` (CLI) or paste a token under Options (web page) to raise that.
A token with no permissions ticked is enough; KYC only reads public data.

## Principles

1. **Facts, not verdicts.** KYC never calls anyone a spammer. It shows numbers
   and says which ones are unusual. The maintainer decides.
2. **New is not bad.** Someone with no history gets "New contributor", not a
   warning. Every maintainer was a first-time contributor once.
3. **Open rules.** Every threshold is in [src/thresholds.js](src/thresholds.js).
   Nothing is hidden, nothing is learned from private data.
4. **Public data only, nothing stored.** Each lookup asks GitHub live. There is
   no database of people.
5. **No public shaming by default.** The Action writes to the job summary; a
   comment on the pull request is opt-in.

## The flags

| Flag | Rule |
| --- | --- |
| Good sign: merged elsewhere | 10 or more pull requests merged in other people's repositories |
| Good sign: merged here | at least one pull request merged in your repository |
| Look closer: burst | 10 or more pull requests in 7 days, across 5 or more repositories |
| Look closer: low merge rate | 10 or more decided, fewer than 20% merged |
| Look closer: new account, many PRs | account under 30 days old with 5 or more pull requests |
| Note | young account, empty profile, too little history, bot account |

These numbers are a first guess and are meant to be argued about. Open an
issue if one of them is wrong for your project.

## Limits to know about

- The squares and the "recent work" table cover the newest 100 pull requests.
  The totals cover everything.
- Pull requests in private repositories are invisible.
- A person can have more than one account.
- A high merge rate does not prove quality, and a low one does not prove spam.

## Development

```sh
npm test
```

Node 20 or newer. No install step.

## License

Apache-2.0
