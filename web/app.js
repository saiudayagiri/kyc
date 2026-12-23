import { lookup, parseInput, parseRepo } from '../src/index.js';

const form = document.getElementById('lookup');
const who = document.getElementById('who');
const repoField = document.getElementById('repo');
const tokenField = document.getElementById('token');
const button = document.getElementById('go');
const status = document.getElementById('status');
const result = document.getElementById('result');

const OUTCOME = { merged: 'Merged', closed: 'Closed without merging', open: 'Open' };
const TAG = { good: 'Good sign', caution: 'Look closer', note: 'Note' };

// Small DOM builder. Text always goes in as text, never as HTML.
function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class') el.className = value;
    else el.setAttribute(key, value);
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}

const link = (href, text, attrs) => h('a', { href, target: '_blank', rel: 'noopener noreferrer', ...attrs }, text);
const date = (iso) => new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });

function say(message, isError) {
  status.hidden = !message;
  status.textContent = message || '';
  status.classList.toggle('error', Boolean(isError));
}

function identity(r) {
  const meta = [`@${r.login}`, `joined ${date(r.createdAt)} (${r.accountAge} ago)`, `${r.followers} followers`, `${r.publicRepos} public repositories`];
  const extra = [r.company, r.location].filter(Boolean).join(', ');
  return h('div', { class: 'who' },
    h('img', { src: r.avatarUrl, alt: '', width: 72, height: 72 }),
    h('div', null,
      h('p', { class: 'who-name' }, link(r.profileUrl, r.name || r.login)),
      h('p', { class: 'who-meta' }, meta.join(', ')),
      (r.bio || extra) && h('p', { class: 'who-bio' }, [r.bio, extra].filter(Boolean).join(' / ')),
    ),
  );
}

function verdict(r) {
  return h('div', { class: 'verdict', 'data-level': r.level },
    h('p', { class: 'verdict-title' }, r.headline),
    r.flags.length > 0 && h('ul', { class: 'flags' },
      r.flags.map((f) => h('li', null, h('span', { class: 'tag', 'data-kind': f.kind }, TAG[f.kind]), h('span', null, f.text))),
    ),
  );
}

function behaviour(r) {
  if (!r.patterns.length) return null;
  return h('section', null,
    h('h2', null, 'How they work'),
    h('dl', { class: 'patterns' }, r.patterns.map((p) => h('div', null, h('dt', null, p.label), h('dd', null, p.text)))),
  );
}

function square(pr) {
  const label = `${OUTCOME[pr.outcome]}: ${pr.title} (${pr.repo}, ${date(pr.createdAt)})`;
  return link(pr.url, '', { 'data-outcome': pr.outcome, title: label, 'aria-label': label });
}

function trackRecord(r) {
  const p = r.prs;
  const rows = r.rhythm ? r.rhythm.rows : [];
  const legend = (outcome, count) => h('li', null, h('i', { 'data-outcome': outcome }), h('span', null, h('b', null, count), ` ${OUTCOME[outcome].toLowerCase()}`));
  const unit = r.rhythm ? r.rhythm.unit : 'month';
  return h('section', null,
    h('h2', null, "Pull requests to other people's repositories"),
    h('ul', { class: 'legend' }, legend('merged', p.merged), legend('closed', p.closedUnmerged), legend('open', p.open)),
    rows.length > 0 && h('div', { class: 'rhythm' }, rows.map((row) => row.gap
      ? h('p', { class: 'gap' }, `Nothing for ${row.gap} ${row.unit}s`)
      : h('div', { class: 'row' }, h('span', { class: 'when' }, row.label), h('span', { class: 'track' }, row.items.map(square))))),
    h('p', { class: 'small' },
      rows.length === 0
        ? 'None yet.'
        : `Each square is one pull request, placed in the ${unit} it was opened. Select a square to open it.${p.total > r.sampleSize ? ` The squares show the newest ${r.sampleSize}; the counts cover all ${p.total}.` : ''}`),
  );
}

