import test from 'node:test';
import assert from 'node:assert/strict';
import { analyze, humanAge } from '../src/signals.js';
import { parseInput, parseRepo, collect } from '../src/collect.js';
import { createClient } from '../src/github.js';
import { toText, toMarkdown } from '../src/format.js';

const NOW = new Date('2026-12-23T00:00:00Z');
const daysAgo = (n) => new Date(NOW - n * 86400000).toISOString();

const user = (over = {}) => ({
  login: 'sam', name: 'Sam', type: 'User', avatar_url: '', html_url: 'https://github.com/sam',
  bio: 'hi', company: null, location: null, blog: '', followers: 4, public_repos: 9,
  created_at: daysAgo(1000), ...over,
});
const pr = (repo, outcome, age, association = 'CONTRIBUTOR') => ({
  url: `https://github.com/${repo}/pull/1`, title: 't', repo, outcome, createdAt: daysAgo(age), closedAt: null, association, draft: false,
});
const search = (over = {}) => ({ total: 0, merged: 0, closedUnmerged: 0, recent: [], oldest: [], incomplete: false, ...over });
const run = (raw) => analyze({ repo: null, pr: null, inRepo: null, searchError: null, ...raw }, { now: NOW });
const ids = (report) => report.flags.map((f) => f.id);

test('someone with no pull requests is new, not suspicious', () => {
  const r = run({ user: user(), search: search() });
  assert.equal(r.level, 'new');
  assert.ok(ids(r).includes('first-pr'));
  assert.ok(!r.flags.some((f) => f.kind === 'caution'));
});

test('many merged pull requests make an established contributor', () => {
  const r = run({ user: user(), search: search({ total: 50, merged: 40, closedUnmerged: 6 }) });
  assert.equal(r.level, 'established');
  assert.equal(r.prs.open, 4);
  assert.equal(Math.round(r.prs.mergeRate * 100), 87);
});

test('a burst across many repositories raises a caution flag', () => {
  const recent = Array.from({ length: 12 }, (_, i) => pr(`org${i}/repo`, 'open', 2));
  const r = run({ user: user(), search: search({ total: 12, recent }) });
  assert.equal(r.level, 'caution');
  assert.ok(ids(r).includes('burst'));
  assert.equal(r.recent.repos7, 12);
});

test('many pull requests to one repository in a week is not a burst', () => {
  const recent = Array.from({ length: 12 }, () => pr('org/repo', 'merged', 2));
  const r = run({ user: user(), search: search({ total: 12, merged: 12, recent }) });
  assert.ok(!ids(r).includes('burst'));
  assert.equal(r.level, 'established');
});

test('a low merge rate raises a caution flag', () => {
  const r = run({ user: user(), search: search({ total: 30, merged: 2, closedUnmerged: 25 }) });
  assert.equal(r.level, 'caution');
  assert.ok(ids(r).includes('low-merge-rate'));
});

test('a brand-new account with many pull requests raises a caution flag', () => {
  const r = run({ user: user({ created_at: daysAgo(10) }), search: search({ total: 8 }) });
  assert.ok(ids(r).includes('new-account-many-prs'));
  assert.ok(ids(r).includes('young-account'));
});

test('merged work in the repository being reviewed wins over caution flags', () => {
  const r = run({
    user: user(), repo: 'org/repo',
    search: search({ total: 30, merged: 2, closedUnmerged: 25 }),
    inRepo: { total: 2, items: [pr('org/repo', 'merged', 40), pr('org/repo', 'closed', 90)] },
  });
  assert.equal(r.level, 'known');
  assert.ok(ids(r).includes('low-merge-rate'), 'the caution flag is still shown');
  assert.deepEqual([r.inRepo.merged, r.inRepo.closedUnmerged], [1, 1]);
});

test('repository members are known', () => {
  const r = run({ user: user(), repo: 'org/repo', search: search(), inRepo: { total: 1, items: [pr('org/repo', 'open', 1, 'MEMBER')] } });
  assert.equal(r.level, 'known');
});

