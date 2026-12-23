// Turns the collected facts into a report. Pure: no network, no clock of its own.
//
// The report gives facts and a few flags. It never calls anyone a spammer.
// A new contributor is not a bad contributor; every maintainer was one once.

import { THRESHOLDS } from './thresholds.js';
import { describeBehaviour } from './behaviour.js';

const DAY = 24 * 60 * 60 * 1000;
const TRUSTED = { OWNER: 'the owner', MEMBER: 'a member', COLLABORATOR: 'a collaborator' };

export const LEVELS = {
  known: 'Known in this repository',
  established: 'Established contributor',
  some: 'Some history',
  new: 'New contributor',
  caution: 'Worth a closer look',
  bot: 'Automated account',
  unknown: 'History not available',
};

const daysBetween = (from, to) => Math.floor((new Date(to) - new Date(from)) / DAY);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const percent = (x) => `${Math.round(x * 100)}%`;

export function humanAge(days) {
  if (days < 60) return plural(Math.max(days, 0), 'day');
  if (days < 730) return plural(Math.floor(days / 30.44), 'month');
  return plural(Math.floor(days / 365.25), 'year');
}

function tally(items) {
  const t = { total: items.length, merged: 0, closedUnmerged: 0, open: 0 };
  for (const item of items) {
    if (item.outcome === 'merged') t.merged++;
    else if (item.outcome === 'closed') t.closedUnmerged++;
    else t.open++;
  }
  return t;
}

export function analyze(raw, { now = new Date(), thresholds = THRESHOLDS } = {}) {
  const T = thresholds;
  const u = raw.user;
  const accountAgeDays = daysBetween(u.created_at, now);
  const flags = [];
  const flag = (kind, id, text) => flags.push({ kind, id, text });

  const report = {
    login: u.login,
    name: u.name || null,
    type: u.type,
    avatarUrl: u.avatar_url,
    profileUrl: u.html_url,
    bio: u.bio || null,
    company: u.company || null,
    location: u.location || null,
    blog: u.blog || null,
    followers: u.followers,
    publicRepos: u.public_repos,
    createdAt: u.created_at,
    accountAgeDays,
    accountAge: humanAge(accountAgeDays),
    repo: raw.repo,
    pr: raw.pr,
    prs: null,
    recent: null,
    topRepos: [],
    firstPrs: [],
    patterns: [],
    rhythm: null,
    inRepo: null,
    flags,
    level: 'unknown',
    headline: LEVELS.unknown,
    generatedAt: new Date(now).toISOString(),
  };

  if (u.type !== 'User') {
    report.level = 'bot';
    report.headline = u.type === 'Bot' ? LEVELS.bot : `${u.type} account`;
    flag('note', 'not-a-person', `This is ${u.type === 'Bot' ? 'a bot' : 'an organisation'} account, not a person.`);
    return report;
  }

  if (accountAgeDays < T.youngAccountDays) flag('note', 'young-account', `Account created ${humanAge(accountAgeDays)} ago.`);
  if (!u.name && !u.bio && !u.company && !u.blog && !u.followers) {
    flag('note', 'empty-profile', 'Profile has no name, bio, company, website or followers.');
  }

  if (!raw.search) {
    flag('note', 'no-search', 'GitHub does not show this account in search, so its pull request history cannot be read.');
    return report;
  }

  const s = raw.search;
  const open = Math.max(s.total - s.merged - s.closedUnmerged, 0);
  const decided = s.merged + s.closedUnmerged;
  const mergeRate = decided ? s.merged / decided : null;
  report.prs = { total: s.total, merged: s.merged, closedUnmerged: s.closedUnmerged, open, decided, mergeRate, incomplete: s.incomplete };

  // Recent activity, read from the newest PRs (at most 100).
  const within = (days) => s.recent.filter((p) => daysBetween(p.createdAt, now) < days);
  const last7 = within(7);
  const last30 = within(30);
  report.recent = {
    last7: last7.length,
    repos7: new Set(last7.map((p) => p.repo)).size,
    last30: last30.length,
    repos30: new Set(last30.map((p) => p.repo)).size,
    sampleSize: s.recent.length,
  };

  const byRepo = new Map();
  for (const p of s.recent) {
    if (!byRepo.has(p.repo)) byRepo.set(p.repo, []);
    byRepo.get(p.repo).push(p);
  }
  report.topRepos = [...byRepo.entries()]
    .map(([repo, items]) => ({ repo, ...tally(items) }))
    .sort((a, b) => b.merged - a.merged || b.total - a.total)
    .slice(0, 6);
  report.firstPrs = s.oldest;
  const timeline = [...s.recent].reverse(); // oldest first
  report.sampleSize = timeline.length;
  Object.assign(report, describeBehaviour(timeline, { now, total: s.total }));

  if (raw.inRepo) {
    const t = tally(raw.inRepo.items);
    const association = raw.inRepo.items.length ? raw.inRepo.items[0].association : null;
    report.inRepo = { ...t, total: raw.inRepo.total, association };
  }

  // Flags. Good news first.
  const role = report.inRepo && TRUSTED[report.inRepo.association];
  if (role) flag('good', 'repo-role', `Is ${role} of ${raw.repo}.`);
  if (report.inRepo && report.inRepo.merged > 0) {
    flag('good', 'merged-here', `${plural(report.inRepo.merged, 'pull request')} already merged in ${raw.repo}.`);
  }
  if (s.merged >= T.establishedMerged) {
    flag('good', 'merged-elsewhere', `${s.merged} pull requests merged in other people's repositories.`);
  }

  const burst = report.recent.last7 >= T.burstPrs7d && report.recent.repos7 >= T.burstRepos7d;
  if (burst) {
    flag('caution', 'burst', `Opened ${report.recent.last7} pull requests across ${report.recent.repos7} repositories in the last 7 days.`);
  }
  if (decided >= T.lowMergeRateDecided && mergeRate < T.lowMergeRate) {
    flag('caution', 'low-merge-rate', `Only ${percent(mergeRate)} of ${decided} decided pull requests were merged; ${s.closedUnmerged} were closed without merging.`);
  }
  if (accountAgeDays < T.newAccountDays && s.total >= T.newAccountPrs) {
    flag('caution', 'new-account-many-prs', `Account is ${humanAge(accountAgeDays)} old and has already opened ${s.total} pull requests.`);
  }

  if (s.total === 0) {
    flag('note', 'first-pr', "No pull requests to other people's repositories yet. Everyone starts here.");
  } else if (decided < T.newContributorDecided) {
    flag('note', 'little-history', `Only ${plural(decided, 'pull request')} decided so far, too few to read a pattern.`);
  }
  if (s.incomplete) flag('note', 'incomplete', 'GitHub returned partial search results; counts may be low.');

  const known = Boolean(role) || Boolean(report.inRepo && report.inRepo.merged > 0);
  const hasCaution = flags.some((f) => f.kind === 'caution');
  report.level = known
    ? 'known'
    : hasCaution
      ? 'caution'
      : s.merged >= T.establishedMerged
        ? 'established'
        : decided < T.newContributorDecided
          ? 'new'
          : 'some';
  report.headline = LEVELS[report.level];
  return report;
}
