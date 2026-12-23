// GitHub Action entry point. Reads the pull request from the event, looks up
// its author, writes the report to the job summary, and (only if asked) posts
// it as a comment.
import { readFileSync, appendFileSync } from 'node:fs';
import { createClient, collect, analyze, toMarkdown } from '../src/index.js';

const input = (name, fallback) => process.env[`INPUT_${name.toUpperCase()}`] || fallback;
const MARKER = '<!-- know-your-contributor -->';

const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
const pull = event.pull_request;
if (!pull) {
  console.log('This event has no pull request; nothing to do.');
  process.exit(0);
}

const token = input('github-token', process.env.GITHUB_TOKEN);
const commentMode = input('comment', 'never'); // never | caution | always
const repo = event.repository.full_name;
const client = createClient({ token, baseUrl: process.env.GITHUB_API_URL || 'https://api.github.com' });

const setOutput = (name, value) => {
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${value}\n`);
};

// People who already have a role in the repository need no lookup.
if (['OWNER', 'MEMBER', 'COLLABORATOR'].includes(pull.author_association)) {
  console.log(`@${pull.user.login} is ${pull.author_association.toLowerCase()} here; skipping.`);
  setOutput('level', 'known');
  process.exit(0);
}

const report = analyze(await collect(client, { login: pull.user.login, repo }));
const markdown = toMarkdown(report);
console.log(markdown);
setOutput('level', report.level);
setOutput('report', JSON.stringify(report));
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${markdown}\n`);

const shouldComment = commentMode === 'always' || (commentMode === 'caution' && report.level === 'caution');
if (shouldComment) {
  const body = `${MARKER}\n${markdown}`;
  const comments = await client.get(`/repos/${repo}/issues/${pull.number}/comments`, { per_page: 100 });
  const mine = comments.find((c) => c.body && c.body.startsWith(MARKER));
  if (mine) await client.patch(`/repos/${repo}/issues/comments/${mine.id}`, { body });
  else await client.post(`/repos/${repo}/issues/${pull.number}/comments`, { body });
}
