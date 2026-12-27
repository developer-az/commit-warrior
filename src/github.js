/**
 * Fetch professional GitHub engineering stats for a username.
 * Uses GraphQL when a token is available; falls back to REST for public data.
 */

const GITHUB_API = "https://api.github.com";
const GITHUB_GRAPHQL = "https://api.github.com/graphql";

const cache = new Map();
/** @type {Map<string, Promise<object>>} */
const inFlight = new Map();
const CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes
const PARTIAL_CACHE_TTL_MS = 120 * 1000; // partial snapshots refresh quickly
const STALE_TTL_MS = 24 * 60 * 60 * 1000; // keep last good snapshot for a day
const REQUEST_TIMEOUT_MS = 10000;
const COLLAB_TIMEOUT_MS = 2000;

/** When a configured token returns 401, stop attaching it and use public REST. */
let tokenRevoked = false;
/** Test-only clock offset so cache TTLs can be exercised without waiting. */
let clockOffsetMs = 0;

function nowMs() {
  return Date.now() + clockOffsetMs;
}

function getToken() {
  if (tokenRevoked) return "";
  return process.env.GITHUB_TOKEN || process.env.GH_TOKEN || "";
}

function revokeToken(reason) {
  if (tokenRevoked) return;
  if (process.env.GITHUB_TOKEN || process.env.GH_TOKEN) {
    tokenRevoked = true;
    console.warn(
      `[commit-warrior] GitHub token rejected (${reason}). Falling back to public REST.`
    );
  }
}

function authHeaders({ allowAuth = true } = {}) {
  const headers = {
    Accept: "application/vnd.github+json",
    "User-Agent": "CommitWarrior-Stats/2.0",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  const token = allowAuth ? getToken() : "";
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

async function ghFetch(url, options = {}) {
  const {
    signal: externalSignal,
    timeoutMs = REQUEST_TIMEOUT_MS,
    ...rest
  } = options;
  const attempt = async (allowAuth) => {
    const signal = externalSignal || AbortSignal.timeout(timeoutMs);
    const res = await fetch(url, {
      ...rest,
      signal,
      headers: {
        ...authHeaders({ allowAuth }),
        ...(rest.headers || {}),
      },
    });
    return res;
  };

  let res = await attempt(true);
  // Bad/expired token must not brick public REST lookups
  if (res.status === 401 && getToken()) {
    revokeToken("401 from GitHub API");
    res = await attempt(false);
  }

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    const err = new Error(
      `GitHub API ${res.status}: ${body.slice(0, 200) || res.statusText}`
    );
    err.status = res.status;
    throw err;
  }
  return res.json();
}

async function graphql(query, variables = {}) {
  const token = getToken();
  if (!token) {
    const err = new Error("GITHUB_TOKEN required for GraphQL stats");
    err.status = 401;
    throw err;
  }
  let data;
  try {
    data = await ghFetch(GITHUB_GRAPHQL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query, variables }),
    });
  } catch (err) {
    if (err.status === 401) revokeToken(err.message);
    throw err;
  }
  if (data.errors?.length) {
    const msg = data.errors.map((e) => e.message).join("; ");
    const err = new Error(msg);
    const lower = msg.toLowerCase();
    err.status =
      lower.includes("could not resolve") || lower.includes("not found")
        ? 404
        : 400;
    throw err;
  }
  return data.data || {};
}

function cacheGet(key) {
  const hit = cache.get(key);
  if (!hit) return null;
  // Expired-fresh entries stay around as stale snapshots until staleUntil.
  if (nowMs() > hit.expires) return null;
  return hit.value;
}

/** Last good snapshot, even when past the fresh TTL (stale-while-revalidate). */
function cacheGetStale(key) {
  const hit = cache.get(key);
  if (!hit) return null;
  if (nowMs() > hit.staleUntil) {
    cache.delete(key);
    return null;
  }
  return hit.value;
}

function ttlForValue(value) {
  return value && (value.partial === true || value.missing) ? PARTIAL_CACHE_TTL_MS : CACHE_TTL_MS;
}

/**
 * Stores a result and returns the one to show. A result with failed lookups
 * (`missing`) never replaces a complete one; that is kept and retried soon.
 */
function cacheSet(key, value, ttlMs = ttlForValue(value)) {
  const now = nowMs();
  const before = value?.missing && cacheGetStale(key);
  if (before && !before.missing) {
    cache.get(key).expires = now + ttlMs;
    return before;
  }
  cache.set(key, {
    value,
    expires: now + ttlMs,
    staleUntil: now + STALE_TTL_MS,
  });
  return value;
}

