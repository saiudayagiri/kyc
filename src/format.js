// Plain-text and Markdown versions of a report, for the CLI and the Action.

const MARK = { good: '+', caution: '!', note: '-' };
const percent = (x) => (x === null ? 'n/a' : `${Math.round(x * 100)}%`);

function lines(report) {
  const out = [];
  const who = report.name ? `${report.name} (@${report.login})` : `@${report.login}`;
  out.push({ head: `${who}: ${report.headline}` });
  out.push({ text: `Account age: ${report.accountAge}. Followers: ${report.followers}. Public repositories: ${report.publicRepos}.` });

  if (report.prs) {
    const p = report.prs;
    out.push({
      text: `Pull requests to other people's repositories: ${p.total} (${p.merged} merged, ${p.closedUnmerged} closed without merging, ${p.open} open). Merge rate: ${percent(p.mergeRate)}.`,
    });
    const r = report.recent;
    out.push({ text: `Last 7 days: ${r.last7} opened across ${r.repos7} repositories. Last 30 days: ${r.last30} across ${r.repos30}.` });
  }
  if (report.inRepo) {
    const i = report.inRepo;
    out.push({ text: `In ${report.repo}: ${i.total} pull requests (${i.merged} merged, ${i.closedUnmerged} closed without merging, ${i.open} open).` });
  }
  for (const f of report.flags) out.push({ flag: f });
  for (const p of report.patterns) out.push({ pattern: p });
  if (report.topRepos.length) {
    out.push({ text: `Most recent work in: ${report.topRepos.map((t) => `${t.repo} (${t.merged}/${t.total} merged)`).join(', ')}.` });
  }
  return out;
}

export function toText(report) {
  return lines(report)
    .map((l) => (l.head ? `${l.head}\n` : l.flag ? `  [${MARK[l.flag.kind]}] ${l.flag.text}` : l.pattern ? `  ${l.pattern.label}: ${l.pattern.text}` : l.text))
    .join('\n');
}

export function toMarkdown(report) {
  const icon = { good: '🟢', caution: '🟠', note: '⚪' };
  const body = lines(report)
    .map((l) => (l.head ? `### ${l.head}\n` : l.flag ? `- ${icon[l.flag.kind]} ${l.flag.text}` : l.pattern ? `- **${l.pattern.label}.** ${l.pattern.text}` : `${l.text}\n`))
    .join('\n');
  return `${body}\n\n<sub>Public GitHub data read by [Know Your Contributor](https://github.com/saiudayagiri/kyc). These are facts to help a reviewer, not a verdict on the person.</sub>`;
}
