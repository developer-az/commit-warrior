const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { renderStatsCard } = require("../src/cards/stats");
const { renderLanguagesCard } = require("../src/cards/languages");
const { renderActivityCard, smoothPath } = require("../src/cards/activity");
const { renderStreakCard } = require("../src/cards/streak");
const { renderGraphCard } = require("../src/cards/graph");
const { renderMilestonesCard } = require("../src/cards/milestones");

const sample = {
  name: "Ada",
  login: "ada",
  totalStars: 1200,
  totalCommits: 3400,
  totalPRs: 210,
  mergedPRs: 180,
  closedPRs: 20,
  totalIssues: 90,
  closedIssues: 70,
  openIssues: 20,
  totalReviews: 55,
  contributedTo: 40,
  followers: 300,
  rank: { level: "A+", score: 88 },
  topLanguages: [
    { name: "TypeScript", color: "#3178c6", percent: 42 },
    { name: "Python", color: "#3572A5", percent: 28 },
    { name: "Go", color: "#00ADD8", percent: 18 },
  ],
  milestones: [
    { id: "commits-1k", label: "1K commits" },
    { id: "merged-25", label: "25 merged PRs" },
  ],
  viz: {
    activity: [
      { start: "2026-01-05", count: 2 },
      { start: "2026-01-12", count: 8 },
      { start: "2026-01-19", count: 5 },
      { start: "2026-01-26", count: 12 },
    ],
    consistency: { activePct: 42 },
  },
};

describe("SVG cards", () => {
  it("renders stats card with username title", () => {
    const svg = renderStatsCard(sample, { show_icons: true });
    assert.match(svg, /Ada's GitHub Stats/);
    assert.match(svg, /Total Commits/);
    assert.match(svg, /PRs Merged/);
    assert.match(svg, /A\+/);
    assert.match(svg, /<svg/);
  });

  it("hides rank when requested", () => {
    const svg = renderStatsCard(sample, { hide_rank: true });
    assert.doesNotMatch(svg, />Rank</);
  });

  it("renders compact languages card", () => {
    const svg = renderLanguagesCard(sample, { layout: "compact" });
    assert.match(svg, /Most Used Languages/);
    assert.match(svg, /TypeScript/);
  });

  it("renders activity graph card", () => {
    const svg = renderActivityCard(sample, { theme: "professional" });
    assert.match(svg, /Ada's Activity/);
    assert.match(svg, /cw-activity-fill/);
    assert.match(svg, /path/);
  });

  it("builds a smooth path through points", () => {
    const d = smoothPath([
      { x: 0, y: 10 },
      { x: 10, y: 20 },
      { x: 20, y: 5 },
    ]);
    assert.match(d, /^M /);
    assert.match(d, /C /);
  });

  it("renders milestones card", () => {
    const svg = renderMilestonesCard(sample, { theme: "professional" });
    assert.match(svg, /Activity thresholds/);
    assert.match(svg, /1K commits/);
    assert.match(svg, /25 merged PRs/);
  });

  it("keeps the cohesive 420x208 stats frame in both rank modes", () => {
    const hidden = renderStatsCard(sample, {
      hide_rank: true,
      theme: "professional",
    });
    assert.match(hidden, /width="420"/);
    assert.match(hidden, /height="208"/);
    assert.doesNotMatch(hidden, />Rank</);
    assert.match(hidden, /#0e151f/);
    assert.match(hidden, /#0a1018/);

    const shown = renderStatsCard(sample, {
      hide_rank: false,
      theme: "professional",
    });
    assert.match(shown, /width="420"/);
    assert.match(shown, /height="208"/);
    assert.match(shown, />Rank</);
    assert.match(shown, /A\+/);
  });

  it("renders a dash for a null stats value", () => {
    const svg = renderStatsCard(
      { ...sample, contributedTo: null },
      { hide_rank: true }
    );
    assert.match(svg, />—</);
  });

  it("renders the compact languages donut at 420x208", () => {
    const svg = renderLanguagesCard(sample, {
      layout: "compact",
      theme: "professional",
    });
    assert.match(svg, /width="420"/);
    assert.match(svg, /height="208"/);
    assert.match(svg, /TypeScript/);
    assert.match(svg, /42%\.?/);
  });

  it("renders streak and graph cards at their new sizes", () => {
    const streak = renderStreakCard(
      {
        ...sample,
        yearContributions: 354,
        streak: {
          currentStreak: 12,
          currentStart: "2026-08-03",
          currentEnd: "2026-08-14",
          longestStreak: 40,
          longestStart: "2026-01-01",
          longestEnd: "2026-02-09",
        },
      },
      { theme: "professional" }
    );
    assert.match(streak, /width="495"/);
    assert.match(streak, /height="200"/);
    assert.match(streak, /Current Streak/);
    assert.match(streak, />12</);

    const graph = renderGraphCard(
      {
        ...sample,
        yearContributions: 354,
        calendar: [
          { date: "2026-08-09", count: 0, level: 0 },
          { date: "2026-08-10", count: 5, level: 4 },
        ],
      },
      { theme: "professional" }
    );
    assert.match(graph, /width="794"/);
    assert.match(graph, /height="190"/);
    assert.match(graph, /354 in the last year/);
  });
});