/**
 * Fresh cache -> stale-while-revalidate -> in-flight dedupe -> loader.
 * @template T
 * @param {string} key
 * @param {() => Promise<T>} loader
 * @returns {Promise<T>}
 */
function cachedFetch(key, loader) {
  const cached = cacheGet(key);
  if (cached) return Promise.resolve(cached);

  const stale = cacheGetStale(key);
  if (stale) {
    if (!inFlight.has(key)) {
      const refresh = Promise.resolve()
        .then(loader)
        .then((fresh) => cacheSet(key, fresh))
        .catch(() => null)
        .finally(() => inFlight.delete(key));
      inFlight.set(key, refresh);
    }
    return Promise.resolve(stale);
  }

  const pending = inFlight.get(key);
  if (pending) return pending;

  const work = Promise.resolve()
    .then(loader)
    .then((fresh) => cacheSet(key, fresh))
    .finally(() => inFlight.delete(key));
  inFlight.set(key, work);
  return work;
}

const LOGIN_RE = /^[a-zA-Z0-9](?:[a-zA-Z0-9]|-(?=[a-zA-Z0-9])){0,38}$/;

function normalizeLogin(username) {
  const login = String(username || "")
    .trim()
    .replace(/^@/, "");
  if (!LOGIN_RE.test(login)) {
    const err = new Error("Invalid GitHub username");
    err.status = 400;
    throw err;
  }
  return login;
}

function userNotFoundError(username) {
  const err = new Error(`User "${username}" not found`);
  err.status = 404;
  return err;
}

/**
 * Build a commit-search query. Window is always author-date based when bounded.
 * Unbounded = all indexed public commits attributed to the user (typically default branches).
 * @param {string} username
 * @param {{ since?: string, until?: string }} [range] YYYY-MM-DD
 */
function buildCommitSearchQuery(username, range = {}) {
  let q = `author:${username}`;
  const { since, until } = range;
  if (since || until) {
    q += ` author-date:${since || "*"}..${until || "*"}`;
  }
  return q;
}

/** A search that gave up halfway may report 0; that says nothing. */
function searchTotal(data) {
  if (!data.total_count && (data.incomplete_results || data.total_count == null)) {
    throw new Error("GitHub search gave no answer");
  }
  return data.total_count;
}

async function searchCommitCount(username, range, options = {}) {
  const q = buildCommitSearchQuery(username, range);
  const data = await ghFetch(
    `${GITHUB_API}/search/commits?q=${encodeURIComponent(q)}&per_page=1`,
    options
  );
  return searchTotal(data);
}

// ---------------------------------------------------------------------------
// Contribution calendar
// ---------------------------------------------------------------------------

async function fetchCalendarGraphQL(username) {
  const data = await graphql(
    `query($login: String!) {
      user(login: $login) {
        name
        login
        contributionsCollection {
          contributionCalendar {
            totalContributions
            weeks {
              contributionDays {
                date
                contributionCount
                contributionLevel
              }
            }
          }
        }
      }
    }`,
    { login: username }
  );
  const user = data.user;
  if (!user) throw userNotFoundError(username);
  const { calendarFromGraphQL, computeStreaks } = require("./streak");
  const parsed = calendarFromGraphQL(user.contributionsCollection);
  return {
    name: user.name || user.login || username,
    login: user.login || username,
    days: parsed.days,
    total: parsed.total,
    streak: computeStreaks(parsed.days),
    source: "graphql",
  };
}

