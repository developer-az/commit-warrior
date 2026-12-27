// How strongly a day is drawn, the one rule for every heatmap (widget, website,
// README graph; cards.rs has the same thresholds). Fixed steps, not a share of the
// busiest day: one 200-contribution day must not push ordinary days down to "empty".
(() => {
  const LEVELS = [1, 4, 10]; // fewest contributions for level 1, 2 and 3
  const heatLevel = (day) => {
    const count = Number(day?.count);
    // Without a count, all that is known is whether GitHub shaded the day.
    if (!Number.isFinite(count) || day.count === null) return Number(day?.level) > 0 ? 1 : 0;
    return LEVELS.filter((min) => count >= min).length;
  };
  const iso = (date) => date.toISOString().slice(0, 10);
  const addDays = (day, n) => iso(new Date(Date.parse(`${day}T00:00:00Z`) + n * 864e5));
  // Today on the viewer's own clock, not in UTC.
  const localToday = (now = new Date()) => iso(new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())));
  // The last day a heatmap draws: today, or a later one that already has contributions
  // because GitHub's day started before the viewer's. Empty days ahead are not drawn.
  const lastDay = (days, today) =>
    (days || []).reduce((last, day) => (day?.date > last && (Number(day.count) || Number(day.level)) > 0 ? day.date : last), today);
  // Every day of the last `weeks` calendar weeks, Sunday first, up to `last`.
  const weekDays = (last, weeks) => {
    const count = (weeks - 1) * 7 + new Date(`${last}T00:00:00Z`).getUTCDay() + 1;
    return Array.from({ length: count }, (_, i) => addDays(last, i - count + 1));
  };
  const all = { heatLevel, addDays, localToday, lastDay, weekDays };
  if (typeof module === "object") module.exports = all;
  else Object.assign(window, { heatLevel, cwDays: all });
})();
