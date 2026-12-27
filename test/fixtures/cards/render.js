const stats = require("./stats.json");
const render = {
  stats: require("../../../src/cards/stats").renderStatsCard,
  languages: require("../../../src/cards/languages").renderLanguagesCard,
  streak: require("../../../src/cards/streak").renderStreakCard,
  graph: require("../../../src/cards/graph").renderGraphCard,
  activity: require("../../../src/cards/activity").renderActivityCard,
  milestones: require("../../../src/cards/milestones").renderMilestonesCard,
};
exports.renderCase = ({ card, options, empty }) => render[card](empty ? { login: "ada" } : stats, options);
