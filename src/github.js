// A very small GitHub REST client. Works in Node 20+ and in browsers.
// A token is optional: without one GitHub allows 60 requests an hour and
// 10 searches a minute per IP address, which is enough for a few lookups.

export class GitHubError extends Error {
  constructor(message, { status, kind, resetAt } = {}) {
    super(message);
    this.name = 'GitHubError';
    this.status = status;
    this.kind = kind; // 'not-found' | 'rate-limit' | 'unsearchable' | 'auth' | 'other'
    this.resetAt = resetAt; // Date, only for rate limits
  }
}

export function createClient({ token, fetch: fetchFn = globalThis.fetch, baseUrl = 'https://api.github.com' } = {}) {
  async function request(method, path, { params, body } = {}) {
    const url = new URL(baseUrl + path);
    for (const [key, value] of Object.entries(params || {})) url.searchParams.set(key, String(value));
    const headers = { Accept: 'application/vnd.github+json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body) headers['Content-Type'] = 'application/json';

    let res;
    try {
      res = await fetchFn(url.toString(), { method, headers, body: body ? JSON.stringify(body) : undefined });
    } catch (err) {
      throw new GitHubError(`Could not reach GitHub: ${err.message}`, { kind: 'other' });
    }
    if (res.ok) return res.status === 204 ? null : res.json();

    let message = '';
    try {
      message = (await res.json()).message || '';
    } catch {
      // no JSON body
    }
    const header = (name) => (res.headers && res.headers.get ? res.headers.get(name) : null);
    const limited =
      res.status === 429 ||
      (res.status === 403 && (header('x-ratelimit-remaining') === '0' || header('retry-after') || /rate limit/i.test(message)));
    if (limited) {
      const reset = Number(header('x-ratelimit-reset'));
      const retry = Number(header('retry-after'));
      const resetAt = reset ? new Date(reset * 1000) : retry ? new Date(Date.now() + retry * 1000) : undefined;
      throw new GitHubError('GitHub rate limit reached', { status: res.status, kind: 'rate-limit', resetAt });
    }
    if (res.status === 404) throw new GitHubError('Not found on GitHub', { status: 404, kind: 'not-found' });
    if (res.status === 401) throw new GitHubError('GitHub rejected the token', { status: 401, kind: 'auth' });
    if (res.status === 422) throw new GitHubError(message || 'GitHub could not run this search', { status: 422, kind: 'unsearchable' });
    throw new GitHubError(message || `GitHub answered ${res.status}`, { status: res.status, kind: 'other' });
  }

  return {
    get: (path, params) => request('GET', path, { params }),
    post: (path, body) => request('POST', path, { body }),
    patch: (path, body) => request('PATCH', path, { body }),
  };
}
