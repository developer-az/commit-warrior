const { describe, it, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");

const {
  fetchTopLanguages,
  fetchOwnedRepos,
  fetchContributionCalendar,
  fetchCoreStats,
  fetchUserStats,
  advanceTimeForTests,
  clearCache,
} = require("../src/github");

const originalFetch = global.fetch;
const savedEnv = {
  GITHUB_TOKEN: process.env.GITHUB_TOKEN,
  GH_TOKEN: process.env.GH_TOKEN,
};

function setToken(token) {
  if (token) {
    process.env.GITHUB_TOKEN = token;
    delete process.env.GH_TOKEN;
  } else {
    delete process.env.GITHUB_TOKEN;
    delete process.env.GH_TOKEN;
  }
}

function restoreEnv(name, value) {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

function jsonResponse(data, status = 200) {
  const ok = status >= 200 && status < 300;
  return {
    ok,
    status,
    statusText: ok ? "OK" : "Error",
    json: async () => data,
    text: async () => JSON.stringify(data),
  };
}

function htmlResponse(html, status = 200) {
  const ok = status >= 200 && status < 300;
  return {
    ok,
    status,
    statusText: ok ? "OK" : "Error",
    text: async () => html,
    json: async () => ({}),
  };
}

function coreMock({ profile, repos, years, calendarUser, searchHandler }) {
  return async (url, options = {}) => {
    const target = String(url);
    if (target === "https://api.github.com/graphql") {
      const body = JSON.parse(options.body || "{}");
      const query = body.query || "";
      if (query.includes("contributionCalendar")) {
        return jsonResponse({ data: { user: calendarUser } });
      }
      if (query.includes("repositories(")) {
        return jsonResponse({ data: { user: { repositories: repos } } });
      }
      if (query.includes("contributionYears")) {
        return jsonResponse({ data: { user: profile } });
      }
      if (/y\d{4}:/.test(query)) {
        return jsonResponse({ data: { user: years } });
      }
      throw new Error(`Unexpected GraphQL query: ${query.slice(0, 80)}`);
    }
    if (target.includes("/search/")) {
      if (searchHandler) return searchHandler(target, options);
      return jsonResponse({ total_count: 0, items: [] });
    }
    throw new Error(`Unexpected request: ${target}`);
  };
}

function pagedRepoFixtures() {
  return [
    {
      totalCount: 2,
      nodes: [
        {
          name: "page-one",
          stargazerCount: 1,
          languages: {
            edges: [{ size: 100, node: { name: "JavaScript", color: "#f1e05a" } }],
          },
        },
      ],
      pageInfo: { hasNextPage: true, endCursor: "cursor-2" },
    },
    {
      totalCount: 2,
      nodes: [
        {
          name: "page-two",
          stargazerCount: 2,
          languages: {
            edges: [{ size: 100, node: { name: "Go", color: "#00ADD8" } }],
          },
        },
      ],
      pageInfo: { hasNextPage: false, endCursor: null },
    },
  ];
}

function pagedReposMock({ pages, ...rest }) {
  const base = coreMock(rest);
  let reposCalls = 0;
  const fetchMock = async (url, options = {}) => {
    const target = String(url);
    if (target === "https://api.github.com/graphql") {
      const body = JSON.parse(options.body || "{}");
      const query = body.query || "";
      if (query.includes("repositories(")) {
        reposCalls += 1;
        const cursor = body.variables?.cursor ?? null;
        const pageNumber = cursor
          ? Number(String(cursor).replace(/^cursor-/, ""))
          : 1;
        const page = pages[pageNumber - 1];
        if (!page) {
          return jsonResponse({
            data: {
              user: {
                repositories: {
                  totalCount: pages.length,
                  nodes: [],
                  pageInfo: { hasNextPage: false, endCursor: null },
                },
              },
            },
          });
        }
        return jsonResponse({ data: { user: { repositories: page } } });
      }
    }
    return base(url, options);
  };
  return { fetch: fetchMock, getReposCalls: () => reposCalls };
}

const profileFixture = {
  name: "The Octocat",
  login: "octocat",
  avatarUrl: "https://avatars.githubusercontent.com/u/1?v=4",
  url: "https://github.com/octocat",
  followers: { totalCount: 10 },
  pullRequests: { totalCount: 5 },
  mergedPullRequests: { totalCount: 3 },
  closedPullRequests: { totalCount: 1 },
  openIssues: { totalCount: 2 },
  closedIssues: { totalCount: 4 },
  contributionsCollection: { contributionYears: [2025, 2024] },
};

const reposFixture = {
  totalCount: 1,
  nodes: [
    {
      name: "hello-world",
      stargazerCount: 7,
      languages: {
        edges: [{ size: 100, node: { name: "Go", color: "#00ADD8" } }],
      },
    },
  ],
  pageInfo: { hasNextPage: false, endCursor: null },
};

const yearsFixture = {
  y2025: {
    totalCommitContributions: 120,
    restrictedContributionsCount: 3,
    totalPullRequestReviewContributions: 11,
  },
  y2024: {
    totalCommitContributions: 80,
    restrictedContributionsCount: 0,
    totalPullRequestReviewContributions: 9,
  },
};

describe("README embed fetchers", () => {
  beforeEach(() => {
    setToken(null);
    clearCache();
  });

  afterEach(() => {
    global.fetch = originalFetch;
    restoreEnv("GITHUB_TOKEN", savedEnv.GITHUB_TOKEN);
    restoreEnv("GH_TOKEN", savedEnv.GH_TOKEN);
    clearCache();
  });

  it("fetchTopLanguages only calls the owned-repos GraphQL query", async () => {
    setToken("test-token");
    const calls = [];
    global.fetch = async (url, options = {}) => {
      calls.push({ url: String(url), options });
      assert.equal(String(url), "https://api.github.com/graphql");
      assert.ok(options.signal, "GitHub requests should carry a timeout signal");
      const body = JSON.parse(options.body);
      assert.match(body.query, /repositories\(/);
      assert.doesNotMatch(body.query, /contributionCalendar|contributionYears/);
      assert.doesNotMatch(body.query, /pullRequests|followers/);
      return jsonResponse({
        data: {
          user: {
            repositories: {
              totalCount: 2,
              nodes: [
                {
                  name: "js-heavy",
                  stargazerCount: 5,
                  languages: {
                    edges: [
                      { size: 100, node: { name: "JavaScript", color: "#f1e05a" } },
                      { size: 50, node: { name: "TypeScript", color: "#3178c6" } },
                    ],
                  },
                },
                {
                  name: "js-more",
                  stargazerCount: 3,
                  languages: {
                    edges: [
                      { size: 50, node: { name: "JavaScript", color: "#f1e05a" } },
                    ],
                  },
                },
              ],
              pageInfo: { hasNextPage: false, endCursor: null },
            },
          },
        },
      });
    };

    const result = await fetchTopLanguages("octocat");
    assert.equal(calls.length, 1);
    assert.deepEqual(
      result.topLanguages.map((l) => [l.name, l.percent]),
      [
        ["JavaScript", 75],
        ["TypeScript", 25],
      ]
    );

    // Cached shared repos fetch gives core stats fields without more requests.
    const owned = await fetchOwnedRepos("octocat");
    assert.equal(calls.length, 1);
    assert.equal(owned.totalStars, 8);
    assert.equal(owned.publicRepos, 2);
  });

  it("fetchTopLanguages REST fallback only calls the owned repos endpoint", async () => {
    const calls = [];
    global.fetch = async (url) => {
      const target = String(url);
      calls.push(target);
      if (target.includes("/users/octocat/repos")) {
        return jsonResponse([
          { name: "a", fork: false, stargazers_count: 5, language: "JavaScript" },
          { name: "b", fork: false, stargazers_count: 3, language: "JavaScript" },
          { name: "c", fork: false, stargazers_count: 1, language: "Rust" },
          { name: "forked", fork: true, stargazers_count: 99, language: "PHP" },
        ]);
      }
      throw new Error(`Unexpected request: ${target}`);
    };

    const result = await fetchTopLanguages("octocat");
    assert.equal(calls.length, 1);
    assert.match(calls[0], /\/users\/octocat\/repos\?/);
    assert.doesNotMatch(calls[0], /search|events|\/users\/octocat\?/);
    assert.equal(result.topLanguages[0].name, "JavaScript");
    assert.equal(result.topLanguages[0].percent, 66.7);
    assert.equal(result.topLanguages[1].name, "Rust");
    assert.equal(result.topLanguages[1].percent, 33.3);

    const owned = await fetchOwnedRepos("octocat");
    assert.equal(calls.length, 1);
    assert.equal(owned.totalStars, 9);
    assert.equal(owned.publicRepos, 3);
  });

  it("loadOwnedReposREST tolerates a failed later page and keeps earlier pages", async () => {
    const pageRepos = (page, stars) =>
      Array.from({ length: 100 }, (_, i) => ({
        name: `p${page}-${i}`,
        fork: false,
        stargazers_count: stars,
        language: "Go",
      }));
    const pages = {
      1: pageRepos(1, 1),
      2: pageRepos(2, 2),
      4: pageRepos(4, 1000),
    };
    const requested = [];
    global.fetch = async (url) => {
      const target = String(url);
      const match = target.match(/[?&]page=(\d+)/);
      const page = match ? Number(match[1]) : 1;
      requested.push(page);
      if (page === 3) throw new Error("transient page failure");
      if (page === 5) return jsonResponse([]);
      return jsonResponse(pages[page] || []);
    };

    const owned = await fetchOwnedRepos("octocat");
    assert.deepEqual(requested.slice().sort((a, b) => a - b), [1, 2, 3, 4, 5]);
    assert.equal(owned.publicRepos, 200);
    assert.equal(owned.totalStars, 300);
    assert.equal(owned.topLanguages[0].name, "Go");
    assert.equal(owned.topLanguages[0].percent, 100);
  });

  it("fetchContributionCalendar dedupes concurrent calls and returns name/login", async () => {
    let calls = 0;
    const html = `<h2>12 contributions in the last year</h2>
      <td data-date="2026-12-18" data-level="1" class="ContributionCalendar-day"></td>
      <td data-date="2026-12-19" data-level="3" class="ContributionCalendar-day"></td>`;
    global.fetch = async (url, options = {}) => {
      calls += 1;
      assert.match(
        String(url),
        /^https:\/\/github\.com\/users\/octocat\/contributions\?to=\d{4}-\d{2}-\d{2}$/
      );
      assert.ok(options.signal, "calendar HTML fetch should carry a timeout signal");
      return htmlResponse(html);
    };

    const [a, b] = await Promise.all([
      fetchContributionCalendar("octocat"),
      fetchContributionCalendar("octocat"),
    ]);
    assert.equal(calls, 1);
    assert.equal(a.source, "html");
    assert.equal(a.name, "octocat");
    assert.equal(a.login, "octocat");
    assert.equal(a.total, 12);
    assert.equal(a.days.length, 2);
    assert.equal(a.days[0].count, 1);
    assert.equal(a.days[1].level, 3);
    assert.equal(a.streak.longestStreak, 2);
    assert.deepEqual(a.days, b.days);

    // Fresh cache hit makes no additional network request.
    const c = await fetchContributionCalendar("octocat");
    assert.equal(calls, 1);
    assert.equal(c.total, 12);
  });

  it("fetchContributionCalendar GraphQL returns name and login", async () => {
    setToken("test-token");
    let calls = 0;
    global.fetch = async (_url, options = {}) => {
      calls += 1;
      const body = JSON.parse(options.body);
      assert.match(body.query, /\bname\b/);
      assert.match(body.query, /\blogin\b/);
      assert.match(body.query, /contributionCalendar/);
      return jsonResponse({
        data: {
          user: {
            name: "The Octocat",
            login: "octocat",
            contributionsCollection: {
              contributionCalendar: {
                totalContributions: 5,
                weeks: [
                  {
                    contributionDays: [
                      {
                        date: "2026-12-19",
                        contributionCount: 5,
                        contributionLevel: "SECOND_QUARTILE",
                      },
                    ],
                  },
                ],
              },
            },
          },
        },
      });
    };

    const cal = await fetchContributionCalendar("octocat");
    assert.equal(calls, 1);
    assert.equal(cal.source, "graphql");
    assert.equal(cal.name, "The Octocat");
    assert.equal(cal.login, "octocat");
    assert.equal(cal.total, 5);
    assert.equal(cal.days.length, 1);
    assert.equal(cal.days[0].count, 5);
    assert.equal(cal.days[0].level, 2);
  });

  it("fetchCoreStats falls back gracefully when collaboration search fails", async () => {
    setToken("test-token");
    global.fetch = coreMock({
      profile: profileFixture,
      repos: reposFixture,
      years: yearsFixture,
      searchHandler: () =>
        jsonResponse({ message: "rate limited" }, 403),
    });

    const stats = await fetchCoreStats("octocat");
    assert.equal(stats.source, "graphql");
    assert.equal(stats.totalCommits, 200);
    assert.equal(stats.totalReviews, 20);
    assert.equal(stats.contributedTo, null);
    assert.equal(stats.reviewsSource, "graphql-contributions");
    assert.equal(stats.contribSource, "unavailable");
    assert.equal(stats.partial, true);
    assert.equal(stats.totalStars, 7);
    assert.equal(stats.publicRepos, 1);
    assert.equal(stats.topLanguages[0].name, "Go");
    assert.equal(stats.totalPRs, 5);
    assert.equal(stats.mergedPRs, 3);
    assert.equal(stats.closedPRs, 1);
    assert.equal(stats.openIssues, 2);
    assert.equal(stats.closedIssues, 4);
    assert.equal(stats.totalIssues, 6);
    assert.equal(stats.followers, 10);
    assert.ok(stats.rank && typeof stats.rank.level === "string");
    assert.equal("calendar" in stats, false);
    assert.equal("viz" in stats, false);
  });

  it("fetchCoreStats times out collaboration search and falls back", { timeout: 8000 }, async () => {
    setToken("test-token");
    global.fetch = coreMock({
      profile: profileFixture,
      repos: reposFixture,
      years: yearsFixture,
      searchHandler: () => new Promise(() => {}),
    });

    const started = Date.now();
    const stats = await fetchCoreStats("octocat");
    const elapsed = Date.now() - started;
    assert.equal(stats.contributedTo, null);
    assert.equal(stats.totalReviews, 20);
    assert.equal(stats.reviewsSource, "graphql-contributions");
    assert.equal(stats.partial, true);
    assert.ok(elapsed >= 1700 && elapsed < 5000, `unexpected elapsed ${elapsed}ms`);
  });

  it("fetchCoreStats defaults to one repos page while full mode paginates", async () => {
    setToken("test-token");
    const mock = pagedReposMock({
      pages: pagedRepoFixtures(),
      profile: profileFixture,
      years: yearsFixture,
      searchHandler: () => jsonResponse({ total_count: 5, items: [] }),
    });
    global.fetch = mock.fetch;

    const fast = await fetchCoreStats("octocat");
    assert.equal(fast.totalStars, 1);
    assert.equal(fast.publicRepos, 2);
    assert.deepEqual(fast.topLanguages.map((l) => l.name), ["JavaScript"]);
    assert.equal(mock.getReposCalls(), 1);

    const fastCached = await fetchCoreStats("octocat");
    assert.equal(fastCached.totalStars, 1);
    assert.equal(mock.getReposCalls(), 1);

    const full = await fetchCoreStats("octocat", { full: true });
    assert.equal(full.totalStars, 3);
    assert.equal(full.publicRepos, 2);
    assert.deepEqual(full.topLanguages.map((l) => l.name), ["JavaScript", "Go"]);
    assert.equal(mock.getReposCalls(), 3);

    // Fast and full cache entries must not collide in either direction.
    const fastAgain = await fetchCoreStats("octocat");
    assert.equal(fastAgain.totalStars, 1);
    assert.equal(fastAgain.topLanguages.length, 1);
    assert.equal(mock.getReposCalls(), 3);

    const fullAgain = await fetchCoreStats("octocat", { full: true });
    assert.equal(fullAgain.totalStars, 3);
    assert.equal(mock.getReposCalls(), 3);
  });

  it("fetchUserStats uses full repo pagination even when fast core is cached", async () => {
    setToken("test-token");
    const today = new Date().toISOString().slice(0, 10);
    const mock = pagedReposMock({
      pages: pagedRepoFixtures(),
      profile: profileFixture,
      years: yearsFixture,
      calendarUser: {
        name: "The Octocat",
        login: "octocat",
        contributionsCollection: {
          contributionCalendar: {
            totalContributions: 1,
            weeks: [
              {
                contributionDays: [
                  {
                    date: today,
                    contributionCount: 1,
                    contributionLevel: "FIRST_QUARTILE",
                  },
                ],
              },
            ],
          },
        },
      },
      searchHandler: () => jsonResponse({ total_count: 5, items: [] }),
    });
    global.fetch = mock.fetch;

    const fast = await fetchCoreStats("octocat");
    assert.equal(fast.totalStars, 1);
    assert.equal(mock.getReposCalls(), 1);

    const stats = await fetchUserStats("octocat");
    assert.equal(stats.totalStars, 3);
    assert.equal(stats.publicRepos, 2);
    assert.deepEqual(stats.topLanguages.map((l) => l.name), ["JavaScript", "Go"]);
    assert.equal(mock.getReposCalls(), 3);
    assert.equal(stats.calendar.length, 1);
  });

  it("refetches partial core stats after the short partial TTL", async () => {
    setToken("test-token");
    let profileCalls = 0;
    const base = coreMock({
      profile: profileFixture,
      repos: reposFixture,
      years: yearsFixture,
      searchHandler: () => jsonResponse({ message: "rate limited" }, 403),
    });
    global.fetch = async (url, options = {}) => {
      if (String(url) === "https://api.github.com/graphql") {
        const query = JSON.parse(options.body || "{}").query || "";
        if (query.includes("contributionYears")) profileCalls += 1;
      }
      return base(url, options);
    };

    const first = await fetchCoreStats("octocat");
    assert.equal(first.partial, true);
    assert.equal(profileCalls, 1);

    // Still fresh just before the short partial TTL (120s).
    advanceTimeForTests(119 * 1000);
    await fetchCoreStats("octocat");
    assert.equal(profileCalls, 1);

    // Past the short TTL: serves stale immediately, refreshes in background.
    advanceTimeForTests(2 * 1000);
    const stale = await fetchCoreStats("octocat");
    assert.equal(stale.partial, true);
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(profileCalls, 2);

    // The refreshed partial snapshot is fresh again for another short TTL.
    await fetchCoreStats("octocat");
    assert.equal(profileCalls, 2);
  });

  it("fetchUserStats combines core + calendar and keeps derived insights", async () => {
    setToken("test-token");
    const today = new Date().toISOString().slice(0, 10);
    let calls = 0;
    const baseMock = coreMock({
      profile: {
        ...profileFixture,
        pullRequests: { totalCount: 40 },
        mergedPullRequests: { totalCount: 30 },
        closedPullRequests: { totalCount: 5 },
        contributionsCollection: { contributionYears: [2025] },
      },
      repos: reposFixture,
      years: {
        y2025: {
          totalCommitContributions: 1200,
          restrictedContributionsCount: 0,
          totalPullRequestReviewContributions: 10,
        },
      },
      calendarUser: {
        name: "The Octocat",
        login: "octocat",
        contributionsCollection: {
          contributionCalendar: {
            totalContributions: 3,
            weeks: [
              {
                contributionDays: [
                  {
                    date: today,
                    contributionCount: 3,
                    contributionLevel: "SECOND_QUARTILE",
                  },
                ],
              },
            ],
          },
        },
      },
      searchHandler: () => jsonResponse({ total_count: 25, items: [] }),
    });
    global.fetch = async (url, options = {}) => {
      calls += 1;
      return baseMock(url, options);
    };

    const stats = await fetchUserStats("octocat");
    assert.equal(stats.name, "The Octocat");
    assert.equal(stats.login, "octocat");
    assert.equal(stats.totalCommits, 1200);
    assert.equal(stats.totalReviews, 25);
    assert.equal(stats.contributedTo, 0);
    assert.notEqual(stats.partial, true);
    assert.equal(stats.calendar.length, 1);
    assert.equal(stats.yearContributions, 3);
    assert.equal(stats.calendarSource, "graphql");
    assert.equal(stats.streak.total, 3);
    assert.ok(stats.recent && stats.recent.today === today);
    assert.ok(Array.isArray(stats.viz.activity) && stats.viz.activity.length > 0);
    assert.ok(stats.funnel && stats.funnel.prs.mergeRate === 75);
    assert.ok(stats.signals && stats.signals.pillars.length > 0);
    assert.ok(
      stats.milestones.some((m) => m.label === "1K commits"),
      "milestones should include 1K commits"
    );
    assert.ok(Array.isArray(stats.highlights) && stats.highlights.length > 0);

    const callCount = calls;
    const cached = await fetchUserStats("octocat");
    assert.equal(calls, callCount);
    assert.equal(cached.cached, true);
    assert.equal(cached.yearContributions, 3);
  });
});

describe("README embed HTTP routes", () => {
  beforeEach(() => {
    setToken(null);
    clearCache();
  });

  afterEach(() => {
    global.fetch = originalFetch;
    restoreEnv("GITHUB_TOKEN", savedEnv.GITHUB_TOKEN);
    restoreEnv("GH_TOKEN", savedEnv.GH_TOKEN);
    clearCache();
  });

  async function withServer(fn) {
    const app = require("../server");
    const server = app.listen(0);
    await new Promise((resolve, reject) => {
      server.once("listening", resolve);
      server.once("error", reject);
    });
    const { port } = server.address();
    try {
      return await fn(`http://127.0.0.1:${port}`);
    } finally {
      await new Promise((resolve) => {
        server.close(resolve);
        if (typeof server.closeAllConnections === "function") {
          server.closeAllConnections();
        }
      });
    }
  }

  it("serves /api/top-langs and /api/activity SVGs with long cache headers", async () => {
    const today = new Date().toISOString().slice(0, 10);
    global.fetch = async (url) => {
      const target = String(url);
      if (target.includes("/users/octocat/repos")) {
        return jsonResponse([
          { name: "a", fork: false, stargazers_count: 10, language: "JavaScript" },
        ]);
      }
      if (target.startsWith("https://github.com/users/octocat/contributions")) {
        return htmlResponse(
          `<h2>5 contributions in the last year</h2>
           <td data-date="${today}" data-level="2" class="ContributionCalendar-day"></td>`
        );
      }
      if (target.includes("/users/missing/repos")) {
        return jsonResponse({ message: "Not Found" }, 404);
      }
      throw new Error(`Unexpected request: ${target}`);
    };

    await withServer(async (baseUrl) => {
      const topRes = await originalFetch(
        `${baseUrl}/api/top-langs?username=octocat`
      );
      assert.equal(topRes.status, 200);
      assert.match(topRes.headers.get("content-type"), /^image\/svg\+xml; charset=utf-8$/i);
      assert.equal(
        topRes.headers.get("cache-control"),
        "public, max-age=1800, s-maxage=1800, stale-while-revalidate=86400, stale-if-error=86400"
      );
      assert.equal(topRes.headers.get("access-control-allow-origin"), "*");
      const topSvg = await topRes.text();
      assert.match(topSvg, /<svg/);
      assert.match(topSvg, /Most Used Languages/);
      assert.match(topSvg, /JavaScript/);

      const activityRes = await originalFetch(
        `${baseUrl}/api/activity?username=octocat`
      );
      assert.equal(activityRes.status, 200);
      assert.match(activityRes.headers.get("content-type"), /^image\/svg\+xml/);
      assert.equal(
        activityRes.headers.get("cache-control"),
        "public, max-age=1800, s-maxage=1800, stale-while-revalidate=86400, stale-if-error=86400"
      );
      const activitySvg = await activityRes.text();
      assert.match(activitySvg, /<svg/);
      assert.match(activitySvg, /octocat's Activity/);

      const missingRes = await originalFetch(`${baseUrl}/api/stats`);
      assert.equal(missingRes.status, 400);
      assert.equal(missingRes.headers.get("cache-control"), "no-store");
      assert.match(missingRes.headers.get("content-type"), /^image\/svg\+xml/);
      assert.match(await missingRes.text(), /Missing \?username= parameter/);

      const notFoundRes = await originalFetch(
        `${baseUrl}/api/top-langs?username=missing`
      );
      assert.equal(notFoundRes.status, 404);
      assert.equal(notFoundRes.headers.get("cache-control"), "no-store");
      assert.match(await notFoundRes.text(), /<svg/);
    });
  });

  // The desktop app once showed a C for a B+ profile: refused searches counted as 0.
  function restMock(state) {
    return async (url) => {
      const target = decodeURIComponent(String(url));
      if (target.includes("/search/")) {
        state.searches = (state.searches || 0) + 1;
        if (state.refuse && target.includes(state.refuse)) return jsonResponse({ message: "rate limited" }, 403);
        const count = target.includes("/commits") ? 1103 : target.includes("reviewed-by") ? 12
          : target.includes("is:merged") ? 200 : target.includes("is:closed") ? 45
          : target.includes("type:issue") ? 51 : target.includes("type:pr") ? 236 : 1;
        return jsonResponse({ total_count: count, items: [] });
      }
      if (target.includes("/repos?")) return jsonResponse([{ stargazers_count: 30, language: "Rust" }]);
      return jsonResponse({ login: "octocat", followers: 6 });
    };
  }

  it("shows no grade when a search is refused and nothing is known yet", async () => {
    for (const refuse of ["/search/commits", "reviewed-by"]) {
      clearCache();
      global.fetch = restMock({ refuse });
      const stats = await fetchCoreStats("octocat");
      assert.equal(stats.rank, null);
      assert.equal(stats[refuse === "reviewed-by" ? "totalReviews" : "totalCommits"], null);
      const svg = require("../src/cards/stats").renderStatsCard(stats);
      assert.doesNotMatch(svg, />C</);
      assert.match(svg, />—</);
    }
  });

  it("keeps the last complete rank when a later search is refused", async () => {
    const state = {};
    global.fetch = restMock(state);
    const good = await fetchCoreStats("octocat");
    assert.deepEqual([good.openIssues, good.closedPRs, good.totalReviews], [6, 36, 12]);
    state.refuse = "/search/commits";
    for (let i = 0; i < 3; i += 1) {
      advanceTimeForTests(121 * 1000);
      await fetchCoreStats("octocat");
      await new Promise((resolve) => setTimeout(resolve, 20));
      assert.deepEqual((await fetchCoreStats("octocat")).rank, good.rank);
    }
  });

  it("makes one set of searches for concurrent loads without a token", async () => {
    const state = {};
    global.fetch = restMock(state);
    await Promise.all([fetchCoreStats("octocat"), fetchCoreStats("Octocat", { full: true }), fetchCoreStats("octocat")]);
    assert.ok(state.searches <= 9, `${state.searches} searches`);
  });

  it("serves partial core stats with a shorter cache max-age", async () => {
    setToken("test-token");
    global.fetch = coreMock({
      profile: profileFixture,
      repos: reposFixture,
      years: yearsFixture,
      searchHandler: () => jsonResponse({ message: "rate limited" }, 403),
    });

    await withServer(async (baseUrl) => {
      const res = await originalFetch(`${baseUrl}/api/stats?username=octocat`);
      assert.equal(res.status, 200);
      assert.equal(
        res.headers.get("cache-control"),
        "public, max-age=120, s-maxage=120, stale-while-revalidate=86400, stale-if-error=86400"
      );
      const svg = await res.text();
      assert.match(svg, /The Octocat's GitHub Stats/);
      assert.match(svg, /<svg/);
    });
  });

  it("serves both graph windows with the same SVG cache headers", async () => {
    global.fetch = async (url) => {
      assert.match(String(url), /^https:\/\/github\.com\/users\/octocat\/contributions\?/);
      return htmlResponse(
        `<h2>5 contributions in the last year</h2>
         <td data-date="2026-12-19" data-level="2" class="ContributionCalendar-day"></td>`
      );
    };

    await withServer(async (baseUrl) => {
      const url = `${baseUrl}/api/graph?username=octocat`;
      const annual = await originalFetch(url);
      const compact = await originalFetch(`${url}&months=3`);
      for (const res of [annual, compact]) {
        assert.equal(res.status, 200);
        assert.match(res.headers.get("content-type"), /^image\/svg\+xml; charset=utf-8$/i);
        assert.equal(
          res.headers.get("cache-control"),
          "public, max-age=1800, s-maxage=1800, stale-while-revalidate=86400, stale-if-error=86400"
        );
      }
      const annualSvg = await annual.text();
      const compactSvg = await compact.text();
      assert.match(annualSvg, /width="794" height="190"/);
      assert.match(annualSvg, /5 in the last year/);
      assert.match(compactSvg, /width="234" height="226"/);
      assert.match(compactSvg, /1 in the last 3 months/);
      const activity = await (await originalFetch(`${baseUrl}/api/activity?username=octocat&months=3`)).text();
      assert.match(activity, /width="420" height="208"/);
      assert.match(activity, /1 in the last 3 months/);
    });
  });
});
