// Reads a contributor's working pattern out of their pull requests.
// Pure functions. Input is the list of pull requests, oldest first.
//
// Each pattern is { id, label, text }: a short name for the behaviour and one
// sentence with the numbers behind it. They describe; they do not judge.

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const plural = (n, word, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;
const percent = (x) => `${Math.round(x * 100)}%`;
const median = (values) => {
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

export function humanDuration(ms) {
  if (ms < HOUR) return 'under an hour';
  if (ms < 48 * HOUR) return plural(Math.round(ms / HOUR), 'hour');
  if (ms < 60 * DAY) return plural(Math.round(ms / DAY), 'day');
  if (ms < 730 * DAY) return plural(Math.round(ms / (30.44 * DAY)), 'month');
  return plural(Math.round(ms / (365.25 * DAY)), 'year');
}

// What a pull request is about, guessed from its title. First match wins.
const KINDS = [
  ['docs', 'docs or typos', /\b(docs?|documentation|readme|typos?|spelling|grammar|changelog|comments?)\b/i],
  ['tests', 'tests or CI', /\b(tests?|testing|coverage|ci|workflows?)\b/i],
  ['chore', 'upkeep', /\b(bump|deps|dependenc\w*|chore|upgrade|refactor\w*|cleanup|clean up|lint|format\w*|rename)\b/i],
  ['fix', 'fixes', /\b(fix\w*|bugs?|crash\w*|errors?|regression|resolve[sd]?|close[sd]?)\b/i],
  ['feature', 'new features', /\b(add\w*|feat\w*|implement\w*|support\w*|introduc\w*|new|enable|allow)\b/i],
];
export function kindOf(title) {
  for (const [id, , pattern] of KINDS) if (pattern.test(title || '')) return id;
  return 'other';
}

function focus(prs, scope) {
  const counts = new Map();
  for (const p of prs) counts.set(p.repo, (counts.get(p.repo) || 0) + 1);
  const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  const [topRepo, topCount] = ranked[0];
  const repos = ranked.length;
  const singles = ranked.filter(([, n]) => n === 1).length;
  const returned = repos - singles;

  if (repos === 1) return { id: 'focus', label: 'One project', text: `All of ${scope} went to ${topRepo}.` };
  if (topCount / prs.length >= 0.6) {
    return { id: 'focus', label: 'Mostly one project', text: `${topCount} of ${scope} went to ${topRepo}; the rest to ${plural(repos - 1, 'other repository', 'other repositories')}.` };
  }
  if (repos >= 5 && singles / repos >= 0.7) {
    return { id: 'focus', label: 'Spread wide', text: `${scope[0].toUpperCase()}${scope.slice(1)} went to ${repos} repositories, and ${singles} of those got a single pull request and no second one.` };
  }
  const top = ranked.slice(0, 3).map(([repo, n]) => `${repo} (${n})`).join(', ');
  return { id: 'focus', label: 'A few projects', text: `${scope[0].toUpperCase()}${scope.slice(1)} went to ${repos} repositories, and they came back to ${returned} of them. Most went to ${top}.` };
}

function rhythm(prs, now) {
  const perDay = new Map();
  for (const p of prs) {
    const day = p.createdAt.slice(0, 10);
    if (!perDay.has(day)) perDay.set(day, []);
    perDay.get(day).push(p);
  }
  const [busiestDay, busiest] = [...perDay.entries()].sort((a, b) => b[1].length - a[1].length)[0];
  const span = new Date(prs[prs.length - 1].createdAt) - new Date(prs[0].createdAt);
  const quiet = new Date(now) - new Date(prs[prs.length - 1].createdAt);
  const bursty = busiest.length >= 5 && busiest.length / prs.length >= 0.25;
  const busyRepos = new Set(busiest.map((p) => p.repo)).size;

  let text = `${plural(prs.length, 'pull request')} over ${humanDuration(span)}, on ${plural(perDay.size, 'different day')}.`;
  if (busiest.length > 1) text += ` Busiest day: ${busiest.length} on ${busiestDay}, in ${plural(busyRepos, 'repository', 'repositories')}.`;
  text += ` Latest one was ${humanDuration(quiet)} ago.`;
  return { id: 'rhythm', label: bursty ? 'Works in bursts' : 'Spread over time', text };
}

function speed(prs) {
  const took = (p) => new Date(p.closedAt) - new Date(p.createdAt);
  const merged = prs.filter((p) => p.outcome === 'merged' && p.closedAt).map(took);
  const closed = prs.filter((p) => p.outcome === 'closed' && p.closedAt).map(took);
  if (!merged.length && !closed.length) return null;
  const parts = [];
  if (merged.length) parts.push(`Merged pull requests took a median of ${humanDuration(median(merged))} to land.`);
  if (closed.length) {
    const fast = closed.filter((ms) => ms < DAY).length;
    parts.push(`Unmerged ones were closed after a median of ${humanDuration(median(closed))}; ${fast} of ${closed.length} within a day.`);
  }
  // Only a pattern when unmerged work is a real share of what was decided.
  const quickRejects =
    closed.length >= 5 &&
    closed.length / (closed.length + merged.length) >= 0.4 &&
    closed.filter((ms) => ms < DAY).length / closed.length >= 0.6;
  return { id: 'speed', label: quickRejects ? 'Often closed quickly' : 'How fast it gets decided', text: parts.join(' ') };
}

function followThrough(prs, now) {
  const open = prs.filter((p) => p.outcome === 'open');
  if (!open.length) return null;
  const waiting = open.filter((p) => new Date(now) - new Date(p.createdAt) > 30 * DAY).length;
  const text = waiting
    ? `${waiting} of ${plural(open.length, 'open pull request')} ${waiting === 1 ? 'has' : 'have'} been open for more than 30 days.`
    : `${plural(open.length, 'pull request')} still open, none older than 30 days.`;
  return { id: 'open', label: waiting >= 5 && waiting / open.length >= 0.5 ? 'Many left open' : 'Still open', text };
}

function trend(prs) {
  const decided = prs.filter((p) => p.outcome !== 'open');
  if (decided.length < 10) return null;
  const half = decided.length >> 1;
  const rate = (list) => list.filter((p) => p.outcome === 'merged').length / list.length;
  const before = rate(decided.slice(0, half));
  const lately = rate(decided.slice(half));
  const change = lately - before;
  const label = change >= 0.2 ? 'Getting better' : change <= -0.2 ? 'Getting worse' : 'Consistent';
  return { id: 'trend', label, text: `${percent(lately)} of the later half of their decided pull requests were merged, against ${percent(before)} of the earlier half.` };
}

function work(prs) {
  const counts = new Map();
  for (const p of prs) {
    const kind = kindOf(p.title);
    counts.set(kind, (counts.get(kind) || 0) + 1);
  }
  const named = KINDS.map(([id, name]) => [name, counts.get(id) || 0]).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
  if (!named.length) return null;
  const [topName, topCount] = named[0];
  const other = counts.get('other') || 0;
  const label = topCount / prs.length >= 0.6 ? `Mostly ${topName}` : other / prs.length >= 0.5 ? 'Kind of work' : 'Mixed work';
  const list = named.map(([name, n]) => `${n} ${name}`).join(', ');
  return { id: 'work', label, text: `Going by the titles: ${list}${other ? `, ${other} unclear` : ''}.` };
}

// One row per day, month or year, each holding that period's pull requests,
// so bursts and silences are visible. Long empty stretches collapse to a gap.
function timeline(prs, now) {
  const first = new Date(prs[0].createdAt);
  const spanDays = (new Date(now) - first) / DAY;
  const unit = spanDays <= 31 ? 'day' : spanDays <= 1100 ? 'month' : 'year';
  const size = { day: 10, month: 7, year: 4 }[unit];
  const key = (d) => new Date(d).toISOString().slice(0, size);
  const label = (k) => (unit === 'year' ? k : unit === 'month' ? `${MONTHS[Number(k.slice(5, 7)) - 1]} ${k.slice(0, 4)}` : `${MONTHS[Number(k.slice(5, 7)) - 1]} ${Number(k.slice(8, 10))}`);

  const buckets = new Map();
  for (const p of prs) {
    const k = key(p.createdAt);
    if (!buckets.has(k)) buckets.set(k, []);
    buckets.get(k).push(p);
  }

  const rows = [];
  const cursor = new Date(Date.UTC(first.getUTCFullYear(), unit === 'year' ? 0 : first.getUTCMonth(), unit === 'day' ? first.getUTCDate() : 1));
  const end = key(now);
  let empty = [];
  const flush = () => {
    if (empty.length >= 3) rows.push({ gap: empty.length, unit });
    else for (const k of empty) rows.push({ label: label(k), items: [] });
    empty = [];
  };
  while (key(cursor) <= end) {
    const k = key(cursor);
    if (buckets.has(k)) {
      flush();
      rows.push({ label: label(k), items: buckets.get(k) });
    } else empty.push(k);
    if (unit === 'day') cursor.setUTCDate(cursor.getUTCDate() + 1);
    else if (unit === 'month') cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    else cursor.setUTCFullYear(cursor.getUTCFullYear() + 1);
  }
  flush();
  return { unit, rows };
}

// prs: oldest first. total: how many pull requests exist in all (the list
// holds at most the newest 100).
export function describeBehaviour(prs, { now = new Date(), total = prs.length } = {}) {
  if (!prs.length) return { patterns: [], rhythm: null };
  const rows = timeline(prs, now);
  if (prs.length < 3) return { patterns: [], rhythm: rows };
  const scope = total > prs.length ? `the newest ${prs.length} pull requests` : `${prs.length} pull requests`;
  const patterns = [focus(prs, scope), rhythm(prs, now), speed(prs), followThrough(prs, now), trend(prs), work(prs)].filter(Boolean);
  return { patterns, rhythm: rows };
}
