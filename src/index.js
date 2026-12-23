import { createClient } from './github.js';
import { collect } from './collect.js';
import { analyze } from './signals.js';

export { createClient, GitHubError } from './github.js';
export { collect, parseInput, parseRepo } from './collect.js';
export { analyze, LEVELS, humanAge } from './signals.js';
export { describeBehaviour, kindOf, humanDuration } from './behaviour.js';
export { THRESHOLDS } from './thresholds.js';
export { toText, toMarkdown } from './format.js';

// One call: look a contributor up and get the report.
// query: { login } or { pr: { owner, repo, number } }, plus optional repo.
export async function lookup(query, { token, fetch, now, thresholds } = {}) {
  const client = createClient({ token, fetch });
  return analyze(await collect(client, query), { now, thresholds });
}
