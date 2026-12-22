import test from "node:test";
import assert from "node:assert/strict";
import { combine, fromLiga, fromStore, refresh } from "../supabase/functions/_shared/liveCore.mjs";

const now = Date.parse("2026-12-20T21:30Z");
const iso = (ms) => new Date(ms).toISOString();
const time = iso(now - 3600000);
const game = (home, away, status = "upcoming") => ({ home, away, status, time });

test("partial lists keep unrelated same-day fixtures and prefer finals over live", () => {
  const a = game("A", "B"), b = game("C", "D", "live");
  const c = game("E", "F", "finished"), final = { ...a, status: "finished" };
  const live = { ...a, status: "live" };
  assert.deepEqual(combine([a, b], [live, c], [final]), [b, final, c]);
  assert.deepEqual(combine([final], [live], [a]), [final]);
  assert.deepEqual(combine([a], [live]), [live]);
});

test("both sides match across aliases, punctuation and Istanbul midnight", () => {
  const a = game("FC Bayern München", "1. FC Köln");
  const b = { ...game("Bayern Munich", "Cologne", "live"), time: iso(now) };
  const c = game("Be\u015fikta\u015f J.K.", "Fenerbah\u00e7e SK");
  assert.equal(combine([game("Kas\u0131mpa\u015fa", "A")], [game("Kasimpasa", "A")]).length, 1);
  assert.deepEqual(combine([a, c], [b, game("Besiktas", "Fenerbahce")]), [b, c]);
});

test("ambiguous names, reversed teams and separate dates stay distinct", () => {
  const a = game("Man City", "Chelsea");
  const rows = [a, game("Man United", "Chelsea"), game("Manchester", "Chelsea"),
    game("Chelsea", "Man City"), { ...a, time: iso(now + 86400000) }];
  assert.equal(combine(rows, rows).length, rows.length);
});

test("store timestamps have a strict 75 second lifetime and freshest live wins", () => {
  const store = (age) => fromStore([{ sport_type: "football", league_id: 78,
    status_short: "1H", kickoff_at: time, home_team: "A", away_team: "B",
    home_score: 0, away_score: 0, updated_at: iso(now - age) }], 78, now);
  for (const age of [-1, 75000, 75001]) assert.deepEqual(store(age), []);
  const [old] = store(74999);
  assert.equal(old.observedAt, now - 74999);
  const [fresh] = fromLiga([{ leagueShortcut: "BL1", matchResults: [],
    team1: { teamName: "A" }, team2: { teamName: "B" }, matchDateTimeUTC: time,
    matchIsFinished: false, goals: [{ scoreTeam1: 1, scoreTeam2: 0 }] }], "bl1", now);
  assert.equal(fresh.observedAt, now);
  assert.deepEqual(combine([old], [fresh]), [fresh]);
  assert.deepEqual(combine([fresh], [old]), [fresh]);
});

test("each live request is stamped on completion, including cache reuse", async t => {
  let clock = now;
  t.mock.method(Date, "now", () => clock);
  const slug = "bundesliga";
  const games = ["a", "b"].map(id => ({ ...game(id, "C", "live"), id,
    url: "/football/match/game/" + id, competition_slug: slug,
    home_slug: id, away_slug: "c", home_score: 1, away_score: 0 }));
  const cache = new Map();
  const once = (key, ttl, fn) => {
    if (!cache.has(key)) cache.set(key, fn());
    return cache.get(key);
  };
  const get = async (_, { id }) => {
    if (id === "b") await new Promise(resolve => setImmediate(resolve));
    clock += 100;
    return { match: games.find(g => g.id === id) };
  };
  for (let i = 0; i < 2; i++) {
    const { rows } = await refresh(slug, { games }, get, once);
    assert.deepEqual(rows.map(m => m.observedAt), [now + 100, now + 200]);
    clock += 5000;
  }
});