async function fetchCalendarHTML(username) {
  const { utcToday } = require("./streak");
  const to = utcToday();
  const res = await fetch(
    `https://github.com/users/${encodeURIComponent(username)}/contributions?to=${to}`,
    {
      headers: {
        Accept: "text/html",
        "User-Agent": "CommitWarrior-Stats/2.0",
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    }
  );
  if (res.status === 404) {
    throw userNotFoundError(username);
  }
  if (!res.ok) {
    const err = new Error(`GitHub contributions page ${res.status}`);
    err.status = res.status;
    throw err;
  }
  const html = await res.text();
  const { parseContributionsHtml, computeStreaks } = require("./streak");
  const parsed = parseContributionsHtml(html);
  if (!parsed.days.length) {
    throw new Error("Could not parse contribution calendar");
  }
  const streak = computeStreaks(parsed.days);
  // Prefer GitHub's yearly heading over estimated cell counts
  streak.total = parsed.total;
  return {
    name: username,
    login: username,
    days: parsed.days,
    total: parsed.total,
    streak,
    source: "html",
  };
}

async function loadContributionCalendar(login) {
  if (getToken()) {
    try {
      return await fetchCalendarGraphQL(login);
    } catch (err) {
      if (err.status === 404) throw err;
      return fetchCalendarHTML(login);
    }
  }
  return fetchCalendarHTML(login);
}

async function fetchContributionCalendar(username) {
  const login = normalizeLogin(username);
  const key = `cal:${login.toLowerCase()}`;
  return cachedFetch(key, () => loadContributionCalendar(login));
}

// ---------------------------------------------------------------------------
// Owned repositories / top languages
// ---------------------------------------------------------------------------

const OWNED_REPOS_QUERY = `query($login: String!, $cursor: String) {
  user(login: $login) {
    repositories(
      first: 100
      after: $cursor
      ownerAffiliations: OWNER
      orderBy: { field: STARGAZERS, direction: DESC }
      isFork: false
    ) {
      totalCount
      nodes {
        name
        stargazerCount
        languages(first: 10, orderBy: { field: SIZE, direction: DESC }) {
          edges {
            size
            node {
              name
              color
            }
          }
        }
      }
      pageInfo {
        hasNextPage
        endCursor
      }
    }
  }
}`;

const LANG_COLORS = {
  JavaScript: "#f1e05a",
  TypeScript: "#3178c6",
  Python: "#3572A5",
  Go: "#00ADD8",
  Rust: "#dea584",
  Java: "#b07219",
  "C++": "#f34b7d",
  C: "#555555",
  Ruby: "#701516",
  PHP: "#4F5D95",
  Swift: "#F05138",
  Kotlin: "#A97BFF",
  Shell: "#89e051",
  HTML: "#e34c26",
  CSS: "#563d7c",
};

function addLanguageBytes(langBytes, edge) {
  const name = edge?.node?.name;
  if (!name) return;
  langBytes[name] = langBytes[name] || {
    name,
    color: edge.node.color,
    bytes: 0,
  };
  langBytes[name].bytes += edge.size || 0;
}

function topLanguagesFromBytes(langBytes) {
  const languages = Object.values(langBytes)
    .sort((a, b) => b.bytes - a.bytes)
    .slice(0, 10);
  const totalLangBytes = languages.reduce((s, l) => s + l.bytes, 0) || 1;
  return languages.map((l) => ({
    name: l.name,
    color: l.color || "#8b949e",
    bytes: l.bytes,
    percent: Math.round((l.bytes / totalLangBytes) * 1000) / 10,
  }));
}

async function loadOwnedReposGraphQL(login, { maxPages = 1 } = {}) {
  let totalStars = 0;
  let publicRepos = 0;
  let cursor = null;
  const langBytes = {};

  // Embed cards default to one fast page; dashboard/full stats use up to 5.
  for (let page = 0; page < maxPages; page += 1) {
    const data = await graphql(OWNED_REPOS_QUERY, { login, cursor });
    const user = data.user;
    if (!user) throw userNotFoundError(login);
    const repos = user.repositories;
    if (!repos) throw new Error("GitHub GraphQL returned no repositories");
    if (page === 0) publicRepos = repos.totalCount || 0;

    for (const repo of repos.nodes || []) {
      totalStars += repo.stargazerCount || 0;
      for (const edge of repo.languages?.edges || []) {
        addLanguageBytes(langBytes, edge);
      }
    }

    if (!repos.pageInfo?.hasNextPage) break;
    cursor = repos.pageInfo.endCursor;
    if (!cursor) break;
  }

  return {
    totalStars,
    publicRepos,
    topLanguages: topLanguagesFromBytes(langBytes),
  };
}

async function loadOwnedReposREST(login) {
  const encoded = encodeURIComponent(login);
  const fetchPage = (page) =>
    ghFetch(
      `${GITHUB_API}/users/${encoded}/repos?per_page=100&page=${page}&type=owner&sort=updated`
    );

  const first = await fetchPage(1);
  const repos = Array.isArray(first) ? [...first] : [];
  let missing;
  if (repos.length >= 100) {
    // Pages 2..5 are independent once page 1 is full, so fetch them together.
    // A transient failure on a later page keeps the pages collected so far.
    const settled = await Promise.allSettled(
      [2, 3, 4, 5].map((page) => fetchPage(page))
    );
    for (const outcome of settled) {
      if (outcome.status === "rejected") {
        missing = ["stars"]; // shown, but too low for a rank
        break;
      }
      const batch = outcome.value;
      if (!Array.isArray(batch) || batch.length === 0) break;
      repos.push(...batch);
      if (batch.length < 100) break;
    }
  }

  const owned = repos.filter((r) => !r.fork);
  let totalStars = 0;
  const langCount = {};
  for (const repo of owned) {
    totalStars += repo.stargazers_count || 0;
    if (repo.language) {
      langCount[repo.language] = (langCount[repo.language] || 0) + 1;
    }
  }

  const totalLang = Object.values(langCount).reduce((a, b) => a + b, 0) || 1;
  const topLanguages = Object.entries(langCount)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([name, count]) => ({
      name,
      color: LANG_COLORS[name] || "#8b949e",
      bytes: count,
      percent: Math.round((count / totalLang) * 1000) / 10,
    }));

  return {
    totalStars,
    publicRepos: owned.length,
    topLanguages,
    ...(missing && { missing }),
  };
}

