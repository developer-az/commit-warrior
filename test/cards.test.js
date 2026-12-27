const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { heatLevel } = require("../public/heat.js");
const { THEMES } = require("../src/cards/shared");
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
    assert.match(hidden, /#18222e/);
    assert.match(hidden, /#111923/);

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

  it("renders the newest 13 Sun-start weeks and totals only their visible days", () => {
    const stats = {
      ...sample,
      name: "Ada Lovelace",
      yearContributions: 1744,
      calendar: Array.from({ length: 13 * 7 + 3 }, (_, i) => ({
        date: new Date(Date.UTC(2026, 7, 2 + i)).toISOString().slice(0, 10),
        count: i < 7 ? 100 : 12,
        level: 4,
      })),
    };
    const options = { theme: "professional", hide_border: "true" };
    const svg = renderGraphCard(stats, { ...options, months: "3" });
    assert.match(svg, /width="234" height="226" viewBox="0 0 234 226"/);
    assert.match(svg, />Ada Lovelace's<\/text>/);
    assert.match(svg, /1,044 in the last 3 months/);
    assert.match(svg, /fill="none" stroke="none" stroke-width="1"/);
    assert.doesNotMatch(svg, /2026-08-02:|in the last year/);
    const cells = [...svg.matchAll(/<rect x="(\d+)" y="(\d+)" width="11" height="11"/g)];
    assert.equal(cells.length, 87);
    assert.deepEqual(
      [...new Set(cells.map(([, x]) => Number(x)))],
      Array.from({ length: 13 }, (_, i) => 38 + i * 14)
    );
    assert.deepEqual(cells.filter(([, x]) => x === "206").map(([, , y]) => y), ["64", "78", "92"]);
    assert.equal(renderGraphCard(stats, { ...options, months: 3 }), svg);
    assert.match(
      renderGraphCard({ ...stats, name: "developer-az" }, { ...options, months: 3 }),
      />developer-az's<\/text>/
    );
    assert.match(
      renderGraphCard({ ...stats, name: "Alexandria-Cassandra Montgomery" }, { ...options, months: 3 }),
      />Alexandria-Cassandra Mon…<\/text>/
    );

    const annual = renderGraphCard(stats, options);
    assert.match(annual, /width="794" height="190" viewBox="0 0 794 190"/);
    assert.match(annual, /1,744 in the last year/);
    assert.equal(renderGraphCard(stats, { ...options, months: "6" }), annual);
  });

  it("matches the golden files shared with the Rust cards", () => {
    const cases = require("./fixtures/cards/cases.json");
    const { renderCase } = require("./fixtures/cards/render");
    for (const item of cases) {
      const golden = fs.readFileSync(path.join(__dirname, "fixtures", "cards", item.file), "utf8");
      assert.equal(renderCase(item), golden, `${item.file} changed: see scripts/update-card-goldens.mjs`);
    }
  });
});

describe("heat levels", () => {
  it("keeps one-commit days clear of empty ones next to a very heavy day", () => {
    const days = Array.from({ length: 60 }, (_, i) => ({ count: i % 3 ? 1 : 0, level: i % 3 ? 1 : 0 }));
    days.push({ count: 250, level: 4 });
    const levels = days.map(heatLevel);
    assert.deepEqual([...new Set(levels)].sort(), [0, 1, 3]);
    assert.equal(levels.filter((l) => l === 1).length, 40);
    // The heavy day changes nothing for the others.
    assert.deepEqual(days.slice(0, -1).map(heatLevel), levels.slice(0, -1));
  });

  it("uses three fixed steps and ignores GitHub's relative level", () => {
    assert.deepEqual([0, 1, 3, 4, 9, 10, 250].map((count) => heatLevel({ count, level: 1 })), [0, 1, 1, 2, 2, 3, 3]);
    assert.equal(heatLevel({ count: null, level: 4 }), 1);
    assert.equal(heatLevel(undefined), 0);
  });

  it("draws an empty day and a one-commit day clearly apart in every theme", () => {
    const lum = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
      .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
    const contrast = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
    for (const [name, { bg, heat }] of Object.entries(THEMES)) {
      if (name === "transparent") continue; // see-through steps, set by opacity
      const step = contrast(heat[0], heat[1]);
      assert.ok(step > 1.5, `${name}: none to some is only ${step.toFixed(2)}`);
      assert.ok(contrast(bg, heat[0]) < step, `${name}: empty days should recede`);
    }
  });
});
