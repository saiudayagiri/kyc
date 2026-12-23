// Every number that turns a fact into a flag lives here, so it can be read,
// argued about and changed in one place.
export const THRESHOLDS = {
  // "Established": this many PRs merged in repositories the person does not own.
  establishedMerged: 10,

  // "Burst": this many PRs opened in the last 7 days, across this many repositories.
  burstPrs7d: 10,
  burstRepos7d: 5,

  // "Low merge rate": at least this many PRs decided (merged or closed), and
  // fewer than this share of them merged.
  lowMergeRateDecided: 10,
  lowMergeRate: 0.2,

  // "New account, many PRs": account younger than this with at least this many PRs.
  newAccountDays: 30,
  newAccountPrs: 5,

  // Below this, the account age is mentioned as a neutral note.
  youngAccountDays: 90,

  // Fewer decided PRs than this means there is not enough history to read.
  newContributorDecided: 5,
};
