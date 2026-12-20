import type { FeedMatch } from "./feedTypes.ts";

// Match times stay in UTC. Between games, check at most four times a day.
// Reserve checks near the expected final whistle even if a game disappears
// from the provider's list of scheduled fixtures at kickoff.
export function nextLigaCheck(
  now: number,
  previous: unknown,
  games: FeedMatch[],
) {
  const minute = 60_000;
  const times = new Set<number>();
  if (Array.isArray(previous)) {
    for (const n of previous) {
      if (Number.isFinite(n) && n > now && n <= now + 8 * 86400000) {
        times.add(n);
      }
    }
  }
  for (const game of games) {
    const start = Date.parse(game.kickoff);
    if (!Number.isFinite(start)) continue;
    for (const delay of [105, 150, 195]) {
      const time = start + delay * minute;
      // Another fixture with the same kickoff can still be in progress.
      if (
        game.status === "NS" && time > now && time <= now + 8 * 86400000
      ) times.add(time);
    }
  }
  const pending = [...times].sort((a, b) => a - b).slice(0, 64);
  return {
    pending,
    due: Math.max(now + 15 * minute, Math.min(now + 360 * minute, ...pending)),
  };
}