function facts(r) {
  const p = r.prs;
  const fact = (label, value, note) => h('div', null, h('dt', null, label), h('dd', null, value, note && h('span', null, ` ${note}`)));
  return h('dl', { class: 'facts' },
    fact('Merge rate', p.mergeRate === null ? 'n/a' : `${Math.round(p.mergeRate * 100)}%`, p.decided ? `of ${p.decided} decided` : 'nothing decided yet'),
    fact('Last 7 days', r.recent.last7, `opened, in ${r.recent.repos7} ${r.recent.repos7 === 1 ? 'repository' : 'repositories'}`),
    fact('Last 30 days', r.recent.last30, `opened, in ${r.recent.repos30} ${r.recent.repos30 === 1 ? 'repository' : 'repositories'}`),
    r.inRepo && fact(`In ${r.repo}`, r.inRepo.total, `opened, ${r.inRepo.merged} merged`),
  );
}

function repos(r) {
  if (!r.topRepos.length) return null;
  return h('section', null,
    h('h2', null, 'Where the recent work went'),
    h('table', null,
      h('thead', null, h('tr', null, h('th', null, 'Repository'), h('th', { class: 'num' }, 'Merged'), h('th', { class: 'num' }, 'Closed'), h('th', { class: 'num' }, 'Open'))),
      h('tbody', null, r.topRepos.map((t) => h('tr', null,
        h('td', null, link(`https://github.com/${t.repo}/pulls?q=is%3Apr+author%3A${encodeURIComponent(r.login)}`, t.repo)),
        h('td', { class: 'num' }, t.merged), h('td', { class: 'num' }, t.closedUnmerged), h('td', { class: 'num' }, t.open)))),
    ),
  );
}

function firstPrs(r) {
  if (!r.firstPrs.length) return null;
  return h('section', null,
    h('h2', null, 'How they started'),
    h('ul', { class: 'prs' }, r.firstPrs.map((pr) => h('li', null,
      h('span', { class: 'tag', 'data-kind': pr.outcome === 'merged' ? 'good' : 'note' }, pr.outcome === 'closed' ? 'Closed' : OUTCOME[pr.outcome]),
      h('span', null, link(pr.url, pr.title, { class: 'title' }), ' ', h('span', { class: 'where' }, `${pr.repo}, ${date(pr.createdAt)}`))))),
  );
}

function render(r) {
  const parts = [identity(r), verdict(r)];
  if (r.prs) parts.push(behaviour(r), trackRecord(r), facts(r), repos(r), firstPrs(r));
  result.replaceChildren(...parts.filter(Boolean));
}

function explain(err) {
  if (err.kind === 'not-found') return 'GitHub has no such user or pull request. Check the spelling.';
  if (err.kind === 'auth') return 'GitHub rejected the token. Remove it under Options, or paste a fresh one.';
  if (err.kind === 'rate-limit') {
    const when = err.resetAt ? ` Try again after ${err.resetAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ' Try again in a minute';
    return `GitHub's free limit is used up for now.${when}, or add a GitHub token under Options to raise the limit.`;
  }
  return err.message || 'Something went wrong while asking GitHub.';
}

async function run() {
  const query = parseInput(who.value);
  if (!query) {
    say('Enter a GitHub username (like octocat) or a pull request link.', true);
    return;
  }
  const repo = repoField.value.trim();
  if (repo) {
    query.repo = parseRepo(repo);
    if (!query.repo) {
      say('Write your repository as owner/name, for example sympy/sympy.', true);
      return;
    }
  }
  const token = tokenField.value.trim();
  if (token) sessionStorage.setItem('kyc-token', token);
  else sessionStorage.removeItem('kyc-token');

  button.disabled = true;
  say('Asking GitHub…');
  try {
    const report = await lookup(query, { token: token || undefined });
    if (report.repo && !repo) repoField.value = report.repo;
    render(report);
    say('');
    const params = new URLSearchParams({ q: who.value.trim() });
    if (repo) params.set('repo', repo);
    history.replaceState(null, '', `#${params}`);
  } catch (err) {
    result.replaceChildren();
    say(explain(err), true);
  } finally {
    button.disabled = false;
  }
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  run();
});

// Restore a shared link like #q=octocat&repo=owner/name.
tokenField.value = sessionStorage.getItem('kyc-token') || '';
const params = new URLSearchParams(location.hash.slice(1));
if (params.get('q')) {
  who.value = params.get('q');
  repoField.value = params.get('repo') || '';
  run();
}
