import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const profileDir = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(profileDir, '..');
const config = JSON.parse(await readFile(resolve(profileDir, 'config.json'), 'utf8'));
const token = process.env.GITHUB_TOKEN;

if (!token) {
  console.log('GITHUB_TOKEN is not set; fetch skipped and any existing data is unchanged.');
  process.exit(0);
}

const end = new Date();
const start = new Date(end);
start.setUTCDate(start.getUTCDate() - 364);
const from = `${start.toISOString().slice(0, 10)}T00:00:00Z`;
const to = `${end.toISOString().slice(0, 10)}T23:59:59Z`;

const query = `
  query ProfileData($login: String!, $from: DateTime!, $to: DateTime!, $after: String) {
    user(login: $login) {
      login
      url
      followers { totalCount }
      contributionsCollection(from: $from, to: $to) {
        totalCommitContributions
        totalPullRequestContributions
        totalIssueContributions
        contributionCalendar {
          totalContributions
          weeks {
            contributionDays { date contributionCount weekday }
          }
        }
      }
      repositories(
        first: 25
        after: $after
        ownerAffiliations: OWNER
        privacy: PUBLIC
        isFork: false
        orderBy: { field: NAME, direction: ASC }
      ) {
        totalCount
        pageInfo { hasNextPage endCursor }
        nodes {
          name
          url
          description
          stargazerCount
          primaryLanguage { name color }
          languages(first: 100, orderBy: { field: SIZE, direction: DESC }) {
            edges { size node { name color } }
          }
        }
      }
    }
  }
`;

async function fetchPage(after) {
  const response = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'User-Agent': 'github-profile-cards'
    },
    body: JSON.stringify({
      query,
      variables: { login: config.username, from, to, after }
    })
  });

  if (!response.ok) {
    throw new Error(`GitHub GraphQL request failed (${response.status} ${response.statusText}).`);
  }

  const result = await response.json();
  if (result.errors?.length) {
    throw new Error(`GitHub GraphQL error: ${result.errors.map((error) => error.message).join('; ')}`);
  }
  if (!result.data?.user) {
    throw new Error(`GitHub user "${config.username}" was not found or is not accessible.`);
  }
  return result.data.user;
}

const firstPage = await fetchPage(null);
const repositories = [...firstPage.repositories.nodes];
let pageInfo = firstPage.repositories.pageInfo;
let user = firstPage;

while (pageInfo.hasNextPage) {
  user = await fetchPage(pageInfo.endCursor);
  repositories.push(...user.repositories.nodes);
  pageInfo = user.repositories.pageInfo;
}

const languageTotals = new Map();
for (const repository of repositories) {
  for (const { size, node } of repository.languages.edges) {
    const current = languageTotals.get(node.name) ?? { bytes: 0, color: node.color };
    current.bytes += size;
    current.color ||= node.color;
    languageTotals.set(node.name, current);
  }
}

const collection = firstPage.contributionsCollection;
const calendar = collection.contributionCalendar.weeks
  .flatMap((week) => week.contributionDays)
  .filter((day) => day.date >= from.slice(0, 10) && day.date <= to.slice(0, 10));
const payload = {
  source: 'github',
  fetchedAt: new Date().toISOString(),
  dateRange: { from, to },
  username: firstPage.login,
  profileUrl: firstPage.url,
  metrics: {
    commits: collection.totalCommitContributions,
    pullRequests: collection.totalPullRequestContributions,
    issues: collection.totalIssueContributions,
    stars: repositories.reduce((sum, repository) => sum + repository.stargazerCount, 0),
    repositories: firstPage.repositories.totalCount,
    followers: firstPage.followers.totalCount
  },
  calendar,
  languages: [...languageTotals.entries()]
    .map(([name, info]) => ({ name, bytes: info.bytes, color: info.color }))
    .sort((a, b) => b.bytes - a.bytes),
  repositories: repositories.map(({ name, url, description, stargazerCount, primaryLanguage }) => ({
    name,
    url,
    description,
    stars: stargazerCount,
    language: primaryLanguage?.name ?? null,
    languageColor: primaryLanguage?.color ?? null
  }))
};

const outputPath = resolve(profileDir, 'data', 'github.json');
await mkdir(dirname(outputPath), { recursive: true });
await writeFile(outputPath, `${JSON.stringify(payload, null, 2)}\n`);
console.log(`Saved public GitHub profile data to ${outputPath}`);
