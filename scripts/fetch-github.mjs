#!/usr/bin/env node
// Writes data/github.json: contribution counts per calendar year + public repos.
// Run by .github/workflows/github-data.yml once a day. To run it locally:
//   GITHUB_TOKEN=$(gh auth token) node scripts/fetch-github.mjs
// The output has no timestamp, so the workflow only commits when something changed.
import { writeFileSync, mkdirSync } from 'node:fs';

const LOGIN = process.env.GH_LOGIN || 'BacZemin';
const TOKEN = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
if (!TOKEN) { console.error('GITHUB_TOKEN is not set'); process.exit(1); }

async function gql(query, variables = {}) {
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { Authorization: `bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  const body = await res.json();
  if (!res.ok || body.errors) throw new Error(JSON.stringify(body.errors || body));
  return body.data;
}

const { user } = await gql(`query($login: String!) {
  user(login: $login) {
    contributionsCollection { contributionYears }
    repositories(first: 100, ownerAffiliations: OWNER, privacy: PUBLIC, isFork: false,
                 orderBy: { field: PUSHED_AT, direction: DESC }) {
      nodes { name description url homepageUrl stargazerCount pushedAt primaryLanguage { name } }
    }
  }
}`, { login: LOGIN });

const years = [];
for (const year of user.contributionsCollection.contributionYears.sort((a, b) => b - a)) {
  const { user: u } = await gql(`query($login: String!, $from: DateTime!, $to: DateTime!) {
    user(login: $login) {
      contributionsCollection(from: $from, to: $to) {
        contributionCalendar { totalContributions weeks { contributionDays { date contributionCount } } }
      }
    }
  }`, { login: LOGIN, from: `${year}-01-01T00:00:00Z`, to: `${year}-12-31T23:59:59Z` });
  const cal = u.contributionsCollection.contributionCalendar;
  const days = cal.weeks.flatMap((w) => w.contributionDays).filter((d) => d.date.startsWith(String(year)));
  // counts[i] is the number of contributions on Jan 1 + i days
  years.push({ year, total: cal.totalContributions, counts: days.map((d) => d.contributionCount) });
}

const repos = user.repositories.nodes.map((r) => ({
  name: r.name,
  description: r.description || '',
  url: r.url,
  homepage: r.homepageUrl || '',
  language: r.primaryLanguage?.name || '',
  stars: r.stargazerCount,
  pushed: r.pushedAt.slice(0, 10),
}));

mkdirSync('data', { recursive: true });
writeFileSync('data/github.json', JSON.stringify({ login: LOGIN, years, repos }) + '\n');
console.log(`data/github.json: ${years.map((y) => `${y.year}=${y.total}`).join(' ')}, ${repos.length} repos`);