async function loadOwnedRepos(login, { preferRest = false, maxPages = 1 } = {}) {
  if (!preferRest && getToken()) {
    try {
      return await loadOwnedReposGraphQL(login, { maxPages });
    } catch (err) {
      if (err.status === 404) throw err;
      // Fall back to public REST on bad token / GraphQL failure.
    }
  }
  return loadOwnedReposREST(login);
}

function getOwnedRepos(login, options = {}) {
  const { maxPages = 1 } = options;
  const key =
    maxPages > 1
      ? `repos:${login.toLowerCase()}:full`
      : `repos:${login.toLowerCase()}`;
  return cachedFetch(key, () => loadOwnedRepos(login, options));
}

async function fetchOwnedRepos(username) {
  const login = normalizeLogin(username);
  return getOwnedRepos(login);
}

async function fetchTopLanguages(username) {
  const login = normalizeLogin(username);
  const repos = await getOwnedRepos(login);
  return { topLanguages: repos.topLanguages };
}

// ---------------------------------------------------------------------------
// Collaboration stats (search API, short timeout budget)
// ---------------------------------------------------------------------------

async function searchCount(query, options = {}) {
  const data = await ghFetch(
    `${GITHUB_API}/search/issues?q=${encodeURIComponent(query)}&per_page=1`,
    options
  );
  return searchTotal(data);
}

/** owner/repo from issue/PR search item.repository_url */
function repoFullNameFromIssue(item) {
  const m = String(item?.repository_url || "").match(
    /\/repos\/([^/]+\/[^/]+)$/
  );
  return m ? m[1] : "";
}

async function searchIssueRepoNames(query, { maxPages = 2, signal } = {}) {
  const repos = new Set();
  for (let page = 1; page <= maxPages; page++) {
    const data = await ghFetch(
      `${GITHUB_API}/search/issues?q=${encodeURIComponent(query)}&per_page=100&page=${page}`,
      { signal }
    );
    const items = data.items || [];
    for (const item of items) {
      const name = repoFullNameFromIssue(item);
      if (name) repos.add(name);
    }
    if (items.length < 100) break;
  }
  return repos;
}

async function searchCommitRepoNames(query, { maxPages = 2, signal } = {}) {
  const repos = new Set();
  for (let page = 1; page <= maxPages; page++) {
    const data = await ghFetch(
      `${GITHUB_API}/search/commits?q=${encodeURIComponent(query)}&per_page=100&page=${page}`,
      { signal }
    );
    const items = data.items || [];
    for (const item of items) {
      const name = item.repository?.full_name;
      if (name) repos.add(name);
    }
    if (items.length < 100) break;
  }
  return repos;
}

/**
 * All-time collaboration metrics via search (works with or without a token).
 * Reviews = PRs where the user left a review (includes reviews on own repos).
 * Contributed to = distinct repos the user does not own with public commits,
 * authored issues/PRs, or comments.
 */