test('bots and hidden accounts are reported as such', () => {
  assert.equal(run({ user: user({ type: 'Bot' }), search: null }).level, 'bot');
  const hidden = run({ user: user(), search: null, searchError: 'x' });
  assert.equal(hidden.level, 'unknown');
  assert.ok(ids(hidden).includes('no-search'));
});

test('humanAge', () => {
  assert.equal(humanAge(1), '1 day');
  assert.equal(humanAge(100), '3 months');
  assert.equal(humanAge(1000), '2 years');
});

test('parseInput reads usernames, profile links and pull request links', () => {
  assert.deepEqual(parseInput(' @octocat '), { login: 'octocat' });
  assert.deepEqual(parseInput('https://github.com/octocat'), { login: 'octocat' });
  assert.deepEqual(parseInput('https://github.com/sympy/sympy/pull/123/files'), { pr: { owner: 'sympy', repo: 'sympy', number: 123 } });
  assert.deepEqual(parseInput('sympy/sympy#123'), { pr: { owner: 'sympy', repo: 'sympy', number: 123 } });
  assert.equal(parseInput('https://github.com/sympy/sympy'), null);
  assert.equal(parseInput('not a name'), null);
  assert.equal(parseInput('a b; rm'), null);
  assert.equal(parseRepo('https://github.com/sympy/sympy/'), 'sympy/sympy');
  assert.equal(parseRepo('sympy'), null);
});

test('collect reads a pull request link end to end and the report renders', async () => {
  const item = (n, merged, state) => ({
    html_url: `https://github.com/org/repo/pull/${n}`, title: `PR ${n}`, state, created_at: daysAgo(n), closed_at: null,
    repository_url: 'https://api.github.com/repos/org/repo', pull_request: { merged_at: merged ? daysAgo(n) : null }, author_association: 'CONTRIBUTOR',
  });
  const seen = [];
  const fetch = async (url) => {
    const u = new URL(url);
    seen.push(u.pathname + u.search);
    const q = u.searchParams.get('q') || '';
    let body;
    if (u.pathname === '/repos/org/repo/pulls/7') body = { user: { login: 'sam' }, title: 'Fix', html_url: 'x' };
    else if (u.pathname === '/users/sam') body = user();
    else if (q.includes('is:merged')) body = { total_count: 3, items: [] };
    else if (q.includes('is:unmerged')) body = { total_count: 1, items: [] };
    else if (q.startsWith('repo:org/repo')) body = { total_count: 1, items: [item(1, false, 'open')] };
    else body = { total_count: 5, items: [item(1, false, 'open'), item(9, true, 'closed'), item(20, false, 'closed')] };
    return { ok: true, status: 200, json: async () => body };
  };
  const raw = await collect(createClient({ fetch }), parseInput('org/repo#7'));
  assert.equal(raw.repo, 'org/repo');
  assert.ok(seen.every((s) => !s.includes('author%3Asam') || s.includes('type%3Apr')));
  const report = analyze(raw, { now: NOW });
  assert.deepEqual([report.prs.total, report.prs.merged, report.prs.closedUnmerged, report.prs.open], [5, 3, 1, 1]);
  assert.deepEqual(report.rhythm.rows.flatMap((row) => row.items || []).map((p) => p.outcome), ['closed', 'merged', 'open']);
  assert.equal(report.level, 'new');
  assert.match(toText(report), /Sam \(@sam\): New contributor/);
  assert.match(toMarkdown(report), /not a verdict/);
});

test('rate limits and missing users become clear errors', async () => {
  const limited = async () => ({ ok: false, status: 403, headers: new Map([['x-ratelimit-remaining', '0'], ['x-ratelimit-reset', '1800000000']]), json: async () => ({ message: 'API rate limit exceeded' }) });
  await assert.rejects(createClient({ fetch: limited }).get('/users/x'), (e) => e.kind === 'rate-limit' && e.resetAt instanceof Date);
  const missing = async () => ({ ok: false, status: 404, headers: new Map(), json: async () => ({ message: 'Not Found' }) });
  await assert.rejects(createClient({ fetch: missing }).get('/users/x'), (e) => e.kind === 'not-found');
});

