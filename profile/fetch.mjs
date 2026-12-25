import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const profileDir = dirname(fileURLToPath(import.meta.url));
const config = JSON.parse(await readFile(resolve(profileDir, 'config.json'), 'utf8'));
const token = process.env.GITHUB_TOKEN;
const outputPath = resolve(profileDir, 'data', 'github.json');

if (!token) {
  console.log('GITHUB_TOKEN is not set; fetch skipped and existing data was preserved.');
  process.exit(0);
}

const end = new Date();
const start = new Date(end);
start.setUTCDate(start.getUTCDate() - 364);
const from = `${start.toISOString().slice(0, 10)}T00:00:00Z`;
const to = `${end.toISOString().slice(0, 10)}T23:59:59Z`;

async function graphql(query, variables) {
  const response = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'User-Agent': 'github-profile-cards'
    },
    body: JSON.stringify({ query, variables })
  });
  if (!response.ok) {
    const retryAfter = response.headers.get('retry-after');
    throw new Error(`GitHub GraphQL failed (${response.status}${retryAfter ? `; retry after ${retryAfter}s` : ''}).`);
  }
  const result = await response.json();
  if (result.errors?.length) {
    throw new Error(`GitHub GraphQL error: ${result.errors.map((error) => error.message).join('; ')}`);
  }
  return result.data;
}

try {
  const identity = await graphql(
    'query Identity($login:String!) { user(login:$login) { id login url } }',
    { login: config.username }
  );
  const user = identity?.user;
  if (!user) throw new Error(`GitHub user "${config.username}" was not found.`);

  const query = `
    query ProfileData($login:String!, $from:DateTime!, $to:DateTime!, $after:String, $authorId:ID!) {
      user(login:$login) {
        followers { totalCount }
        contributionsCollection(from:$from, to:$to) {
          totalCommitContributions
          totalPullRequestContributions
          totalIssueContributions
          contributionCalendar {
            totalContributions
            weeks { contributionDays { date contributionCount } }
          }
        }
        repositories(first:100, after:$after, ownerAffiliations:OWNER, privacy:PUBLIC, isFork:false,
          orderBy:{field:NAME,direction:ASC}) {
          totalCount
          pageInfo { hasNextPage endCursor }
          nodes {
            name url description stargazerCount
            primaryLanguage { name color }
            defaultBranchRef {
              name
              target {
                ... on Commit {
                  history(first:6, author:{id:$authorId}) {
                    nodes { oid messageHeadline committedDate }
                  }
                }
              }
            }
            languages(first:100, orderBy:{field:SIZE,direction:DESC}) {
              edges { size node { name color } }
            }
          }
        }
      }
    }
  `;

  let page = await graphql(query, {
    login: config.username,
    from,
    to,
    after: null,
    authorId: user.id
  });
  let profile = page.user;
  if (!profile) throw new Error('GitHub profile data was incomplete.');

  const repositories = [...profile.repositories.nodes];
  let pageInfo = profile.repositories.pageInfo;
  while (pageInfo.hasNextPage) {
    page = await graphql(query, {
      login: config.username,
      from,
      to,
      after: pageInfo.endCursor,
      authorId: user.id
    });
    if (!page.user) throw new Error('A repository page was incomplete.');
    repositories.push(...page.user.repositories.nodes);
    pageInfo = page.user.repositories.pageInfo;
  }

  const calendar = profile.contributionsCollection.contributionCalendar.weeks
    .flatMap((week) => week.contributionDays)
    .filter((day) => day.date >= from.slice(0, 10) && day.date <= to.slice(0, 10));

  const languageTotals = new Map();
  for (const repository of repositories) {
    for (const { size, node } of repository.languages?.edges ?? []) {
      const current = languageTotals.get(node.name) ?? { bytes: 0, color: node.color };
      current.bytes += size;
      current.color ||= node.color;
      languageTotals.set(node.name, current);
    }
  }

  const commits = repositories
    .flatMap((repository) => {
      const branch = repository.defaultBranchRef;
      return (branch?.target?.history?.nodes ?? []).map((commit) => ({
        hash: commit.oid.slice(0, 7),
        oid: commit.oid,
        repository: repository.name,
        branch: branch.name,
        message: commit.messageHeadline,
        committedAt: commit.committedDate,
        url: `${repository.url}/commit/${commit.oid}`
      }));
    })
    .sort((a, b) => b.committedAt.localeCompare(a.committedAt))
    .slice(0, 6);

  function calculateStreaks(days) {
    let longest = { count: 0, start: null, end: null };
    let run = { count: 0, start: null, end: null };
    for (const day of days) {
      if (day.contributionCount > 0) {
        if (run.count === 0) run.start = day.date;
        run.count += 1;
        run.end = day.date;
        if (run.count > longest.count) longest = { ...run };
      } else {
        run = { count: 0, start: null, end: null };
      }
    }

    let current = { count: 0, start: null, end: null };
    for (let index = days.length - 1; index >= 0 && days[index].contributionCount > 0; index -= 1) {
      if (current.count === 0) current.end = days[index].date;
      current.start = days[index].date;
      current.count += 1;
    }
    return { current, longest };
  }
  const streaks = calculateStreaks(calendar);

  const payload = {
    source: 'github',
    fetchedAt: new Date().toISOString(),
    dateRange: { from, to },
    username: user.login,
    profileUrl: user.url,
    metrics: {
      commits: profile.contributionsCollection.totalCommitContributions,
      pullRequests: profile.contributionsCollection.totalPullRequestContributions,
      issues: profile.contributionsCollection.totalIssueContributions,
      stars: repositories.reduce((sum, repository) => sum + repository.stargazerCount, 0),
      repositories: profile.repositories.totalCount,
      followers: profile.followers.totalCount
    },
    streaks,
    totalContributions: profile.contributionsCollection.contributionCalendar.totalContributions,
    calendar,
    commits,
    languages: [...languageTotals.entries()]
      .map(([name, info]) => ({ name, bytes: info.bytes, color: info.color }))
      .sort((a, b) => b.bytes - a.bytes),
    repositories: repositories.map((repository) => ({
      name: repository.name,
      url: repository.url,
      description: repository.description,
      stars: repository.stargazerCount,
      language: repository.primaryLanguage?.name ?? null,
      languageColor: repository.primaryLanguage?.color ?? null
    }))
  };

  await mkdir(dirname(outputPath), { recursive: true });
  const temporaryPath = `${outputPath}.tmp`;
  await writeFile(temporaryPath, `${JSON.stringify(payload, null, 2)}\n`);
  await rename(temporaryPath, outputPath);
  console.log(`Saved public GitHub profile data to ${outputPath}`);
} catch (error) {
  console.error(`GitHub fetch failed: ${error.message}`);
  console.log('Previous valid github.json was preserved.');
}