async function fetchCollaborationStats(username, { signal, reviews = true } = {}) {
  const [
    totalReviews,
    authoredRepos,
    commentRepos,
    commitRepos,
  ] = await Promise.all([
    reviews ? searchCount(`type:pr reviewed-by:${username}`, { signal }) : null,
    // Issues and pull requests in one search.
    searchIssueRepoNames(`author:${username} -user:${username}`, { signal }),
    searchIssueRepoNames(`commenter:${username} -user:${username}`, { signal }),
    searchCommitRepoNames(`author:${username} -user:${username}`, { signal }),
  ]);

  const repos = new Set([
    ...authoredRepos,
    ...commentRepos,
    ...commitRepos,
  ]);

  return {
    totalReviews,
    contributedTo: repos.size,
    reviewsSource: "search",
    contribSource: "search",
  };
}

/**
 * Give collaboration stats a short wall-clock budget; on failure or timeout
 * callers fall back to GraphQL contribution counts.
 */
async function fetchCollaborationWithBudget(
  username,
  { reviews = true, budgetMs = COLLAB_TIMEOUT_MS } = {}
) {
  const controller = new AbortController();
  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      try {
        controller.abort();
      } catch {
        /* ignore */
      }
      const err = new Error(
        `Collaboration stats timed out after ${budgetMs}ms`
      );
      err.code = "ETIMEDOUT";
      err.status = 504;
      reject(err);
    }, budgetMs);
  });

  try {
    const result = await Promise.race([
      fetchCollaborationStats(username, { signal: controller.signal, reviews }),
      timeoutPromise,
    ]);
    return { ok: true, ...result };
  } catch (err) {
    return { ok: false, error: err };
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------------------------
// Core stats (profile, contributions, repos, collaboration) + rank
// ---------------------------------------------------------------------------

const PROFILE_YEARS_QUERY = `query($login: String!) {
  user(login: $login) {
    name
    login
    avatarUrl
    url
    followers { totalCount }
    pullRequests { totalCount }
    mergedPullRequests: pullRequests(states: MERGED) { totalCount }
    closedPullRequests: pullRequests(states: CLOSED) { totalCount }
    openIssues: issues(states: OPEN) { totalCount }
    closedIssues: issues(states: CLOSED) { totalCount }
    contributionsCollection {
      contributionYears
    }
  }
}`;

function buildYearsQuery(years) {
  const fragments = years
    .map(
      (year) => `y${year}: contributionsCollection(from: "${year}-01-01T00:00:00Z", to: "${year}-12-31T23:59:59Z") {
        totalCommitContributions
        restrictedContributionsCount
        totalPullRequestReviewContributions
      }`
    )
    .join("\n");
  return `query($login: String!) {
    user(login: $login) {
      ${fragments}
    }
  }`;
}

async function loadCoreGraphQL(username, { maxPages = 1 } = {}) {
  // Kick off independence work first: collaboration and repo pagination.
  const collabPromise = fetchCollaborationWithBudget(username);
  const reposPromise = getOwnedRepos(username, { maxPages });
  // Prevent unhandled rejection if the profile query fails before Promise.all.
  reposPromise.catch(() => {});

  const profileData = await graphql(PROFILE_YEARS_QUERY, { login: username });
  const user = profileData.user;
  if (!user) throw userNotFoundError(username);

  const years = (user.contributionsCollection?.contributionYears || [])
    .map((y) => Number(y))
    .filter((y) => Number.isInteger(y));

  // Once contribution years are known, fetch their totals while repo
  // pagination and collaboration stats are still in flight.
  const yearsPromise = years.length
    ? graphql(buildYearsQuery(years), { login: username })
    : Promise.resolve({ user: {} });

  const [yearsData, repos, collab] = await Promise.all([
    yearsPromise,
    reposPromise,
    collabPromise,
  ]);

  // All-time window: sum each contribution year. Use commit contributions only —
  // restrictedContributionsCount mixes private activity types and is not commit-pure.
  let totalCommits = 0;
  let graphqlReviews = 0;
  for (const year of years) {
    const block = yearsData?.user?.[`y${year}`];
    if (!block) continue;
    totalCommits += block.totalCommitContributions || 0;
    graphqlReviews += block.totalPullRequestReviewContributions || 0;
  }

  const collabOk = Boolean(collab?.ok);
  const totalReviews = collabOk ? collab.totalReviews : graphqlReviews;
  const contributedTo = collabOk ? collab.contributedTo : null;
  const reviewsSource = collabOk
    ? collab.reviewsSource
    : "graphql-contributions";
  const contribSource = collabOk ? collab.contribSource : "unavailable";

  return {
    name: user.name || user.login,
    login: user.login || username,
    avatarUrl: user.avatarUrl,
    url: user.url,
    totalStars: repos.totalStars,
    totalCommits,
    totalPRs: user.pullRequests?.totalCount || 0,
    mergedPRs: user.mergedPullRequests?.totalCount || 0,
    closedPRs: user.closedPullRequests?.totalCount || 0,
    openIssues: user.openIssues?.totalCount || 0,
    closedIssues: user.closedIssues?.totalCount || 0,
    totalIssues:
      (user.openIssues?.totalCount || 0) +
      (user.closedIssues?.totalCount || 0),
    totalReviews,
    contributedTo,
    followers: user.followers?.totalCount || 0,
    publicRepos: repos.publicRepos,
    topLanguages: repos.topLanguages,
    commitsWindow: "all-time",
    commitsSource: "graphql-contributions",
    reviewsSource,
    contribSource,
    source: "graphql",
    ...(collabOk ? {} : { partial: true }),
  };
}

async function loadCoreREST(username) {
  // Searches have a limit of 10 a minute without a token, so what the rank needs
  // goes first and the contributed-to lookup, which may fail, goes last.
  const userPromise = ghFetch(
    `${GITHUB_API}/users/${encodeURIComponent(username)}`
  );
  const reposPromise = getOwnedRepos(username, { preferRest: true });
  const countsPromise = Promise.all([
    searchCount(`author:${username} type:pr`),
    searchCount(`author:${username} type:pr is:merged`),
    searchCount(`author:${username} type:issue is:closed`),
    searchCount(`author:${username} type:issue`),
  ]);
  // null, never 0, when GitHub refuses.
  const orNull = (promise) => promise.catch(() => null);
  const commitPromise = orNull(searchCommitCount(username));
  const reviewsPromise = orNull(searchCount(`type:pr reviewed-by:${username}`));

  let user;
  let repos;
  let counts;
  let totalCommits;
  let totalReviews;
  try {
    [user, repos, counts, totalCommits, totalReviews] = await Promise.all([
      userPromise,
      reposPromise,
      countsPromise,
      commitPromise,
      reviewsPromise,
    ]);
  } catch (err) {
    if (err.status === 404) throw userNotFoundError(username);
    throw err;
  }
  if (!user?.login) throw userNotFoundError(username);

  const [totalPRs, mergedPRs, closedIssues, totalIssues] = counts;
  const missing = [...(repos.missing || [])];
  if (totalCommits === null) missing.push("commits");
  if (totalReviews === null) missing.push("reviews");
  const collab = missing.length ? null : await fetchCollaborationWithBudget(username, { reviews: false });
  const collabOk = Boolean(collab?.ok);

  return {
    name: user.name || user.login,
    login: user.login,
    avatarUrl: user.avatar_url,
    url: user.html_url,
    totalStars: repos.totalStars,
    totalCommits,
    totalPRs,
    mergedPRs,
    closedPRs: Math.max(0, totalPRs - mergedPRs),
    openIssues: Math.max(0, totalIssues - closedIssues),
    closedIssues,
    totalIssues,
    totalReviews,
    contributedTo: collabOk ? collab.contributedTo : null,
    followers: user.followers || 0,
    publicRepos: user.public_repos || repos.publicRepos,
    topLanguages: repos.topLanguages,
    commitsWindow: "all-time",
    commitsSource: totalCommits === null ? "unavailable" : "search",
    reviewsSource: totalReviews === null ? "unavailable" : "search",
    contribSource: collabOk ? collab.contribSource : "unavailable",
    source: "rest",
    partial: true,
    ...(missing.length && { missing }),
    note: "Public REST stats: commits/reviews/contributed-to use GitHub search (all-time, public/indexed). Set GITHUB_TOKEN for GraphQL contribution commits and higher rate limits.",
  };
}

async function loadCoreStats(login, { maxPages = 1 } = {}) {
  let stats;
  if (getToken()) {
    try {
      stats = await loadCoreGraphQL(login, { maxPages });
    } catch (err) {
      if (err.status === 404) throw err;
      // Fall back to REST if GraphQL fails (bad token, rate limit, scope, etc.)
      stats = await loadCoreREST(login);
      stats.fallbackReason = err.message;
    }
  } else {
    stats = await loadCoreREST(login);
  }

  const { calculateRank } = require("./rank");
  // A rank from incomplete figures would only be a wrong, low one.
  stats.rank = stats.missing ? null : calculateRank({
    commits: stats.totalCommits,
    prs: stats.totalPRs,
    issues: stats.totalIssues,
    reviews: stats.totalReviews,
    stars: stats.totalStars,
    followers: stats.followers,
  });
  return stats;
}

async function fetchCoreStats(username, options = {}) {
  const login = normalizeLogin(username);
  // Only the GraphQL path has a longer version; without a token both are the same.
  const full = Boolean(options.full) && Boolean(getToken());
  const maxPages = full ? 5 : 1;
  const key = full
    ? `core:${login.toLowerCase()}:full`
    : `core:${login.toLowerCase()}`;
  return cachedFetch(key, () => loadCoreStats(login, { maxPages }));
}

// ---------------------------------------------------------------------------
// Full stats (core + calendar + derived insights) for /api/json & milestones
// ---------------------------------------------------------------------------

async function loadUserStats(login) {
  const [core, calendarResult] = await Promise.all([
    fetchCoreStats(login, { full: true }),
    fetchContributionCalendar(login)
      .then((cal) => ({ ok: true, cal }))
      .catch((err) => ({ ok: false, err })),
  ]);

  const stats = { ...core };
  if (calendarResult.ok) {
    const calendar = calendarResult.cal;
    stats.calendar = calendar.days;
    stats.yearContributions = calendar.total;
    stats.streak = calendar.streak;
    stats.calendarSource = calendar.source;
  } else {
    stats.calendar = [];
    stats.missing = [...(stats.missing || []), "calendar"];
    stats.yearContributions = null;
    stats.streak = {
      total: null,
      currentStreak: null,
      currentStart: null,
      currentEnd: null,
      longestStreak: null,
      longestStart: null,
      longestEnd: null,
    };
    stats.calendarError = calendarResult.err.message;
  }

  const {
    buildRecentActivity,
    buildVisualizations,
    buildFunnel,
    buildSignals,
    buildMilestones,
  } = require("./insights");

  stats.recent = buildRecentActivity(stats.calendar || []);
  if (stats.calendarError) {
    for (const key of ["todayCount", "yesterdayCount", "delta", "last7Count", "last7ActiveDays"]) stats.recent[key] = null;
  }
  stats.viz = buildVisualizations(stats.calendar || []);
  stats.funnel = buildFunnel(stats);
  stats.signals = buildSignals({ ...stats, viz: stats.viz, funnel: stats.funnel });
  stats.milestones = buildMilestones(stats);
  stats.highlights = stats.signals.pillars.map((p) => ({
    label: p.title,
    value: p.metric,
  }));

  return stats;
}

/**
 * @param {string} username
 * @returns {Promise<object>}
 */
async function fetchUserStats(username) {
  const login = normalizeLogin(username);
  const key = `stats:${login.toLowerCase()}`;

  const cached = cacheGet(key);
  if (cached) return { ...cached, cached: true };

  // Stale-while-revalidate: a returning visitor (or a README image request)
  // gets the last good card immediately instead of a blank/rate-limit error.
  const stale = cacheGetStale(key);
  if (stale) {
    if (!inFlight.has(key)) {
      const refresh = Promise.resolve()
        .then(() => loadUserStats(login))
        .then((fresh) => cacheSet(key, fresh))
        .catch(() => null)
        .finally(() => inFlight.delete(key));
      inFlight.set(key, refresh);
    }
    return { ...stale, cached: true, stale: true };
  }

  const pending = inFlight.get(key);
  if (pending) return pending;

  const work = Promise.resolve()
    .then(() => loadUserStats(login))
    .then((fresh) => cacheSet(key, fresh))
    .finally(() => inFlight.delete(key));
  inFlight.set(key, work);
  return work;
}

function clearCache() {
  cache.clear();
  inFlight.clear();
  tokenRevoked = false;
  clockOffsetMs = 0;
}

function advanceTimeForTests(ms) {
  clockOffsetMs += Number(ms) || 0;
}

function isTokenActive() {
  return Boolean(getToken());
}

module.exports = {
  fetchUserStats,
  fetchCoreStats,
  fetchTopLanguages,
  fetchOwnedRepos,
  fetchContributionCalendar,
  clearCache,
  getToken,
  isTokenActive,
  // Test helpers
  buildCommitSearchQuery,
  repoFullNameFromIssue,
  advanceTimeForTests,
};
