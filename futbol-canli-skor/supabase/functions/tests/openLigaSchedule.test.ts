import { assertEquals } from "jsr:@std/assert@1";
import { nextLigaCheck } from "../_shared/openLigaSchedule.ts";
const now = Date.parse("2026-12-19T14:30Z");
const m = 60000;
const game = {
  source: "openliga",
  id: "1",
  league: 78,
  home: "A",
  away: "B",
  kickoff: new Date(now).toISOString(),
  status: "NS",
  homeScore: null,
  awayScore: null,
} as const;
Deno.test("D49 idle feed polls at six hours", () => {
  assertEquals(nextLigaCheck(now, null, []).due, now + 360 * m);
});
Deno.test("D49 keep checks for simultaneous games until the last retry expires", () => {
  const first = nextLigaCheck(now, [], [game]);
  assertEquals(first.due, now + 105 * m);
  const second = nextLigaCheck(now + 120 * m, first.pending, []);
  assertEquals(second.due, now + 150 * m);
  const end = nextLigaCheck(now + 155 * m, second.pending, [{
    ...game,
    status: "FT",
    homeScore: 0,
    awayScore: 0,
  }]);
  assertEquals(end.pending, [now + 195 * m]);
  assertEquals(nextLigaCheck(now + 196 * m, end.pending, []).pending, []);
});