// Behaviour patterns
import { describeBehaviour, kindOf, humanDuration } from '../src/behaviour.js';

const made = (repo, outcome, age, { title = 'Fix crash', took = 2 } = {}) => ({
  ...pr(repo, outcome, age), title, closedAt: outcome === 'open' ? null : daysAgo(age - took),
});
const label = (b, id) => (b.patterns.find((p) => p.id === id) || {}).label;

test('one pull request each to many repositories reads as spread wide and bursty', () => {
  const prs = Array.from({ length: 12 }, (_, i) => made(`org${i}/repo`, 'closed', 3, { title: 'Update README', took: 0.2 }));
  const b = describeBehaviour(prs, { now: NOW });
  assert.equal(label(b, 'focus'), 'Spread wide');
  assert.equal(label(b, 'rhythm'), 'Works in bursts');
  assert.equal(label(b, 'speed'), 'Often closed quickly');
  assert.equal(label(b, 'work'), 'Mostly docs or typos');
  assert.equal(b.rhythm.unit, 'day');
});

test('steady work in one project reads as focused and spread over time', () => {
  const prs = Array.from({ length: 12 }, (_, i) => made('org/repo', 'merged', 400 - i * 30)).concat([made('org/repo', 'open', 45)]);
  const b = describeBehaviour(prs, { now: NOW, total: 300 });
  assert.equal(label(b, 'focus'), 'One project');
  assert.match(b.patterns[0].text, /the newest 13 pull requests/);
  assert.equal(label(b, 'rhythm'), 'Spread over time');
  assert.equal(label(b, 'trend'), 'Consistent');
  assert.match(b.patterns.find((p) => p.id === 'open').text, /1 of 1 open pull request has been open for more than 30 days/);
  assert.equal(b.rhythm.unit, 'month');
  assert.equal(b.rhythm.rows.flatMap((r) => r.items || []).length, 13);
});

test('the trend compares the later half with the earlier half', () => {
  const prs = [...Array.from({ length: 6 }, (_, i) => made('a/b', 'closed', 200 - i)), ...Array.from({ length: 6 }, (_, i) => made('a/b', 'merged', 100 - i))];
  assert.equal(label(describeBehaviour(prs, { now: NOW }), 'trend'), 'Getting better');
});

test('long silences collapse into a gap and old histories go by year', () => {
  const months = describeBehaviour([made('a/b', 'merged', 300), made('a/b', 'merged', 299), made('a/b', 'merged', 5)], { now: NOW });
  assert.ok(months.rhythm.rows.some((r) => r.gap >= 3));
  const years = describeBehaviour([made('a/b', 'merged', 3000), made('a/b', 'merged', 2000), made('a/b', 'merged', 5)], { now: NOW });
  assert.equal(years.rhythm.unit, 'year');
});

test('too few pull requests give no patterns', () => {
  assert.deepEqual(describeBehaviour([], { now: NOW }), { patterns: [], rhythm: null });
  assert.equal(describeBehaviour([made('a/b', 'open', 1)], { now: NOW }).patterns.length, 0);
});

test('kindOf and humanDuration', () => {
  assert.equal(kindOf('Fix typo in README'), 'docs');
  assert.equal(kindOf('Add tests for parser'), 'tests');
  assert.equal(kindOf('Bump lodash to 4.17.21'), 'chore');
  assert.equal(kindOf('Fix null pointer in loader'), 'fix');
  assert.equal(kindOf('Add dark mode'), 'feature');
  assert.equal(kindOf('Parser'), 'other');
  assert.equal(humanDuration(30 * 60000), 'under an hour');
  assert.equal(humanDuration(3600000), '1 hour');
  assert.equal(humanDuration(5 * 86400000), '5 days');
});
