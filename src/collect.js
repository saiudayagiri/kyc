// Fetches the public facts about a contributor. No judgement happens here;
// see signals.js for that.

const LOGIN = /^[a-z\d](?:[a-z\d-]{0,38})(?:\[bot\])?$/i;
const REPO = /^[\w.-]+\/[\w.-]+$/;

// Accepts: "octocat", "@octocat", "https://github.com/octocat",
// "https://github.com/owner/repo/pull/12", "owner/repo#12".
export function parseInput(text) {
  const value = String(text || '').trim();
  if (!value) return null;

  const short = value.match(/^([\w.-]+)\/([\w.-]+)#(\d+)$/);
  if (short) return { pr: { owner: short[1], repo: short[2], number: Number(short[3]) } };

  const url = value.match(/^(?:https?:\/\/)?(?:www\.)?github\.com\/([^/?#\s]+)(?:\/([^/?#\s]+))?(?:\/pull\/(\d+))?/i);
  if (url) {
    if (url[3]) return { pr: { owner: url[1], repo: url[2], number: Number(url[3]) } };
    if (!url[2] && LOGIN.test(url[1])) return { login: url[1] };
    return null;
  }

  const login = value.replace(/^@/, '');
  return LOGIN.test(login) ? { login } : null;
}

export function parseRepo(text) {
  const value = String(text || '')
    .trim()
    .replace(/^(?:https?:\/\/)?(?:www\.)?github\.com\//i, '')
    .replace(/\/+$/, '');
  return REPO.test(value) ? value : null;
}

function slim(item) {
  const merged = Boolean(item.pull_request && item.pull_request.merged_at);
  return {
    url: item.html_url,
    title: item.title,
    repo: item.repository_url.replace(/^.*\/repos\//, ''),
    outcome: merged ? 'merged' : item.state === 'closed' ? 'closed' : 'open',
    createdAt: item.created_at,
    closedAt: item.closed_at,
    association: item.author_association,
    draft: Boolean(item.draft),
  };
}

// query: { login } or { pr: { owner, repo, number } }, plus an optional
// repo ("owner/name") to show the contributor's history in that one repo.
export async function collect(client, { login, pr, repo } = {}) {
  if (pr) {
    const pull = await client.get(`/repos/${pr.owner}/${pr.repo}/pulls/${pr.number}`);
    login = pull.user.login;
    repo = `${pr.owner}/${pr.repo}`;
    pr = { ...pr, title: pull.title, url: pull.html_url };
  }

  const user = await client.get(`/users/${encodeURIComponent(login)}`);
  const result = { user, repo: repo || null, pr: pr || null, search: null, inRepo: null, searchError: null };
  if (user.type !== 'User') return result; // bots and organisations have no personal PR history to read

  // Pull requests to repositories the person does not own. PRs to your own
  // repositories say nothing about how other maintainers received your work.
  const q = `author:${user.login} type:pr -user:${user.login}`;
  const search = (query, extra) => client.get('/search/issues', { q: query, per_page: 1, ...extra });

  try {
    const [recent, merged, closedUnmerged, oldest, inRepo] = await Promise.all([
      search(q, { sort: 'created', order: 'desc', per_page: 100 }),
      search(`${q} is:merged`),
      search(`${q} is:closed is:unmerged`),
      search(q, { sort: 'created', order: 'asc', per_page: 5 }),
      repo ? search(`repo:${repo} author:${user.login} type:pr`, { sort: 'created', order: 'desc', per_page: 100 }) : null,
    ]);
    result.search = {
      total: recent.total_count,
      merged: merged.total_count,
      closedUnmerged: closedUnmerged.total_count,
      recent: recent.items.map(slim),
      oldest: oldest.items.map(slim),
      incomplete: Boolean(recent.incomplete_results || merged.incomplete_results || closedUnmerged.incomplete_results),
    };
    if (inRepo) result.inRepo = { total: inRepo.total_count, items: inRepo.items.map(slim) };
  } catch (err) {
    // GitHub answers 422 when an account is hidden from search.
    if (err.kind !== 'unsearchable') throw err;
    result.searchError = err.message;
  }
  return result;
}
