const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { localToday, lastDay, weekDays } = require("../public/heat.js");
const { renderGraphCard } = require("../src/cards/graph");

const calendar = (filled) =>
  Array.from({ length: 12 }, (_, i) => `2026-12-${20 + i}`).map((date) => ({ date, count: date === filled ? 1 : 0, level: 0 }));
const squares = (today, filled) => {
  const svg = renderGraphCard({ calendar: calendar(filled), recent: { today } }, { months: "3" });
  assert.match(svg, /width="234" height="226"/);
  return svg.match(/ contributions<\/title>/g).length;
};

describe("heatmap days", () => {
  it("ends at today when a week starts or ends today", () => {
    const sunday = weekDays("2026-12-27", 26);
    assert.equal(sunday.length, 25 * 7 + 1);
    assert.equal(sunday.at(-1), "2026-12-27");
    const saturday = weekDays("2026-12-26", 26);
    assert.equal(saturday.length, 26 * 7);
    assert.equal(saturday.at(-1), "2026-12-26");
    for (const days of [sunday, saturday]) assert.equal(new Date(days[0]).getUTCDay(), 0);
    assert.equal(squares("2026-12-27"), 8);
    assert.equal(squares("2026-12-26"), 7);
  });

  it("keeps a later day that has contributions and uses the viewer's date", () => {
    assert.equal(lastDay(calendar(), "2026-12-26"), "2026-12-26");
    assert.equal(lastDay(calendar("2026-12-27"), "2026-12-26"), "2026-12-27");
    assert.equal(squares("2026-12-26", "2026-12-27"), 8);
    assert.equal(localToday(new Date(2026, 11, 26, 23, 30)), "2026-12-26");
    assert.equal(localToday(new Date(2026, 11, 27, 0, 30)), "2026-12-27");
  });
});
