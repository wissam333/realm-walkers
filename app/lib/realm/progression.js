export const RANKS = [
  { key: "wanderer", minXp: 0 },
  { key: "scout", minXp: 250 },
  { key: "ranger", minXp: 1000 },
  { key: "pathfinder", minXp: 3000 },
  { key: "realmwalker", minXp: 8000 },
  { key: "warden", minXp: 20000 },
  { key: "mythwalker", minXp: 50000 },
];

export function xpForStats({ newCells = 0, distanceMeters = 0, discoveries = 0 } = {}) {
  return (
    Math.max(0, Math.floor(newCells)) +
    Math.floor(Math.max(0, distanceMeters) / 100) +
    Math.max(0, Math.floor(discoveries)) * 25
  );
}

export function rankForXp(xp) {
  const safeXp = Math.max(0, Math.floor(Number(xp) || 0));
  let index = 0;
  for (let i = 0; i < RANKS.length; i += 1) {
    if (safeXp >= RANKS[i].minXp) index = i;
  }
  const current = RANKS[index];
  const next = RANKS[index + 1] ?? null;
  const span = next ? next.minXp - current.minXp : 1;
  return {
    index,
    key: current.key,
    minXp: current.minXp,
    nextXp: next ? next.minXp : null,
    progress: next
      ? Math.min(1, Math.max(0, (safeXp - current.minXp) / span))
      : 1,
    xp: safeXp,
  };
}

export const ACHIEVEMENTS = [
  { code: "first_step", test: (s) => s.distanceMeters > 0 },
  { code: "first_km", test: (s) => s.distanceMeters >= 1000 },
  { code: "first_10km", test: (s) => s.distanceMeters >= 10000 },
  { code: "cells_100", test: (s) => s.cells >= 100 },
  { code: "cells_1000", test: (s) => s.cells >= 1000 },
  { code: "discover_1", test: (s) => s.discoveries >= 1 },
  { code: "discover_10", test: (s) => s.discoveries >= 10 },
  { code: "expeditions_5", test: (s) => s.expeditions >= 5 },
  { code: "night_explorer", test: (s) => (s.nightCells ?? 0) >= 50 },
  { code: "streak_7", test: (s) => (s.streakDays ?? 0) >= 7 },
];

export function evaluateAchievements(stats, unlockedCodes = []) {
  const unlocked = new Set(unlockedCodes);
  return ACHIEVEMENTS.filter(
    (achievement) => !unlocked.has(achievement.code) && achievement.test(stats),
  ).map((achievement) => achievement.code);
}
