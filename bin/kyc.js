#!/usr/bin/env node
import { lookup, parseInput, parseRepo, toText, toMarkdown } from '../src/index.js';

const USAGE = `Know Your Contributor

Usage:
  kyc <username | profile link | pull request link | owner/repo#number> [options]

Options:
  --repo owner/name   also show the contributor's history in this repository
  --json              print the full report as JSON
  --markdown          print the report as Markdown
  -h, --help          show this help

Set GITHUB_TOKEN to raise GitHub's rate limit. No token is needed for a few lookups.`;

const args = process.argv.slice(2);
if (!args.length || args.includes('-h') || args.includes('--help')) {
  console.log(USAGE);
  process.exit(args.length ? 0 : 1);
}

let target;
let repo;
let format = 'text';
for (let i = 0; i < args.length; i++) {
  const arg = args[i];
  if (arg === '--repo') repo = args[++i];
  else if (arg === '--json') format = 'json';
  else if (arg === '--markdown') format = 'markdown';
  else if (!target) target = arg;
}

const query = parseInput(target);
if (!query) {
  console.error(`"${target}" is not a GitHub username, profile link or pull request link.`);
  process.exit(1);
}
if (repo) {
  query.repo = parseRepo(repo);
  if (!query.repo) {
    console.error(`"${repo}" is not a repository. Write it as owner/name.`);
    process.exit(1);
  }
}

try {
  const report = await lookup(query, { token: process.env.GITHUB_TOKEN || process.env.GH_TOKEN });
  if (format === 'json') console.log(JSON.stringify(report, null, 2));
  else console.log(format === 'markdown' ? toMarkdown(report) : toText(report));
} catch (err) {
  if (err.kind === 'not-found') console.error('GitHub has no such user or pull request.');
  else if (err.kind === 'rate-limit') {
    const when = err.resetAt ? ` Try again after ${err.resetAt.toLocaleTimeString()}.` : '';
    console.error(`GitHub rate limit reached.${when} Setting GITHUB_TOKEN raises the limit.`);
  } else console.error(err.message);
  process.exit(2);
}
